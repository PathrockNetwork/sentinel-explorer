/**
 * Compute-market routes: overview metrics, signed offers, channels (sessions),
 * settlements, providers (miners) and models.
 *
 * Every money figure is a sum over named settlement kinds or an explicitly
 * labelled escrow figure, and carries `definition` (key@version). Windows come
 * from the hourly tables, which are exact however blocks arrived. Registry,
 * gateway and listing numbers are labelled as reported by their source.
 */
import type { FastifyInstance, FastifyReply } from "fastify";
import type pg from "pg";
import { SETTLEMENT_KINDS, metricRef } from "@sentinel-explorer/core";
import { HASH, SS58, amount, bad, filters, flag, heightRange, hoursOf, limitOf, missing, num, query } from "./common";

type Row = Record<string, any>;

const OFFER_COLS = `o.offer_key, o.kind, o.provider, o.model_hash, o.precision, o.enclave_key, o.min_escrow_planck, o.max_turns,
  o.max_duration_blocks, o.reattest_every, o.capacity_hint, o.expiry_block, o.nonce, o.fee_profile, o.forward, o.signature_valid,
  o.signature_method, o.acceptance_valid, o.source, o.first_seen_height, o.first_seen_at, o.last_seen_at, o.published_at, o.state,
  o.uses_accepted, o.uses_failed, m.registry_name, m.gateway_id`;
const offerJson = (r: Row) => ({
  ...r, expiry_block: num(r.expiry_block), first_seen_height: num(r.first_seen_height), signature_valid: flag(r.signature_valid), acceptance_valid: flag(r.acceptance_valid),
  terms: {
    min_escrow_planck: amount(r.min_escrow_planck), max_turns: r.max_turns, max_duration_blocks: num(r.max_duration_blocks),
    reattest_every: r.reattest_every, capacity_hint: r.capacity_hint, precision: r.precision,
  },
});

const CHANNEL_COLS = `channel_id, payer, provider, escrow_planck, open_method, model_hash, precision, max_turns, max_duration_blocks, settlement_class,
  status, opened_height, opened_at, closed_height, closed_at, settlement_kind, aggregate_gn, cooperative, refund_reason, evidence_count, turns_committed, offer_key`;
const channelJson = (r: Row) => ({
  ...r, escrow_planck: amount(r.escrow_planck), opened_height: num(r.opened_height), closed_height: num(r.closed_height), max_turns: r.max_turns,
  aggregate_gn: amount(r.aggregate_gn), cooperative: flag(r.cooperative),
});

const SETTLED = "status in ('settled', 'certificate_settled', 'forward_settled')";
const OPEN = "status in ('open', 'pending_ack', 'disputed', 'settlement_posted')";

/** Exact decimal string from a chain value spelled as canonical hex, decimal or a safe number. */
const integer = (v: unknown): string | null => {
  if (typeof v === "number" && Number.isSafeInteger(v)) return String(v);
  if (typeof v === "string" && /^0x[0-9a-fA-F]{1,32}$/.test(v)) return BigInt(v).toString();
  if (typeof v === "string" && /^\d{1,39}$/.test(v)) return v;
  return null;
};

/** Select list: sums of every measure of one hourly table. */
function hourlySums(table: "provider_hourly" | "model_hourly"): string {
  const measures = table === "provider_hourly"
    ? ["channels_opened", "channels_settled", "channels_refunded", "channels_voided", "payment_planck", "refund_planck", "slash_planck", "work_gn", "evidence_registered", "disputes_opened", "fraud_upheld", "failed_acks", "offer_opens_failed", "offers_accepted", "ghost_completed", "ghost_expired", "ghost_incorrect", "rewards_planck", "slashed_planck"]
    : ["channels_opened", "channels_settled", "channels_refunded", "payment_planck", "refund_planck", "escrow_locked_planck", "work_gn"];
  const money = new Set(["payment_planck", "refund_planck", "slash_planck", "work_gn", "escrow_locked_planck", "rewards_planck", "slashed_planck"]);
  return (
    measures.map((c) => (money.has(c) ? `coalesce(sum(${c}), 0)::numeric as ${c}` : `coalesce(sum(${c}), 0)::int as ${c}`)).join(", ") +
    ", coalesce(sum(payers), 0)::int as payers" +
    (table === "model_hourly" ? ", coalesce(sum(miners), 0)::int as miners" : "")
  );
}
const MONEY_KEYS = new Set(["payment_planck", "refund_planck", "slash_planck", "work_gn", "escrow_locked_planck", "rewards_planck", "slashed_planck"]);
/** A summed row with money as exact strings. A NULL sum is an empty set: a real zero, not unknown. */
const shaped = (row: Row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, MONEY_KEYS.has(k) ? amount(v ?? 0) : Number(v ?? 0)]));

export function registerComputeRoutes(app: FastifyInstance, deps: { pool: pg.Pool }): void {
  const { pool } = deps;
  const q = <T extends pg.QueryResultRow = Row>(text: string, params: unknown[] = []) => pool.query<T>(text, params);
  const windowStart = (hours: number) => `date_trunc('hour', now()) - make_interval(hours => $1)`;

  const money = (r: Row, key: string) => amount(r[key] ?? "0");

  /**
   * How far the staking-registry snapshot has got. Registration is known for
   * a miner only once its row was read; until a full pass has finished,
   * "not registered" would be a guess, so callers report null instead.
   */
  const registrationCoverage = async () => {
    const { rows } = await q(
      `select (select count(*)::int from providers where registered_height is not null) as read,
              (select count(*)::int from providers) as seen,
              (select meta from collector_checkpoints where name = 'chain:miners') as meta,
              (select case when data->'totals'->>'minerStaking.totalMiners' ~ '^\\d+$' then (data->'totals'->>'minerStaking.totalMiners')::int end
                 from chain_snapshots where data ? 'totals' order by id desc limit 1) as total`,
    );
    const r = rows[0] ?? {};
    const meta = (r.meta ?? {}) as { finishedAt?: number; at?: string | null };
    const complete = typeof meta.finishedAt === "number";
    return {
      complete,
      status: complete ? "complete" : meta.at ? "in progress" : "not started",
      last_pass_finished_at: typeof meta.finishedAt === "number" ? new Date(meta.finishedAt).toISOString() : null,
      miners_read: Number(r.read ?? 0), providers_seen: Number(r.seen ?? 0), registered_total: r.total === null || r.total === undefined ? null : Number(r.total),
    };
  };
  /** true / false once the registry pass is complete; null while it is still being read. */
  const registeredFlag = (row: Row, coverage: { complete: boolean }): boolean | null =>
    row.registered_height !== null && row.registered_height !== undefined ? true : coverage.complete ? false : null;

  /** Network overview of the compute economy over a window, with each metric's definition. */
  app.get("/api/v1/compute/overview", async (req) => {
    const h = hoursOf(query(req), 24, 720);
    const [hours, locked, offers, rewards, fees, snapshot, range, populations, listed] = await Promise.all([
      q(
        `select sum(channels_opened)::float8 as channels_opened, sum(channels_settled)::float8 as channels_settled,
                sum(channels_refunded)::float8 as channels_refunded, sum(channels_voided)::float8 as channels_voided,
                sum(payment_planck)::numeric as payment, sum(burn_planck)::numeric as burn, sum(refund_planck)::numeric as refund,
                sum(slash_planck)::numeric as slash, sum(evidence_registered)::float8 as evidence, sum(offers_accepted)::float8 as offers_accepted,
                sum(offers_failed)::float8 as offers_failed, sum(payers)::int as payers_hourly, sum(miners)::int as miners_hourly
         from compute_hourly where hour >= ${windowStart(h)}`,
        [h],
      ),
      q(`select count(*)::int as channels, coalesce(sum(escrow_planck), 0)::numeric as escrow, count(distinct payer)::int as payers, count(distinct provider)::int as miners
         from compute_channels where ${OPEN}`),
      q(`select count(*)::int as live, count(distinct provider)::int as providers, count(distinct model_hash)::int as models from compute_offers where state = 'live' and signature_valid`),
      q(`select kind, sum(amount_planck)::numeric as planck, count(*)::int as n from reward_records where height > (select min(height) - 1 from blocks where time >= now() - make_interval(hours => $1)) group by 1`, [h]),
      q(`select coalesce(sum(fees_planck), 0)::numeric as fees, coalesce(sum(tips_planck), 0)::numeric as tips from chain_hourly where hour >= ${windowStart(h)}`, [h]),
      q(`select height, observed_at, data from chain_snapshots where data ? 'totals' order by id desc limit 1`),
      heightRange(pool, h),
      q(`select count(*)::int as seen, count(registered_height)::int as registered, count(benchmark_cap)::int as calibrated,
                count(*) filter (where blacklisted)::int as blacklisted from providers`),
      // Miners whose offers carry an endpoint URL from the listing (reported, not verified).
      q(`select count(distinct provider)::int as n from compute_offers where jsonb_typeof(venue) = 'string' and venue #>> '{}' ~ '^https://'`),
    ]);
    const hr = hours.rows[0] ?? {};
    const r = range;
    // Exact distinct counts for windows up to a day come straight from the channels; longer windows use the hourly counts, which do not add up.
    const exact = r && h <= 24
      ? (await q(
          `select count(distinct payer)::int as payers, count(distinct provider)::int as miners,
                  count(distinct provider) filter (where closed_height > $1 and ${SETTLED})::int as settling
           from compute_channels where opened_height > $1 and opened_height <= $2`,
          [r.lo, r.hi],
        )).rows[0]
      : null;
    const work = r
      ? (await q(`select coalesce(sum(aggregate_gn), 0)::numeric as gn from compute_channels where closed_height > $1 and closed_height <= $2 and ${SETTLED}`, [r.lo, r.hi])).rows[0]?.gn
      : "0";
    const rewardKinds = Object.fromEntries(rewards.rows.map((x: Row) => [x.kind, { planck: amount(x.planck), records: Number(x.n) }]));
    const rewardTotal = (kinds: string[]) => kinds.reduce((n, k) => n + BigInt(rewardKinds[k]?.planck ?? "0"), 0n).toString();
    const metric = (key: string, value: unknown, extra: Record<string, unknown> = {}) => ({ value, definition: metricRef(key), ...extra });
    const totals = (snapshot.rows[0]?.data as { totals?: Record<string, unknown> } | null)?.totals ?? {};
    const p = populations.rows[0] ?? {};
    return {
      window_hours: h,
      metrics: {
        compute_revenue: metric("compute_revenue", money(hr, "payment")),
        refunded: metric("refunded", money(hr, "refund")),
        burned: metric("burned", money(hr, "burn")),
        slashed: metric("slashed", money(hr, "slash")),
        escrow_locked: metric("escrow_locked", amount(locked.rows[0]?.escrow ?? "0"), { channels: Number(locked.rows[0]?.channels ?? 0) }),
        channels_opened: metric("channels_opened", Number(hr.channels_opened ?? 0)),
        channels_settled: metric("channels_settled", Number(hr.channels_settled ?? 0)),
        channels_refunded: metric("channels_refunded", Number(hr.channels_refunded ?? 0)),
        channels_voided: { value: Number(hr.channels_voided ?? 0) },
        paying_keys: exact
          ? metric("paying_keys", Number(exact.payers), { exact: true })
          : metric("paying_keys", Number(hr.payers_hourly ?? 0), { exact: false, note: "sum of hourly distinct counts: an upper bound" }),
        miners_settling: exact
          ? metric("miners_settling", Number(exact.settling), { exact: true })
          : metric("miners_settling", Number(hr.miners_hourly ?? 0), { exact: false, note: "sum of hourly distinct counts: an upper bound" }),
        offers_live: metric("offers_live", Number(offers.rows[0]?.live ?? 0), { providers_advertising: Number(offers.rows[0]?.providers ?? 0), models_advertised: Number(offers.rows[0]?.models ?? 0) }),
        offers_accepted: { value: Number(hr.offers_accepted ?? 0) },
        offers_failed: { value: Number(hr.offers_failed ?? 0) },
        work_gn: metric("work_gn", amount(work)),
        rewards_distributed: metric("rewards_distributed", rewardTotal(["distribution", "miner", "agent_pool", "staker_pool", "miner_staking", "consensus"]), { by_kind: rewardKinds }),
        subsidies: metric("subsidies", rewardTotal(["subsidy"])),
        fees_paid: metric("fees_paid", money(fees.rows[0] ?? {}, "fees")),
        tips: { value: money(fees.rows[0] ?? {}, "tips") },
      },
      populations: {
        providers_seen: Number(p.seen ?? 0), registered: Number(p.registered ?? 0), calibrated: Number(p.calibrated ?? 0),
        blacklisted: Number(p.blacklisted ?? 0), advertising: Number(offers.rows[0]?.providers ?? 0),
        with_listed_endpoint: Number(listed.rows[0]?.n ?? 0), reachable: null,
        registration_snapshot: await registrationCoverage(),
        note: "Registered, calibrated, advertising and settling are different populations of miners, not ranks; providers_seen counts every account named by a compute event or call. `registered` counts miners whose registry row has been read (see registration_snapshot). with_listed_endpoint counts miners whose offers carry an endpoint URL from the listing — reported, not verified. `reachable` is null: no miner endpoint is probed, because no observed source provides the miner's signed endpoint ad.",
      },
      protocol_reported: {
        observed_at: snapshot.rows[0]?.observed_at ?? null,
        height: num(snapshot.rows[0]?.height),
        total_miner_paid_planck: integer(totals["computeChannel.totalMinerPaid"]),
        total_escrow_reserved_planck: integer(totals["computeChannel.totalEscrowReserved"]),
        total_refunded_planck: integer(totals["computeChannel.totalRefunded"]),
        total_burned_planck: integer(totals["computeChannel.totalBurned"]),
        registered_miners: num(totals["minerStaking.totalMiners"]),
        registered_models: num(totals["modelRegistry.modelCount"]),
        note: "Totals maintained by the runtime since genesis, read from chain storage. They cover the whole chain; the metrics above cover only what this explorer indexed.",
      },
      settlement_kinds: SETTLEMENT_KINDS,
      note: "Compute revenue counts only settlement payments to miners. Escrow is locked value, refunds return the payer's own funds, and rewards, subsidies and fees are protocol emissions kept apart from inference revenue.",
    };
  });

  /** Offer filter shared by the list and its summary (no cursor: newest first). */
  function offerFilter(params: Record<string, string | undefined>) {
    const f = filters();
    if (params.model) {
      if (!HASH.test(params.model)) throw new Error("model must be a 0x hash");
      f.add("o.model_hash = ?", params.model.toLowerCase());
    }
    if (params.provider) {
      if (!SS58.test(params.provider)) throw new Error("provider must be an SS58 address");
      f.add("o.provider = ?", params.provider);
    }
    const state = params.state ?? "live";
    if (state !== "all") f.add("o.state = ?", state);
    if (params.source) f.add("o.source = ?", params.source);
    // Only offers whose miner signature this explorer verified, unless explicitly asked otherwise.
    if (params.signature !== "any") f.add("o.signature_valid = true");
    return { where: f.where(), values: f.values() };
  }

  app.get("/api/v1/offers", async (req, reply) => {
    const params = query(req);
    let filter;
    try {
      filter = offerFilter(params);
    } catch (e) {
      return bad(reply, (e as Error).message);
    }
    const sort: Record<string, string> = {
      min_escrow: "o.min_escrow_planck asc", max_turns: "o.max_turns desc", duration: "o.max_duration_blocks desc",
      expiry: "o.expiry_block desc", newest: "o.last_seen_at desc",
    };
    const order = sort[params.sort ?? "newest"] ?? sort.newest!;
    const limit = limitOf(params, 25);
    const { rows } = await q(
      `select ${OFFER_COLS} from compute_offers o left join models m on m.model_hash = o.model_hash
       where ${filter.where} order by ${order} limit $${filter.values.length + 1}`,
      [...filter.values, limit],
    );
    const summary = (await q(
      `select count(*)::int as offers, count(distinct o.provider)::int as providers, min(o.min_escrow_planck)::numeric as min_escrow,
              percentile_cont(0.5) within group (order by o.min_escrow_planck)::numeric as median_escrow, max(o.min_escrow_planck)::numeric as max_escrow,
              min(o.max_turns)::int as min_turns, max(o.max_turns)::int as max_turns, min(o.max_duration_blocks)::int as min_duration,
              max(o.max_duration_blocks)::int as max_duration, min(o.capacity_hint)::int as min_capacity, max(o.capacity_hint)::int as max_capacity
       from compute_offers o where ${filter.where}`,
      filter.values,
    )).rows[0];
    return {
      offers: rows.map(offerJson),
      summary: summary
        ? {
            offers: Number(summary.offers), providers: Number(summary.providers), min_escrow_planck: amount(summary.min_escrow), median_escrow_planck: amount(summary.median_escrow),
            max_escrow_planck: amount(summary.max_escrow), turns: [summary.min_turns, summary.max_turns], duration_blocks: [summary.min_duration, summary.max_duration],
            capacity_hint: [summary.min_capacity, summary.max_capacity],
          }
        : null,
      note: "A signed offer proves its miner signed those terms for this chain. min_escrow is a floor the payer must cover, not a price. A live offer (expiry ahead of the head, no indexed use) is not proof of available capacity.",
    };
  });

  /** Live offers per model: where capacity is advertised and on what terms. */
  app.get("/api/v1/offers/market", async () => {
    const { rows } = await q(
      `select o.model_hash, m.registry_name, m.gateway_id, count(*)::int as offers, count(distinct o.provider)::int as providers,
              min(o.min_escrow_planck)::numeric as min_escrow, percentile_cont(0.5) within group (order by o.min_escrow_planck)::numeric as median_escrow,
              max(o.min_escrow_planck)::numeric as max_escrow, max(o.max_turns)::int as max_turns, max(o.max_duration_blocks)::int as max_duration,
              min(o.expiry_block)::int as nearest_expiry
       from compute_offers o left join models m on m.model_hash = o.model_hash
       where o.state = 'live' and o.signature_valid group by 1, 2, 3 order by offers desc`,
    );
    return {
      market: rows.map((r) => ({
        model_hash: r.model_hash, name: r.registry_name ?? r.gateway_id ?? r.model_hash, offers: Number(r.offers), providers: Number(r.providers),
        min_escrow_planck: amount(r.min_escrow), median_escrow_planck: amount(r.median_escrow), max_escrow_planck: amount(r.max_escrow),
        max_turns: r.max_turns, max_duration_blocks: r.max_duration_blocks, nearest_expiry_block: r.nearest_expiry,
      })),
      note: "Advertised terms as observed in this explorer's offer sources — a lower bound on the market, not the network's size.",
    };
  });

  app.get("/api/v1/offers/:key", async (req, reply) => {
    const key = String((req.params as any).key).toLowerCase();
    if (!HASH.test(key)) return bad(reply, "offer key must be a 0x hash");
    const { rows } = await q(
      `select ${OFFER_COLS}, o.payload, o.venue, o.reported_facts, o.first_source from compute_offers o left join models m on m.model_hash = o.model_hash where o.offer_key = $1`,
      [key],
    );
    if (!rows[0]) return missing(reply, "this offer");
    const uses = await q(
      `select u.outcome, u.error, u.height, u.ext_index, u.time, u.channel_id, c.open_method, c.status as channel_status
       from offer_uses u left join compute_channels c on c.channel_id = u.channel_id where u.offer_key = $1 order by u.height desc limit 50`,
      [key],
    );
    const o = rows[0];
    return {
      offer: offerJson(o),
      uses: uses.rows.map((u: Row) => ({ ...u, height: Number(u.height) })),
      verification: {
        miner_signature: o.signature_valid === null ? "not verified" : o.signature_valid ? "verified locally against the pallet preimage" : "invalid",
        acceptance: o.acceptance_valid === null ? "not observed on chain" : o.acceptance_valid ? "buyer acceptance signature verified" : "buyer acceptance signature invalid",
      },
      first_source: o.first_source ?? o.source,
      listed_facts: o.reported_facts ?? null,
      note: "listed_facts are what the offer listing asserts about the miner; this explorer does not verify them. The nonce is single-use: a consumed offer opened the channel listed in uses.",
    };
  });

  function channelFilter(params: Record<string, string | undefined>) {
    const f = filters();
    const add = f.add;
    if (params.status) add("status = ?", params.status);
    if (params.provider) {
      if (!SS58.test(params.provider)) throw new Error("provider must be an SS58 address");
      add("provider = ?", params.provider);
    }
    if (params.payer) {
      if (!SS58.test(params.payer)) throw new Error("payer must be an SS58 address");
      add("payer = ?", params.payer);
    }
    if (params.model) {
      if (!HASH.test(params.model)) throw new Error("model must be a 0x hash");
      add("model_hash = ?", params.model.toLowerCase());
    }
    if (params.open_method) add("open_method = ?", params.open_method);
    return { where: f.where(), values: f.values() };
  }

  app.get("/api/v1/channels", async (req, reply) => {
    const params = query(req);
    let filter;
    try {
      filter = channelFilter(params);
    } catch (e) {
      return bad(reply, (e as Error).message);
    }
    const limit = limitOf(params, 25);
    // Keyset cursor "opened_height:channel_id" (newest opened first).
    const m = (params.before ?? "").match(/^(\d+):(0x[0-9a-f]{64})$/);
    const cursorSql = m ? `(opened_height, channel_id) < ($${filter.values.length + 1}, $${filter.values.length + 2})` : null;
    const values = [...filter.values];
    if (cursorSql) values.push(Number(m![1]), m![2]);
    values.push(limit);
    const { rows } = await q(
      `select ${CHANNEL_COLS} from compute_channels where ${filter.where} ${cursorSql ? `and ${cursorSql}` : ""}
       order by opened_height desc nulls last, channel_id desc limit $${values.length}`,
      values,
    );
    const r = await heightRange(pool, 24);
    const counts = r
      ? (await q(
          `select status, count(*)::int as n from compute_channels where ${filter.where} and opened_height > $${filter.values.length + 1} group by 1`,
          [...filter.values, r.lo],
        )).rows
      : [];
    return {
      channels: rows.map(channelJson),
      counts_24h: Object.fromEntries(counts.map((c: Row) => [c.status, Number(c.n)])),
      note: "Escrow is locked value, not spend; payments appear under settlements. A channel covers one or more inference turns.",
    };
  });

  app.get("/api/v1/channels/:id", async (req, reply) => {
    const id = String((req.params as any).id).toLowerCase();
    if (!HASH.test(id)) return bad(reply, "channel id must be a 0x hash");
    const { rows } = await q(`select ${CHANNEL_COLS}, kind, measured_root, agent_key, enclave_key, reattest_every, fee_profile, assurance_class, calibration, forward, ack_deadline_block,
      final_root, settlement_posted_height, challenge_end_block, cert_commitment, offer_nonce, status_height, status_event_index, opened_ext_index
      from compute_channels where channel_id = $1`, [id]);
    if (!rows[0]) return missing(reply, "this channel");
    const c = rows[0];
    const [timeline, settlements, offer, disputes, opening, model] = await Promise.all([
      q(`select height, event_index, time, section, method, ext_index, ext_signer, data from compute_events where channel_id = $1 order by height, event_index limit 2000`, [id]),
      q(`select kind, field, amount_planck, counterparty, height, event_index, time, method from settlements where channel_id = $1 order by height, event_index`, [id]),
      c.offer_key ? q(`select ${OFFER_COLS} from compute_offers o left join models m on m.model_hash = o.model_hash where o.offer_key = $1`, [c.offer_key]) : { rows: [] as Row[] },
      q(`select opened_height, challenger, contested_turn, bisections, status, resolved_height from disputes where channel_id = $1 order by opened_height`, [id]),
      c.opened_height !== null && c.opened_ext_index !== null
        ? q(`select height, ext_index, section, method, signer, args, nested, success, error from extrinsics where height = $1 and ext_index = $2`, [c.opened_height, c.opened_ext_index])
        : { rows: [] as Row[] },
      q(`select model_hash, registry_name, gateway_id, measured_roots, supported_precisions from models where model_hash = $1`, [c.model_hash]),
    ]);
    const sums = Object.fromEntries(SETTLEMENT_KEYS.map((k) => [k, "0"]));
    for (const s of settlements.rows) sums[s.kind] = (BigInt(sums[s.kind] ?? "0") + BigInt(s.amount_planck)).toString();
    return {
      channel: channelJson(c),
      timeline: timeline.rows.map((e: Row) => ({ ...e, height: Number(e.height), ext_index: num(e.ext_index), evidence: `block:${e.height}:event:${e.event_index}` })),
      settlements: settlements.rows.map((s: Row) => ({ ...s, height: Number(s.height), amount_planck: amount(s.amount_planck) })),
      settlement_sums_planck: sums,
      offer: offer.rows[0] ? offerJson(offer.rows[0]) : null,
      disputes: disputes.rows.map((d: Row) => ({ ...d, opened_height: Number(d.opened_height), resolved_height: num(d.resolved_height) })),
      opening_extrinsic: opening.rows[0] ?? null,
      model: model.rows[0] ?? null,
      evidence_note: "Each timeline entry is a decoded chain event: block height and event index locate it on chain. Inference turns execute off-chain; commitments and settlement records are the public evidence.",
      note: "The on-chain record shows the economic lifecycle (opening, escrow, commitments, settlement, refunds); prompts, responses and execution traces are not public and are not shown.",
    };
  });

  app.get("/api/v1/settlements", async (req, reply) => {
    const { kind, before, limit, hours } = query(req);
    if (kind && !(kind in SETTLEMENT_KINDS)) return bad(reply, `kind must be one of ${Object.keys(SETTLEMENT_KINDS).join(", ")}`);
    const m = (before ?? "").match(/^(\d+):(\d+)$/);
    const values: unknown[] = [];
    const conds: string[] = [];
    // Qualified: compute_channels (joined for the parties) also has a `kind` column.
    if (kind) { values.push(kind); conds.push(`s.kind = $${values.length}`); }
    let cursorSql = "";
    if (m) {
      values.push(Number(m[1]), Number(m[2]));
      cursorSql = `and (height, event_index) < ($${values.length - 1}, $${values.length})`;
    }
    values.push(limitOf({ limit }, 25));
    const { rows } = await q(
      `select s.id, s.channel_id, c.provider, c.payer, c.model_hash, s.kind, s.field, s.amount_planck, s.counterparty, s.height, s.event_index, s.time, s.method
       from settlements s left join compute_channels c on c.channel_id = s.channel_id
       where ${conds.join(" and ") || "true"} ${cursorSql} order by height desc, event_index desc limit $${values.length}`,
      values,
    );
    const h = hoursOf({ hours }, 24, 720);
    const sums = (await q(
      `select kind, sum(amount_planck)::numeric as planck, count(*)::int as n from settlements
       where height > (select min(height) - 1 from blocks where time >= now() - make_interval(hours => $1)) group by 1`,
      [h],
    )).rows;
    return {
      settlements: rows.map((s: Row) => ({ ...s, height: Number(s.height), amount_planck: amount(s.amount_planck) })),
      sums: Object.fromEntries(sums.map((s: Row) => [s.kind, { planck: amount(s.planck), records: Number(s.n), label: SETTLEMENT_KINDS[s.kind as keyof typeof SETTLEMENT_KINDS].label, revenue: SETTLEMENT_KINDS[s.kind as keyof typeof SETTLEMENT_KINDS].revenue }])),
      sums_window_hours: h,
      definitions: { compute_revenue: metricRef("compute_revenue"), refunded: metricRef("refunded"), burned: metricRef("burned"), slashed: metricRef("slashed") },
      kinds: SETTLEMENT_KINDS,
    };
  });

  app.get("/api/v1/compute/providers", async (req) => {
    const params = query(req);
    const h = hoursOf(params, 24, 720);
    const limit = limitOf(params, 25);
    const offset = Math.min(100_000, Math.max(0, Number(params.offset) || 0));
    const sort: Record<string, string> = {
      paid: "payment_planck desc", settlements: "channels_settled desc", opened: "channels_opened desc", work: "work_gn desc", registered: "registered_height asc",
    };
    const conds: string[] = ["h.hour >= date_trunc('hour', now()) - make_interval(hours => $1)"];
    const values: unknown[] = [h];
    if (params.registered === "true") conds.push("p.registered_height is not null");
    if (params.registered === "false") conds.push("p.registered_height is null");
    if (params.calibrated === "true") conds.push("p.benchmark_cap is not null");
    if (params.q) {
      values.push(`%${params.q.replace(/[%_\\]/g, "\\$&")}%`);
      conds.push(`(p.address like $${values.length} or exists (select 1 from provider_models pm where pm.provider = p.address and pm.gpu_model ilike $${values.length}))`);
    }
    const { rows } = await q(
      `select p.address, p.registered_height, p.is_active, p.self_stake_planck, p.delegated_stake_planck, p.commission_rate_ppb, p.assurance_tier, p.calibration_version,
              p.cap_gflops_per_sec, p.blacklisted,
              sum(h.channels_opened)::int as channels_opened, sum(h.channels_settled)::int as channels_settled, sum(h.channels_refunded)::int as channels_refunded,
              sum(h.payment_planck)::numeric as payment_planck, sum(h.refund_planck)::numeric as refund_planck, sum(h.slash_planck)::numeric as slash_planck,
              sum(h.work_gn)::numeric as work_gn, sum(h.disputes_opened)::int as disputes_opened, sum(h.fraud_upheld)::int as fraud_upheld,
              sum(h.failed_acks)::int as failed_acks, sum(h.ghost_completed)::int as ghost_completed, sum(h.ghost_expired)::int as ghost_expired,
              sum(h.offers_accepted)::int as offers_accepted,
              exists (select 1 from compute_offers o where o.provider = p.address and o.state = 'live' and o.signature_valid) as advertising,
              (select distinct venue #>> '{}' from compute_offers o where o.provider = p.address and jsonb_typeof(o.venue) = 'string' and venue #>> '{}' ~ '^https://') is not null as listed_endpoint
       from provider_hourly h join providers p on p.address = h.provider
       where ${conds.join(" and ")} group by p.address order by ${sort[params.sort ?? "paid"] ?? sort.paid!} limit $${values.length + 1} offset $${values.length + 2}`,
      [...values, limit, offset],
    );
    const total = (await q(`select count(distinct provider)::int as n from provider_hourly where hour >= date_trunc('hour', now()) - make_interval(hours => $1)`, [h])).rows[0];
    const coverage = await registrationCoverage();
    return {
      providers: rows.map((r: Row) => ({
        address: r.address, registered_height: num(r.registered_height), is_active: flag(r.is_active), self_stake_planck: amount(r.self_stake_planck),
        delegated_stake_planck: amount(r.delegated_stake_planck), commission_rate_ppm: r.commission_rate_ppb === null ? null : r.commission_rate_ppb / 1000,
        assurance_tier: r.assurance_tier, calibration_version: r.calibration_version, cap_gflops_per_sec: amount(r.cap_gflops_per_sec), blacklisted: r.blacklisted,
        // The offer listing attaches an endpoint URL to this miner's offers: reported, not verified.
        listed_endpoint: r.listed_endpoint === true,
        channels_opened: Number(r.channels_opened), channels_settled: Number(r.channels_settled), channels_refunded: Number(r.channels_refunded),
        payment_planck: amount(r.payment_planck), refund_planck: amount(r.refund_planck), slash_planck: amount(r.slash_planck), work_gn: amount(r.work_gn),
        disputes_opened: Number(r.disputes_opened), fraud_upheld: Number(r.fraud_upheld), failed_acks: Number(r.failed_acks),
        ghost: { completed: Number(r.ghost_completed), expired: Number(r.ghost_expired) }, offers_accepted: Number(r.offers_accepted),
        populations: {
          registered: registeredFlag(r, coverage), calibrated: r.cap_gflops_per_sec !== null,
          advertising: r.advertising === true, settling: Number(r.channels_settled) > 0,
        },
      })),
      total_active_in_window: Number(total?.n ?? 0),
      registration_snapshot: coverage,
      window_hours: h,
      definitions: { compute_revenue: metricRef("compute_revenue"), work_gn: metricRef("work_gn") },
      note: "Activity is what this explorer indexed in the window. Populations (registered, calibrated, advertising, settling) describe different groups and are not ranks; a benchmark cap is a calibrated ceiling, not live utilization.",
    };
  });

  app.get("/api/v1/compute/providers/:address", async (req, reply) => {
    const address = String((req.params as any).address);
    if (!SS58.test(address)) return bad(reply, "address must be an SS58 address");
    const h = hoursOf(query(req), 24, 720);
    const { rows } = await q(
      `select address, first_seen_height, registered_height, self_stake_planck, delegated_stake_planck, commission_rate_ppb, is_active, total_rewards_earned_planck,
              retired_height, attested_inventory, attested_gpu_count, benchmark_cap, calibration_version, cap_gflops_per_sec, assurance_tier, hardware_fingerprint,
              blacklisted, endpoint, endpoint_verified_at, snapshot_at
       from providers where address = $1`,
      [address],
    );
    if (!rows[0]) return missing(reply, "this provider");
    const p = rows[0];
    const sums = await q(
      `select ${hourlySums("provider_hourly")} from provider_hourly where provider = $2 and hour >= date_trunc('hour', now()) - make_interval(hours => $1)`,
      [h, address],
    );
    const lifetime = (await q(
      `select sum(channels_opened)::int as channels_opened, sum(channels_settled)::int as channels_settled, sum(channels_refunded)::int as channels_refunded,
              sum(payment_planck)::numeric as payment_planck, sum(refund_planck)::numeric as refund_planck, sum(slash_planck)::numeric as slash_planck,
              sum(work_gn)::numeric as work_gn, sum(disputes_opened)::int as disputes_opened, sum(fraud_upheld)::int as fraud_upheld, sum(failed_acks)::int as failed_acks,
              sum(ghost_completed)::int as ghost_completed, sum(ghost_expired)::int as ghost_expired, sum(ghost_incorrect)::int as ghost_incorrect,
              sum(rewards_planck)::numeric as rewards_planck, sum(slashed_planck)::numeric as slashed_planck, sum(offers_accepted)::int as offers_accepted
       from provider_hourly where provider = $1`,
      [address],
    )).rows[0];
    const [modelsRows, offers, recent, slashing, listed, endpoints] = await Promise.all([
      q(`select pm.model_hash, m.registry_name, m.gateway_id, pm.gpu_model, pm.vram_gb, pm.tee_type, pm.status, pm.registered_height, pm.updated_height
         from provider_models pm left join models m on m.model_hash = pm.model_hash where pm.provider = $1 order by pm.registered_height desc nulls last limit 100`, [address]),
      q(`select count(*)::int as live, min(min_escrow_planck)::numeric as min_escrow, max(max_turns)::int as max_turns from compute_offers where provider = $1 and state = 'live' and signature_valid`, [address]),
      q(`select ${CHANNEL_COLS} from compute_channels where provider = $1 order by opened_height desc limit 10`, [address]),
      q(`select scope, reason, amount_planck, height, method from slashing_records where subject = $1 order by height desc limit 20`, [address]),
      q(`select reported_facts from compute_offers where provider = $1 and reported_facts is not null order by last_seen_at desc limit 1`, [address]),
      q(`select distinct venue #>> '{}' as url from compute_offers where provider = $1 and jsonb_typeof(venue) = 'string' and venue #>> '{}' ~ '^https://' order by 1`, [address]),
    ]);
    const s = sums.rows[0] ?? {};
    const coverage = await registrationCoverage();
    return {
      registration_snapshot: coverage,
      provider: {
        address, first_seen_height: num(p.first_seen_height), registered_height: num(p.registered_height), self_stake_planck: amount(p.self_stake_planck),
        delegated_stake_planck: amount(p.delegated_stake_planck), commission_rate_ppm: p.commission_rate_ppb === null ? null : p.commission_rate_ppb / 1000,
        is_active: flag(p.is_active), total_rewards_earned_planck: amount(p.total_rewards_earned_planck), retired_height: num(p.retired_height), blacklisted: p.blacklisted,
        hardware: {
          attested_inventory: p.attested_inventory, attested_gpu_count: p.attested_gpu_count, benchmark_cap: p.benchmark_cap, calibration_version: p.calibration_version,
          cap_gflops_per_sec: amount(p.cap_gflops_per_sec), assurance_tier: p.assurance_tier, hardware_fingerprint: p.hardware_fingerprint,
          note: "Declared and attested hardware and benchmark caps are records and calibrated ceilings — not live GPU utilization and not independent hardware verification.",
        },
        endpoint: p.endpoint
          ? { url: p.endpoint, verified_at: p.endpoint_verified_at, note: "Recorded from a signed endpoint ad verified against the miner account." }
          : null,
        snapshot_at: p.snapshot_at,
      },
      window: { hours: h, ...shaped(s) },
      indexed_total: shaped(lifetime ?? {}),
      populations: {
        registered: registeredFlag(p, coverage), calibrated: p.cap_gflops_per_sec !== null, advertising: Number(offers.rows[0]?.live ?? 0) > 0,
        settling: Number(lifetime?.channels_settled ?? 0) > 0 || Number(s.channels_settled ?? 0) > 0, blacklisted: p.blacklisted,
        note: "registered is null until the staking-registry snapshot pass has completed (see registration_snapshot).",
      },
      models: modelsRows.rows.map((m: Row) => ({ ...m, registered_height: num(m.registered_height), updated_height: num(m.updated_height) })),
      live_offers: offers.rows[0] ? { count: Number(offers.rows[0].live), min_escrow_planck: amount(offers.rows[0].min_escrow), max_turns: offers.rows[0].max_turns } : { count: 0 },
      recent_channels: recent.rows.map(channelJson),
      slashing: slashing.rows.map((r: Row) => ({ ...r, height: Number(r.height), amount_planck: amount(r.amount_planck) })),
      listed_facts: listed.rows[0]?.reported_facts ?? null,
      // URLs the offer listing attaches to this miner's offers. No observed source returns the
      // miner's signed endpoint ad, so these are shown as reported and are never probed.
      listed_endpoints: endpoints.rows.map((e: Row) => e.url),
      definitions: { compute_revenue: metricRef("compute_revenue"), work_gn: metricRef("work_gn") },
      notes: [
        "Activity counts are what this explorer indexed; `indexed_total` starts where its coverage starts.",
        "Reachability is not observed: no observed source provides the miner's signed endpoint ad, so no miner endpoint is probed. Any endpoint under listed_endpoints is the offer listing's own, unverified assertion.",
        "listed_facts are what the offer listing asserts about this miner (reported, not verified here).",
      ],
    };
  });

  app.get("/api/v1/compute/models", async (req) => {
    const h = hoursOf(query(req), 24, 720);
    const { rows } = await q(
      `select m.model_hash, m.registry_name, m.registry_version, m.publisher, m.registry_status, m.architecture, m.params_billion, m.supported_precisions,
              m.gflops_per_token, m.min_vram_gb, m.online_miner_count, m.avg_price_per_gflop_planck, m.avg_latency_ms, m.p99_latency_ms, m.task_success_rate_ppm,
              m.total_tasks_completed, m.total_gflops_consumed, m.gateway_listed, m.gateway_id, m.measured_roots, m.registered_height, m.verified_height,
              coalesce(sum(x.channels_opened), 0)::int as channels_opened, coalesce(sum(x.channels_settled), 0)::int as channels_settled,
              coalesce(sum(x.channels_refunded), 0)::int as channels_refunded, coalesce(sum(x.payment_planck), 0)::numeric as payment_planck,
              coalesce(sum(x.refund_planck), 0)::numeric as refund_planck, coalesce(sum(x.escrow_locked_planck), 0)::numeric as escrow_locked_planck,
              coalesce(sum(x.work_gn), 0)::numeric as work_gn, coalesce(sum(x.payers), 0)::int as payers, coalesce(sum(x.miners), 0)::int as miners
       from models m left join model_hourly x on x.model_hash = m.model_hash and x.hour >= date_trunc('hour', now()) - make_interval(hours => $1)
       group by m.model_hash order by channels_opened desc, m.registry_name nulls last`,
      [h],
    );
    const live = (await q(
      `select model_hash, count(*)::int as offers, count(distinct provider)::int as providers, min(min_escrow_planck)::numeric as min_escrow,
              percentile_cont(0.5) within group (order by min_escrow_planck)::numeric as median_escrow
       from compute_offers where state = 'live' and signature_valid and model_hash is not null group by 1`,
    )).rows;
    const offersBy = new Map(live.map((o: Row) => [o.model_hash, o]));
    return {
      models: rows.map((m: Row) => ({
        model_hash: m.model_hash, name: m.registry_name ?? m.gateway_id ?? m.model_hash, registry_name: m.registry_name, registry_version: m.registry_version,
        publisher: m.publisher, registry_status: m.registry_status, architecture: m.architecture, params_billion: m.params_billion, supported_precisions: m.supported_precisions,
        measured_roots: m.measured_roots, gateway_listed: m.gateway_listed, gateway_id: m.gateway_id,
        registry_reported: {
          online_miner_count: m.online_miner_count, avg_price_per_gflop_planck: amount(m.avg_price_per_gflop_planck), avg_latency_ms: m.avg_latency_ms,
          p99_latency_ms: m.p99_latency_ms, task_success_rate_ppm: m.task_success_rate_ppm, total_tasks_completed: amount(m.total_tasks_completed), total_gflops_consumed: amount(m.total_gflops_consumed),
          note: "Recorded in the on-chain registry by its participants; not measured by this explorer.",
        },
        indexed: {
          window_hours: h, channels_opened: Number(m.channels_opened), channels_settled: Number(m.channels_settled), channels_refunded: Number(m.channels_refunded),
          payment_planck: amount(m.payment_planck), refund_planck: amount(m.refund_planck), escrow_locked_planck: amount(m.escrow_locked_planck), work_gn: amount(m.work_gn),
          payers: Number(m.payers), miners: Number(m.miners),
        },
        live_offers: offersBy.has(m.model_hash)
          ? { offers: Number(offersBy.get(m.model_hash)!.offers), providers: Number(offersBy.get(m.model_hash)!.providers), median_escrow_planck: amount(offersBy.get(m.model_hash)!.median_escrow) }
          : { offers: 0, providers: 0, median_escrow_planck: null },
      })),
      window_hours: h,
      note: "Not every registered model is served, and the gateway catalog is not the whole network. `payers` and `miners` are sums of hourly distinct counts (an upper bound).",
    };
  });

  app.get("/api/v1/compute/models/:hash", async (req, reply) => {
    const hash = String((req.params as any).hash).toLowerCase();
    if (!HASH.test(hash)) return bad(reply, "model hash must be a 0x hash");
    const h = hoursOf(query(req), 24, 720);
    const { rows } = await q(`select * from models where model_hash = $1`, [hash]);
    if (!rows[0]) return missing(reply, "this model");
    const m = rows[0];
    const [sums, offers, miners, hourly] = await Promise.all([
      q(`select ${hourlySums("model_hourly")} from model_hourly where model_hash = $2 and hour >= date_trunc('hour', now()) - make_interval(hours => $1)`, [h, hash]),
      q(`select ${OFFER_COLS} from compute_offers o left join models m on m.model_hash = o.model_hash where o.model_hash = $1 and o.state = 'live' and o.signature_valid order by o.min_escrow_planck limit 50`, [hash]),
      q(`select c.provider, count(*)::int as channels, count(*) filter (where ${SETTLED})::int as settled, coalesce(sum(c.escrow_planck), 0)::numeric as escrow
         from compute_channels c where c.model_hash = $1 and c.opened_height > (select min(height) - 1 from blocks where time >= now() - make_interval(hours => $2))
         group by 1 order by channels desc limit 25`, [hash, h]),
      q(`select hour, channels_opened, channels_settled, channels_refunded, payment_planck, refund_planck, escrow_locked_planck, work_gn, payers, miners
         from model_hourly where model_hash = $1 and hour >= date_trunc('hour', now()) - make_interval(hours => $2) order by hour`, [hash, h]),
    ]);
    const s = sums.rows[0] ?? {};
    return {
      model: {
        model_hash: m.model_hash, registry_name: m.registry_name, registry_version: m.registry_version, publisher: m.publisher, registry_status: m.registry_status,
        architecture: m.architecture, params_billion: m.params_billion, supported_precisions: m.supported_precisions, measured_roots: m.measured_roots,
        registered_height: num(m.registered_height), verified_height: num(m.verified_height), deprecated_height: num(m.deprecated_height), revoked_height: num(m.revoked_height),
        registry: m.registry, market: m.market, stats: m.stats,
      },
      gateway: m.gateway_listed ? { id: m.gateway_id, first_seen_at: m.gateway_first_seen_at, last_seen_at: m.gateway_last_seen_at, entry: m.gateway } : null,
      indexed: { window_hours: h, ...shaped(s) },
      series: hourly.rows.map((x: Row) => ({ ...x, payment_planck: amount(x.payment_planck), refund_planck: amount(x.refund_planck), escrow_locked_planck: amount(x.escrow_locked_planck), work_gn: amount(x.work_gn) })),
      live_offers: offers.rows.map(offerJson),
      miners: miners.rows.map((x: Row) => ({ provider: x.provider, channels: Number(x.channels), settled: Number(x.settled), escrow_planck: amount(x.escrow) })),
      definitions: { compute_revenue: metricRef("compute_revenue"), work_gn: metricRef("work_gn") },
      note: "Registry and gateway fields are reported by their sources. `indexed` is what this explorer observed: channels that name this model and their settlements.",
    };
  });
}

const SETTLEMENT_KEYS = Object.keys(SETTLEMENT_KINDS);
