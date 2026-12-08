/** Typed client for the Sentinel Explorer REST API. Shapes mirror packages/api. */

/**
 * Drives which variant every panel renders. `dberror` is synthesised in the
 * client when the API itself is unreachable.
 */
export type SystemState = "normal" | "loading" | "empty" | "stopped" | "dberror" | "backfill";

export type Source = "db";

export type RpcStatus = { url: string; healthy: boolean; benchedUntil: number; lastError: string | null; latencyMs: number | null };

export type IngestionGap = { from_height: number; to_height: number; reason: string; created_at: string };

/** /api/v1/stats — the chain + indexer snapshot every page reads. */
export type Network = {
  genesis: string | null;
  indexed_head: number | null;
  chain_finalized: number | null;
  lag_blocks: number | null;
  indexer_updated_at: string | null;
  active_rpc: string | null;
  earliest_indexed: number | null;
  earliest_indexed_time: string | null;
  latest_block_time: string | null;
  blocks_indexed: number;
  backfill_target: number | null;
  backfill_remaining: number | null;
  avg_block_time_ms: number | null;
  blocks_24h: number;
  exts_24h: number;
  events_24h: number;
  signers_24h: number;
  gaps: IngestionGap[];
  recent_minutes: { t: string; blocks: number; exts: number }[];
  observed_at: string;
  note: string;
};

export type Block = {
  height: number;
  hash: string;
  parent_hash: string;
  state_root: string;
  extrinsics_root: string;
  timestamp_ms: number | null;
  time: string | null;
  spec_version: number;
  extrinsic_count: number;
  event_count: number;
  ingested_at?: string;
};

export type Extrinsic = {
  height: number;
  ext_index: number;
  block_hash: string;
  time: string | null;
  section: string;
  method: string;
  is_signed: boolean;
  signer: string | null;
  signer_pubkey: string | null;
  signature_type: string | null;
  tip: string | null;
  args: Record<string, unknown> | null;
  success: boolean | null;
};

export type ChainEvent = {
  height: number;
  event_index: number;
  block_hash: string;
  time: string | null;
  section: string;
  method: string;
  phase: string | null;
  ext_index: number | null;
  data: unknown;
};

export type Account = {
  address: string;
  pubkey: string | null;
  first_seen_height: number | null;
  last_seen_height: number | null;
  ext_count: number;
  nonce: number | null;
  free: string | null;
  reserved: string | null;
  total: string | null;
  roles: string[] | null;
  balance_checked_height: number | null;
  updatedAt?: string;
};

export type AccountView = {
  source: Source;
  account: Account;
  recent_extrinsics: Extrinsic[];
  activity: { sent_capped: number; count_cap: number };
  channels: { payer_channels: number; provider_channels: number; escrow_planck: string };
  note: string;
};

export type Offer = {
  id: number;
  provider: string;
  model_hash: string | null;
  terms: Record<string, unknown> | null;
  signature_valid: boolean | null;
  signature_type: string | null;
  expires_at: string | null;
  source: string;
  first_observed_at: string;
  last_observed_at: string;
};

export type MarketCoverage = {
  offers_seen: number;
  providers_advertising: number;
  models_advertised: number;
  providers_seen: number;
  providers_settling: number;
  channels_opened: number;
  offers_live: number;
  last_offer_observed_at: string | null;
};

export type Provider = {
  address: string;
  first_seen_height: number | null;
  registered_height: number | null;
  declared_vram_gb: number | null;
  declared_gpus: number | null;
  calibration: Record<string, unknown> | null;
  calibration_height: number | null;
  status: string;
  last_offer_at: string | null;
  settlement_count: number;
  last_settlement_height: number | null;
  live_offers?: number;
};

export type ProviderView = {
  provider: Provider & { registration: Record<string, unknown> | null; updatedAt: string };
  offers: Offer[];
  channels: Channel[];
  settlements: Settlement[];
};

export type Model = {
  model_hash: string;
  name: string | null;
  repo: string | null;
  revision: string | null;
  precision: string | null;
  first_seen_at: string;
  last_seen_at: string;
  providers_advertising?: number;
  live_offers?: number;
};

export type ModelView = { model: Model; offers: Offer[] };

export type Channel = {
  channel_id: string;
  payer: string | null;
  provider: string | null;
  model_hash: string | null;
  opened_height: number | null;
  opened_at: string | null;
  escrow_planck: string | null;
  max_turns: number | null;
  max_duration_secs: number | null;
  status: string | null;
  closed_height: number | null;
  closed_at: string | null;
};

export type Settlement = {
  id?: number;
  channel_id: string;
  kind: string;
  amount_planck: string;
  height: number;
  time: string | null;
  section: string | null;
  method: string | null;
};

export type ObservatoryEndpoint = {
  id: number;
  label: string;
  kind: string;
  url: string;
  enabled: boolean;
  probes: number;
  ok: number;
  failed: number;
  uptime_pct: number | null;
  p_avg_latency: number | null;
  max_latency: number | null;
  last_probe: string | null;
};

export type ObservatoryOverview = {
  window_hours: number;
  endpoints: ObservatoryEndpoint[];
  open_incidents: { id: number; title: string; severity: string; started_at: string; ended_at: string | null; source_url: string | null }[];
  indexer: { head: number | null; chain_finalized: number | null; lag: number | null; updated_at: string | null };
  note: string;
};

export type Observation = {
  observed_at: string;
  ok: boolean;
  latency_ms: number | null;
  method: string | null;
  detail: unknown;
  label: string;
  kind: string;
};

export type Report = {
  id: number;
  title: string;
  body: string;
  entities: { type: string; id: string; label?: string }[] | null;
  evidence: { kind: string; locator: string; observedAt?: string }[] | null;
  confidence: string | null;
  published_at: string;
};

export type Endpoint = {
  url: string;
  healthy: boolean;
  latency_ms: number | null;
  height: number | null;
  client: string | null;
  error: string | null;
  priority: number;
  used_by_indexer: boolean;
};

export type EndpointList = {
  indexer_rpc: string | null;
  chain_finalized: number | null;
  endpoints: Endpoint[];
  api_rpc: RpcStatus[];
};

export type Config = {
  chain: {
    name: string;
    spec_name: string | null;
    genesis_hash: string | null;
    currency: { symbol: string; decimals: number };
    ss58_prefix: number;
  };
  rpc_endpoints: string[];
  indexer: { head: string; retain_hours: number; backfill_depth: number | string; database: string };
  features: { full_history: boolean };
};

export type SearchResult = { type: "block" | "account" | "channel" | "call"; id: string };

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function get<T>(path: string, timeoutMs = 15_000): Promise<T> {
  const r = await fetch(path, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(timeoutMs) });
  if (!r.ok) {
    let detail = `${r.status}`;
    try {
      const body = (await r.json()) as { error?: string };
      if (body?.error) detail = body.error;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(detail, r.status);
  }
  return r.json() as Promise<T>;
}

export const getNetwork = () => get<Network>("/api/v1/stats");
export const getBlocks = (limit = 25, before?: number) =>
  get<{ source: Source; blocks: Block[] }>(`/api/v1/blocks?limit=${limit}${before ? `&before=${before}` : ""}`);
export const getBlock = (id: number | string) =>
  get<{ source: Source; block: Block; extrinsics: Extrinsic[]; events: ChainEvent[] }>(
    `/api/v1/blocks/${encodeURIComponent(String(id))}`,
  );
/** `before` is the "height:extIndex" cursor of the previous page's last row. */
export const getExtrinsics = (limit = 25, opts: { before?: string; signer?: string; section?: string; method?: string } = {}) => {
  const q = new URLSearchParams({ limit: String(limit) });
  if (opts.before) q.set("before", opts.before);
  if (opts.signer) q.set("signer", opts.signer);
  if (opts.section) q.set("section", opts.section);
  if (opts.method) q.set("method", opts.method);
  return get<{ source: Source; extrinsics: Extrinsic[] }>(`/api/v1/extrinsics?${q}`);
};
export const getExtrinsic = (height: number, extIndex: number) =>
  get<{ source: Source; extrinsic: Extrinsic; events: ChainEvent[] }>(
    `/api/v1/extrinsics/${encodeURIComponent(`${height}:${extIndex}`)}`,
  );
export const getEvents = (limit = 25, opts: { before?: string; section?: string; method?: string; signer?: string } = {}) => {
  const q = new URLSearchParams({ limit: String(limit) });
  if (opts.before) q.set("before", opts.before);
  if (opts.section) q.set("section", opts.section);
  if (opts.method) q.set("method", opts.method);
  if (opts.signer) q.set("signer", opts.signer);
  return get<{ source: Source; events: ChainEvent[] }>(`/api/v1/events?${q}`);
};
export const getAccount = (address: string) => get<AccountView>(`/api/v1/accounts/${encodeURIComponent(address)}`);
export const getMarket = () => get<{ coverage: MarketCoverage; offers: Offer[]; note: string }>("/api/v1/compute/market");
export const getProviders = (limit = 25) => get<{ providers: Provider[]; note: string }>(`/api/v1/compute/providers?limit=${limit}`);
export const getProvider = (address: string) => get<ProviderView>(`/api/v1/compute/providers/${encodeURIComponent(address)}`);
export const getModels = (limit = 25) => get<{ models: Model[]; note: string }>(`/api/v1/compute/models?limit=${limit}`);
export const getModel = (hash: string) => get<ModelView>(`/api/v1/compute/models/${encodeURIComponent(hash)}`);
export const getChannels = (limit = 25, status?: string) =>
  get<{ channels: Channel[]; note: string }>(`/api/v1/channels?limit=${limit}${status ? `&status=${status}` : ""}`);
export const getChannel = (id: string) =>
  get<{ channel: Channel; settlements: Settlement[]; note: string }>(`/api/v1/channels/${encodeURIComponent(id)}`);
export const getSettlements = (limit = 25, kind?: string) =>
  get<{ settlements: Settlement[]; note: string }>(`/api/v1/settlements?limit=${limit}${kind ? `&kind=${kind}` : ""}`);
export const getObservatory = (hours = 24) => get<ObservatoryOverview>(`/api/v1/observatory/overview?hours=${hours}`);
export const getObservatoryHistory = (endpoint: number, hours = 24, limit = 100) =>
  get<{ window_hours: number; observations: Observation[] }>(
    `/api/v1/observatory/history?endpoint=${endpoint}&hours=${hours}&limit=${limit}`,
  );
export const getIncidents = (openOnly = true) => get<{ incidents: unknown[]; open_only: boolean }>(`/api/v1/incidents${openOnly ? "" : "?open=false"}`);
export const getReports = () => get<{ reports: Report[] }>("/api/v1/reports");
export const getReport = (id: number) => get<{ report: Report; note: string }>(`/api/v1/reports/${id}`);
export const getEndpoints = () => get<EndpointList>("/api/v1/endpoints");
export const getConfig = () => get<Config>("/api/v1/config");
export const search = (q: string) => get<SearchResult>(`/api/v1/search?q=${encodeURIComponent(q)}`);