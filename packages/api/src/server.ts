/**
 * Sentinel Explorer — Fastify REST API + explorer host.
 * Serves the React app (packages/web/dist) at "/" and JSON at "/api/v1/*".
 *
 * Every route is a read-only GET over the indexer's database. The API keeps
 * its own small RPC budget for the few things read live (account balances at
 * the finalized head, endpoint probes) and serves the endpoint catalog from
 * the same source as the reference page.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import { JsonRpc, SubstrateChain, apiCatalogJson, createDb, loadEnv, rpcUrlsFromEnv, type StorageReader } from "@sentinel-explorer/core";
import { registerHealth } from "./common";
import { registerRoutes } from "./routes";
import { registerComputeRoutes } from "./compute";
import { registerProtocolRoutes } from "./protocol";
import { registerObservatoryRoutes } from "./observatory";
import { registerNetworkRoutes } from "./network";
import { registerRelayRoutes } from "./relay";
import { registerResponseCache, assetCacheControl } from "./responseCache";

loadEnv();

const PORT = Number(process.env.API_PORT ?? 3006);
/** Loopback by default: nginx is the public reverse proxy, never this port. */
const HOST = process.env.API_HOST ?? "127.0.0.1";

const { pool } = createDb();
const rpc = new JsonRpc(rpcUrlsFromEnv(), Number(process.env.API_RPC_RPS ?? 3));
const chain = new SubstrateChain(rpc);

/** Runtime metadata is fetched on first use and refreshed every six hours (runtime upgrades change it). */
let readerState: { at: number; promise: Promise<StorageReader> } | null = null;
const reader = (): Promise<StorageReader> => {
  if (readerState && Date.now() - readerState.at < 6 * 60 * 60_000) return readerState.promise;
  const promise = chain.storage().catch((e: unknown) => {
    readerState = null;
    throw e;
  });
  readerState = { at: Date.now(), promise };
  return promise;
};

const fastify = Fastify({ logger: { level: process.env.LOG_LEVEL ?? "info" }, trustProxy: true });
const here = path.dirname(fileURLToPath(import.meta.url));
const webDist = path.join(here, "..", "..", "web", "dist");

/** Security headers and HTTP cache policy. Public snapshots use a bounded process cache. */
fastify.addHook("onSend", async (req, reply, payload) => {
  if (req.url.startsWith("/api/") || req.url === "/health") {
    if (!reply.hasHeader("cache-control")) reply.header("cache-control", "no-store");
    return payload;
  }
  reply.header("x-content-type-options", "nosniff");
  reply.header("x-frame-options", "DENY");
  reply.header("referrer-policy", "strict-origin-when-cross-origin");
  reply.header("permissions-policy", "camera=(), microphone=(), geolocation=()");
  reply.header(
    "content-security-policy",
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https:",
  );
  return payload;
});

fastify.setErrorHandler((err: Error & { statusCode?: number; code?: string }, req, reply) => {
  req.log.error({ err }, "request failed");
  const status = err.statusCode && err.statusCode < 500 ? err.statusCode : 502;
  reply.code(status).send({ error: status === 502 ? "database unavailable" : err.message });
});

registerResponseCache(fastify);
registerHealth(fastify, pool);
registerRoutes(fastify, { pool, rpc, chain, reader });
registerComputeRoutes(fastify, { pool });
registerProtocolRoutes(fastify, { pool });
registerObservatoryRoutes(fastify, { pool });
registerNetworkRoutes(fastify, { pool, rpc });
registerRelayRoutes(fastify, { rpc });
fastify.get("/api/v1/meta/endpoints", async () => apiCatalogJson());

/** Which web bundle is deployed, so long-lived tabs can offer a reload. */
const deployedWeb = (() => {
  try {
    return readFileSync(path.join(webDist, "index.html"), "utf8").match(/assets\/index-[^"]+\.js/)?.[0] ?? null;
  } catch {
    return null;
  }
})();
fastify.get("/api/v1/version", async () => ({ web: deployedWeb }));

if (existsSync(webDist)) {
  await fastify.register(fastifyStatic, {
    root: webDist,
    prefix: "/",
    cacheControl: false,
    setHeaders: (res, file) => {
      res.setHeader("cache-control", assetCacheControl(file));
    },
  });
  fastify.setNotFoundHandler((req, reply) => {
    if (req.method === "GET" && !req.url.startsWith("/api/") && req.url !== "/health") return reply.sendFile("index.html");
    reply.code(404).send({ error: "not found" });
  });
} else {
  fastify.get("/", async () => ({ status: "explorer not built yet", hint: "run: pnpm --filter @sentinel-explorer/web build" }));
}

const shutdown = async (sig: string) => {
  fastify.log.info({ sig }, "shutting down");
  try {
    await fastify.close();
  } finally {
    await pool.end();
    process.exit(0);
  }
};
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

fastify
  .listen({ port: PORT, host: HOST })
  .then(() => fastify.log.info(`sentinel explorer API on http://${HOST}:${PORT}`))
  .catch((err) => {
    fastify.log.error(err);
    process.exit(1);
  });
