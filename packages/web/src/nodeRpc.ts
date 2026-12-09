/**
 * RPC calls for the console, by whichever path can actually reach the node.
 *
 *  - Direct: the browser POSTs to the endpoint. This needs the endpoint to
 *    send CORS headers. The public FLOP testnet RPC does not (measured: no
 *    Access-Control-Allow-Origin for any origin, and the preflight returns
 *    404), so for it every direct call is blocked by the browser.
 *  - Relayed: for an endpoint the browser cannot reach, the call goes through
 *    the explorer's read-only relay (GET /api/v1/rpc/<method>), which forwards
 *    a fixed whitelist of read-only methods to the explorer's configured RPC
 *    under the API's own request budget. Anything outside the whitelist is
 *    refused without being sent.
 *
 * The answer is the node's answer either way. Every result says which path
 * answered (`via`), and a block or a refusal is reported as what it is.
 */

/** Shared error model for every console call. */
export type RpcResult<T> =
  | { state: "ok"; latencyMs: number; data: T; via: "direct" | "relay" }
  | { state: "blocked" | "error" | "refused"; latencyMs: number; error: string; data?: unknown };

export type JsonRpcRequest = { method: string; params: unknown[] };
type Envelope = { jsonrpc?: string; id?: unknown; result?: unknown; error?: { code?: number; message?: string; data?: unknown } };

let nextId = 1;
export const requestBody = (method: string, params: unknown[]) => ({ jsonrpc: "2.0", id: nextId++, method, params });

const hexNum = (v: unknown): number | null => (typeof v === "string" && /^0x[0-9a-f]+$/i.test(v) ? Number(BigInt(v)) : null);
const hostOf = (url: string): string => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

/** Endpoints the browser was blocked from; remembered so later calls go straight to the relay. */
const blocked = new Set<string>();
/** Hosts the explorer's API is configured to relay to (redacted form of its RPC_URLS). */
let relayHosts: string[] | null = null;
/**
 * What the API has established about the configured endpoints: which hosts it
 * can relay to, and which of those refuse browser-direct requests (from each
 * endpoint's own preflight answer). Known-blocked hosts skip the direct attempt,
 * so the browser never logs a request that was never going to be allowed.
 */
export const noteEndpointSupport = (relayable: string[], directBlocked: string[]): void => {
  relayHosts = relayable.map(hostOf);
  for (const url of directBlocked) blocked.add(hostOf(url));
};
const canRelay = (url: string): boolean => relayHosts !== null && relayHosts.includes(hostOf(url));

async function postJson(url: string, body: unknown, timeoutMs: number): Promise<RpcResult<unknown>> {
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
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }
    if (r.status === 429) return { state: "error", latencyMs: ms(), error: "HTTP 429 · rate limited by the endpoint", data: json };
    if (!r.ok && json === undefined) return { state: "error", latencyMs: ms(), error: `HTTP ${r.status}` };
    if (json === undefined) return { state: "error", latencyMs: ms(), error: "response was not JSON" };
    return { state: "ok", latencyMs: ms(), data: json, via: "direct" };
  } catch (e) {
    if ((e as DOMException)?.name === "TimeoutError") return { state: "error", latencyMs: ms(), error: `no answer in ${ms()} ms (timeout)` };
    return { state: "blocked", latencyMs: ms(), error: "browser blocked the request (no CORS headers, unreachable host, or an http endpoint on the https site)" };
  }
}

/** One call through the explorer's read-only relay. */
async function relay(url: string, method: string, params: unknown[], timeoutMs: number): Promise<RpcResult<unknown>> {
  const started = performance.now();
  const ms = () => Math.round(performance.now() - started);
  const query = params.length ? `?params=${encodeURIComponent(JSON.stringify(params))}` : "";
  try {
    const r = await fetch(`/api/v1/rpc/${encodeURIComponent(method)}${query}`, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = (await r.json().catch(() => null)) as { result?: unknown; error?: string } | null;
    if (r.status === 403) return { state: "refused", latencyMs: ms(), error: `${body?.error ?? "not relayed"}. It would have to be sent to ${hostOf(url)} directly from outside the browser.` };
    if (!r.ok || !body || body.error) return { state: "error", latencyMs: ms(), error: body?.error ?? `HTTP ${r.status}` };
    // Shaped as the envelope the node would have returned.
    return { state: "ok", latencyMs: ms(), data: { jsonrpc: "2.0", id: 0, result: body.result }, via: "relay" };
  } catch (e) {
    if ((e as DOMException)?.name === "TimeoutError") return { state: "error", latencyMs: ms(), error: `no answer in ${ms()} ms (timeout)` };
    return { state: "error", latencyMs: ms(), error: e instanceof Error ? e.message : "The explorer's relay could not be reached" };
  }
}

/**
 * One raw call: the full JSON-RPC envelope as-is, with the node's own error
 * (if any) surfaced as the message. Goes through the relay when the browser
 * is known — or turns out — not to be able to reach the endpoint.
 */
export async function rpcCallRaw(url: string, method: string, params: unknown[], timeoutMs = 20_000): Promise<RpcResult<unknown>> {
  let r: RpcResult<unknown>;
  if (blocked.has(hostOf(url)) && canRelay(url)) r = await relay(url, method, params, timeoutMs);
  else {
    r = await postJson(url, requestBody(method, params), timeoutMs);
    if (r.state === "blocked" && canRelay(url)) {
      blocked.add(hostOf(url));
      r = await relay(url, method, params, timeoutMs);
    }
  }
  if (r.state !== "ok") return r;
  const err = (r.data as Envelope | null)?.error;
  if (err) {
    const detail = err.data === undefined ? "" : `: ${typeof err.data === "string" ? err.data : JSON.stringify(err.data)}`;
    return { state: "error", latencyMs: r.latencyMs, error: `${err.code ?? ""} ${err.message ?? "node returned an error"}${detail}`.trim(), data: r.data };
  }
  return r;
}

/**
 * Several calls; each item's result or null. Direct: one batch request (items
 * count toward the endpoint's limit). Relayed: one request per item, since
 * the relay forwards single calls only.
 */
export async function rpcBatch(url: string, calls: JsonRpcRequest[], timeoutMs = 8_000): Promise<RpcResult<(unknown | null)[]>> {
  if (blocked.has(hostOf(url)) && canRelay(url)) {
    const out: (unknown | null)[] = [];
    let latency = 0;
    let via: "direct" | "relay" = "relay";
    // Sequential, to stay well inside the API's small request budget.
    for (const c of calls) {
      const r = await relay(url, c.method, c.params, timeoutMs);
      latency += r.latencyMs;
      if (r.state !== "ok") {
        if (r.state === "refused") out.push(null);
        else return { state: r.state, latencyMs: latency, error: r.error };
      } else {
        const envelope = r.data as Envelope;
        out.push(envelope.error ? null : (envelope.result ?? null));
      }
    }
    return { state: "ok", latencyMs: latency, data: out, via };
  }
  const bodies = calls.map((c) => requestBody(c.method, c.params));
  const r = await postJson(url, bodies, timeoutMs);
  if (r.state === "blocked" && canRelay(url)) {
    blocked.add(hostOf(url));
    return rpcBatch(url, calls, timeoutMs);
  }
  if (r.state !== "ok") return r;
  if (!Array.isArray(r.data)) {
    const err = (r.data as Envelope | null)?.error;
    return { state: "error", latencyMs: r.latencyMs, error: err?.message ?? "endpoint did not answer the batch" };
  }
  const byId = new Map((r.data as Envelope[]).map((e) => [e?.id, e]));
  const data = bodies.map((b) => {
    const e = byId.get(b.id);
    return e && !e.error ? (e.result ?? null) : null;
  });
  return { state: "ok", latencyMs: r.latencyMs, data, via: "direct" };
}

export type NodeProbe = {
  state: "ok" | "blocked" | "error" | "refused";
  latencyMs: number;
  chainName?: string | null;
  specName?: string | null;
  client?: string | null;
  latest?: number | null;
  finalized?: number | null;
  peers?: number | null;
  error?: string;
  via?: "direct" | "relay";
};

/** Identity and head of an endpoint from its read-only calls. */
export async function probeNode(url: string): Promise<NodeProbe> {
  const finalizedHash = await rpcCallRaw(url, "chain_getFinalizedHead", []);
  if (finalizedHash.state !== "ok") {
    return { state: finalizedHash.state, latencyMs: finalizedHash.latencyMs, error: finalizedHash.error };
  }
  const head = typeof finalizedHash.data === "string" ? finalizedHash.data : ((finalizedHash.data as Envelope | null)?.result as string | undefined) ?? null;
  const r = await rpcBatch(
    url,
    [
      { method: "system_chain", params: [] },
      { method: "system_properties", params: [] },
      { method: "system_version", params: [] },
      { method: "system_health", params: [] },
      ...(head ? [{ method: "chain_getHeader", params: [head] }] : []),
    ],
    12_000,
  );
  if (r.state !== "ok") return { state: r.state, latencyMs: r.latencyMs, error: r.error };
  const [name, _properties, client, health, header] = r.data as [string | null, unknown, string | null, { peers?: number } | null, { number?: string } | null];
  if (typeof name !== "string") {
    return { state: "error", latencyMs: r.latencyMs, error: "not a Substrate JSON-RPC response (system_chain missing)" };
  }
  const finalized = hexNum(header?.number);
  return {
    state: "ok",
    latencyMs: finalizedHash.latencyMs + r.latencyMs,
    chainName: name,
    specName: null,
    client: typeof client === "string" ? client : null,
    latest: finalized,
    finalized,
    peers: typeof health?.peers === "number" ? health.peers : null,
    via: r.via,
  };
}

export type BlockInfo = { number: number; hash: string | null; time: string | null; txCount: number };

/** The newest `count` finalized blocks at or below `head`, newest first (two calls each: hash, then block). */
export async function fetchBlocks(url: string, head: number, count = 3): Promise<RpcResult<BlockInfo[]>> {
  const heights = Array.from({ length: Math.min(count, head + 1) }, (_, i) => head - i);
  const blocks: BlockInfo[] = [];
  for (const h of heights) {
    const hashR = await rpcCallRaw(url, "chain_getBlockHash", [h]);
    if (hashR.state !== "ok") return { state: hashR.state, latencyMs: hashR.latencyMs, error: hashR.error };
    const hash = typeof hashR.data === "string" ? hashR.data : ((hashR.data as Envelope | null)?.result as string | undefined) ?? null;
    if (!hash) continue;
    const blockR = await rpcCallRaw(url, "chain_getBlock", [hash]);
    if (blockR.state !== "ok") continue;
    const b = (blockR.data as Envelope | null)?.result as { block?: { header?: { number?: string }; extrinsics?: string[] } } | null | undefined;
    const n = hexNum(b?.block?.header?.number);
    if (b && n !== null) blocks.push({ number: n, hash, time: null, txCount: Array.isArray(b.block?.extrinsics) ? b.block.extrinsics.length : 0 });
  }
  return { state: "ok", latencyMs: 0, data: blocks, via: blocked.has(hostOf(url)) ? "relay" : "direct" };
}
