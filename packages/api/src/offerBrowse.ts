import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { HASH, SS58, amount, bad, filters, flag, limitOf, num, query } from "./common";

type Row = Record<string, any>;

export const OFFER_COLS = `o.offer_key, o.kind, o.provider, o.model_hash, o.precision, o.enclave_key, o.min_escrow_planck, o.max_turns,
  o.max_duration_blocks, o.reattest_every, o.capacity_hint, o.expiry_block, o.nonce, o.fee_profile, o.forward, o.signature_valid,
  o.signature_method, o.acceptance_valid, o.source, o.first_seen_height, o.first_seen_at, o.last_seen_at, o.published_at, o.state,
  o.uses_accepted, o.uses_failed, m.registry_name, m.gateway_id`;
export const offerJson = (r: Row) => ({
  ...r, expiry_block: num(r.expiry_block), first_seen_height: num(r.first_seen_height), signature_valid: flag(r.signature_valid), acceptance_valid: flag(r.acceptance_valid),
  terms: {
    min_escrow_planck: amount(r.min_escrow_planck), max_turns: r.max_turns, max_duration_blocks: num(r.max_duration_blocks),
    reattest_every: r.reattest_every, capacity_hint: r.capacity_hint, precision: r.precision,
  },
});

/** Shared predicates for verified offers and their signed terms. */
export function offerFilter(params: Record<string, string | undefined>) {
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
  if (params.source === "on-chain") f.add("o.source in ('chain','both')");
  else if (params.source === "off-chain") f.add("o.source in ('mailbox','both')");
  else if (params.source) f.add("o.source = ?", params.source);
  // Only offers whose miner signature this explorer verified, unless explicitly asked otherwise.
  if (params.signature !== "any") f.add("o.signature_valid = true");
  return { where: f.where(), values: f.values() };
}

const sorts = {
  newest: { column: "o.last_seen_at", dir: "desc" },
  min_escrow: { column: "o.min_escrow_planck", dir: "asc" },
  max_turns: { column: "o.max_turns", dir: "desc" },
  duration: { column: "o.max_duration_blocks", dir: "desc" },
  expiry: { column: "o.expiry_block", dir: "desc" },
  key: { column: "o.offer_key", dir: "asc" },
  miner: { column: "o.provider", dir: "asc" },
  model: { column: "coalesce(m.registry_name,m.gateway_id,o.model_hash)", dir: "asc" },
} as const;

function marketFilter(params: Record<string, string | undefined>) {
  if (Object.values(params).some(v => typeof v !== "string")) throw new Error("Supply each filter once.");
  const state = params.state ?? "all";
  if (!["all","live","expired","consumed"].includes(state)) throw new Error("Unknown offer state.");
  if (params.source && !["on-chain","off-chain","chain","mailbox","both"].includes(params.source)) throw new Error("Unknown source.");
  const at = params.anchor === undefined ? Math.floor(Date.now() / 15_000) * 15_000 : Number(params.anchor);
  if (params.anchor !== undefined && (!/^\d{1,13}$/.test(params.anchor) || at > Date.now())) throw new Error("Invalid page timestamp.");
  const filter = offerFilter({ provider: params.provider, model: params.model, source: params.source, state });
  filter.values.push(new Date(at));
  return { at, values: filter.values, where: filter.where + " and o.first_seen_at <= $" + filter.values.length };
}

export function registerOfferBrowse(app: FastifyInstance, pool: pg.Pool) {
  app.get("/api/v1/offers/summary", async (req,reply) => {
    let filter;
    try { filter = marketFilter(query(req)); } catch (e) { return bad(reply,(e as Error).message); }
    // Compute the whole view and its two-hour cohorts in the same snapshot. The
    // sum of the two middle escrow values preserves even a half-planck median.
    const { rows } = await pool.query(`
      select grouping(bin) as overall, bin, count(*)::int as offers, count(distinct provider collate "C")::int as miners,
        count(*) filter(where state='live')::int as live,
        min(min_escrow_planck) filter(where state='live')::text as lowest_live_escrow_planck,
        min(min_escrow_planck)::text as min_escrow_planck, max(min_escrow_planck)::text as max_escrow_planck,
        (percentile_disc(0.5) within group (order by min_escrow_planck) +
         percentile_disc(0.5) within group (order by min_escrow_planck desc))::text as median_twice_planck,
        min(max_turns) as min_turns, max(max_turns) as max_turns,
        min(max_duration_blocks)::float8 as min_duration, max(max_duration_blocks)::float8 as max_duration
      from (select greatest(-1,11-floor(extract(epoch from ($${filter.values.length}::timestamptz - o.first_seen_at)) / 7200)::int) as bin,
        o.provider,o.state,o.min_escrow_planck,o.max_turns,o.max_duration_blocks from compute_offers o where ${filter.where}) f
      group by grouping sets((),(bin))`, filter.values);
    const { overall, bin, ...summary } = rows.find(row => row.overall === 1)!;
    const series = Array.from({ length: 12 }, () => ({ offers: 0, median_twice_planck: null, turns: null, duration: null }));
    for (const row of rows) if (!row.overall && row.bin >= 0)
      series[row.bin] = { offers: row.offers, median_twice_planck: row.median_twice_planck, turns: row.max_turns, duration: row.max_duration };
    return { ...summary, at: filter.at, series };
  });

  app.get("/api/v1/offers/browse", async (req,reply) => {
    const params = query(req);
    let filter;
    try { filter = marketFilter(params); } catch (e) { return bad(reply,(e as Error).message); }
    const { sort = "newest", page = "1" } = params;
    if (!Object.hasOwn(sorts,sort) || !/^[1-9]\d{0,8}$/.test(page)) return bad(reply,"Invalid sort or page.");
    const { column, dir } = sorts[sort as keyof typeof sorts];
    const direction = params.dir ?? dir;
    if (direction !== "asc" && direction !== "desc") return bad(reply,"Use ascending or descending order.");
    const size = limitOf(params, 12);
    const client = await pool.connect();
    try {
      await client.query("begin isolation level repeatable read read only");
      const { rows: [count] } = await client.query(`select count(*)::int as n from compute_offers o where ${filter.where}`, filter.values);
      const total = Number(count!.n), current = Math.min(Number(page), Math.max(1,Math.ceil(total / size)));
      const offset = (current - 1) * size, take = Math.min(size,total - offset), tail = total - offset - take;
      const reverse = tail < offset;
      const primary = reverse ? direction === "asc" ? "desc" : "asc" : direction;
      const order = column + " " + primary + (sort === "key" ? "" : ", o.offer_key " + (reverse ? "desc" : "asc"));
      const modelJoin = "left join models m on m.model_hash = o.model_hash";
      // Sort and page narrow keys first. The signed payloads and full offer rows
      // need only be read for the selected page, including at the far end.
      const { rows } = take ? await client.query(`
        with keys as materialized (select o.offer_key from compute_offers o ${sort === "model" ? modelJoin : ""}
          where ${filter.where} order by ${order} limit $${filter.values.length + 1} offset $${filter.values.length + 2})
        select ${OFFER_COLS} from keys join compute_offers o using(offer_key) ${modelJoin} order by ${order}`,
        [...filter.values,take,Math.min(offset,tail)]) : { rows: [] };
      await client.query("commit");
      return { total, page: current, anchor: filter.at, offers: (reverse ? rows.reverse() : rows).map(offerJson) };
    } catch (e) {
      await client.query("rollback");
      throw e;
    } finally { client.release(); }
  });
}
