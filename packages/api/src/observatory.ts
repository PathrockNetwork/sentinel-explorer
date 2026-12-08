/**
 * Observatory routes: infrastructure health history, incidents and
 * intelligence reports. Everything here is an observation made from this
 * deployment's own vantage point at a stated time — a healthy probe means
 * the measured method answered, never that the service is fine end-to-end.
 *
 * The indexer and collectors write into service_endpoints /
 * health_observations / incidents / intelligence_reports; these handlers
 * only read them back with their coverage stated.
 */
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import type { JsonRpc } from "@sentinel-explorer/core";

export type Deps = { pool: pg.Pool; rpc: JsonRpc };

export function registerObservatoryRoutes(app: FastifyInstance, { pool }: Deps): void {
  const q = <T extends pg.QueryResultRow = any>(text: string, params: unknown[] = []) =>
    pool.query<T>(text, params);

  /**
   * Observatory overview: every tracked endpoint with its recent uptime,
   * latency percentiles and open incidents, plus indexer lag. Windows are
   * explicit; endpoints with no observations in-window report nulls, not 100%.
   */
  app.get("/api/v1/observatory/overview", async (req) => {
    const hours = Math.min(168, Math.max(1, Number((req.query as any).hours) || 24));
    const [endpoints, incidents, lag] = await Promise.all([
      q(
        `select e.id, e.label, e.kind, e.url, e.enabled, e.created_at,
                count(h.id) filter (where h.observed_at > now() - make_interval(hours => $1))::int as probes,
                count(h.id) filter (where h.observed_at > now() - make_interval(hours => $1) and h.ok)::int as ok,
                count(h.id) filter (where h.observed_at > now() - make_interval(hours => $1) and not h.ok)::int as failed,
                avg(h.latency_ms) filter (where h.observed_at > now() - make_interval(hours => $1) and h.ok)::int as p_avg_latency,
                max(h.latency_ms) filter (where h.observed_at > now() - make_interval(hours => $1) and h.ok) as max_latency,
                max(h.observed_at) as last_probe
         from service_endpoints e
         left join health_observations h on h.endpoint_id = e.id
         group by e.id
         order by e.kind, e.label`,
        [hours],
      ),
      q(
        `select id, title, severity, started_at, ended_at, source_url
         from incidents where ended_at is null order by started_at desc limit 20`,
      ),
      q(`select head_height, chain_finalized, updated_at from sync_state where id = 1`),
    ]);
    const s = lag.rows[0];
    return {
      window_hours: hours,
      endpoints: endpoints.rows.map((r) => ({
        ...r,
        probes: r.probes ?? 0,
        ok: r.ok ?? 0,
        failed: r.failed ?? 0,
        uptime_pct: r.probes ? Math.round((r.ok / r.probes) * 1000) / 10 : null,
        p_avg_latency: r.p_avg_latency ?? null,
        max_latency: r.max_latency == null ? null : Number(r.max_latency),
        last_probe: r.last_probe,
      })),
      open_incidents: incidents.rows,
      indexer: {
        head: s?.head_height == null ? null : Number(s.head_height),
        chain_finalized: s?.chain_finalized == null ? null : Number(s.chain_finalized),
        lag: s?.head_height != null && s?.chain_finalized != null ? Number(s.chain_finalized) - Number(s.head_height) : null,
        updated_at: s?.updated_at ?? null,
      },
      note: "Health observations are bounded probes from this deployment's vantage point; a healthy endpoint only ever means the measured method answered in that latency.",
    };
  });

  /** Raw observation history for one endpoint (most recent first). */
  app.get("/api/v1/observatory/history", async (req, reply) => {
    const query = req.query as any;
    const hours = Math.min(168, Math.max(1, Number(query.hours) || 24));
    const limit = Math.min(500, Math.max(1, Number(query.limit) || 100));
    const endpoint = Number(query.endpoint);
    if (!Number.isFinite(endpoint)) return reply.code(400).send({ error: "endpoint must be an endpoint id" });
    const { rows } = await q(
      `select h.observed_at, h.ok, h.latency_ms, h.method, h.detail, e.label, e.kind
       from health_observations h join service_endpoints e on e.id = h.endpoint_id
       where h.endpoint_id = $1 and h.observed_at > now() - make_interval(hours => $2)
       order by h.observed_at desc limit $3`,
      [endpoint, hours, limit],
    );
    return { window_hours: hours, observations: rows };
  });

  app.get("/api/v1/incidents", async (req) => {
    const openOnly = (req.query as any).open !== "false";
    const { rows } = await q(
      `select id, endpoint_id, title, body, severity, started_at, ended_at, source_url, created_at
       from incidents ${openOnly ? "where ended_at is null" : ""}
       order by started_at desc limit 50`,
    );
    return { incidents: rows, open_only: openOnly };
  });

  app.get("/api/v1/reports", async () => {
    const { rows } = await q(
      `select id, title, entities, evidence, confidence, published_at
       from intelligence_reports order by published_at desc limit 50`,
    );
    return { reports: rows };
  });

  app.get("/api/v1/reports/:id", async (req, reply) => {
    const id = Number((req.params as any).id);
    if (!Number.isFinite(id)) return reply.code(400).send({ error: "invalid report id" });
    const { rows } = await q(`select * from intelligence_reports where id = $1`, [id]);
    if (!rows[0]) return reply.code(404).send({ error: "report not found" });
    return {
      report: rows[0],
      note: "Report bodies are analysis; the evidence array carries the underlying observations they rest on.",
    };
  });
}