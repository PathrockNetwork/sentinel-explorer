/** Routes implemented by this explorer's REST API (packages/api), not upstream JSON-RPC methods. */
export type ApiParameter = { name: string; location: "path" | "query"; description: string; default?: string; min?: number; max?: number; choices?: string[]; pattern?: RegExp; required?: boolean };
export type ApiEndpoint = { id: string; method: "GET"; path: string; title: string; description: string; response: string; category: string; tags: string[]; overview?: boolean; parameters?: ApiParameter[]; binary?: boolean };

const limit: ApiParameter = { name: "limit", location: "query", default: "25", min: 1, max: 100, description: "Rows returned (1–100, default 25)." };
const before: ApiParameter = { name: "before", location: "query", description: "Cursor of the previous page's last row (height, or height:index for sub-block cursors)." };
const blockId: ApiParameter = { name: "id", location: "path", pattern: /^(\d+|0x[0-9a-fA-F]{64})$/, description: "Block number, or a 0x-prefixed 32-byte block hash." };

export const API_BASE = "/api/v1";
export const API_CATEGORIES = ["Overview", "Chain", "Compute", "Observatory", "Network", "Service"];
export const API_ENDPOINTS: ApiEndpoint[] = [
  { id: "stats", method: "GET", path: "/api/v1/stats", title: "Network snapshot", category: "Overview", overview: true, tags: ["network", "indexer"],
    description: "Finalized head, indexer freshness, lag, coverage and explicit unindexed gaps. Metrics describe the indexed finalized window, not live chain state.",
    response: "genesis, indexed_head, chain_finalized, lag_blocks, avg_block_time_ms, blocks_24h, exts_24h, events_24h, signers_24h, gaps[], recent_minutes[], backfill_target, note" },
  { id: "blocks", method: "GET", path: "/api/v1/blocks", title: "Recent blocks", category: "Chain", tags: ["blocks", "pagination"],
    description: "Finalized blocks, newest first, descending from an optional cursor height.",
    response: "blocks[] { height, hash, parent_hash, state_root, extrinsics_root, timestamp_ms, time, spec_version, extrinsic_count, event_count }",
    parameters: [limit, before] },
  { id: "block", method: "GET", path: "/api/v1/blocks/:id", title: "Block detail", category: "Chain", tags: ["blocks"],
    description: "One finalized block with its decoded extrinsics and events. Only indexed history answers; anything older returns 404, never a guess.",
    response: "block, extrinsics[], events[]",
    parameters: [blockId] },
  { id: "extrinsics", method: "GET", path: "/api/v1/extrinsics", title: "Extrinsics", category: "Chain", tags: ["extrinsics", "filters"],
    description: "Decoded finalized extrinsics, newest first, filterable by signer (SS58) and section.method call. Cursor paging by height:extIndex.",
    response: "extrinsics[] { height, ext_index, section, method, is_signed, signer, tip, args, success }",
    parameters: [limit, { name: "signer", location: "query", description: "SS58 address filter." }, { name: "section", location: "query", description: "Pallet section filter." }, { name: "method", location: "query", description: "Call filter with section." }, { name: "before", location: "query", description: "Cursor height:extIndex of the previous page's last row." }] },
  { id: "extrinsic", method: "GET", path: "/api/v1/extrinsics/:ref", title: "Extrinsic detail", category: "Chain", tags: ["extrinsics"],
    description: "One decoded extrinsic and its events, by composite ref.",
    response: "extrinsic, events[]",
    parameters: [{ name: "ref", location: "path", required: true, pattern: /^(\d+|0x[0-9a-fA-F]{64}):\d+$/, description: "<height>:<extIndex> or <blockHash>:<extIndex>." }] },
  { id: "events", method: "GET", path: "/api/v1/events", title: "Events", category: "Chain", tags: ["events", "filters"],
    description: "Decoded finalized events, filterable by section.method and signer. Cursor paging by height:eventIndex.",
    response: "events[] { height, event_index, section, method, phase, ext_index, data }",
    parameters: [limit, { name: "section", location: "query", description: "Pallet section filter." }, { name: "method", location: "query", description: "Event filter with section." }, { name: "signer", location: "query", description: "Events of extrinsics signed by this account." }, { name: "before", location: "query", description: "Cursor height:eventIndex." }] },
  { id: "account", method: "GET", path: "/api/v1/accounts/:address", title: "Account", category: "Chain", tags: ["accounts"],
    description: "Observed activity of a paying account: caps, roles inferred from activity, compute participation. Roles are not registered identity claims.",
    response: "account, recent_extrinsics[], activity, channels",
    parameters: [{ name: "address", location: "path", required: true, pattern: /^5[1-9A-HJ-NP-Za-km-z]{47}$/, description: "SS58 address (prefix 42)." }] },
  { id: "search", method: "GET", path: "/api/v1/search", title: "Search", category: "Chain", tags: ["search"],
    description: "Resolve free text to a page: height, 0x hash (block or channel), SS58 address, or section.method call. Never an unindexed guess.",
    response: "{ type: block | account | channel | call, id }",
    parameters: [{ name: "q", location: "query", required: true, description: "Free-text query." }] },
  { id: "market", method: "GET", path: "/api/v1/compute/market", title: "Compute market", category: "Compute", overview: true, tags: ["compute", "offers"],
    description: "Measured coverage of signed offers: counts of what this explorer observed — a lower bound on the market, not the network's size.",
    response: "coverage { offers_seen, offers_live, providers_advertising, models_advertised, providers_seen, providers_settling, channels_opened, last_offer_observed_at }, offers[], note" },
  { id: "providers", method: "GET", path: "/api/v1/compute/providers", title: "Miners", category: "Compute", tags: ["compute", "miners"],
    description: "Provider records ordered by observed settlements. Statuses distinguish populations (seen/advertising/settling) — not ranks.",
    response: "providers[], note",
    parameters: [limit] },
  { id: "provider", method: "GET", path: "/api/v1/compute/providers/:address", title: "Miner detail", category: "Compute", tags: ["compute", "miners"],
    description: "One provider: declarations, calibration, offers, channels and settlements. Declared hardware is a claim, not verified utilization.",
    response: "provider, offers[], channels[], settlements[]",
    parameters: [{ name: "address", location: "path", required: true, pattern: /^5[1-9A-HJ-NP-Za-km-z]{47}$/, description: "SS58 address." }] },
  { id: "models", method: "GET", path: "/api/v1/compute/models", title: "Models", category: "Compute", tags: ["compute", "models"],
    description: "Advertised model catalog as observed — not every registered model is served, and the catalog is not the whole network.",
    response: "models[] { model_hash, name, precision, providers_advertising, live_offers }, note",
    parameters: [limit] },
  { id: "model", method: "GET", path: "/api/v1/compute/models/:hash", title: "Model detail", category: "Compute", tags: ["compute", "models"],
    description: "One model with its observed offers.",
    response: "model, offers[]",
    parameters: [{ name: "hash", location: "path", required: true, pattern: /^0x[0-9a-fA-F]{64}$/, description: "0x model hash." }] },
  { id: "channels", method: "GET", path: "/api/v1/channels", title: "Sessions (channels)", category: "Compute", tags: ["compute", "channels"],
    description: "The observable economic lifecycle of inference sessions — opening, escrow, settlement, closure. Not the AI execution trace.",
    response: "channels[] { channel_id, payer, provider, model_hash, escrow_planck, status }, note",
    parameters: [limit, { name: "status", location: "query", description: "Filter by status (open, settled, refunded, expired)." }] },
  { id: "channel", method: "GET", path: "/api/v1/channels/:id", title: "Session (channel) detail", category: "Compute", tags: ["compute", "channels"],
    description: "One channel with its settlements. Escrow is locked value, not spend; payments appear in settlements. A channel may cover many turns.",
    response: "channel, settlements[], note",
    parameters: [{ name: "id", location: "path", required: true, pattern: /^0x[0-9a-fA-F]{64}$/, description: "0x channel id." }] },
  { id: "settlements", method: "GET", path: "/api/v1/settlements", title: "Settlements", category: "Compute", tags: ["compute", "settlements"],
    description: "Payments and refunds as recorded on chain. Escrow locking lives on the channel and is not counted here.",
    response: "settlements[] { channel_id, kind, amount_planck, height, time, section, method }, note",
    parameters: [limit, { name: "kind", location: "query", description: "payment | refund | reward." }] },
  { id: "observatory", method: "GET", path: "/api/v1/observatory/overview", title: "Observatory overview", category: "Observatory", overview: true, tags: ["observatory", "health"],
    description: "Per-endpoint uptime, latency and probe counts over a stated window, plus open incidents and indexer lag. Endpoints with no probes in-window report nulls, never 100%.",
    response: "endpoints[] { label, kind, probes, ok, failed, uptime_pct, p_avg_latency, max_latency, last_probe }, open_incidents[], indexer, note",
    parameters: [{ name: "hours", location: "query", default: "24", min: 1, max: 168, description: "Observation window in hours (1–168)." }] },
  { id: "observatory-history", method: "GET", path: "/api/v1/observatory/history", title: "Observation history", category: "Observatory", tags: ["observatory", "health"],
    description: "Raw probe history for one endpoint, most recent first.",
    response: "observations[] { observed_at, ok, latency_ms, method, detail }",
    parameters: [{ name: "endpoint", location: "query", required: true, description: "Endpoint id (from the overview list)." }, { name: "hours", location: "query", default: "24", min: 1, max: 168, description: "Observation window in hours (1–168)." }, limit] },
  { id: "incidents", method: "GET", path: "/api/v1/incidents", title: "Incidents", category: "Observatory", tags: ["observatory", "incidents"],
    description: "Recorded outages and notable events; open only by default.",
    response: "incidents[] { title, severity, started_at, ended_at, source_url }" },
  { id: "reports", method: "GET", path: "/api/v1/reports", title: "Intelligence reports", category: "Observatory", overview: true, tags: ["intelligence", "reports"],
    description: "Evidence-linked reports published by Sentinel agents or humans. Bodies are analysis; evidence carries the underlying observations.",
    response: "reports[] { title, entities, evidence, confidence, published_at }" },
  { id: "report", method: "GET", path: "/api/v1/reports/:id", title: "Report detail", category: "Observatory", tags: ["intelligence", "reports"],
    description: "One report with its entities and evidence references.",
    response: "report, note",
    parameters: [{ name: "id", location: "path", required: true, pattern: /^\d+$/, description: "Report id." }] },
  { id: "endpoints", method: "GET", path: "/api/v1/endpoints", title: "RPC endpoint health", category: "Network", tags: ["network", "rpc"],
    description: "Server-side probe of each configured RPC endpoint (system_chain, finalized head), cached for 15 seconds. Healthy means the expected chain identity answered.",
    response: "endpoints[] { url, healthy, latency_ms, height, client, error, priority, used_by_indexer }, api_rpc[]" },
  { id: "config", method: "GET", path: "/api/v1/config", title: "Deployment configuration", category: "Network", tags: ["network", "configuration"],
    description: "Chain identity (from the indexed networks row), configured RPC endpoints (redacted), indexer retention/backfill, and available features.",
    response: "chain { name, spec_name, genesis_hash, currency, ss58_prefix }, rpc_endpoints[], indexer, features" },
  { id: "health", method: "GET", path: "/health", title: "Service health", category: "Service", tags: ["service"],
    description: "Liveness of the API process (select 1).",
    response: "{ ok: true }" },
  { id: "version", method: "GET", path: "/api/v1/version", title: "Bundle version", category: "Service", tags: ["service"],
    description: "Which web bundle is deployed, so long-lived tabs can offer a reload.",
    response: "{ web: string | null }" },
];

export function filterApiEndpoints(category: string, search: string): ApiEndpoint[] {
  const q = search.trim().toLowerCase();
  return API_ENDPOINTS.filter(e => (q ? `${e.method} ${e.path} ${e.title} ${e.description} ${e.response} ${e.tags.join(" ")}`.toLowerCase().includes(q) : category === "Overview" ? e.overview : e.category === category));
}
export function apiRequestPath(endpoint: ApiEndpoint, values: Record<string, string>): { path: string; error?: never } | { error: string; path?: never } {
  let path = endpoint.path;
  const query = new URLSearchParams();
  for (const p of endpoint.parameters ?? []) {
    const value = (values[p.name] ?? p.default ?? "").trim();
    if (!value && p.location === "query" && !p.required) continue;
    if (!value) return { error: `${p.name} is required.` };
    if (p.pattern && !p.pattern.test(value)) return { error: `${p.name}: ${p.description}` };
    if (p.choices && !p.choices.includes(value)) return { error: `${p.name} must be ${p.choices.join(", ")}.` };
    if (p.min !== undefined && (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < p.min || Number(value) > p.max!)) return { error: `${p.name} must be a whole number between ${p.min.toLocaleString("en-US")} and ${p.max!.toLocaleString("en-US")}.` };
    if (p.location === "path") path = path.replace(`:${p.name}`, encodeURIComponent(value)); else query.set(p.name, value);
  }
  const qs = query.toString();
  return { path: path + (qs ? `?${qs}` : "") };
}
export function apiCurl(origin: string, path: string): string {
  const quote = (value: string) => "'" + value.replace(/'/g, "'\\''") + "'";
  return `curl --request GET \\\n  --url ${quote(origin + path)} \\\n  --header 'Accept: application/json'`;
}
/** Preview only: copying always uses the untouched response. */
export function apiPreview(body: string, maxLines = 7): string {
  const lines = body.split("\n");
  const preview = lines.slice(0, maxLines).map(line => line.length > 240 ? line.slice(0, 240) + "…" : line).join("\n");
  return preview + (lines.length > maxLines ? `\n… ${lines.length - maxLines} more lines` : "");
}
