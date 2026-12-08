/**
 * Compute-market routes: signed offers, providers (miners), models, channels
 * and settlements. All rows carry provenance — offers keep their raw payload
 * and signature-validation state, channels distinguish escrow from payment,
 * and nothing here claims live GPU utilization or unique-agent counts.
 */
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import type { JsonRpc } from "@sentinel-explorer/core";

export type Deps = { pool: pg.Pool; rpc: JsonRpc };

const PAGE_MAX = 100;
const PAGE_DEFAULT = 25;
const limitOf = (q: any): number => Math.min(PAGE_MAX, Math.max(1, Number(q?.limit) || PAGE_DEFAULT));

export function registerComputeRoutes(app: FastifyInstance, { pool }: Deps): void {
  const q = <T extends pg.QueryResultRow = any>(text: string, params: unknown[] = []) =>
    pool.query<T>(text, params);

  /**
   * Market overview: measured coverage only. Counts describe what this
   * explorer has observed (offers collected, providers seen advertising,
   * models advertised) — never the size of the whole network.
   */
  app.get("/api/v1/compute/market", async () => {
    const [tiles, offers] = await Promise.all([
      q(`select
           (select count(*)::int from compute_offers) as offers_seen,
           (select count(distinct provider)::int from compute_offers) as providers_advertising,
           (select count(distinct model_hash)::int from compute_offers where model_hash is not null) as models_advertised,
           (select count(*)::int from providers) as providers_seen,
           (select count(*)::int from providers where settlement_count > 0) as providers_settling,
           (select count(*)::int from compute_channels) as channels_opened,
           (select max(last_observed_at) from compute_offers) as last_offer_observed_at,
           (select count(*)::int from compute_offers where expires_at is not null and expires_at > now()) as offers_live`),
      q(
        `select id, provider, model_hash, terms, signature_valid, signature_type, expires_at,
                source, first_observed_at, last_observed_at
         from compute_offers order by last_observed_at desc limit 50`,
      ),
    ]);
    const t = tiles.rows[0];
    return {
      coverage: {
        offers_seen: t?.offers_seen ?? 0,
        providers_advertising: t?.providers_advertising ?? 0,
        models_advertised: t?.models_advertised ?? 0,
        providers_seen: t?.providers_seen ?? 0,
        providers_settling: t?.providers_settling ?? 0,
        channels_opened: t?.channels_opened ?? 0,
        offers_live: t?.offers_live ?? 0,
        last_offer_observed_at: t?.last_offer_observed_at ?? null,
      },
      offers: offers.rows,
      note: "Coverage counts describe observations collected by this explorer — a lower bound on the market, not the network's size. A signed offer proves its signer committed to those terms, nothing more.",
    };
  });

  /** Providers (miners): registered identity, declarations, observed activity. */
  app.get("/api/v1/compute/providers", async (req) => {
    const limit = limitOf(req.query as any);
    const { rows } = await q(
      `select p.address, p.first_seen_height, p.registered_height, p.declared_vram_gb, p.declared_gpus,
              p.calibration, p.calibration_height, p.status, p.last_offer_at, p.settlement_count,
              p.last_settlement_height, p.updated_at,
              (select count(*)::int from compute_offers o where o.provider = p.address
                 and (o.expires_at is null or o.expires_at > now())) as live_offers
       from providers p
       order by p.settlement_count desc, p.last_offer_at desc nulls last, p.first_seen_height asc
       limit $1`,
      [limit],
    );
    return {
      providers: rows.map((r) => ({
        ...r,
        first_seen_height: r.first_seen_height == null ? null : Number(r.first_seen_height),
        registered_height: r.registered_height == null ? null : Number(r.registered_height),
        calibration_height: r.calibration_height == null ? null : Number(r.calibration_height),
        settlement_count: Number(r.settlement_count),
        last_settlement_height: r.last_settlement_height == null ? null : Number(r.last_settlement_height),
      })),
      note: "Statuses distinguish populations (seen / advertising / settling) — they are not ranks. Declared hardware and benchmarks are claims, not verified utilization.",
    };
  });

  app.get("/api/v1/compute/providers/:address", async (req, reply) => {
    const address = String((req.params as any).address);
    const { rows } = await q(`select * from providers where address = $1`, [address]);
    if (!rows[0]) return reply.code(404).send({ error: "provider not observed" });
    const [offers, channels, settlements] = await Promise.all([
      q(
        `select id, model_hash, terms, signature_valid, expires_at, source, first_observed_at, last_observed_at
         from compute_offers where provider = $1 order by last_observed_at desc limit 50`,
        [address],
      ),
      q(
        `select channel_id, payer, opened_height, escrow_planck, status, closed_height
         from compute_channels where provider = $1 order by opened_height desc limit 25`,
        [address],
      ),
      q(
        `select s.id, s.channel_id, s.kind, s.amount_planck, s.height, s.time, s.section, s.method
         from settlements s join compute_channels c on c.channel_id = s.channel_id
         where c.provider = $1 order by s.height desc limit 25`,
        [address],
      ),
    ]);
    return {
      provider: {
        ...rows[0],
        first_seen_height: rows[0].first_seen_height == null ? null : Number(rows[0].first_seen_height),
        registered_height: rows[0].registered_height == null ? null : Number(rows[0].registered_height),
        calibration_height: rows[0].calibration_height == null ? null : Number(rows[0].calibration_height),
        settlement_count: Number(rows[0].settlement_count),
        last_settlement_height:
          rows[0].last_settlement_height == null ? null : Number(rows[0].last_settlement_height),
      },
      offers: offers.rows,
      channels: channels.rows.map((c) => ({
        ...c,
        opened_height: c.opened_height == null ? null : Number(c.opened_height),
        closed_height: c.closed_height == null ? null : Number(c.closed_height),
      })),
      settlements: settlements.rows.map((s) => ({ ...s, height: Number(s.height) })),
    };
  });

  /** Models: advertised identities reconciled from offers and the catalog. */
  app.get("/api/v1/compute/models", async (req) => {
    const limit = limitOf(req.query as any);
    const { rows } = await q(
      `select m.model_hash, m.name, m.repo, m.revision, m.precision, m.first_seen_at, m.last_seen_at,
              (select count(distinct provider)::int from compute_offers o where o.model_hash = m.model_hash) as providers_advertising,
              (select count(*)::int from compute_offers o where o.model_hash = m.model_hash
                 and (o.expires_at is null or o.expires_at > now())) as live_offers
       from model_versions m
       order by providers_advertising desc, m.last_seen_at desc limit $1`,
      [limit],
    );
    return {
      models: rows,
      note: "Advertised catalog coverage as observed — not every registered model is served, and the catalog is not the whole network.",
    };
  });

  app.get("/api/v1/compute/models/:hash", async (req, reply) => {
    const hash = String((req.params as any).hash).toLowerCase();
    const { rows } = await q(`select * from model_versions where model_hash = $1`, [hash]);
    if (!rows[0]) return reply.code(404).send({ error: "model not observed" });
    const offers = await q(
      `select id, provider, terms, signature_valid, expires_at, source, first_observed_at, last_observed_at
       from compute_offers where model_hash = $1 order by last_observed_at desc limit 50`,
      [hash],
    );
    return { model: rows[0], offers: offers.rows };
  });

  /**
   * Channels: the observable economic lifecycle (opening, escrow, closure),
   * never the AI execution trace. One channel may cover many turns.
   */
  app.get("/api/v1/channels", async (req) => {
    const query = req.query as any;
    const limit = limitOf(query);
    const status = query.status ? String(query.status) : null;
    const payer = query.payer ? String(query.payer) : null;
    const { rows } = await q(
      `select channel_id, payer, provider, model_hash, opened_height, opened_at, escrow_planck,
              max_turns, max_duration_secs, status, closed_height, closed_at
       from compute_channels
       ${status || payer ? "where" : ""}
       ${status ? `status = ${payer ? "$2" : "$1"}` : ""}
       ${status && payer ? "and" : ""}
       ${payer ? `payer = ${status ? "$3" : "$1"} or provider = ${status ? "$3" : "$1"}` : ""}
       order by opened_height desc nulls last limit $${status && payer ? 4 : payer || status ? 2 : 1}`,
      status && payer ? [limit, status, payer, payer] : payer ? [limit, payer, payer] : status ? [limit, status] : [limit],
    );
    return {
      channels: rows.map((r) => ({
        ...r,
        opened_height: r.opened_height == null ? null : Number(r.opened_height),
        closed_height: r.closed_height == null ? null : Number(r.closed_height),
      })),
      note: "Escrow is locked value, not spend; payments appear in settlements. A channel covers one or more inference turns.",
    };
  });

  app.get("/api/v1/channels/:id", async (req, reply) => {
    const id = String((req.params as any).id).toLowerCase();
    const { rows } = await q(`select * from compute_channels where channel_id = $1`, [id]);
    if (!rows[0]) return reply.code(404).send({ error: "channel not observed" });
    const settlements = await q(
      `select id, kind, amount_planck, height, time, section, method, ext_index
       from settlements where channel_id = $1 order by height asc, id asc limit 200`,
      [id],
    );
    return {
      channel: {
        ...rows[0],
        opened_height: rows[0].opened_height == null ? null : Number(rows[0].opened_height),
        closed_height: rows[0].closed_height == null ? null : Number(rows[0].closed_height),
      },
      settlements: settlements.rows.map((s) => ({ ...s, height: Number(s.height) })),
      note: "The on-chain record shows the economic lifecycle; inference turns themselves execute off-chain and are not exposed here.",
    };
  });

  app.get("/api/v1/settlements", async (req) => {
    const query = req.query as any;
    const limit = limitOf(query);
    const kind = query.kind ? String(query.kind) : null;
    const { rows } = await q(
      `select s.id, s.channel_id, s.kind, s.amount_planck, s.height, s.time, s.section, s.method
       from settlements s
       ${kind ? "where s.kind = $2" : ""}
       order by s.height desc, s.id desc limit $1`,
      kind ? [limit, kind] : [limit],
    );
    return {
      settlements: rows.map((s) => ({ ...s, height: Number(s.height) })),
      note: "Payments and refunds as recorded on chain; escrow locking is on the channel, not counted here.",
    };
  });
}