/**
 * Observatory and intelligence routes.
 *
 *  - health: timestamped probes from this deployment's own vantage point. An
 *    endpoint is "up" only if its measured method answered as expected; that
 *    never establishes that a service works end to end.
 *  - sources: what each off-chain source said, when, and a hash of it.
 *  - reports: deterministic signals and analyses, each resting on evidence
 *    rows that point back to a chain record or a captured source.
 */
import type { FastifyInstance, FastifyReply } from "fastify";
import type pg from "pg";
import { hoursOf, limitOf, missing, num, query } from "./common";

type Row = Record<string, any>;

export function registerObservatoryRoutes(app: FastifyInstance, deps: { pool: pg.Pool }): void {
  const { pool } = deps;
  const q = <T extends pg.QueryResultRow = Row>(text: string, params: unknown[] = []) => pool.query<T>(text, params);

  const KIND_LABELS: Record<string, string> = { rpc: "Chain RPC", gateway: "Inference gateway", faucet: "Faucet", mailbox: "Offer mailbox", docs: "Status documentation" };

  app.get("/api/v1/observatory/overview", async (req) => {
    const h = hoursOf(query(req), 24, 168);
    const [endpoints, incidents, indexer, collectors, sources, gaps] = await Promise.all([
      q(
        `select e.id, e.key, e.label, e.kind, e.url, e.method, e.interval_seconds, e.enabled,
                count(h.id) filter (where h.observed_at > now() - make_interval(hours => $1))::int as probes,
                count(h.id) filter (where h.observed_at > now() - make_interval(hours => $1) and h.ok)::int as ok,
                count(h.id) filter (where h.observed_at > now() - make_interval(hours => $1) and not h.ok)::int as failed,
                round(avg(h.latency_ms) filter (where h.observed_at > now() - make_interval(hours => $1) and h.ok))::int as avg_latency,
                max(h.latency_ms) filter (where h.observed_at > now() - make_interval(hours => $1) and h.ok) as max_latency,
                percentile_cont(0.95) within group (order by h.latency_ms) filter (where h.observed_at > now() - make_interval(hours => $1) and h.ok) as p95_latency,
                max(h.observed_at) as last_probe,
                (select h.ok from health_observations h where h.endpoint_id = e.id order by h.observed_at desc limit 1) as last_ok,
                (select h.detail from health_observations h where h.endpoint_id = e.id order by h.observed_at desc limit 1) as last_detail
         from service_endpoints e left join health_observations h on h.endpoint_id = e.id
         group by e.id order by e.kind, e.label`,
        [h],
      ),
      q(`select i.id, e.label, e.key, i.title, i.severity, i.started_at, i.ended_at, i.failed_probes from incidents i left join service_endpoints e on e.id = i.endpoint_id
         where i.ended_at is null order by i.started_at desc limit 20`),
      q(`select head_height, chain_finalized, updated_at, backfill_target from sync_state where id = 1`),
      q(`select name, updated_at, last_value, meta from collector_checkpoints order by name`),
      q(`select distinct on (source) source, observed_at, ok, http_status, sha256, summary from source_observations order by source, observed_at desc`),
      q(`select count(*)::int as n, min(from_height) as first, max(to_height) as last from ingestion_gaps where resolved_at is null`),
    ]);
    const s = indexer.rows[0];
    return {
      window_hours: h,
      endpoints: endpoints.rows.map((e: Row) => ({
        id: Number(e.id), key: e.key, label: e.label, kind: e.kind, kind_label: KIND_LABELS[e.kind] ?? e.kind, url: e.url, method: e.method,
        interval_seconds: e.interval_seconds, enabled: e.enabled,
        probes: Number(e.probes), ok: Number(e.ok), failed: Number(e.failed),
        uptime_pct: Number(e.probes) > 0 ? Math.round((Number(e.ok) / Number(e.probes)) * 1000) / 10 : null,
        avg_latency_ms: num(e.avg_latency), p95_latency_ms: e.p95_latency === null ? null : Math.round(Number(e.p95_latency)), max_latency_ms: num(e.max_latency),
        last_probe: e.last_probe, last_ok: e.last_ok, last_detail: e.last_detail,
        status: Number(e.probes) === 0 ? "unobserved" : e.last_ok === true ? "up" : "down",
      })),
      open_incidents: incidents.rows,
      indexer: {
        head: num(s?.head_height), chain_finalized: num(s?.chain_finalized),
        lag: s?.head_height !== null && s?.chain_finalized !== null ? Number(s.chain_finalized) - Number(s.head_height) : null,
        updated_at: s?.updated_at ?? null, backfill_target: num(s?.backfill_target),
        unindexed_gaps: Number(gaps.rows[0]?.n ?? 0),
      },
      collectors: collectors.rows.map((c: Row) => {
        const meta = (c.meta ?? {}) as Record<string, unknown>;
        const ageMs = typeof meta.lastRun === "number" ? Date.now() - meta.lastRun : null;
        return {
          name: c.name, last_run_at: typeof meta.lastRun === "number" ? new Date(meta.lastRun).toISOString() : null,
          last_run_seconds_ago: ageMs === null ? null : Math.round(ageMs / 1000), error: meta.error ?? null, meta,
        };
      }),
      sources: sources.rows.map((o: Row) => ({ source: o.source, observed_at: o.observed_at, ok: o.ok, http_status: o.http_status, sha256: o.sha256, summary: o.summary })),
      vantage: "All probes are made by this explorer's own indexer, from its own host. Latency is measured to this host.",
      note: "An endpoint is up when its measured method answered as expected. That does not establish end-to-end inference availability, and an endpoint with no probes in the window is unobserved — not healthy.",
    };
  });

  app.get("/api/v1/observatory/history", async (req, reply) => {
    const params = query(req);
    const endpoint = Number(params.endpoint);
    if (!Number.isInteger(endpoint)) return badRequest(reply, "endpoint must be an endpoint id");
    const h = hoursOf(params, 24, 168);
    const { rows } = await q(
      `select h.observed_at, h.ok, h.latency_ms, h.method, h.detail, e.label, e.kind
       from health_observations h join service_endpoints e on e.id = h.endpoint_id
       where h.endpoint_id = $1 and h.observed_at > now() - make_interval(hours => $2) order by h.observed_at desc limit $3`,
      [endpoint, h, limitOf(params, 100)],
    );
    if (!rows.length) {
      const known = await q(`select 1 from service_endpoints where id = $1`, [endpoint]);
      if (!known.rowCount) return missing(reply, "this endpoint");
    }
    // Buckets of ten minutes, so a day of probes fits on one chart.
    const buckets = (await q(
      `select to_timestamp(floor(extract(epoch from observed_at) / 600) * 600) as t, count(*)::int as probes, count(*) filter (where ok)::int as ok,
              round(avg(latency_ms) filter (where ok))::int as avg_latency
       from health_observations where endpoint_id = $1 and observed_at > now() - make_interval(hours => $2) group by 1 order by 1`,
      [endpoint, h],
    )).rows;
    return { window_hours: h, observations: rows, buckets };
  });

  app.get("/api/v1/observatory/sources", async (req) => {
    const params = query(req);
    const values: unknown[] = [];
    if (params.source) values.push(params.source);
    const { rows } = await q(
      `select id, source, url, observed_at, ok, http_status, sha256, summary from source_observations ${params.source ? "where source = $1" : ""}
       order by observed_at desc limit $${values.length + 1}`,
      [...values, limitOf(params, 50)],
    );
    return {
      observations: rows,
      note: "Captures of third-party sources, hashed and timestamped. Their content is data the source stated, not a finding of this explorer.",
    };
  });

  app.get("/api/v1/observatory/sources/:id", async (req, reply) => {
    const id = Number((req.params as any).id);
    if (!Number.isInteger(id)) return badRequest(reply, "invalid id");
    const { rows } = await q(`select * from source_observations where id = $1`, [id]);
    if (!rows[0]) return missing(reply, "this source observation");
    return { observation: rows[0] };
  });

  /** Protocol totals over time, as the runtime reports them. */
  app.get("/api/v1/observatory/protocol-totals", async (req) => {
    const { rows } = await q(
      `select observed_at, height, data->'totals' as totals, data->'campaign'->>'state' as campaign_state
       from chain_snapshots where data ? 'totals' order by id desc limit $1`,
      [limitOf(query(req), 200)],
    );
    const integer = (v: unknown) => (typeof v === "string" && /^0x[0-9a-fA-F]+$/.test(v) ? BigInt(v).toString() : typeof v === "number" || typeof v === "string" ? String(v) : null);
    return {
      snapshots: rows.map((r: Row) => ({
        observed_at: r.observed_at, height: Number(r.height), campaign_state: r.campaign_state,
        totals: Object.fromEntries(Object.entries(r.totals ?? {}).map(([k, v]) => [k, integer(v)])),
      })).reverse(),
      note: "Runtime-maintained totals read from chain storage since genesis. Protocol-reported; not computed by this explorer.",
    };
  });

  app.get("/api/v1/incidents", async (req) => {
    const openOnly = query(req).open !== "false";
    const { rows } = await q(
      `select i.id, e.label, e.key, i.title, i.body, i.severity, i.origin, i.started_at, i.ended_at, i.failed_probes
       from incidents i left join service_endpoints e on e.id = i.endpoint_id ${openOnly ? "where i.ended_at is null" : ""}
       order by i.started_at desc limit 100`,
    );
    return { incidents: rows, open_only: openOnly };
  });

  const evidenceOf = async (ids: number[]) =>
    ids.length ? (await q(`select * from public_evidence where id = any($1::int[]) order by id`, [ids])).rows : [];

  app.get("/api/v1/reports", async () => {
    const { rows } = await q(
      `select id, key, kind, severity, status, title, entities, evidence, confidence, first_observed_at, last_observed_at, published_at
       from intelligence_reports order by coalesce(last_observed_at, published_at) desc limit 100`,
    );
    return {
      reports: rows.map((r: Row) => ({ ...r, evidence_count: Array.isArray(r.evidence) ? r.evidence.length : 0 })),
      note: "deterministic reports are derived by this explorer from recorded observations; analysis reports are written by the Sentinel agent or a person. Every report lists the evidence it rests on.",
    };
  });

  app.get("/api/v1/reports/:id", async (req, reply) => {
    const id = Number((req.params as any).id);
    if (!Number.isInteger(id)) return badRequest(reply, "invalid report id");
    const { rows } = await q(`select * from intelligence_reports where id = $1`, [id]);
    if (!rows[0]) return missing(reply, "this report");
    const refs = (Array.isArray(rows[0].evidence) ? rows[0].evidence : []) as { evidenceId?: number }[];
    return { report: rows[0], evidence: await evidenceOf(refs.map((r) => Number(r.evidenceId)).filter(Number.isInteger)) };
  });

  app.get("/api/v1/evidence/:id", async (req, reply) => {
    const id = Number((req.params as any).id);
    if (!Number.isInteger(id)) return badRequest(reply, "invalid evidence id");
    const { rows } = await q(`select * from public_evidence where id = $1`, [id]);
    if (!rows[0]) return missing(reply, "this evidence");
    return { evidence: rows[0] };
  });
}

const badRequest = (reply: FastifyReply, message: string) => reply.code(400).send({ error: message });
