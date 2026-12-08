/**
 * Core chain routes over the indexed window in Postgres. Data is decoded and
 * persisted by the indexer; these handlers only read — no RPC fallbacks, so
 * nothing here can present non-finalized or unindexed data as history. What
 * is not indexed returns an explicit 404 rather than a guess.
 */
import type { FastifyInstance, FastifyReply } from "fastify";
import type pg from "pg";
import { JsonRpc } from "@sentinel-explorer/core";

export type Deps = { pool: pg.Pool; rpc: JsonRpc };

const PAGE_MAX = 100;
const PAGE_DEFAULT = 25;
/** Address history counts stop here; a busy miner would make exact counts slow. */
const COUNT_CAP = 10_000;

/** Tiny TTL memo so a burst of dashboard polls costs one query, not N. */
function memo<T>(ttlMs: number, fn: () => Promise<T>): () => Promise<T> {
  let at = 0;
  let pending: Promise<T> | null = null;
  return () => {
    if (pending && Date.now() - at < ttlMs) return pending;
    at = Date.now();
    pending = fn().catch((e) => {
      at = 0; // never cache a failure
      throw e;
    });
    return pending;
  };
}

const limitOf = (q: any): number => Math.min(PAGE_MAX, Math.max(1, Number(q?.limit) || PAGE_DEFAULT));
const bad = (reply: FastifyReply, msg: string) => reply.code(400).send({ error: msg });

const BLOCK_COLS = `height, hash, parent_hash, state_root, extrinsics_root, timestamp_ms,
  time, spec_version, extrinsic_count, event_count, ingested_at`;
const EXT_COLS = `height, ext_index, block_hash, time, section, method, is_signed, signer,
  signer_pubkey, signature_type, tip, args, success`;
const EVENT_COLS = `height, event_index, block_hash, time, section, method, phase, ext_index, data`;

/** pg returns bigint/numeric as strings; heights and counts fit JS numbers. */
const fixBlock = (r: any) => ({
  ...r,
  height: Number(r.height),
  timestamp_ms: r.timestamp_ms == null ? null : Number(r.timestamp_ms),
  spec_version: Number(r.spec_version),
});
const fixExt = (r: any) => ({
  ...r,
  height: Number(r.height),
  ext_index: Number(r.ext_index),
});
const fixEvent = (r: any) => ({
  ...r,
  height: Number(r.height),
  event_index: Number(r.event_index),
  ext_index: r.ext_index == null ? null : Number(r.ext_index),
});

const HASH_RE = /^0x[0-9a-fA-F]{64}$/;
const SS58_RE = /^5[1-9A-HJ-NP-Za-km-z]{47}$/;

export function registerRoutes(app: FastifyInstance, { pool }: Deps): void {
  const q = <T extends pg.QueryResultRow = any>(text: string, params: unknown[] = []) =>
    pool.query<T>(text, params);

  /**
   * Network overview: finalized head, indexer freshness, coverage and honest
   * gaps. Every metric is windowed and comes from the index — nothing here
   * claims live network state beyond what was observed.
   */
  const stats = memo(2_000, async () => {
    const [state, window, day, cadence, gaps, signers24h, recent] = await Promise.all([
      q(`select head_height, chain_finalized, backfill_target, active_rpc, updated_at, genesis_hash
         from sync_state where id = 1`),
      q(`select min(height) as earliest, max(height) as latest, count(*)::int as blocks,
                max(time) as latest_time, min(time) as earliest_time from blocks`),
      q(`select count(*)::int as blocks, coalesce(sum(extrinsic_count), 0)::bigint as exts,
                coalesce(sum(event_count), 0)::bigint as events
         from blocks where time > now() - interval '24 hours'`),
      q(`select to_timestamp(floor(extract(epoch from time) / 60) * 60) as t,
                count(*)::int as blocks, sum(extrinsic_count)::int as exts
         from blocks where time > now() - interval '30 minutes' group by 1 order by 1`),
      q(`select from_height, to_height, reason, created_at from ingestion_gaps
         where resolved_at is null order by from_height limit 20`),
      q(`select count(distinct signer)::int as n from extrinsics
         where is_signed and signer is not null and time > now() - interval '24 hours'`),
      q(`select extract(epoch from max(time) - min(time)) as span, count(*)::int as n
         from (select time from blocks order by height desc limit 500) r`),
    ]);
    const s = state.rows[0] ?? {};
    const w = window.rows[0] ?? {};
    const n = recent.rows[0]?.n ?? 0;
    const span = Number(recent.rows[0]?.span) || 0;
    return {
      genesis: s.genesis_hash ?? null,
      indexed_head: s.head_height == null ? null : Number(s.head_height),
      chain_finalized: s.chain_finalized == null ? null : Number(s.chain_finalized),
      lag_blocks:
        s.head_height != null && s.chain_finalized != null
          ? Number(s.chain_finalized) - Number(s.head_height)
          : null,
      indexer_updated_at: s.updated_at ?? null,
      active_rpc: s.active_rpc ?? null,
      earliest_indexed: w.earliest == null ? null : Number(w.earliest),
      earliest_indexed_time: w.earliest_time ?? null,
      latest_block_time: w.latest_time ?? null,
      blocks_indexed: w.blocks ?? 0,
      backfill_target: s.backfill_target == null ? null : Number(s.backfill_target),
      avg_block_time_ms: n > 1 && span ? Math.round((span * 1000) / (n - 1)) : null,
      blocks_24h: day.rows[0]?.blocks ?? 0,
      exts_24h: Number(day.rows[0]?.exts ?? 0),
      events_24h: Number(day.rows[0]?.events ?? 0),
      signers_24h: signers24h.rows[0]?.n ?? 0,
      gaps: gaps.rows.map((g) => ({
        from_height: Number(g.from_height),
        to_height: Number(g.to_height),
        reason: g.reason,
        created_at: g.created_at,
      })),
      recent_minutes: cadence.rows,
      observed_at: new Date().toISOString(),
      note: "Metrics describe the indexed finalized window, not live chain state. signers_24h counts distinct paying accounts observed in signed extrinsics — never a claim of unique agents.",
    };
  });

  app.get("/health", async () => {
    await q("select 1");
    return { ok: true };
  });

  app.get("/api/v1/stats", async () => stats());

  app.get("/api/v1/blocks", async (req) => {
    const query = req.query as any;
    const limit = limitOf(query);
    const before = query.before ? Number(query.before) : null;
    const { rows } = await q(
      `select ${BLOCK_COLS} from blocks ${before ? "where height < $2" : ""} order by height desc limit $1`,
      before ? [limit, before] : [limit],
    );
    return { source: "db", blocks: rows.map(fixBlock) };
  });

  /** Block detail: header, its extrinsics and its events. */
  const blockOf = async (id: string): Promise<{ block: any; extrinsics: any[]; events: any[] } | null> => {
    const isNum = /^\d+$/.test(id);
    const where = isNum ? "height = $1" : "lower(hash) = lower($1)";
    const key = isNum ? Number(id) : id.toLowerCase();
    const { rows } = await q(`select ${BLOCK_COLS} from blocks where ${where}`, [key]);
    if (!rows[0]) return null;
    const [exts, events] = await Promise.all([
      q(`select ${EXT_COLS} from extrinsics where height = $1 order by ext_index`, [Number(rows[0].height)]),
      q(`select ${EVENT_COLS} from events where height = $1 order by event_index`, [Number(rows[0].height)]),
    ]);
    return { block: fixBlock(rows[0]), extrinsics: exts.rows.map(fixExt), events: events.rows.map(fixEvent) };
  };

  app.get("/api/v1/blocks/:id", async (req, reply) => {
    const id = String((req.params as any).id);
    const isNum = /^\d+$/.test(id);
    if (!isNum && !HASH_RE.test(id)) return bad(reply, "block id must be a height or 0x hash");
    const found = await blockOf(id);
    if (!found) return reply.code(404).send({ error: "block not found in the indexed window" });
    return { source: "db", ...found };
  });

  app.get("/api/v1/extrinsics", async (req, reply) => {
    const query = req.query as any;
    const limit = limitOf(query);
    const signer = query.signer ? String(query.signer) : null;
    const section = query.section ? String(query.section) : null;
    const method = query.method ? String(query.method) : null;
    if (signer && !SS58_RE.test(signer)) return bad(reply, "invalid SS58 address");
    // Cursor "height:extIndex" — the last row of the previous page.
    const [cb, ci] = query.before ? String(query.before).split(":").map(Number) : [null, null];
    const cursor =
      cb !== null && Number.isFinite(cb)
        ? `(height, ext_index) < (${Math.trunc(cb!)}, ${Math.trunc(ci ?? 0)})`
        : "true";
    const conds = [cursor];
    const params: unknown[] = [limit];
    if (signer) {
      conds.push("signer = $2");
      params.push(signer);
    }
    if (section) {
      conds.push(`section = $${params.length}`);
      params.push(section);
    }
    if (method) {
      conds.push(`method = $${params.length}`);
      params.push(method);
    }
    const { rows } = await q(
      `select ${EXT_COLS} from extrinsics where ${conds.join(" and ")} order by height desc, ext_index desc limit $1`,
      params,
    );
    return { source: "db", extrinsics: rows.map(fixExt) };
  });

  /** Extrinsic detail by composite ref: "<height>:<extIndex>" or "<blockHash>:<extIndex>". */
  app.get("/api/v1/extrinsics/:ref", async (req, reply) => {
    const ref = String((req.params as any).ref);
    const m = ref.match(/^(?:(\d+)|(0x[0-9a-fA-F]{64})):(\d+)$/);
    if (!m) return bad(reply, "ref must be <height>:<extIndex> or <blockHash>:<extIndex>");
    const where = m[2] ? "lower(block_hash) = lower($1)" : "height = $1";
    const key = m[2] ? m[2].toLowerCase() : Number(m[1]);
    const { rows } = await q(
      `select ${EXT_COLS} from extrinsics where ${where} and ext_index = $2`,
      [key, Number(m[3])],
    );
    if (!rows[0]) return reply.code(404).send({ error: "extrinsic not found in the indexed window" });
    const events = await q(
      `select ${EVENT_COLS} from events where height = $1 and ext_index = $2 order by event_index`,
      [Number(rows[0].height), Number(rows[0].ext_index)],
    );
    return { source: "db", extrinsic: fixExt(rows[0]), events: events.rows.map(fixEvent) };
  });

  app.get("/api/v1/events", async (req, reply) => {
    const query = req.query as any;
    const limit = limitOf(query);
    const section = query.section ? String(query.section) : null;
    const method = query.method ? String(query.method) : null;
    const signer = query.signer ? String(query.signer) : null;
    if (signer && !SS58_RE.test(signer)) return bad(reply, "invalid SS58 address");
    const [cb, ci] = query.before ? String(query.before).split(":").map(Number) : [null, null];
    const cursor =
      cb !== null && Number.isFinite(cb)
        ? `(height, event_index) < (${Math.trunc(cb!)}, ${Math.trunc(ci ?? 0)})`
        : "true";
    const conds = [cursor];
    const params: unknown[] = [limit];
    if (section) {
      conds.push(`section = $${params.length}`);
      params.push(section);
    }
    if (method) {
      conds.push(`method = $${params.length}`);
      params.push(method);
    }
    if (signer) {
      // Events of extrinsics signed by this account.
      conds.push(
        `(height, ext_index) in (select height, ext_index from extrinsics where signer = $${params.length})`,
      );
      params.push(signer);
    }
    const { rows } = await q(
      `select ${EVENT_COLS} from events where ${conds.join(" and ")} order by height desc, event_index desc limit $1`,
      params,
    );
    return { source: "db", events: rows.map(fixEvent) };
  });

  /** Account view: identity, activity, observed roles, compute participation. */
  app.get("/api/v1/accounts/:address", async (req, reply) => {
    const address = String((req.params as any).address);
    if (!SS58_RE.test(address)) return bad(reply, "invalid SS58 address");
    const [acct, counts, channels] = await Promise.all([
      q(`select * from accounts where address = $1`, [address]),
      q(
        `select count(*)::int as sent from (select 1 from extrinsics where signer = $1 limit ${COUNT_CAP}) c`,
        [address],
      ),
      q(
        `select
           count(*) filter (where payer = $1)::int as payer_channels,
           count(*) filter (where provider = $1)::int as provider_channels,
           coalesce(sum(escrow_planck) filter (where payer = $1), 0)::numeric as escrow_planck
         from compute_channels where payer = $1 or provider = $1`,
        [address],
      ),
    ]);
    const a = acct.rows[0];
    if (!a) return reply.code(404).send({ error: "account not observed in the indexed window" });
    const recent = await q(
      `select ${EXT_COLS} from extrinsics where signer = $1 order by height desc, ext_index desc limit 25`,
      [address],
    );
    return {
      source: "db",
      account: {
        ...a,
        first_seen_height: a.first_seen_height == null ? null : Number(a.first_seen_height),
        last_seen_height: a.last_seen_height == null ? null : Number(a.last_seen_height),
        ext_count: Number(a.ext_count),
        nonce: a.nonce == null ? null : Number(a.nonce),
      },
      recent_extrinsics: recent.rows.map(fixExt),
      activity: { sent_capped: counts.rows[0]?.sent ?? 0, count_cap: COUNT_CAP },
      channels: {
        payer_channels: Number(channels.rows[0]?.payer_channels ?? 0),
        provider_channels: Number(channels.rows[0]?.provider_channels ?? 0),
        escrow_planck: String(channels.rows[0]?.escrow_planck ?? "0"),
      },
      note:
        "Amounts are planck integers. Roles are inferred from observed on-chain activity, not registered identity claims.",
    };
  });

  /** Resolve free text to a page: height, 0x hash (block or channel), SS58
   *  address, or a "section.method" call filter. Never an unindexed guess. */
  app.get("/api/v1/search", async (req, reply) => {
    const raw = String((req.query as any).q ?? "").trim();
    if (/^\d+$/.test(raw)) return { type: "block", id: raw };
    if (SS58_RE.test(raw)) return { type: "account", id: raw };
    if (HASH_RE.test(raw)) {
      const h = raw.toLowerCase();
      const { rows } = await q(
        `select 'block' as type, height::text as id from blocks where lower(hash) = $1 limit 1`,
        [h],
      );
      if (rows[0]) return { type: rows[0].type, id: rows[0].id };
      const { rows: ch } = await q(
        `select 'channel' as type, channel_id as id from compute_channels where lower(channel_id) = $1 limit 1`,
        [h],
      );
      if (ch[0]) return { type: ch[0].type, id: ch[0].id };
      return reply.code(404).send({ error: "no indexed block or channel with that hash" });
    }
    const call = raw.match(/^(\w+)\.(\w+)$/);
    if (call) {
      const { rows } = await q(`select 1 from extrinsics where section = $1 and method = $2 limit 1`, [
        call[1],
        call[2],
      ]);
      if (rows[0]) return { type: "call", id: raw };
    }
    return bad(reply, "Enter a block height, 0x hash, SS58 address, or section.method call");
  });
}