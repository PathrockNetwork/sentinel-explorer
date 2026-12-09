/** Helpers for the API reference page. The endpoint list itself is the shared catalog. */
import { API_BASE, API_CATEGORIES, API_ENDPOINTS, type ApiEndpoint, type ApiParameter } from "@sentinel-explorer/core/apiCatalog";

export { API_BASE, API_CATEGORIES, API_ENDPOINTS };
export type { ApiEndpoint, ApiParameter };

const SS58 = /^5[1-9A-HJ-NP-Za-km-z]{47}$/;
const HASH = /^0x[0-9a-fA-F]{64}$/;

/** What a well-formed value looks like for this chain, by parameter name and route. */
export function paramPattern(name: string, path: string): RegExp | null {
  if (name === "address") return SS58;
  if (name === "hash" || name === "key" || name === "channelId") return HASH;
  // `id` means whatever the route identifies: a block, a channel, or a database row.
  if (name === "id") {
    if (path.startsWith("/api/v1/blocks/")) return /^(\d+|0x[0-9a-fA-F]{64})$/;
    if (path.startsWith("/api/v1/channels/")) return HASH;
    return /^\d+$/;
  }
  if (name === "endpoint") return /^\d+$/;
  if (name === "ref") return /^((\d+)|(0x[0-9a-fA-F]{64})):\d+$/;
  return null;
}

const describe = (pattern: RegExp): string =>
  pattern === SS58 ? "an SS58 address" : pattern === HASH ? "a 0x-prefixed 32-byte hash" : pattern.source.startsWith("(\\d+|0x") ? "a block height or a 0x block hash" : pattern.source.includes(":") ? "<height>:<index>" : "a number";

/** Endpoints of a category, or matching a search across every field. */
export function filterApiEndpoints(category: string, search: string): ApiEndpoint[] {
  const q = search.trim().toLowerCase();
  return API_ENDPOINTS.filter((e) =>
    q
      ? `${e.method} ${e.path} ${e.title} ${e.description} ${e.response} ${e.tags.join(" ")}`.toLowerCase().includes(q)
      : category === "Overview"
        ? e.overview === true
        : e.category === category,
  );
}

export type CompiledRequest = { path: string; error?: never } | { error: string; path?: never };

/** Validate the form values and build the request path. */
export function apiRequestPath(endpoint: ApiEndpoint, values: Record<string, string>): CompiledRequest {
  let path = endpoint.path;
  const query = new URLSearchParams();
  for (const p of endpoint.parameters ?? []) {
    const raw = values[p.name] ?? "";
    const value = raw.trim();
    const optional = p.location === "query" && !p.required;
    if (!value) {
      if (optional) continue;
      return { error: `${p.name} is required.` };
    }
    // Identifier shape is checked wherever the parameter travels: path or query.
    const pattern = paramPattern(p.name, endpoint.path);
    if (pattern && !pattern.test(value)) return { error: `${p.name} must be ${describe(pattern)}.` };
    if (p.choices && !p.choices.includes(value)) return { error: `${p.name} must be one of ${p.choices.join(", ")}.` };
    if (p.min !== undefined && p.max !== undefined) {
      // A window may exceed the range and is clamped by the API; reject only what is not a whole number.
      if (!/^\d+$/.test(value)) return { error: `${p.name} must be a whole number.` };
      if (Number(value) < p.min) return { error: `${p.name} must be at least ${p.min}.` };
    }
    if (p.location === "path") path = path.replace(`:${p.name}`, encodeURIComponent(value));
    else if (value !== p.default) query.set(p.name, value);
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
  const preview = lines.slice(0, maxLines).map((line) => (line.length > 240 ? line.slice(0, 240) + "…" : line)).join("\n");
  return preview + (lines.length > maxLines ? `\n… ${lines.length - maxLines} more lines` : "");
}
