/**
 * Network routes: the RPC endpoint directory and the deployment's configuration.
 * An endpoint is healthy only when it serves the expected chain identity.
 */
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { JsonRpc } from "@sentinel-explorer/core";
import { redactUrl, rpcUrlsFromEnv } from "@sentinel-explorer/core";

/** Keyed TTL memo so parameterised results cache separately. */
export function memoBy<T>(ttlMs: number): (key: string, fn: () => Promise<T>) => Promise<T> {
  const cache = new Map<string, { at: number; p: Promise<T> }>();
  return (key, fn) => {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.p;
    const p = fn().catch((e) => {
      cache.delete(key);
      throw e;
    });
    cache.set(key, { at: Date.now(), p });
    return p;
  };
}

const hexNum = (h: string | undefined | null): number => (h == null ? 0 : Number.parseInt(h, 16));

export function registerNetworkRoutes(app: FastifyInstance, deps: { pool: pg.Pool; rpc: JsonRpc }): void {
  const { pool, rpc } = deps;
  const q = <T extends pg.QueryResultRow = any>(text: string, params: unknown[] = []) => pool.query<T>(text, params);
  const endpoints = memoBy<{ indexer_rpc: string | null; chain_finalized: number | null; endpoints: unknown[]; api_rpc: unknown }>(15_000);

  app.get("/api/v1/endpoints", async () =>
    endpoints("", async () => {
      const urls = rpcUrlsFromEnv();
      const [state, net] = await Promise.all([
        q(`select active_rpc, chain_finalized from sync_state where id = 1`),
        q(`select name, genesis_hash from networks limit 1`),
      ]);
      const expected = net.rows[0]?.name as string | undefined;
      const genesis = net.rows[0]?.genesis_hash as string | undefined;
      const results = await Promise.all(
        urls.map(async (url) => {
          const client = new JsonRpc([url], 3);
          const started = Date.now();
          try {
            const [name, headHash, block0] = await client.batch<string>([
              { method: "system_chain", params: [] },
              { method: "chain_getFinalizedHead", params: [] },
              { method: "chain_getBlockHash", params: [0] },
            ]);
            const header = await client.call<any>("chain_getHeader", [headHash]);
            const version = await client.call<string>("system_version", []).catch(() => null);
            // A chain name is a label; identity is the genesis block. Both must be known and match.
            const healthy = !!expected && !!genesis && name === expected && block0 === genesis;
            return {
              url: redactUrl(url), healthy, latency_ms: Date.now() - started, height: header ? hexNum(header.number) : null,
              client: version ?? null, chain: name, genesis_matches: genesis ? block0 === genesis : null, error: null as string | null,
            };
          } catch (e) {
            return { url: redactUrl(url), healthy: false, latency_ms: null, height: null, client: null, chain: null, genesis_matches: null, error: (e as Error).message.slice(0, 200) };
          }
        }),
      );
      return {
        indexer_rpc: state.rows[0]?.active_rpc ?? null,
        chain_finalized: state.rows[0]?.chain_finalized ? Number(state.rows[0].chain_finalized) : null,
        endpoints: results.map((r, i) => ({ ...r, priority: i + 1, used_by_indexer: r.url === state.rows[0]?.active_rpc })),
        api_rpc: rpc.status(),
        note: "healthy means the endpoint named the expected chain and served the expected genesis block at the time of the probe.",
      };
    }),
  );

  app.get("/api/v1/config", async () => {
    const net = (await q(`select name, spec_name, genesis_hash, token_symbol, token_decimals, ss58_prefix from networks limit 1`)).rows[0];
    const rawWindowHours = Number(process.env.EVENT_RETAIN_HOURS ?? 48);
    return {
      chain: net
        ? { name: net.name, spec_name: net.spec_name, genesis_hash: net.genesis_hash, currency: { symbol: net.token_symbol, decimals: net.token_decimals }, ss58_prefix: net.ss58_prefix }
        : { name: null, spec_name: null, genesis_hash: null, currency: { symbol: "FLOP", decimals: 18 }, ss58_prefix: 42 },
      rpc_endpoints: rpcUrlsFromEnv().map(redactUrl),
      indexer: {
        head: "finalized", raw_window_hours: rawWindowHours, backfill_depth: process.env.BACKFILL_DEPTH ?? 10000, database: "PostgreSQL",
        off_chain_collectors: process.env.COLLECTORS_OFF === "1" ? false : true,
      },
      features: {
        full_raw_history: rawWindowHours <= 0, signed_offer_verification: true, storage_snapshots: true, deterministic_signals: true,
        miner_endpoint_probes: false,
      },
      notes: [
        "Compute-native records (channels, settlements, offers, rewards) are kept forever; raw extrinsics, events and transfers are a rolling window.",
        "miner_endpoint_probes is off: no public miner endpoint is probed unless a signed endpoint ad was verified for it.",
      ],
    };
  });
}
