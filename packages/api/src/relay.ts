/**
 * Read-only RPC relay.
 *
 * The public FLOP testnet RPC does not send CORS headers, so a browser cannot
 * call it directly. For the explorer's own configured endpoints this route
 * relays a fixed whitelist of read-only methods through the API, under the
 * API's own small RPC budget. Everything else — submitting extrinsics, key
 * management, peer and log administration, dry-runs — is refused here without
 * being forwarded.
 */
import type { FastifyInstance, FastifyReply } from "fastify";
import { JsonRpc } from "@sentinel-explorer/core";

const PARAMS_MAX_BYTES = 4_096;
const RESULT_MAX_BYTES = 2 * 1024 * 1024;
const PARAMS_MAX_ITEMS = 16;

/** Read-only methods the relay will forward. Anything not listed is refused. */
export const RELAY_METHODS: readonly string[] = [
  "system_chain", "system_chainType", "system_properties", "system_name", "system_version", "system_health", "system_peers", "system_nodeRoles", "system_accountNextIndex",
  "chain_getBlockHash", "chain_getHead", "chain_getFinalizedHead", "chain_getFinalisedHead", "chain_getHeader", "chain_getBlock",
  "state_getRuntimeVersion", "state_getMetadata", "state_getStorage", "state_getStorageAt", "state_getStorageHash", "state_getStorageHashAt",
  "state_getStorageSize", "state_getStorageSizeAt", "state_getKeysPaged", "state_getKeysPagedAt", "state_getReadProof", "state_queryStorage", "state_queryStorageAt",
  "childstate_getKeys", "childstate_getKeysPaged", "childstate_getKeysPagedAt", "childstate_getStorage", "childstate_getStorageEntries", "childstate_getStorageHash", "childstate_getStorageSize",
  "payment_queryInfo", "payment_queryFeeDetails", "author_pendingExtrinsics", "babe_epochAuthorship", "rpc_methods",
  "archive_v1_finalizedHeight", "archive_v1_genesisHash", "archive_v1_hashByHeight", "archive_v1_header",
];
const ALLOWED = new Set(RELAY_METHODS);

/** Refuse over-deep or oversized structures before they reach the node. */
function saneParams(params: unknown, depth = 0): boolean {
  if (depth > 6) return false;
  if (params === null || typeof params === "boolean") return true;
  if (typeof params === "number") return Number.isFinite(params);
  if (typeof params === "string") return params.length <= PARAMS_MAX_BYTES;
  if (Array.isArray(params)) return params.length <= PARAMS_MAX_ITEMS && params.every((p) => saneParams(p, depth + 1));
  if (typeof params === "object") {
    const values = Object.values(params as Record<string, unknown>);
    return values.length <= 64 && values.every((p) => saneParams(p, depth + 1));
  }
  return false;
}

export function registerRelayRoutes(app: FastifyInstance, deps: { rpc: JsonRpc }): void {
  app.get("/api/v1/rpc", async () => ({
    methods: RELAY_METHODS,
    note: "Read-only methods this explorer relays to its configured RPC endpoints. The public FLOP testnet RPC does not allow browser-direct requests.",
  }));

  app.get("/api/v1/rpc/:method", async (req, reply: FastifyReply) => {
    const method = String((req.params as any).method);
    if (!ALLOWED.has(method)) {
      return reply.code(403).send({ error: "this method is not in the explorer's read-only relay list" });
    }
    const raw = String((req.query as any).params ?? "[]");
    if (raw.length > PARAMS_MAX_BYTES) return reply.code(413).send({ error: `params must be at most ${PARAMS_MAX_BYTES} bytes` });
    let params: unknown = [];
    try {
      params = raw === "" ? [] : JSON.parse(raw);
    } catch {
      return reply.code(400).send({ error: "params must be JSON" });
    }
    if (!Array.isArray(params) || !saneParams(params)) return reply.code(400).send({ error: "params must be a small JSON array of up to 16 simple values" });
    try {
      const result = await deps.rpc.call(method, params);
      const text = JSON.stringify(result ?? null);
      if (text.length > RESULT_MAX_BYTES) {
        return reply.code(413).send({ error: `the ${method} response is larger than this relay returns (${RESULT_MAX_BYTES / 1024 / 1024} MB); query a narrower key or height` });
      }
      return { method, params, result: result ?? null };
    } catch (err) {
      const message = (err as Error).message.slice(0, 300);
      return reply.code(502).send({ error: message, method });
    }
  });
}
