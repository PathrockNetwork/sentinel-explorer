import { pollFinalized } from "./follower";
/**
 * Sentinel Explorer indexer: follows finalized FLOP blocks over JSON-RPC into
 * Postgres, decoding extrinsics and events against the runtime metadata that
 * was live at each block (persisted per specVersion, so history stays
 * replayable across runtime upgrades).
 *
 * Loops sharing one rate-limited RPC client:
 *  - follow:    ingest every newly finalized block, in order (the point of it all)
 *  - backfill:  walk back from head to fill the configured window and repair gaps;
 *               heights the RPC refuses are recorded in ingestion_gaps, not
 *               retried forever — a missing historical range is a reported fact
 *  - retention: sweep rows older than RETAIN_HOURS. Default 0 keeps everything:
 *               Sentinel is historical by design (compute-offer history is a
 *               product feature), so full-history mode is the baseline
 *  - rollup:    hourly activity counts for cheap day-scale charts (rollup.ts)
 *
 * Off-chain collectors (signed offers, gateway catalog, faucet policies) and
 * account-balance enrichment are later phases; their schema tables
 * (compute_offers, service_endpoints, collector_checkpoints) are ready.
 *
 * Only finalized blocks are ingested; nothing speculative is ever stored.
 */
import { lt, sql } from "drizzle-orm";
import {
  JsonRpc,
  SubstrateChain,
  createDb,
  rpcUrlsFromEnv,
  events as eventsTable,
  extrinsics,
  loadEnv,
  blocks,
  syncState,
  type ParsedBlock,
} from "@sentinel-explorer/core";

import { CAUGHT_UP_BLOCKS, type Ctx } from "./context";
import { rollupLoop } from "./rollup";

loadEnv();

/** Refuse to index the wrong chain; FLOP Testnet genesis by default. */
const EXPECTED_GENESIS =
  process.env.GENESIS_HASH ?? "0x918abd58fb16306b30ef3886514cfaebffecb4de43e82b6f8ec4795c43cfd800";
/** Blocks to backfill behind head; "all" walks to genesis (needs RETAIN_HOURS=0). */
const BACKFILL_DEPTH =
  process.env.BACKFILL_DEPTH === "all"
    ? Number.POSITIVE_INFINITY
    : Number(process.env.BACKFILL_DEPTH ?? 10_000);
/** Hours of chain kept in Postgres; 0 keeps everything (the default: history is the product). */
const RETAIN_HOURS = Number(process.env.RETAIN_HOURS ?? 0);
const FOLLOW_POLL_MS = 2_000;
/** Blocks fetched in parallel while catching up; each costs ~4 RPC requests. */
const FETCH_CONCURRENCY = Number(process.env.FETCH_CONCURRENCY ?? 4);
const BACKFILL_RESCAN_MS = 5 * 60_000;
const RETENTION_SWEEP_MS = 10 * 60_000;
const RETENTION_CHUNK = 20_000;

const { db, pool } = createDb();
const rpc = new JsonRpc(rpcUrlsFromEnv());
const chain = new SubstrateChain(rpc);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const log = (msg: string, extra?: Record<string, unknown>) =>
  console.log(`${new Date().toISOString()} ${msg}${extra ? ` ${JSON.stringify(extra)}` : ""}`);

let stopping = false;
let head: number | null = null;
let finalized = 0;
const stats = { live: 0, backfilled: 0, exts: 0, events: 0 };

/** Fetch blocks with bounded concurrency; results keep input order. */
async function fetchMany(nums: number[]): Promise<ParsedBlock[]> {
  const out: ParsedBlock[] = new Array(nums.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(FETCH_CONCURRENCY, nums.length) }, async () => {
      while (next < nums.length) {
        const i = next++;
        out[i] = await chain.fetchBlock(nums[i]!);
      }
    }),
  );
  return out;
}

const chunk = <T>(xs: T[], n: number): T[][] =>
  Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** Persist one block with its extrinsics, events, seen accounts and any new
 *  runtime metadata — atomically. Gaps covering this height resolve here. */
async function persist(p: ParsedBlock): Promise<void> {
  const extRows = p.extrinsics.map((e) => ({
    height: p.height,
    extIndex: e.extIndex,
    blockHash: p.hash,
    time: p.time,
    section: e.section,
    method: e.method,
    isSigned: e.isSigned,
    signer: e.signer,
    signerPubkey: e.signerPubkey,
    signatureType: e.signatureType,
    tip: e.tip,
    args: e.args ?? null,
    success: e.success,
  }));
  const evRows = p.events.map((e) => ({
    height: p.height,
    eventIndex: e.eventIndex,
    blockHash: p.hash,
    time: p.time,
    section: e.section,
    method: e.method,
    phase: e.phase,
    extIndex: e.extIndex,
    data: e.data ?? null,
  }));
  const seen = new Map<string, number>();
  for (const e of p.extrinsics) if (e.isSigned && e.signer) seen.set(e.signer, (seen.get(e.signer) ?? 0) + 1);

  await db.transaction(async (tx) => {
    await tx
      .insert(blocks)
      .values({
        height: p.height,
        hash: p.hash,
        parentHash: p.parentHash,
        stateRoot: p.stateRoot,
        extrinsicsRoot: p.extrinsicsRoot,
        timestampMs: p.timestampMs,
        time: p.time,
        specVersion: p.specVersion,
        extrinsicCount: p.extrinsics.length,
        eventCount: p.events.length,
      })
      .onConflictDoNothing();
    for (const rows of chunk(extRows, 500)) await tx.insert(extrinsics).values(rows).onConflictDoNothing();
    for (const rows of chunk(evRows, 500)) await tx.insert(eventsTable).values(rows).onConflictDoNothing();
    for (const [address, count] of seen) {
      await tx.execute(sql`
        insert into accounts (address, first_seen_height, last_seen_height, ext_count)
        values (${address}, ${p.height}, ${p.height}, ${count})
        on conflict (address) do update set
          last_seen_height = excluded.last_seen_height,
          ext_count = accounts.ext_count + excluded.ext_count`);
    }
    await tx.execute(sql`delete from ingestion_gaps where from_height <= ${p.height} and to_height >= ${p.height}`);
  });

  // A specVersion not yet persisted means a runtime upgrade went live; store
  // its metadata (already fetched at the right block hash by the chain client).
  const known = await pool.query<{ n: string }>(
    `select 1 as n from runtime_metadata where spec_version = $1`,
    [p.specVersion],
  );
  if (!known.rowCount) {
    const hex = chain.metadataHexFor(p.specVersion);
    if (hex) {
      const rt = await rpc.call<any>("state_getRuntimeVersion", [p.hash]).catch(() => null);
      const size = (hex.length - 2) / 2;
      await pool.query(
        `insert into runtime_metadata (spec_version, block_hash, block_height, transaction_version, metadata_hex, size_bytes, apis)
         values ($1, $2, $3, $4, $5, $6, $7::jsonb)
         on conflict (spec_version) do nothing`,
        [
          p.specVersion,
          p.hash,
          p.height,
          rt?.transactionVersion ? Number.parseInt(rt.transactionVersion, 16) : null,
          hex,
          size,
          JSON.stringify(rt?.apis ?? null),
        ],
      );
      log("runtime metadata persisted", { specVersion: p.specVersion, height: p.height, bytes: size });
    }
  }
  stats.exts += p.extrinsics.length;
  stats.events += p.events.length;
}

async function saveState(): Promise<void> {
  await db
    .update(syncState)
    .set({ headHeight: head, chainFinalized: finalized, activeRpc: rpc.active, updatedAt: new Date() })
    .where(sql`${syncState.id} = 1`);
}

async function follow(): Promise<void> {
  while (!stopping) {
    try {
      await pollFinalized({
        finalized: async () => {
          finalized = await chain.finalizedHeight();
          return finalized;
        },
        head: () => head,
        setHead: (n) => {
          head = n;
        },
        setFinalized: (n) => {
          finalized = n;
        },
        fetch: fetchMany,
        persist: async (p) => {
          await persist(p);
          stats.live++;
        },
        saveState,
        stopping: () => stopping,
        batchSize: FETCH_CONCURRENCY * 4,
      });
    } catch (err) {
      log("follow error", { err: (err as Error).message });
      await sleep(2_000);
    }
    await sleep(FOLLOW_POLL_MS);
  }
}

/** Newest-first list of heights missing from [lo, hi]. */
async function missing(lo: number, hi: number, limit: number): Promise<number[]> {
  const { rows } = await pool.query<{ n: string }>(
    `select n from generate_series($1::bigint, $2::bigint, -1) n
     where not exists (select 1 from blocks b where b.height = n) limit $3`,
    [hi, lo, limit],
  );
  return rows.map((r) => Number(r.n));
}

async function backfill(): Promise<void> {
  while (!stopping) {
    try {
      if (head === null || finalized - head > CAUGHT_UP_BLOCKS) {
        await sleep(1_000);
        continue;
      }
      const floor = Math.max(0, head! - BACKFILL_DEPTH);
      await db.update(syncState).set({ backfillTarget: floor }).where(sql`${syncState.id} = 1`);
      const gaps = await missing(floor, head, FETCH_CONCURRENCY * 4);
      if (!gaps.length) {
        await sleep(BACKFILL_RESCAN_MS);
        continue;
      }
      for (const n of gaps) {
        if (stopping) break;
        try {
          await persist(await chain.fetchBlock(n));
          stats.backfilled++;
        } catch (err) {
          // Heights the RPC refuses (pruned or otherwise unavailable) are
          // recorded as explicit gaps instead of retried forever.
          const msg = (err as Error).message;
          await pool.query(
            `insert into ingestion_gaps (from_height, to_height, reason) values ($1, $1, $2)
             on conflict (from_height, to_height) do update set reason = excluded.reason, resolved_at = null`,
            [n, msg.slice(0, 240)],
          );
          log("gap recorded", { height: n, err: msg.slice(0, 120) });
        }
      }
    } catch (err) {
      log("backfill error", { err: (err as Error).message });
      await sleep(5_000);
    }
  }
}

/** Delete everything older than the retention window, in chunks. Default 0 =
 *  full history: the loop disables itself and says so. */
async function retention(): Promise<void> {
  if (RETAIN_HOURS <= 0) {
    log("retention disabled (RETAIN_HOURS=0): keeping full history");
    return;
  }
  while (!stopping) {
    try {
      const { rows } = await pool.query<{ n: string | null }>(
        `select max(height) as n from blocks where time < now() - make_interval(hours => $1)`,
        [RETAIN_HOURS],
      );
      const cutoff = rows[0]?.n ? Number(rows[0].n) : null;
      if (cutoff !== null) {
        let removed = 0;
        for (const table of ["extrinsics", "events"]) {
          for (;;) {
            const r = await pool.query(
              `delete from ${table} where ctid in (select ctid from ${table} where height <= $1 limit $2)`,
              [cutoff, RETENTION_CHUNK],
            );
            removed += r.rowCount ?? 0;
            if ((r.rowCount ?? 0) < RETENTION_CHUNK || stopping) break;
          }
        }
        // Blocks go last: until their records are gone a block must stay, or
        // the backfill would see a hole and re-fetch it.
        await pool.query(`delete from chain_hourly where hour < now() - make_interval(hours => $1)`, [RETAIN_HOURS + 1]);
        await db.delete(blocks).where(lt(blocks.height, cutoff + 1));
        if (removed) log("retention sweep", { cutoff, removed });
      }
    } catch (err) {
      log("retention error", { err: (err as Error).message });
    }
    await sleep(RETENTION_SWEEP_MS);
  }
}

async function main(): Promise<void> {
  const identity = await chain.identity(EXPECTED_GENESIS);
  await pool.query(
    `insert into networks (genesis_hash, name, spec_name, token_symbol, token_decimals, ss58_prefix, last_checked_at)
     values ($1, $2, $3, $4, $5, $6, now())
     on conflict (genesis_hash) do update set name = excluded.name, spec_name = excluded.spec_name,
       token_symbol = excluded.token_symbol, token_decimals = excluded.token_decimals,
       ss58_prefix = excluded.ss58_prefix, last_checked_at = now()`,
    [identity.genesisHash, identity.name, identity.specName, identity.tokenSymbol, identity.tokenDecimals, identity.ss58Prefix],
  );
  await db.insert(syncState).values({ id: 1, genesisHash: identity.genesisHash }).onConflictDoNothing();
  // Resume from the newest stored block so a restart refills the downtime.
  const { rows } = await pool.query<{ n: string | null }>(`select max(height) as n from blocks`);
  head = rows[0]?.n ? Number(rows[0].n) : null;
  log("indexer starting", {
    chain: identity.name,
    genesis: identity.genesisHash.slice(0, 18),
    resumeFrom: head,
    rpc: rpc.active,
    backfillDepth: process.env.BACKFILL_DEPTH ?? 10_000,
    retainHours: RETAIN_HOURS,
  });

  const progress = setInterval(() => {
    log("progress", { head, finalized, lag: head === null ? null : finalized - head, ...stats });
    stats.live = stats.backfilled = stats.exts = stats.events = 0;
  }, 30_000);

  const ctx: Ctx = { db, pool, rpc, chain, log, stopping: () => stopping, head: () => head, finalized: () => finalized };
  await Promise.all([follow(), backfill(), retention(), rollupLoop(ctx)]);
  clearInterval(progress);
}

const shutdown = (sig: string) => {
  log("shutting down", { sig });
  stopping = true;
  setTimeout(() => void pool.end().finally(() => process.exit(0)), 3_000).unref();
};
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

main().catch((err) => {
  log("fatal", { err: (err as Error).message });
  process.exit(1);
});