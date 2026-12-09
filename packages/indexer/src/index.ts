/**
 * Sentinel Explorer indexer: follows finalized FLOP blocks over JSON-RPC into
 * Postgres and maintains the compute-native history derived from them.
 *
 * Loops sharing the database, each with its own error handling:
 *  - follow:     ingest every newly finalized block, in order
 *  - backfill:   walk back from head to fill the configured window; heights the
 *                RPC refuses are recorded as gaps, not retried forever
 *  - retention:  sweep the raw rolling window (extrinsics, events, transfers);
 *                blocks, rollups and compute-native records are kept
 *  - rollup:     recompute dirty hours into the hourly tables
 *  - snapshots:  chain state (models, miners, validators, agents, totals)
 *  - collectors: off-chain sources (offers, gateway, faucet, documentation)
 *  - observatory: health probes and incidents
 *  - reconcile:  offer liveness against the finalized head
 *  - signals:    deterministic, evidence-linked reports
 *
 * Only finalized blocks are ingested; nothing speculative is ever stored.
 */
import { JsonRpc, SubstrateChain, createDb, loadEnv, rpcUrlsFromEnv, syncState, type ParsedBlock } from "@sentinel-explorer/core";
import { sql } from "drizzle-orm";
import { CAUGHT_UP_BLOCKS, sleep, type Ctx } from "./context";
import { pollFinalized } from "./follower";
import { persistBlock } from "./persist";
import { reconcileLoop } from "./reconcile";
import { rollupLoop } from "./rollup";
import { collectorsLoop } from "./collectors";
import { observatoryLoop, seedEndpoints } from "./observatory";
import { getCampaignInstruments, initialChainSnapshot, seedMetrics, snapshotLoop } from "./snapshots";
import { signalsLoop } from "./signals";

loadEnv();

/** Refuse to index the wrong chain; FLOP Testnet genesis by default. */
const EXPECTED_GENESIS =
  process.env.GENESIS_HASH ?? "0x918abd58fb16306b30ef3886514cfaebffecb4de43e82b6f8ec4795c43cfd800";
/** Blocks to backfill behind head; "all" walks to genesis. */
const BACKFILL_DEPTH =
  process.env.BACKFILL_DEPTH === "all" ? Number.POSITIVE_INFINITY : Number(process.env.BACKFILL_DEPTH ?? 10_000);
/** Hours of raw extrinsic/event/transfer rows kept; 0 keeps everything. */
const EVENT_RETAIN_HOURS = Number(process.env.EVENT_RETAIN_HOURS ?? 48);
const FOLLOW_POLL_MS = 2_000;
/** Blocks fetched in parallel while catching up; each costs 4 RPC items. */
const FETCH_CONCURRENCY = Number(process.env.FETCH_CONCURRENCY ?? 4);
const BACKFILL_RESCAN_MS = 60_000;
const RETENTION_SWEEP_MS = 10 * 60_000;
const RETENTION_CHUNK = 20_000;

const { db, pool } = createDb();
const rpc = new JsonRpc(rpcUrlsFromEnv(), Number(process.env.RPC_RPS ?? 8));
const chain = new SubstrateChain(rpc);
// Storage snapshots read at their own gentle rate, on top of the follower's budget.
const slowRpc = new JsonRpc(rpcUrlsFromEnv(), Number(process.env.STORAGE_RPS ?? 2));
const slowChain = new SubstrateChain(slowRpc);
const log = (msg: string, extra?: Record<string, unknown>) =>
  console.log(`${new Date().toISOString()} ${msg}${extra ? ` ${JSON.stringify(extra)}` : ""}`);

let stopping = false;
let head: number | null = null;
let finalized = 0;
const stats = { live: 0, backfilled: 0, exts: 0, events: 0, channels: 0 };

/** Fetch blocks with bounded concurrency; results keep input order. */
async function fetchMany(nums: number[]): Promise<ParsedBlock[]> {
  const out: ParsedBlock[] = new Array(nums.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(FETCH_CONCURRENCY, nums.length) }, async () => {
      while (next < nums.length && !stopping) {
        const i = next++;
        out[i] = await chain.fetchBlock(nums[i]!);
      }
    }),
  );
  // On shutdown the unfetched tail is dropped, in order; the follower resumes from the last persisted block.
  return out.slice(0, out.findIndex((b) => b === undefined) === -1 ? out.length : out.findIndex((b) => b === undefined));
}

/** Persist one block: raw rows, compute history, and any new runtime metadata. */
async function persist(p: ParsedBlock): Promise<void> {
  const result = await persistBlock(ctx, p);
  stats.exts += p.extrinsics.length;
  stats.events += p.events.length;
  stats.channels += result.newChannels;
  await rememberMetadata(p);
}

/** A specVersion not yet stored means a runtime upgrade went live. */
async function rememberMetadata(p: ParsedBlock): Promise<void> {
  const known = await pool.query(`select 1 from runtime_metadata where spec_version = $1`, [p.specVersion]);
  if (known.rowCount) return;
  const hex = chain.metadataHexFor(p.specVersion);
  if (!hex) return;
  const rt = await rpc.call<any>("state_getRuntimeVersion", [p.hash]).catch(() => null);
  await pool.query(
    `insert into runtime_metadata (spec_version, block_hash, block_height, transaction_version, metadata_hex, size_bytes, apis)
     values ($1, $2, $3, $4, $5, $6, $7::jsonb) on conflict (spec_version) do nothing`,
    [p.specVersion, p.hash, p.height, rt?.transactionVersion ? Number.parseInt(rt.transactionVersion, 16) : null, hex, (hex.length - 2) / 2, JSON.stringify(rt?.apis ?? null)],
  );
  log("runtime metadata persisted", { specVersion: p.specVersion, height: p.height, bytes: (hex.length - 2) / 2 });
}

async function saveState(): Promise<void> {
  await db.update(syncState).set({ headHeight: head, chainFinalized: finalized, activeRpc: rpc.active, updatedAt: new Date() }).where(sql`${syncState.id} = 1`);
}

const finalizedHeight = async (): Promise<number> => {
  finalized = await chain.finalizedHeight();
  return finalized;
};

async function follow(): Promise<void> {
  while (!stopping) {
    try {
      await pollFinalized({
        finalized: finalizedHeight,
        head: () => head,
        setHead: (n) => { head = n; },
        setFinalized: (n) => { finalized = n; },
        fetch: fetchMany,
        persist: async (p) => { await persist(p); stats.live++; },
        saveState,
        stopping: () => stopping,
        batchSize: FETCH_CONCURRENCY * 4,
      });
    } catch (err) {
      log("follow error", { err: (err as Error).message.slice(0, 300) });
      await sleep(2_000, () => stopping);
    }
    await sleep(FOLLOW_POLL_MS, () => stopping);
  }
}

/** Newest-first list of heights missing from [lo, hi]. */
async function missing(lo: number, hi: number, limit: number): Promise<number[]> {
  const { rows } = await pool.query<{ n: string }>(
    `select n from generate_series($1::bigint, $2::bigint, -1) n where not exists (select 1 from blocks b where b.height = n) limit $3`,
    [hi, lo, limit],
  );
  return rows.map((r) => Number(r.n));
}

async function backfill(): Promise<void> {
  while (!stopping) {
    try {
      if (head === null || finalized - head > CAUGHT_UP_BLOCKS) {
        await sleep(1_000, () => stopping);
        continue;
      }
      const floor = Math.max(0, head - BACKFILL_DEPTH);
      await db.update(syncState).set({ backfillTarget: Number.isFinite(floor) ? floor : null }).where(sql`${syncState.id} = 1`);
      const gaps = await missing(floor, head, FETCH_CONCURRENCY * 4);
      if (!gaps.length) {
        await sleep(BACKFILL_RESCAN_MS, () => stopping);
        continue;
      }
      for (const n of gaps) {
        if (stopping) break;
        try {
          await persist(await chain.fetchBlock(n));
          stats.backfilled++;
        } catch (err) {
          // A height the RPC refuses (pruned or unavailable) is a recorded gap, not a retry loop.
          const msg = (err as Error).message;
          await pool.query(
            `insert into ingestion_gaps (from_height, to_height, reason) values ($1, $1, $2)
             on conflict (from_height, to_height) do update set reason = excluded.reason, resolved_at = null`,
            [n, msg.slice(0, 240)],
          );
        }
      }
    } catch (err) {
      log("backfill error", { err: (err as Error).message.slice(0, 300) });
      await sleep(5_000, () => stopping);
    }
  }
}

/**
 * Sweep the raw rolling window in chunks. Blocks, block-level summaries and
 * every compute-native table are kept; with EVENT_RETAIN_HOURS=0 so is the
 * raw window.
 */
async function retention(): Promise<void> {
  if (EVENT_RETAIN_HOURS <= 0) {
    log("raw-window retention disabled (EVENT_RETAIN_HOURS=0): keeping all raw rows");
    return;
  }
  while (!stopping) {
    try {
      const { rows } = await pool.query<{ n: string | null }>(`select max(height) as n from blocks where time < now() - make_interval(hours => $1)`, [EVENT_RETAIN_HOURS]);
      const cutoff = rows[0]?.n ? Number(rows[0].n) : null;
      if (cutoff !== null) {
        let removed = 0;
        for (const table of ["events", "extrinsics", "transfers"]) {
          for (;;) {
            const r = await pool.query(`delete from ${table} where ctid in (select ctid from ${table} where height <= $1 limit $2)`, [cutoff, RETENTION_CHUNK]);
            removed += r.rowCount ?? 0;
            if ((r.rowCount ?? 0) < RETENTION_CHUNK || stopping) break;
          }
        }
        if (removed) log("raw-window sweep", { cutoff, removed });
      }
    } catch (err) {
      log("retention error", { err: (err as Error).message });
    }
    await sleep(RETENTION_SWEEP_MS, () => stopping);
  }
}

const ctx: Ctx = {
  db, pool, rpc, chain, slowRpc, slowChain, log,
  stopping: () => stopping,
  head: () => head,
  finalized: () => finalized,
  genesis: EXPECTED_GENESIS,
  campaignInstruments: getCampaignInstruments,
};

async function main(): Promise<void> {
  const identity = await chain.identity(EXPECTED_GENESIS);
  ctx.genesis = identity.genesisHash;
  await pool.query(
    `insert into networks (genesis_hash, name, spec_name, token_symbol, token_decimals, ss58_prefix, last_checked_at)
     values ($1, $2, $3, $4, $5, $6, now())
     on conflict (genesis_hash) do update set name = excluded.name, spec_name = excluded.spec_name,
       token_symbol = excluded.token_symbol, token_decimals = excluded.token_decimals, ss58_prefix = excluded.ss58_prefix, last_checked_at = now()`,
    [identity.genesisHash, identity.name, identity.specName, identity.tokenSymbol, identity.tokenDecimals, identity.ss58Prefix],
  );
  await db.insert(syncState).values({ id: 1, genesisHash: identity.genesisHash }).onConflictDoNothing();
  await seedMetrics(ctx);
  await seedEndpoints(ctx);

  // Resume from the newest stored block so a restart refills the downtime
  // instead of jumping to the tip and leaving a hole for backfill to find.
  const { rows } = await pool.query<{ n: string | null }>(`select max(height) as n from blocks`);
  head = rows[0]?.n ? Number(rows[0].n) : null;
  log("indexer starting", {
    chain: identity.name, genesis: identity.genesisHash.slice(0, 18), resumeFrom: head, rpc: rpc.active,
    backfillDepth: Number.isFinite(BACKFILL_DEPTH) ? BACKFILL_DEPTH : "all", rawWindowHours: EVENT_RETAIN_HOURS,
    requestBudgetPerSecond: Number(process.env.RPC_RPS ?? 8), snapshotBudgetPerSecond: Number(process.env.STORAGE_RPS ?? 2),
  });
  // Read campaign state at the real finalized head before ingesting, so voucher issuance is attributed from the first block.
  finalized = await chain.finalizedHeight();
  await initialChainSnapshot(ctx);

  const progress = setInterval(() => {
    log("progress", { head, finalized, lag: head === null ? null : finalized - head, ...stats });
    stats.live = stats.backfilled = stats.exts = stats.events = stats.channels = 0;
  }, 30_000);

  await Promise.all([
    follow(), backfill(), retention(), rollupLoop(ctx), snapshotLoop(ctx), collectorsLoop(ctx), observatoryLoop(ctx), reconcileLoop(ctx), signalsLoop(ctx),
  ]);
  clearInterval(progress);
}

const shutdown = (sig: string) => {
  if (stopping) return;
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
