/** Substrate JSON-RPC method catalog for the FLOP RPC console (methods verified against the live testnet). */
const PUBLIC_RPCS = ["https://testnet.flop.network"];

export type ParamKind = "block" | "hash" | "storageKey" | "bool" | "quantity" | "data" | "json";
export type ParamSpec = { key: string; label: string; kind: ParamKind; placeholder?: string; hint?: string; optional?: boolean; default?: string };
export type MethodSpec = {
  /** Catalog id; equals `method` except for presets built on eth_call. */
  id: string;
  group: string;
  method: string;
  description: string;
  params: ParamSpec[];
  note?: string;
  /** Turns validated, converted values into the positional params array. */
  build?: (v: Record<string, unknown>) => unknown[];
  /** Human reading of an ABI-encoded result, for the staking presets. */
  decode?: (result: unknown) => string | null;
};

export { PUBLIC_RPCS };
export const PUBLIC_RPC = PUBLIC_RPCS[0];
const POPULAR_METHODS = ["system_chain", "system_properties", "chain_getFinalizedHead", "chain_getBlockHash", "state_getRuntimeVersion", "state_getMetadata"];

const height: ParamSpec = { key: "height", label: "height", kind: "quantity", default: "", placeholder: "1116826", hint: "decimal block height" };
const at = (): ParamSpec => ({ key: "at", label: "at block hash", kind: "hash", default: "", placeholder: "0x… (32 bytes)", hint: "empty = latest", optional: true });
const hash = (label = "block hash"): ParamSpec => ({ key: "hash", label, kind: "hash", placeholder: "0x… (32 bytes)" });
const key = (): ParamSpec => ({ key: "key", label: "storage key", kind: "storageKey", default: "", placeholder: "0x26aa39…", hint: "0x-prefixed storage key" });

export const RPC_METHODS: MethodSpec[] = [
  // ── Chain identity ──
  { id: "system_chain", group: "Chain", method: "system_chain", description: "Chain name (FLOP Testnet)", params: [] },
  { id: "system_chainType", group: "Chain", method: "system_chainType", description: "Live, Local, Development…", params: [] },
  { id: "system_properties", group: "Chain", method: "system_properties", description: "Token symbol, decimals, SS58 prefix", params: [] },
  { id: "system_name", group: "Chain", method: "system_name", description: "Node implementation name", params: [] },
  { id: "system_version", group: "Chain", method: "system_version", description: "Node version", params: [] },
  { id: "system_health", group: "Chain", method: "system_health", description: "Peers and sync status", params: [] },
  { id: "system_peers", group: "Chain", method: "system_peers", description: "Connected peers", params: [] },
  { id: "system_nodeRoles", group: "Chain", method: "system_nodeRoles", description: "Roles this node plays", params: [] },
  { id: "rpc_methods", group: "Chain", method: "rpc_methods", description: "Every method this node serves", params: [] },
  // ── Blocks and finality ──
  { id: "chain_getBlockHash", group: "Blocks", method: "chain_getBlockHash", description: "Hash of a block height", params: [height] },
  { id: "chain_getHead", group: "Blocks", method: "chain_getHead", description: "Hash of the best block", params: [] },
  { id: "chain_getFinalizedHead", group: "Blocks", method: "chain_getFinalizedHead", description: "Hash of the finalized head", params: [] },
  { id: "chain_getHeader", group: "Blocks", method: "chain_getHeader", description: "Header of a block", params: [hash()] },
  { id: "chain_getBlock", group: "Blocks", method: "chain_getBlock", description: "Block with its raw extrinsics", params: [hash()] },
  // ── State and metadata ──
  { id: "state_getRuntimeVersion", group: "State", method: "state_getRuntimeVersion", description: "Runtime spec/transaction version at a hash", params: [at()] },
  { id: "state_getMetadata", group: "State", method: "state_getMetadata", description: "Full runtime metadata (large response)", params: [at()], note: "The SCALE metadata behind this explorer's decoding." },
  { id: "state_getStorage", group: "State", method: "state_getStorage", description: "Storage value at a key", params: [key(), at()] },
  { id: "state_getStorageAt", group: "State", method: "state_getStorageAt", description: "Storage value at a key, at a block hash", params: [key(), hash("at block hash")] },
  { id: "state_getStorageHash", group: "State", method: "state_getStorageHash", description: "Blake2 hash of a storage value", params: [key(), at()] },
  { id: "state_getStorageSize", group: "State", method: "state_getStorageSize", description: "Size of a storage value", params: [key(), at()] },
  { id: "state_getKeysPaged", group: "State", method: "state_getKeysPaged", description: "Page through storage keys after a prefix", params: [key(), { key: "count", label: "page size", kind: "quantity", default: "10", placeholder: "10" }, { key: "startKey", label: "start key", kind: "storageKey", default: "", placeholder: "optional", optional: true }, at()] },
  { id: "state_queryStorageAt", group: "State", method: "state_queryStorageAt", description: "Historical values for keys at a hash", params: [{ key: "keys", label: "keys", kind: "json", default: "[]", hint: "JSON array of keys" }, at()] },
  { id: "state_call", group: "State", method: "state_call", description: "Execute a runtime call at a hash", params: [{ key: "method", label: "call name", kind: "data", default: "0x", placeholder: "0x…" }, { key: "data", label: "call data", kind: "data", default: "0x", placeholder: "0x…" }, at()] },
  // ── Mempool and payment ──
  { id: "author_pendingExtrinsics", group: "Mempool", method: "author_pendingExtrinsics", description: "Extrinsics awaiting inclusion", params: [] },
  { id: "payment_queryInfo", group: "Payment", method: "payment_queryInfo", description: "Weight or fee estimate for an extrinsic", params: [{ key: "ext", label: "extrinsic (hex)", kind: "data", default: "0x", placeholder: "0x…" }, at()] },
  { id: "payment_queryFeeDetails", group: "Payment", method: "payment_queryFeeDetails", description: "Detailed fee breakdown for an extrinsic", params: [{ key: "ext", label: "extrinsic (hex)", kind: "data", default: "0x", placeholder: "0x…" }, at()] },
  // ── Archive ──
  { id: "archive_v1_finalizedHeight", group: "Archive", method: "archive_v1_finalizedHeight", description: "Highest finalized height the archive serves", params: [] },
  { id: "archive_v1_genesisHash", group: "Archive", method: "archive_v1_genesisHash", description: "Genesis hash", params: [] },
  { id: "archive_v1_hashByHeight", group: "Archive", method: "archive_v1_hashByHeight", description: "Hash for a height from the archive", params: [height] },
  { id: "archive_v1_header", group: "Archive", method: "archive_v1_header", description: "Header by hash", params: [hash()] },
  // ── FLOP compute surface (verified live) ──
  { id: "hasStation_checkHTLCStatus", group: "FLOP compute", method: "hasStation_checkHTLCStatus", description: "HTLC status (HasStation offchain surface)", params: [{ key: "params", label: "params", kind: "json", default: "[]", hint: "JSON array" }] },
  { id: "hasStation_getHtlcByHashLock", group: "FLOP compute", method: "hasStation_getHtlcByHashLock", description: "HTLC record by hash lock", params: [{ key: "params", label: "params", kind: "json", default: "[]", hint: "JSON array" }] },
  { id: "aggregate_statementPath", group: "FLOP compute", method: "aggregate_statementPath", description: "Aggregate statement path", params: [{ key: "params", label: "params", kind: "json", default: "[]", hint: "JSON array" }] },
  { id: "vk_hash_sp1", group: "FLOP compute", method: "vk_hash_sp1", description: "SP1 verification key hash", params: [] },
  { id: "vk_hash_risc0", group: "FLOP compute", method: "vk_hash_risc0", description: "RISC Zero verification key hash", params: [] },
  { id: "vk_hash_groth16", group: "FLOP compute", method: "vk_hash_groth16", description: "Groth16 verification key hash", params: [] },
  { id: "vk_hash_plonky2", group: "FLOP compute", method: "vk_hash_plonky2", description: "Plonky2 verification key hash", params: [] },
  { id: "vk_hash_fflonk", group: "FLOP compute", method: "vk_hash_fflonk", description: "FFlonk verification key hash", params: [] },
  { id: "vk_hash_ultrahonk", group: "FLOP compute", method: "vk_hash_ultrahonk", description: "Ultrahonk verification key hash", params: [] },
  { id: "vk_hash_ultraplonk", group: "FLOP compute", method: "vk_hash_ultraplonk", description: "Ultraplonk verification key hash", params: [] },
  { id: "vk_hash_ezkl", group: "FLOP compute", method: "vk_hash_ezkl", description: "EZKL verification key hash", params: [] },
];

export const RPC_CATEGORIES: Record<string, string[] | null> = { Popular: null, Chain: ["Chain"], Blocks: ["Blocks"], State: ["State"], Mempool: ["Mempool"], Payment: ["Payment"], Archive: ["Archive"], "FLOP compute": ["FLOP compute"], All: [] };
export const findMethod = (id: string | null | undefined) => RPC_METHODS.find(m => m.id === id) ?? null;
export const methodTitle = (m: MethodSpec) => m.method;

export function methodList(category: string, query: string) {
  const q = query.trim().toLowerCase();
  return RPC_METHODS.filter(m => (q || category === "All" || (category === "Popular" ? POPULAR_METHODS.includes(m.id) : RPC_CATEGORIES[category]?.includes(m.group))) && (!q || `${m.id} ${m.method} ${m.description}`.toLowerCase().includes(q)));
}

export function normalizeEndpoint(raw: string): { url: string; error?: never } | { error: string; url?: never } {
  try {
    const url = new URL(raw.trim());
    if (!["http:", "https:"].includes(url.protocol)) return { error: "Use an HTTP or HTTPS JSON-RPC endpoint." };
    if (url.username || url.password) return { error: "Enter an endpoint without embedded credentials." };
    if (url.hash) return { error: "Enter the RPC URL without a fragment." };
    return { url: url.toString().replace(/\/+$/, "") };
  } catch { return { error: "Enter a valid RPC endpoint URL." }; }
}

/** Substrate has no block tags; heights are used directly. */
const TAGS: string[] = [];
const toHex = (v: string) => `0x${BigInt(v).toString(16)}`;
const isNum = (v: string) => /^\d+$/.test(v) || /^0x[0-9a-f]+$/i.test(v);

/** Validate one field and convert it to its JSON-RPC form. */
function convert(p: ParamSpec, raw: string): { value: unknown; error?: never } | { error: string; value?: never } {
  const v = raw.trim();
  switch (p.kind) {
    case "block": return TAGS.includes(v.toLowerCase()) ? { value: v.toLowerCase() } : isNum(v) ? { value: toHex(v) } : { error: `${p.label} must be a block height or one of ${TAGS.join(", ")}.` };
    case "quantity": return isNum(v) ? { value: toHex(v) } : { error: `${p.label} must be a non-negative integer (decimal or 0x hex).` };
    case "storageKey": return /^0x([0-9a-fA-F]{2})*$/.test(v) ? { value: v } : { error: `${p.label} must be 0x-prefixed hex with whole bytes.` };
    case "hash": return /^0x[0-9a-fA-F]{64}$/.test(v) ? { value: v } : { error: `${p.label} must be a 0x-prefixed 32-byte hash.` };
    case "data": return /^0x([0-9a-fA-F]{2})*$/.test(v) ? { value: v } : { error: `${p.label} must be 0x-prefixed hex with whole bytes.` };
    case "bool": return v === "true" || v === "false" ? { value: v === "true" } : { error: `${p.label} must be true or false.` };
    case "json": try { return { value: JSON.parse(v) }; } catch { return { error: `${p.label} must be valid JSON.` }; }
  }
}

/** Positional params array from form values (blank fields fall back to defaults). */
export function compileParams(method: MethodSpec, values: Record<string, string>, raw: string | null = null): { params: unknown[]; error?: never } | { error: string; params?: never } {
  if (raw !== null) {
    try { const parsed: unknown = JSON.parse(raw); return Array.isArray(parsed) ? { params: parsed } : { error: "Raw parameters must be a JSON array." }; }
    catch { return { error: "Enter valid JSON parameters." }; }
  }
  const converted: Record<string, unknown> = {};
  for (const p of method.params) {
    const value = (values[p.key] ?? "").trim() || p.default || "";
    if (!value) { if (p.optional) continue; return { error: `${p.label} is required for ${methodTitle(method)}.` }; }
    const c = convert(p, value);
    if (c.error !== undefined) return { error: c.error };
    converted[p.key] = c.value;
  }
  if (method.build) return { params: method.build(converted) };
  const params = method.params.map(p => converted[p.key]);
  while (params.length && params[params.length - 1] === undefined) params.pop();
  return params.includes(undefined) ? { error: "Fill optional fields in order, or use raw JSON." } : { params };
}

/** Map a raw params array back to fields; null when it can't be represented. */
export function formFromRaw(method: MethodSpec, raw: string): Record<string, string> | null {
  if (method.build) return null;
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return null; }
  if (!Array.isArray(parsed) || parsed.length > method.params.length) return null;
  const out: Record<string, string> = {};
  method.params.forEach((p, i) => {
    const v = parsed[i];
    if (v === undefined) return;
    out[p.key] = p.kind === "json" ? JSON.stringify(v) : (p.kind === "block" || p.kind === "quantity") && typeof v === "string" && /^0x[0-9a-f]+$/i.test(v) ? BigInt(v).toString() : String(v);
  });
  return out;
}

export function curlCommand(url: string, body: unknown): string {
  const quote = (value: string) => "'" + value.replace(/'/g, "'\\''") + "'";
  return `curl -s -X POST ${quote(url)} \\\n  -H 'content-type: application/json' \\\n  --data ${quote(JSON.stringify(body))}`;
}
