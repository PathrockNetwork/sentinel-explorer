/**
 * Network routes: the RPC endpoint directory and chain config, probed live
 * with Substrate methods. `healthy` means the endpoint served the expected
 * chain identity — it says nothing about inference or settlement
 * availability, which is the observatory's job.
 */
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { JsonRpc, redactUrl, rpcUrlsFromEnv } from "@sentinel-explorer/core";

/** Same TTL memo as routes.ts, keyed so parameterised queries cache separately. */
function memoBy<T>(ttlMs: number, fn: (key: string) => Promise<T>): (key: string) => Promise<T> {
  const cache = new Map<string, { at: number; p: Promise<T> }>();
  return (key) => {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.p;
    const p = fn(key).catch((e) => {
      cache.delete(key);
      throw e;
    });
    cache.set(key, { at: Date.now(), p });
    return p;
  };
}

export const EXPECTED_CHAIN_NAME = "FLOP Testnet";

const hexNum = (h: string | undefined | null): number =>
  h == null ? 0 : Number.parseInt(h, 16);

export function registerNetworkRoutes(
  app: FastifyInstance,
  { pool, rpc }: { pool: pg.Pool; rpc: JsonRpc },
): void {
  const q = <T extends pg.QueryResultRow = any>(text: string, params: unknown[] = []) =>
    pool.query<T>(text, params);

  /**
   * Health, height and latency of every configured RPC endpoint, probed live.
   * `healthy` requires the endpoint to serve the expected chain identity.
   */
  const endpoints = memoBy(15_000, async () => {
    const urls = rpcUrlsFromEnv();
    const state = await q(`select active_rpc, chain_finalized from sync_state where id = 1`);
    const active = state.rows[0]?.active_rpc ?? null;
    const results = await Promise.all(
      urls.map(async (url) => {
        const client = new JsonRpc([url], 3);
        const started = Date.now();
        try {
          const [name, genesis] = await client.batch<string>([
            { method: "system_chain", params: [] },
            { method: "chain_getBlockHash", params: [0] },
          ]);
          // Optional metadata must not make a working chain RPC look offline.
          const head = await client.call<string>("chain_getFinalizedHead", []).catch(() => null);
          const [header, props, version] = head
            ? await client
                .batch<any>([
                  { method: "chain_getHeader", params: [head] },
                  { method: "system_properties", params: [] },
                  { method: "system_version", params: [] },
                ])
                .catch(() => [null, null, null] as const)
            : ([null, null, null] as const);
          return {
            url: redactUrl(url),
            healthy: name === EXPECTED_CHAIN_NAME,
            latency_ms: Date.now() - started,
            height: header ? hexNum(header.number) : null,
            client: version ?? null,
            error: null as string | null,
          };
        } catch (e) {
          return {
            url: redactUrl(url),
            healthy: false,
            latency_ms: null,
            height: null,
            client: null,
            error: (e as Error).message,
          };
        }
      }),
    );
    return {
      indexer_rpc: active,
      chain_finalized: state.rows[0]?.chain_finalized ? Number(state.rows[0].chain_finalized) : null,
      endpoints: results.map((r, i) => ({ ...r, priority: i + 1, used_by_indexer: r.url === active })),
      api_rpc: rpc.status(),
    };
  });

  app.get("/api/v1/endpoints", async () => endpoints(""));

  app.get("/api/v1/config", async () => {
    const net = await q(
      `select name, spec_name, genesis_hash, token_symbol, token_decimals, ss58_prefix from networks limit 1`,
    );
    const n = net.rows[0];
    return {
      chain: n
        ? {
            name: n.name,
            spec_name: n.spec_name,
            genesis_hash: n.genesis_hash,
            currency: { symbol: n.token_symbol, decimals: n.token_decimals },
            ss58_prefix: n.ss58_prefix,
          }
        : // Before the indexer's first run there is no networks row yet.
          {
            name: EXPECTED_CHAIN_NAME,
            spec_name: null,
            genesis_hash: null,
            currency: { symbol: "FLOP", decimals: 18 },
            ss58_prefix: 42,
          },
      rpc_endpoints: rpcUrlsFromEnv().map(redactUrl),
      indexer: {
        head: "finalized",
        retain_hours: Number(process.env.RETAIN_HOURS ?? 0),
        backfill_depth: process.env.BACKFILL_DEPTH ?? 10_000,
        database: "PostgreSQL",
      },
      features: { full_history: Number(process.env.RETAIN_HOURS ?? 0) <= 0 },
    };
  });
}