/**
 * Chain routes over the indexed data: overview, series, blocks, extrinsics,
 * events, transfers, accounts and search.
 *
 * Summaries (blocks, hourly rollups, compute-native records) are kept forever;
 * raw extrinsics, events and transfers are a rolling window, and a response
 * says so where it matters instead of substituting another source.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import type { JsonRpc, StorageReader, SubstrateChain } from "@sentinel-explorer/core";
import { HASH, SS58, amount, bad, cursor, definitions, filters, flag, heightRange, hoursOf, integer, limitOf, memo, missing, num, query, rawWindowStart } from "./common";
import { registerEventBrowse } from "./eventBrowse";
import { registerTransferBrowse } from "./transferBrowse";
import { registerExtrinsicBrowse } from "./extrinsicBrowse";

export type Deps = {
  pool: pg.Pool;
  rpc: JsonRpc;
  chain: SubstrateChain;
  /** Typed storage reader for the current runtime (built on first use). */
  reader: () => Promise<StorageReader>;
};

type Row = Record<string, any>;

const BLOCK_COLS = `height, hash, parent_hash, state_root, extrinsics_root, timestamp_ms, time, spec_version,
  extrinsic_count, event_count, fees_planck, tips_planck, transfers, signers, ingested_at`;
const EXT_COLS = `height, ext_index, block_hash, section, method, is_signed, signer, tip, args, nested, success, error`;
const EVENT_COLS = `height, event_index, block_hash, section, method, phase, ext_index, data`;

const blockJson = (r: Row) => ({
  height: Number(r.height), hash: r.hash, parent_hash: r.parent_hash, state_root: r.state_root, extrinsics_root: r.extrinsics_root,
  timestamp_ms: num(r.timestamp_ms), time: r.time, spec_version: r.spec_version, extrinsic_count: r.extrinsic_count, event_count: r.event_count,
  fees_planck: amount(r.fees_planck), tips_planck: amount(r.tips_planck), transfers: r.transfers, signers: r.signers, ingested_at: r.ingested_at,
});
const extJson = (r: Row) => ({ ...r, height: Number(r.height), tip: amount(r.tip) });
const eventJson = (r: Row) => ({ ...r, height: Number(r.height), ext_index: num(r.ext_index) });

export function registerRoutes(app: FastifyInstance, deps: Deps): void {
  const { pool, rpc } = deps;
  registerExtrinsicBrowse(app, pool);
  registerEventBrowse(app, pool);
  registerTransferBrowse(app, pool);
  const q = <T extends pg.QueryResultRow = Row>(text: string, params: unknown[] = []) => pool.query<T>(text, params);

  const state = memo(2_000, async () => {
    const [sync, window, raw, day, recent, gaps, cadence, range] = await Promise.all([
      q(`select genesis_hash, head_height, chain_finalized, backfill_target, active_rpc, updated_at from sync_state where id = 1`),
      q(`select min(height) as earliest, max(height) as latest, count(*)::int as blocks, min(time) as earliest_time, max(time) as latest_time from blocks`),
      rawWindowStart(pool),
      q(`select coalesce(sum(blocks), 0)::int as blocks, coalesce(sum(extrinsics), 0)::float8 as extrinsics, coalesce(sum(events), 0)::float8 as events,
                coalesce(sum(transfers), 0)::float8 as transfers, coalesce(sum(fees_planck), 0)::numeric as fees, coalesce(sum(tips_planck), 0)::numeric as tips
         from chain_hourly where hour >= date_trunc('hour', now()) - interval '23 hours'`),
      q(`select to_timestamp(floor(extract(epoch from time) / 60) * 60) as t, count(*)::int as blocks, sum(extrinsic_count)::int as extrinsics
         from blocks where time > now() - interval '30 minutes' group by 1 order by 1`),
      q(`select from_height, to_height, reason, created_at from ingestion_gaps where resolved_at is null order by from_height limit 20`),
      q(`select extract(epoch from max(time) - min(time)) as span, count(*)::int as n from (select time from blocks order by height desc limit 500) r`),
      heightRange(pool, 24),
    ]);
    // Distinct accounts that signed in the last 24 hours of blocks: paying keys, never "agents".
    const signers = range
      ? (await q(`select count(distinct signer)::float8 as n from extrinsics where height > $1 and height <= $2 and is_signed and signer is not null`, [range.lo, range.hi])).rows[0]?.n
      : 0;
    const s = sync.rows[0] ?? {};
    const w = window.rows[0] ?? {};
    const c = cadence.rows[0] ?? {};
    const blocksSampled = Number(c.n ?? 0);
    const span = Number(c.span ?? 0);
    return {
      genesis: s.genesis_hash ?? null,
      indexed_head: num(s.head_height),
      chain_finalized: num(s.chain_finalized),
      lag_blocks: s.head_height !== null && s.chain_finalized !== null ? Number(s.chain_finalized) - Number(s.head_height) : null,
      indexer_updated_at: s.updated_at ?? null,
      active_rpc: s.active_rpc ?? null,
      earliest_indexed: num(w.earliest),
      earliest_indexed_time: w.earliest_time ?? null,
      latest_block_time: w.latest_time ?? null,
      blocks_indexed: Number(w.blocks ?? 0),
      backfill_target: num(s.backfill_target),
      raw_window_from: raw,
      avg_block_time_ms: blocksSampled > 1 && span ? Math.round((span * 1000) / (blocksSampled - 1)) : null,
      blocks_24h: Number(day.rows[0]?.blocks ?? 0),
      extrinsics_24h: Number(day.rows[0]?.extrinsics ?? 0),
      events_24h: Number(day.rows[0]?.events ?? 0),
      transfers_24h: Number(day.rows[0]?.transfers ?? 0),
      fees_24h_planck: amount(day.rows[0]?.fees ?? "0"),
      tips_24h_planck: amount(day.rows[0]?.tips ?? "0"),
      paying_keys_24h: Number(signers ?? 0),
      gaps: gaps.rows.map((g) => ({ from_height: Number(g.from_height), to_height: Number(g.to_height), reason: g.reason, created_at: g.created_at })),
      recent_minutes: recent.rows,
      rpc: rpc.status(),
      observed_at: new Date().toISOString(),
      definitions: definitions("fees_paid", "paying_keys"),
      note: "Counts describe the indexed finalized range. paying_keys_24h counts distinct accounts that signed an extrinsic in the last 24 hours of blocks — not agents, users or people.",
    };
  });

  app.get("/api/v1/stats", async () => state());

  /** Hourly activity from the kept rollups, plus per-minute blocks for short windows. */
  app.get("/api/v1/series", async (req) => {
    const h = hoursOf(query(req), 24);
    const { rows } = await q(
      `select c.hour, c.blocks, c.extrinsics, c.events, c.transfers, c.fees_planck, c.tips_planck, c.signers,
              coalesce(m.channels_opened, 0) as channels_opened, coalesce(m.channels_settled, 0) as channels_settled,
              coalesce(m.channels_refunded, 0) as channels_refunded, coalesce(m.payment_planck, 0) as payment_planck,
              coalesce(m.refund_planck, 0) as refund_planck, coalesce(m.escrow_locked_planck, 0) as escrow_locked_planck,
              coalesce(m.offers_accepted, 0) as offers_accepted, coalesce(m.offers_failed, 0) as offers_failed,
              coalesce(m.payers, 0) as payers, coalesce(m.miners, 0) as miners
       from chain_hourly c left join compute_hourly m using (hour)
       where c.hour >= date_trunc('hour', now()) - make_interval(hours => $1) order by c.hour`,
      [h],
    );
    const minutes = h <= 1
      ? (await q(`select to_timestamp(floor(extract(epoch from time) / 60) * 60) as t, count(*)::int as blocks, sum(extrinsic_count)::int as extrinsics
                  from blocks where time > now() - interval '60 minutes' group by 1 order by 1`)).rows
      : undefined;
    return {
      hours: h,
      bucket: "hour",
      points: rows.map((r) => ({
        ...r, fees_planck: amount(r.fees_planck), tips_planck: amount(r.tips_planck), payment_planck: amount(r.payment_planck),
        refund_planck: amount(r.refund_planck), escrow_locked_planck: amount(r.escrow_locked_planck),
      })),
      ...(minutes ? { minutes } : {}),
      definitions: definitions("fees_paid", "compute_revenue", "refunded", "escrow_locked", "channels_opened", "paying_keys"),
      note: "Hourly sums from the kept rollups. payers and miners are distinct accounts within each hour and do not add up across hours.",
    };
  });

  app.get("/api/v1/blocks", async (req, reply) => {
    const { before, limit, page, order = "newest", hours, at } = query(req);
    const n = limitOf({ limit });
    if (page !== undefined) {
      if (!/^[1-9]\d{0,8}$/.test(page) || before !== undefined) return bad(reply, "Use a positive page number without a cursor.");
      if (order !== "newest" && order !== "oldest") return bad(reply, "Order must be newest or oldest.");
      if (hours !== undefined && !["24", "168", "720"].includes(hours)) return bad(reply, "Use a 24, 168 or 720 hour window.");
      const atMs = at === undefined ? Date.now() : Date.parse(at);
      if (!Number.isFinite(atMs) || atMs > Date.now() || atMs < 0) return bad(reply, "Invalid block list snapshot.");
      const snapshot = new Date(atMs).toISOString();
      const direction = order === "oldest" ? "asc" : "desc";
      const window = hours === undefined ? "" : "and time between $1::timestamptz - make_interval(hours => $4) and $1::timestamptz";

      // Count and page in one MVCC snapshot. Keep the requested time bound when
      // navigating, so newly ingested blocks do not shift page boundaries.
      const { rows } = await q(`with matching as not materialized (
          select ${BLOCK_COLS} from blocks where ingested_at <= $1::timestamptz ${window}
        ), tally as (select count(*) as total from matching),
        bounds as (select total, least($2::bigint, greatest(1, (total + $3::int - 1) / $3::int)) as page from tally)
        select bounds.total, bounds.page, b.* from bounds left join lateral (
          select * from matching order by height ${direction} limit $3 offset ((bounds.page - 1) * $3)
        ) b on true order by b.height ${direction}`, hours === undefined ? [snapshot, page, n] : [snapshot, page, n, Number(hours)]);
      return { blocks: rows.filter(r => r.height != null).map(blockJson), total: Number(rows[0]!.total), page: Number(rows[0]!.page), at: snapshot };
    }
    const { rows } = await q(`select ${BLOCK_COLS} from blocks ${before ? "where height < $2" : ""} order by height desc limit $1`, before ? [n, Number(before)] : [n]);
    return { blocks: rows.map(blockJson) };
  });

  const EVENT_PAGE = 2000;

  app.get("/api/v1/blocks/:id", async (req, reply) => {
    const id = String((req.params as any).id);
    const isHeight = /^\d+$/.test(id);
    if (!isHeight && !HASH.test(id)) return bad(reply, "block id must be a height or a 0x hash");
    const { rows } = await q(`select ${BLOCK_COLS} from blocks where ${isHeight ? "height" : "lower(hash)"} = $1`, [isHeight ? Number(id) : id.toLowerCase()]);
    if (!rows[0]) return missing(reply, "this block");
    const height = Number(rows[0].height);
    const retained = height >= ((await rawWindowStart(pool)) ?? Number.MAX_SAFE_INTEGER);
    const extRows = retained ? (await q(`select ${EXT_COLS} from extrinsics where height = $1 order by ext_index`, [height])).rows : [];
    const eventRows = retained
      ? (await q(`select ${EVENT_COLS} from events where height = $1 order by event_index limit $2`, [height, EVENT_PAGE])).rows
      : [];
    const kindRows = retained
      ? (await q(`select section, method, count(*)::int as n from events where height = $1 group by 1, 2 order by 3 desc`, [height])).rows
      : [];
    return {
      block: blockJson(rows[0]),
      raw_retained: retained,
      extrinsics: extRows.map(extJson),
      events: eventRows.map(eventJson),
      event_kinds: kindRows,
      ...(retained && Number(rows[0].event_count) > EVENT_PAGE ? { events_truncated: true, event_kinds_note: "events are capped; event_kinds counts the whole block" } : {}),
      ...(!retained ? { note: "The block summary is kept forever; its raw extrinsics and events were swept with the rolling raw window." } : {}),
    };
  });

  app.get("/api/v1/extrinsics", async (req, reply) => {
    const { signer, section, method, before, limit } = query(req);
    if (signer && !SS58.test(signer)) return bad(reply, "signer must be an SS58 address");
    if (method && !section) return bad(reply, "method requires section");
    const f = filters(before, "ext_index");
    if (signer) f.add("signer = ?", signer);
    if (section) f.add("section = ?", section);
    if (method) f.add("method = ?", method);
    const { rows } = await q(
      `select ${EXT_COLS} from extrinsics where ${f.where()} order by height desc, ext_index desc limit ${f.limitPlaceholder()}`,
      f.paramsWithLimit(limitOf({ limit })),
    );
    return { extrinsics: rows.map(extJson), raw_window_from: await rawWindowStart(pool) };
  });

  /** `<height>:<index>`, or `<blockHash>:<index>`. */
  app.get("/api/v1/extrinsics/:ref", async (req, reply) => {
    const ref = String((req.params as any).ref);
    const m = ref.match(/^(?:(\d+)|(0x[0-9a-fA-F]{64})):(\d+)$/);
    if (!m) return bad(reply, "reference must be <height>:<index> or <blockHash>:<index>");
    const byHash = !!m[2];
    const { rows } = await q(
      `select ${EXT_COLS} from extrinsics where ${byHash ? "lower(block_hash)" : "height"} = $1 and ext_index = $2`,
      [byHash ? m[2]!.toLowerCase() : Number(m[1]), Number(m[3])],
    );
    if (!rows[0]) return missing(reply, "this extrinsic");
    const events = await q(`select ${EVENT_COLS} from events where height = $1 and ext_index = $2 order by event_index`, [Number(rows[0].height), Number(rows[0].ext_index)]);
    return { extrinsic: extJson(rows[0]), events: events.rows.map(eventJson) };
  });

  app.get("/api/v1/events", async (req, reply) => {
    const { section, method, signer, before, limit } = query(req);
    if (signer && !SS58.test(signer)) return bad(reply, "signer must be an SS58 address");
    if (method && !section) return bad(reply, "method requires section");
    const f = filters(before, "event_index");
    if (section) f.add("section = ?", section);
    if (method) f.add("method = ?", method);
    if (signer) f.add("(height, ext_index) in (select height, ext_index from extrinsics where signer = ?)", signer);
    const { rows } = await q(
      `select ${EVENT_COLS} from events where ${f.where()} order by height desc, event_index desc limit ${f.limitPlaceholder()}`,
      f.paramsWithLimit(limitOf({ limit })),
    );
    return { events: rows.map(eventJson), raw_window_from: await rawWindowStart(pool) };
  });

  app.get("/api/v1/transfers", async (req, reply) => {
    const { address, before, limit } = query(req);
    if (address && !SS58.test(address)) return bad(reply, "address must be an SS58 address");
    const cols = "height, event_index, time, from_address, to_address, amount_planck";
    const cur = cursor(before, "event_index");
    let rows;
    if (address) {
      // Parameters: cursor, address (twice), then the page limit.
      const params = [...cur.params, address, address, limitOf({ limit })];
      const first = cur.params.length + 1;
      rows = (await q(
        `select ${cols} from transfers
         where ${cur.sql} and (from_address = $${first} or to_address = $${first + 1})
         order by height desc, event_index desc limit $${first + 2}`,
        params,
      )).rows;
    } else {
      // No address: recent transfers across the chain.
      rows = (await q(
        `select ${cols} from transfers where ${cur.sql}
         order by height desc, event_index desc limit $${cur.params.length + 1}`,
        [...cur.params, limitOf({ limit })],
      )).rows;
    }
    return {
      transfers: rows.map((t) => ({ ...t, height: Number(t.height), amount_planck: amount(t.amount_planck) })),
      raw_window_from: await rawWindowStart(pool),
      note: "Balance transfers between accounts (balances.Transfer). Escrow and settlements are not transfers; see the channel and settlement routes. Omit address for recent transfers across the chain.",
    };
  });

  /**
   * Accounts directory: distinct signing accounts in the raw window, busiest
   * first. A signing key may be a delegated session key or a one-off key —
   * this is not a count of agents.
   */
  app.get("/api/v1/accounts", async (req, reply) => {
    const { q: prefix, limit, offset } = query(req);
    const lim = limitOf({ limit }, 25);
    const off = Math.min(100_000, Math.max(0, Number(offset) || 0));
    if (prefix !== undefined && !/^5[1-9A-HJ-NP-Za-km-z]{1,47}$/.test(prefix)) return bad(reply, "q must be an SS58 address prefix");
    const values: unknown[] = prefix ? [prefix + "%", lim, off] : [lim, off];
    const { rows } = await q(
      `with signers as materialized (
         select signer as address, count(*)::int as extrinsics, min(height) as first_height, max(height) as last_height
         from extrinsics where is_signed and signer is not null ${prefix ? "and signer like $1" : ""}
         group by signer
       ), page as (
         select * from signers order by extrinsics desc, last_height desc, address
         limit $${values.length - 1} offset $${values.length}
       )
       select total, page.*, exists(select 1 from providers p where p.address = page.address) as miner
       from (select count(*)::int as total from signers) counts left join page on true
       order by page.extrinsics desc, page.last_height desc, page.address`,
      values,
    );
    return {
      accounts: rows.filter(r => r.address !== null).map((r) => ({
        address: r.address, extrinsics: Number(r.extrinsics), first_height: num(r.first_height), last_height: num(r.last_height),
        miner: r.miner === true,
      })),
      total: rows[0]?.total ?? 0, limit: lim, offset: off, window_from: await rawWindowStart(pool),
      note: "Signing keys observed in the raw window. A key may be a delegated session key or a one-off key: this directory is not a count of agents or users.",
    };
  });

  async function readAccountBalance(address: string) {
    const headHash = await rpc.call<string>("chain_getFinalizedHead", []);
    const head = Number.parseInt((await rpc.call<{ number: string }>("chain_getHeader", [headHash])).number, 16);
    const reader = await deps.reader();
    const account = (await reader.get("system", "account", [address], headHash)) as { nonce?: number; data?: { free?: unknown; reserved?: unknown; frozen?: unknown } } | null;
    return {
      exists: account !== null,
      free_planck: integer(account?.data?.free) ?? "0", reserved_planck: integer(account?.data?.reserved) ?? "0",
      frozen_planck: integer(account?.data?.frozen) ?? "0", nonce: account?.nonce ?? 0, read_at_height: head,
      source: "live storage read (system.account) at the finalized head",
    };
  }
  const balanceUnavailable = "Finalized balance is temporarily unavailable from the chain RPC.";

  app.get("/api/v1/accounts/:address/balance", async (req, reply) => {
    const address = String((req.params as { address: string }).address);
    if (!SS58.test(address)) return bad(reply, "address must be an SS58 address");
    try {
      return await readAccountBalance(address);
    } catch {
      return reply.code(503).send({ error: balanceUnavailable });
    }
  });

  app.get("/api/v1/accounts/:address", async (req, reply) => {
    const address = String((req.params as { address: string }).address);
    if (!SS58.test(address)) return bad(reply, "address must be an SS58 address");
    const view = query(req).view ?? "full";
    if (view !== "activity" && view !== "full") return bad(reply, "view must be activity or full");
    const [provider, sent, transfers, channels, sessions, identities, rewards, slashing, vouchers] = await Promise.all([
      q(`select address, registered_height, self_stake_planck, delegated_stake_planck, commission_rate_ppb, is_active, benchmark_cap, calibration_version,
                cap_gflops_per_sec, assurance_tier, blacklisted, first_seen_height, attested_inventory
         from providers where address = $1`, [address]),
      q(`select count(*)::int as n, min(height) as first, max(height) as last from (select height from extrinsics where is_signed and signer = $1 order by height desc limit 10000) s`, [address]),
      q(`select count(*) filter (where from_address = $1)::int as sent, count(*) filter (where to_address = $1)::int as received,
                coalesce(sum(amount_planck) filter (where from_address = $1), 0)::numeric as sent_planck,
                coalesce(sum(amount_planck) filter (where to_address = $1), 0)::numeric as received_planck
         from transfers where from_address = $1 or to_address = $1`, [address]),
      q(`select count(*) filter (where payer = $1)::int as payer_channels, count(*) filter (where provider = $1)::int as provider_channels,
                count(*) filter (where payer = $1 and status in ('open', 'pending_ack', 'disputed', 'settlement_posted'))::int as payer_open,
                coalesce(sum(escrow_planck) filter (where payer = $1 and status in ('open', 'pending_ack', 'disputed', 'settlement_posted')), 0)::numeric as payer_escrow,
                count(distinct provider) filter (where payer = $1)::int as providers_used
         from compute_channels where payer = $1 or provider = $1`, [address]),
      q(`select 'delegate' as role, owner as counterparty, created_height, status, spent_planck, calls_executed from agent_sessions where delegate = $1
         union all select 'owner', delegate, created_height, status, spent_planck, calls_executed from agent_sessions where owner = $1
         order by created_height desc limit 50`, [address]),
      q(`select agent_id, name, agent_type, status, verified_by, reputation_score, tasks_completed from agent_identities where owner = $1 limit 50`, [address]),
      q(`select kind, count(*)::int as n, sum(amount_planck)::numeric as planck from reward_records where recipient = $1 group by 1`, [address]),
      q(`select scope, reason, amount_planck, height, method from slashing_records where subject = $1 order by height desc limit 20`, [address]),
      q(`select instrument, count(*)::int as n, sum(amount_planck)::numeric as planck, min(height) as first, max(height) as last from voucher_records where beneficiary = $1 group by 1`, [address]),
    ]);
    const c = channels.rows[0] ?? {};
    const indexed = Boolean(provider.rows[0] || sent.rows[0]?.n || transfers.rows[0]?.sent || transfers.rows[0]?.received ||
      c.payer_channels || c.provider_channels || sessions.rows.length || identities.rows.length || rewards.rows.length ||
      slashing.rows.length || vouchers.rows[0]?.n);
    const balance = view === "full" ? await readAccountBalance(address).catch(() => null) : null;
    if (view === "full" && !indexed) {
      if (!balance) return reply.code(503).send({ error: balanceUnavailable });
      if (!balance.exists) return missing(reply, "this account");
    }
    const miner = provider.rows[0];
    return {
      address,
      roles: [
        ...(c.payer_channels ? ["payer"] : []),
        ...(c.provider_channels || miner ? ["miner"] : []),
        ...(sessions.rows.some((s: Row) => s.role === "delegate") ? ["delegated key"] : []),
        ...(sessions.rows.some((s: Row) => s.role === "owner") ? ["session owner"] : []),
        ...(identities.rows.length ? ["agent identity owner"] : []),
        ...(sent.rows[0]?.n ? ["extrinsic signer"] : []),
      ],
      indexed,
      balance: balance ?? (view === "activity" ? null : {
        free_planck: null, reserved_planck: null, frozen_planck: null, nonce: null, read_at_height: null, source: balanceUnavailable,
      }),
      miner: miner
        ? {
            registered_height: num(miner.registered_height), self_stake_planck: amount(miner.self_stake_planck), delegated_stake_planck: amount(miner.delegated_stake_planck),
            commission_rate_ppm: miner.commission_rate_ppb === null ? null : miner.commission_rate_ppb / 1000, is_active: flag(miner.is_active),
            benchmark_cap: miner.benchmark_cap, calibration_version: miner.calibration_version, assurance_tier: miner.assurance_tier,
            attested_inventory: miner.attested_inventory, blacklisted: miner.blacklisted,
            note: "A benchmark cap is a calibrated ceiling and attested inventory is a record on file — neither is live GPU utilization.",
          }
        : null,
      extrinsics: {
        sent: sent.rows[0]?.n ?? 0, capped: (sent.rows[0]?.n ?? 0) >= 10000, first_height: num(sent.rows[0]?.first), last_height: num(sent.rows[0]?.last),
        window_from: await rawWindowStart(pool),
      },
      transfers: {
        sent: transfers.rows[0]?.sent ?? 0, received: transfers.rows[0]?.received ?? 0,
        sent_planck: amount(transfers.rows[0]?.sent_planck ?? "0"), received_planck: amount(transfers.rows[0]?.received_planck ?? "0"),
      },
      channels: {
        as_payer: c.payer_channels ?? 0, as_provider: c.provider_channels ?? 0, payer_open: c.payer_open ?? 0,
        payer_escrow_locked_planck: amount(c.payer_escrow ?? "0"), distinct_providers: c.providers_used ?? 0,
      },
      delegated_sessions: sessions.rows.map((s: Row) => ({ ...s, created_height: s.created_height === null ? null : Number(s.created_height), spent_planck: amount(s.spent_planck) })),
      agent_identities: identities.rows,
      rewards: rewards.rows.map((r: Row) => ({ ...r, planck: amount(r.planck) })),
      slashing: slashing.rows.map((r: Row) => ({ ...r, height: Number(r.height), amount_planck: amount(r.amount_planck) })),
      voucher_issuance: vouchers.rows.map((v: Row) => ({ ...v, planck: amount(v.planck), first: Number(v.first), last: Number(v.last) })),
      note: "Roles are inferred from observed on-chain activity. A paying key may be a delegated session key or a one-off key; none of this identifies a unique agent or person.",
    };
  });

  /** Resolve free text to a page. Never an unindexed guess: unknown input is a 404. */
  app.get("/api/v1/search", async (req, reply) => {
    const text = String(query(req).q ?? "").trim();
    if (/^\d+$/.test(text)) return { type: "block", id: text };
    if (/^\d+:\d+$/.test(text)) return { type: "extrinsic", id: text };
    if (SS58.test(text)) return { type: "account", id: text };
    if (/^[a-zA-Z][a-zA-Z0-9_]*\.[a-zA-Z_][a-zA-Z0-9_]*$/.test(text)) {
      const [section, method] = text.split(".") as [string, string];
      // A name is a call when an extrinsic used it; otherwise an event, if one was recorded.
      const seen = await q(
        `select exists (select 1 from extrinsics where section = $1 and method = $2) as call,
                exists (select 1 from events where section = $1 and method = $2) as event,
                exists (select 1 from compute_events where section = $1 and method = $2) as compute_event`,
        [section, method],
      );
      const s = seen.rows[0] ?? {};
      if (s.call === true) return { type: "call", id: text };
      if (s.event === true) return { type: "event", id: text };
      if (s.compute_event === true) return reply.code(404).send({ error: "this event is recorded in compute history, but its raw rows are outside the rolling window" });
      return reply.code(404).send({ error: "no indexed call or event with that name" });
    }
    if (HASH.test(text)) {
      const h = text.toLowerCase();
      const found = await q(
        `select 'block' as type, height::text as id from blocks where lower(hash) = $1
         union all select 'channel', channel_id from compute_channels where channel_id = $1
         union all select 'offer', offer_key from compute_offers where offer_key = $1
         union all select 'model', model_hash from models where model_hash = $1
         union all select 'agent', agent_id from agent_identities where agent_id = $1
         limit 1`,
        [h],
      );
      if (found.rows[0]) return { type: found.rows[0].type, id: found.rows[0].id };
      return reply.code(404).send({ error: "no indexed block, channel, offer, model or agent with that hash" });
    }
    if (/^0x[0-9a-fA-F]{64}:\d+$/.test(text)) return { type: "extrinsic", id: text };
    return bad(reply, "Enter a block height, <height>:<index>, a 0x hash, an SS58 address, or section.method");
  });
}

export type { FastifyReply, FastifyRequest };
