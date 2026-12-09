/**
 * Observatory: bounded health probes from this deployment's own vantage point.
 *
 * RPC endpoints are probed here; the off-chain collectors record their own
 * observations as they run, so no source is asked twice. An `ok` observation
 * means the measured method answered as expected — it never establishes that
 * a service works end to end. Incidents are derived from consecutive failed
 * probes and closed by the next success.
 */
import { JsonRpc, redactUrl, rpcUrlsFromEnv } from "@sentinel-explorer/core";
import { sleep, type Ctx } from "./context";
import { upsert } from "./persist";

const hexNum = (h: string | undefined | null): number => (h == null ? 0 : Number.parseInt(h, 16));

type Seed = { key: string; label: string; kind: string; url: string; method: string; intervalSeconds: number };

export function endpointSeeds(): Seed[] {
  const off = process.env.COLLECTORS_OFF === "1";
  const gw = (process.env.GATEWAY_URL ?? "https://gateway.testnet.flop.network").trim().replace(/\/+$/, "");
  const faucet = (process.env.FAUCET_URL ?? "https://faucet.flop.network").trim().replace(/\/+$/, "");
  const mailbox = (process.env.OFFER_MAILBOX_URL ?? "https://mailbox.testnet.flop.network").trim().replace(/\/+$/, "");
  const docs = (process.env.DOCS_STATUS_URL ?? "https://docs.flop.network/docs/official-links").trim().replace(/\/+$/, "");
  return [
    ...rpcUrlsFromEnv().map((url, i): Seed => ({
      key: `rpc:${i}`, label: `Chain RPC ${i + 1}`, kind: "rpc", url, intervalSeconds: 60,
      method: "system_chain + finalized head",
    })),
    { key: "gateway", label: "Inference gateway", kind: "gateway", url: `${gw}/v1/models`, method: "GET /v1/models", intervalSeconds: 600 },
    { key: "faucet", label: "Faucet", kind: "faucet", url: `${faucet}/chain`, method: "GET /chain names the indexed genesis", intervalSeconds: 300 },
    { key: "mailbox", label: "Offer mailbox", kind: "mailbox", url: `${mailbox}/api/session-offers`, method: "GET /api/session-offers", intervalSeconds: 45 },
    { key: "docs", label: "Status documentation", kind: "docs", url: docs, method: "GET status page", intervalSeconds: 3600 },
  ].map((s) => ({ ...s, intervalSeconds: off && s.kind !== "rpc" ? 3_600 : s.intervalSeconds }));
}

/** Create or refresh the endpoint rows; endpoints no longer configured are disabled, never deleted. */
export async function seedEndpoints(ctx: Ctx): Promise<void> {
  const seeds = endpointSeeds();
  const client = await ctx.pool.connect();
  try {
    await upsert(
      client, "service_endpoints",
      seeds.map((s) => ({ key: s.key, label: s.label, kind: s.kind, url: s.url, method: s.method, interval_seconds: s.intervalSeconds, enabled: process.env.COLLECTORS_OFF === "1" && s.kind !== "rpc" ? false : true })),
      `on conflict (key) do update set label = excluded.label, kind = excluded.kind, url = excluded.url, method = excluded.method,
         interval_seconds = excluded.interval_seconds, enabled = excluded.enabled`,
      "",
      (r) => String(r.key),
    );
    await client.query(`update service_endpoints set enabled = false where key <> all($1::text[])`, [seeds.map((s) => s.key)]);
  } finally {
    client.release();
  }
}

const ids = new Map<string, number>();
async function endpointRowId(ctx: Ctx, key: string): Promise<number | null> {
  const cached = ids.get(key);
  if (cached) return cached;
  const { rows } = await ctx.pool.query<{ id: number }>(`select id from service_endpoints where key = $1`, [key]);
  if (!rows[0]) return null;
  ids.set(key, Number(rows[0].id));
  return Number(rows[0].id);
}

/** Record one bounded observation. A failure carries its reason in `detail`. */
export async function recordHealth(
  ctx: Ctx,
  key: string,
  ok: boolean,
  latencyMs: number,
  method: string,
  detail?: Record<string, unknown>,
): Promise<void> {
  const rowId = await endpointRowId(ctx, key);
  if (rowId === null) return;
  await ctx.pool.query(
    `insert into health_observations (endpoint_id, observed_at, ok, latency_ms, method, detail) values ($1, now(), $2, $3, $4, $5::jsonb)`,
    [rowId, ok, Math.round(latencyMs), method, detail ? JSON.stringify(detail) : null],
  );
}

/** Probe every configured RPC endpoint directly, independently of the indexer's own client. */
async function probeRpcs(ctx: Ctx): Promise<void> {
  const expected = (await ctx.pool.query<{ name: string }>(`select name from networks limit 1`)).rows[0]?.name ?? "FLOP Testnet";
  const urls = rpcUrlsFromEnv();
  await Promise.all(
    urls.map(async (url, i) => {
      const client = new JsonRpc([url], 3);
      const started = Date.now();
      try {
        const [name, head] = await client.batch<string>([
          { method: "system_chain", params: [] },
          { method: "chain_getFinalizedHead", params: [] },
        ]);
        const header = await client.call<any>("chain_getHeader", [head]);
        const height = header ? hexNum(header.number) : null;
        const ok = name === expected && height !== null;
        const indexerHead = ctx.head();
        await recordHealth(ctx, `rpc:${i}`, ok, Date.now() - started, "system_chain + finalized head", {
          chain: name, height, indexerHead, lag: height !== null && indexerHead !== null ? height - indexerHead : null, rpc: redactUrl(url),
        });
      } catch (err) {
        await recordHealth(ctx, `rpc:${i}`, false, Date.now() - started, "system_chain + finalized head", { error: (err as Error).message.slice(0, 200), rpc: redactUrl(url) });
      }
    }),
  );
}

/** Open an incident after three consecutive failed probes; close it on the first success. */
async function reconcileIncidents(ctx: Ctx): Promise<void> {
  const { rows } = await ctx.pool.query<{
    id: number; key: string; label: string; interval_seconds: number; last_ok: boolean | null; recent_failures: string; last_at: Date | null;
  }>(
    `select e.id, e.key, e.label, e.interval_seconds,
       (select h.ok from health_observations h where h.endpoint_id = e.id order by h.observed_at desc limit 1) as last_ok,
       (select count(*) from (select h.ok from health_observations h where h.endpoint_id = e.id order by h.observed_at desc limit 3) x where not x.ok) as recent_failures,
       (select h.observed_at from health_observations h where h.endpoint_id = e.id order by h.observed_at desc limit 1) as last_at
     from service_endpoints e where e.enabled and e.key <> all($1::text[])`,
    [["faucet", "gateway", "mailbox", "docs"].filter(() => process.env.COLLECTORS_OFF === "1")],
  );
  for (const e of rows) {
    if (e.last_at === null) continue;
    const fresh = Date.now() - new Date(e.last_at).getTime() < 3 * e.interval_seconds * 1000;
    if (!fresh) continue;
    const failing = Number(e.recent_failures) >= 3;
    if (failing) {
      await ctx.pool.query(
        `insert into incidents (endpoint_id, title, severity, origin, started_at, failed_probes)
         select $1, $2, 'degraded', 'probe', now(), $3
         where not exists (select 1 from incidents where endpoint_id = $1 and ended_at is null)`,
        [e.id, `${e.label}: the measured method failed three probes in a row`, Number(e.recent_failures)],
      );
    } else if (e.last_ok === true) {
      await ctx.pool.query(`update incidents set ended_at = now() where endpoint_id = $1 and ended_at is null`, [e.id]);
    }
  }
}

const PROBE_MS = 60_000;

export async function observatoryLoop(ctx: Ctx): Promise<void> {
  while (!ctx.stopping()) {
    try {
      await probeRpcs(ctx);
      await reconcileIncidents(ctx);
    } catch (err) {
      ctx.log("observatory error", { err: (err as Error).message });
    }
    await sleep(PROBE_MS, ctx.stopping);
  }
}
