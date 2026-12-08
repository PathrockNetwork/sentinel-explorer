/**
 * Direct browser → FLOP JSON-RPC requests. No explorer server in the middle,
 * so answers are independent of our indexer and API. An endpoint that does
 * not send CORS headers (or an http endpoint loaded from the https site) is
 * blocked by the browser, which is reported honestly rather than as "down".
 */

/** Shared error model for every direct-RPC call. */
export type RpcResult<T> =
  | { state: "ok"; latencyMs: number; data: T }
  | { state: "blocked" | "error"; latencyMs: number; error: string; data?: unknown };

export type JsonRpcRequest = { method: string; params: unknown[] };
type Envelope = { jsonrpc?: string; id?: unknown; result?: unknown; error?: { code?: number; message?: string; data?: unknown } };

let nextId = 1;
export const requestBody = (method: string, params: unknown[]) => ({ jsonrpc: "2.0", id: nextId++, method, params });

const hexNum = (v: unknown): number | null => typeof v === "string" && /^0x[0-9a-f]+$/i.test(v) ? Number(BigInt(v)) : null;

/**
 * One POST. A TimeoutError is a timeout; any other throw is the browser
 * blocking the request (CORS, mixed content and unreachable hosts all throw
 * the same TypeError by design). HTTP 429 is called out because the public
 * gateways rate-limit per IP.
 */
async function post(url: string, body: unknown, timeoutMs: number): Promise<RpcResult<unknown>> {
  const started = performance.now();
  const ms = () => Math.round(performance.now() - started);
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await r.text();
    let json: unknown;
    try { json = JSON.parse(text); } catch { json = undefined; }
    if (r.status === 429) return { state: "error", latencyMs: ms(), error: "HTTP 429 · rate limited (public gateways allow ~50 requests/s per IP; batch items count individually)", data: json };
    if (!r.ok && json === undefined) return { state: "error", latencyMs: ms(), error: `HTTP ${r.status}` };
    if (json === undefined) return { state: "error", latencyMs: ms(), error: "response was not JSON" };
    return { state: "ok", latencyMs: ms(), data: json };
  } catch (e) {
    if ((e as DOMException)?.name === "TimeoutError") return { state: "error", latencyMs: ms(), error: `no answer in ${ms()} ms (timeout)` };
    return { state: "blocked", latencyMs: ms(), error: "browser blocked the request (no CORS headers, unreachable host, or an http endpoint on the https site)" };
  }
}

/**
 * One raw call for the RPC console: returns the full JSON-RPC envelope as-is,
 * with the node's own error (if any) surfaced as the message.
 */
export async function rpcCallRaw(url: string, method: string, params: unknown[], timeoutMs = 20_000): Promise<RpcResult<unknown>> {
  const r = await post(url, requestBody(method, params), timeoutMs);
  if (r.state !== "ok") return r;
  const err = (r.data as Envelope | null)?.error;
  if (err) {
    const detail = err.data === undefined ? "" : `: ${typeof err.data === "string" ? err.data : JSON.stringify(err.data)}`;
    return { state: "error", latencyMs: r.latencyMs, error: `${err.code ?? ""} ${err.message ?? "node returned an error"}${detail}`.trim(), data: r.data };
  }
  return r;
}

/** A JSON-RPC batch; each item's result or null. Every item counts toward rate limits. */
export async function rpcBatch(url: string, calls: JsonRpcRequest[], timeoutMs = 8_000): Promise<RpcResult<(unknown | null)[]>> {
  const bodies = calls.map(c => requestBody(c.method, c.params));
  const r = await post(url, bodies, timeoutMs);
  if (r.state !== "ok") return r;
  if (!Array.isArray(r.data)) {
    const err = (r.data as Envelope | null)?.error;
    return { state: "error", latencyMs: r.latencyMs, error: err?.message ?? "endpoint did not answer the batch", data: r.data };
  }
  const byId = new Map((r.data as Envelope[]).map(e => [e?.id, e]));
  return { state: "ok", latencyMs: r.latencyMs, data: bodies.map(b => { const e = byId.get(b.id); return e && !e.error ? e.result ?? null : null; }) };
}

export type NodeProbe = {
  state: "ok" | "blocked" | "error";
  latencyMs: number;
  chainName?: string | null;
  specName?: string | null;
  client?: string | null;
  latest?: number | null;
  finalized?: number | null;
  peers?: number | null;
  error?: string;
};

/** Identity and head of an endpoint in one batch (5 items toward any rate limit). */
export async function probeNode(url: string): Promise<NodeProbe> {
  const finalizedHash = await rpcCallRaw(url, "chain_getFinalizedHead", []);
  if (finalizedHash.state !== "ok") {
    return { state: finalizedHash.state, latencyMs: finalizedHash.latencyMs, error: finalizedHash.state === "error" ? finalizedHash.error : "browser blocked the request" };
  }
  const head = typeof finalizedHash.data === "string" ? finalizedHash.data : null;
  const r = await rpcBatch(url, [
    { method: "system_chain", params: [] },
    { method: "system_properties", params: [] },
    { method: "system_version", params: [] },
    { method: "system_health", params: [] },
    ...(head ? [{ method: "chain_getHeader", params: [head] }] : []),
  ]);
  if (r.state !== "ok") return { state: r.state, latencyMs: r.latencyMs, error: r.error };
  const [name, _props, client, health, header] = r.data as [string | null, unknown, string | null, { peers?: number } | null, { number?: string } | null];
  if (typeof name !== "string") {
    return { state: "error", latencyMs: r.latencyMs, error: "not a Substrate JSON-RPC response (system_chain missing)" };
  }
  const finalized = hexNum(header?.number);
  return {
    state: "ok",
    latencyMs: r.latencyMs,
    chainName: name,
    specName: null,
    client: typeof client === "string" ? client : null,
    latest: finalized,
    finalized,
    peers: typeof health?.peers === "number" ? health.peers : null,
  };
}

export type BlockInfo = { number: number; hash: string | null; time: string | null; txCount: number };

/** The newest `count` blocks at or below `head`, newest first (one call each: hash, then block). */
export async function fetchBlocks(url: string, head: number, count = 5): Promise<RpcResult<BlockInfo[]>> {
  const heights = Array.from({ length: Math.min(count, head + 1) }, (_, i) => head - i);
  const blocks: BlockInfo[] = [];
  for (const h of heights) {
    const hashR = await rpcCallRaw(url, "chain_getBlockHash", [h]);
    if (hashR.state !== "ok") return { state: "error", latencyMs: hashR.latencyMs, error: hashR.error };
    const hash = typeof hashR.data === "string" ? hashR.data : null;
    if (!hash) continue;
    const blockR = await rpcCallRaw(url, "chain_getBlock", [hash]);
    if (blockR.state !== "ok") continue;
    const b = blockR.data as { block?: { header?: { number?: string; stateRoot?: string }, extrinsics?: string[] } } | null;
    const n = hexNum(b?.block?.header?.number);
    if (b && n !== null) {
      blocks.push({ number: n, hash, time: null, txCount: Array.isArray(b.block?.extrinsics) ? b.block.extrinsics.length : 0 });
    }
  }
  return { state: "ok", latencyMs: blocks.length ? 0 : 0, data: blocks };
}
