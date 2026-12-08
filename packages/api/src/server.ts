/**
 * Sentinel Explorer — Fastify REST API + explorer host.
 * Serves the React app (packages/web/dist) at "/" and JSON at "/api/v1/*".
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import { JsonRpc, createDb, loadEnv, rpcUrlsFromEnv } from "@sentinel-explorer/core";
import { registerRoutes } from "./routes.js";
import { registerNetworkRoutes } from "./network.js";
import { registerObservatoryRoutes } from "./observatory.js";
import { registerComputeRoutes } from "./compute.js";
import { registerResponseCache, assetCacheControl } from "./responseCache.js";

loadEnv();

const PORT = Number(process.env.API_PORT ?? 3006);
/** Loopback by default: nginx is the public reverse proxy, never this port. */
const HOST = process.env.API_HOST ?? "127.0.0.1";

const { pool } = createDb();
// The API's reads are interactive and bursty; it gets its own smaller budget
// so the indexer (separate process, separate bucket) keeps the larger share
// of the public RPC's per-IP limit.
const rpc = new JsonRpc(rpcUrlsFromEnv(), Number(process.env.API_RPC_RPS ?? 10));
const fastify = Fastify({ logger: { level: process.env.LOG_LEVEL ?? "info" }, trustProxy: true });

const here = path.dirname(fileURLToPath(import.meta.url));
const webDist = path.join(here, "..", "..", "web", "dist");

/**
 * Security headers and HTTP cache policy. Public API snapshots use a bounded
 * process cache; browsers and proxies must request them again (no-store).
 */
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

fastify.setErrorHandler((err: Error & { statusCode?: number }, req, reply) => {
  req.log.error({ err }, "request failed");
  const status = err.statusCode && err.statusCode < 500 ? err.statusCode : 502;
  reply.code(status).send({ error: status === 502 ? "database unavailable" : err.message });
});

registerResponseCache(fastify);
registerRoutes(fastify, { pool, rpc });
registerNetworkRoutes(fastify, { pool, rpc });
registerObservatoryRoutes(fastify, { pool, rpc });
registerComputeRoutes(fastify, { pool, rpc });

/** Which web bundle is deployed, so long-lived tabs can offer a reload. */
const deployedWeb = (() => {
  try {
    const html = readFileSync(path.join(webDist, "index.html"), "utf8");
    return html.match(/assets\/index-[^"]+\.js/)?.[0] ?? null;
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
    if (req.method === "GET" && !req.url.startsWith("/api/") && req.url !== "/health") {
      return reply.sendFile("index.html");
    }
    reply.code(404).send({ error: "not found" });
  });
} else {
  fastify.get("/", async () => ({
    status: "explorer not built yet",
    hint: "run: pnpm --filter @sentinel-explorer/web build",
  }));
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