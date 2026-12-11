/** Typed client for the Sentinel Explorer REST API. Shapes mirror packages/api. */

/**
 * Drives which variant every panel renders. `dberror` is synthesised in the
 * client when the API itself is unreachable.
 */
export type SystemState = "normal" | "loading" | "empty" | "stopped" | "dberror" | "backfill";

export type Json = Record<string, unknown>;

export type RpcStatus = { url: string; healthy: boolean; benchedUntil: number; lastError: string | null; latencyMs: number | null };

/** A metric value with the definition it was computed under (`key@version`). */
export type Metric = { value: number | string | null; definition?: string; exact?: boolean; note?: string } & Record<string, unknown>;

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
  raw_window_from: number | null;
  avg_block_time_ms: number | null;
  blocks_24h: number;
  extrinsics_24h: number;
  events_24h: number;
  transfers_24h: number;
  fees_24h_planck: string;
  tips_24h_planck: string;
  paying_keys_24h: number;
  gaps: { from_height: number; to_height: number; reason: string; created_at: string }[];
  recent_minutes: { t: string; blocks: number; extrinsics: number }[];
  rpc: RpcStatus[];
  observed_at: string;
  definitions: Record<string, string>;
  note: string;
};

export type SeriesPoint = {
  hour: string; blocks: number; extrinsics: number; events: number; transfers: number; fees_planck: string; tips_planck: string; signers: number;
  channels_opened: number; channels_settled: number; channels_refunded: number; payment_planck: string; refund_planck: string;
  escrow_locked_planck: string; offers_accepted: number; offers_failed: number; payers: number; miners: number;
};
export type Series = { hours: number; bucket: "hour"; points: SeriesPoint[]; minutes?: { t: string; blocks: number; extrinsics: number }[]; definitions: Record<string, string>; note: string };

export type ComputeOverview = {
  window_hours: number;
  metrics: Record<string, Metric> & {
    escrow_locked: Metric & { channels?: number };
    paying_keys: Metric;
    miners_settling: Metric;
    offers_live: Metric & { providers_advertising?: number; models_advertised?: number };
    rewards_distributed: Metric & { by_kind?: Record<string, { planck: string; records: number }> };
  };
  populations: { providers_seen: number; registered: number; calibrated: number; blacklisted: number; advertising: number; registration_snapshot: RegistrationSnapshot; note: string };
  protocol_reported: {
    observed_at: string | null; height: number | null; total_miner_paid_planck: string | null; total_escrow_reserved_planck: string | null;
    total_refunded_planck: string | null; total_burned_planck: string | null; registered_miners: number | null; registered_models: number | null; note: string;
  };
  settlement_kinds: Record<string, { label: string; revenue: boolean; note: string }>;
  note: string;
};

export type RegistrationSnapshot = { complete: boolean; status: string; last_pass_finished_at: string | null; miners_read: number; providers_seen: number; registered_total: number | null };

export type Block = {
  height: number; hash: string; parent_hash: string; state_root: string; extrinsics_root: string; timestamp_ms: number | null; time: string | null;
  spec_version: number; extrinsic_count: number; event_count: number; fees_planck: string | null; tips_planck: string | null; transfers: number; signers: number; ingested_at?: string;
};

export type Extrinsic = {
  height: number; ext_index: number; block_hash: string; section: string; method: string; is_signed: boolean; signer: string | null; tip: string | null;
  args: Json | null; nested: { section: string; method: string; args: Json; nested: unknown[] }[] | null; success: boolean | null; error: string | null;
};

export type ChainEvent = { height: number; event_index: number; block_hash: string; section: string; method: string; phase: string | null; ext_index: number | null; data: Json };

export type BlockDetail = {
  block: Block; raw_retained: boolean; extrinsics: Extrinsic[]; events: ChainEvent[];
  event_kinds: { section: string; method: string; n: number }[]; events_truncated?: boolean; note?: string;
};

export type Transfer = { height: number; event_index: number; time: string | null; from_address: string; to_address: string; amount_planck: string };

export type AccountBalance = {
  exists: boolean; free_planck: string; reserved_planck: string; frozen_planck: string; nonce: number; read_at_height: number; source: string;
};

export type AccountActivity = {
  address: string; indexed: boolean; roles: string[];
  miner: {
    registered_height: number | null; self_stake_planck: string | null; delegated_stake_planck: string | null; commission_rate_ppm: number | null; is_active: boolean | null;
    benchmark_cap: Json | null; calibration_version: number | null; assurance_tier: string | null; attested_inventory: Json | null; blacklisted: boolean; note: string;
  } | null;
  extrinsics: { sent: number; capped: boolean; first_height: number | null; last_height: number | null; window_from: number | null };
  transfers: { sent: number; received: number; sent_planck: string; received_planck: string };
  channels: { as_payer: number; as_provider: number; payer_open: number; payer_escrow_locked_planck: string; distinct_providers: number };
  delegated_sessions: { role: string; counterparty: string; created_height: number | null; status: string | null; spent_planck: string; calls_executed: number }[];
  agent_identities: { agent_id: string; name: string | null; agent_type: string | null; status: string | null; verified_by: string | null; reputation_score: number | null; tasks_completed: number }[];
  rewards: { kind: string; n: number; planck: string }[];
  slashing: { scope: string; reason: string | null; amount_planck: string; height: number; method: string }[];
  voucher_issuance: { instrument: string; n: number; planck: string; first: number; last: number }[];
  note: string;
};

export type Offer = {
  offer_key: string; kind: string; provider: string; model_hash: string; precision: string; enclave_key: string; state: string; source: string;
  signature_valid: boolean | null; signature_method: string | null; acceptance_valid: boolean | null; expiry_block: number | null;
  first_seen_height: number | null; first_seen_at: string; last_seen_at: string; published_at: string | null; uses_accepted: number; uses_failed: number;
  registry_name: string | null; gateway_id: string | null; nonce: string;
  terms: { min_escrow_planck: string | null; max_turns: number; max_duration_blocks: number | null; reattest_every: number; capacity_hint: number; precision: string };
};

export type OfferList = {
  offers: Offer[];
  summary: { offers: number; providers: number; min_escrow_planck: string | null; median_escrow_planck: string | null; max_escrow_planck: string | null; turns: number[]; duration_blocks: number[]; capacity_hint: number[] } | null;
  note: string;
};
export type OfferMarket = { market: { model_hash: string; name: string; offers: number; providers: number; min_escrow_planck: string | null; median_escrow_planck: string | null; max_escrow_planck: string | null; max_turns: number; max_duration_blocks: number; nearest_expiry_block: number }[]; note: string };
export type OfferDetail = {
  offer: Offer; payload: Json; forward: Json | null; venue: Json | null; first_source: string;
  uses: { outcome: string; error: string | null; height: number; ext_index: number; time: string | null; channel_id: string | null; open_method: string | null; channel_status: string | null }[];
  verification: { miner_signature: string; acceptance: string };
  listed_facts: Json | null; note: string;
};

export type Channel = {
  channel_id: string; payer: string | null; provider: string | null; escrow_planck: string | null; open_method: string | null; model_hash: string | null;
  precision: string | null; max_turns: number | null; max_duration_blocks: number | null; settlement_class: string | null; status: string | null; opened_height: number | null; opened_at: string | null;
  closed_height: number | null; closed_at: string | null; settlement_kind: string | null; aggregate_gn: string | null; cooperative: boolean | null;
  refund_reason: string | null; evidence_count: number; turns_committed: number | null; offer_key: string | null;
};
export type ChannelList = { channels: Channel[]; counts_24h: Record<string, number>; note: string };
export type ChannelDetail = {
  channel: Channel & { kind: string | null; measured_root: string | null; agent_key: string | null; enclave_key: string | null; reattest_every: number | null; fee_profile: number | null; assurance_class: string | null; calibration: Json | null; forward: Json | null; ack_deadline_block: number | null; final_root: string | null; settlement_posted_height: number | null; challenge_end_block: number | null; cert_commitment: string | null; offer_nonce: string | null };
  timeline: { height: number; event_index: number; time: string | null; section: string; method: string; ext_index: number | null; ext_signer: string | null; data: Json; evidence: string }[];
  settlements: { kind: string; field: string; amount_planck: string; counterparty: string | null; height: number; event_index: number; time: string | null; method: string }[];
  settlement_sums_planck: Record<string, string>;
  offer: Offer | null;
  disputes: { opened_height: number; challenger: string | null; contested_turn: number | null; bisections: number; status: string; resolved_height: number | null }[];
  opening_extrinsic: { height: number; ext_index: number; section: string; method: string; signer: string | null; args: Json; nested: unknown[] | null; success: boolean | null; error: string | null } | null;
  model: { model_hash: string; registry_name: string | null; gateway_id: string | null; measured_roots: Json | null; supported_precisions: Json | null } | null;
  evidence_note: string; note: string;
};

export type SettlementKind = { label: string; revenue: boolean; note: string };
export type SettlementList = {
  settlements: { id: number; channel_id: string | null; provider: string | null; payer: string | null; model_hash: string | null; kind: string; field: string; amount_planck: string; counterparty: string | null; height: number; event_index: number; time: string | null; method: string }[];
  sums: Record<string, { planck: string; records: number; label: string; revenue: boolean }>;
  sums_window_hours: number; definitions: Record<string, string>; kinds: Record<string, SettlementKind>;
};

export type Populations = { registered: boolean | null; calibrated: boolean; advertising: boolean; settling: boolean; note?: string };
export type Provider = {
  address: string; registered_height: number | null; is_active: boolean | null; self_stake_planck: string | null; delegated_stake_planck: string | null;
  commission_rate_ppm: number | null; assurance_tier: string | null; calibration_version: number | null; cap_gflops_per_sec: string | null; blacklisted: boolean;
  channels_opened: number; channels_settled: number; channels_refunded: number; payment_planck: string | null; refund_planck: string | null; slash_planck: string | null;
  work_gn: string | null; disputes_opened: number; fraud_upheld: number; failed_acks: number; ghost: { completed: number; expired: number }; offers_accepted: number; populations: Populations;
  /** True when the offer listing attaches an endpoint URL to this miner's offers (reported, not verified). */
  listed_endpoint?: boolean;
};
export type ProviderList = { providers: Provider[]; total_active_in_window: number; total_matching: number; top_payment_planck: string | null; page: number; registration_snapshot: RegistrationSnapshot; window_hours: number; definitions: Record<string, string>; note: string };
export type ProviderDetail = {
  registration_snapshot: RegistrationSnapshot;
  provider: {
    address: string; first_seen_height: number | null; registered_height: number | null; self_stake_planck: string | null; delegated_stake_planck: string | null;
    commission_rate_ppm: number | null; is_active: boolean | null; total_rewards_earned_planck: string | null; retired_height: number | null; blacklisted: boolean;
    hardware: { attested_inventory: Json | null; attested_gpu_count: number | null; benchmark_cap: Json | null; calibration_version: number | null; cap_gflops_per_sec: string | null; assurance_tier: string | null; hardware_fingerprint: string | null; note: string };
    endpoint: { url: string; verified_at: string | null; note: string } | null; snapshot_at: string | null;
  };
  window: Record<string, number | string>;
  indexed_total: Record<string, number | string>;
  populations: Populations & { blacklisted: boolean };
  /** URLs the offer listing attaches to this miner's offers: reported, unverified, never probed. */
  listed_endpoints: string[];
  models: { model_hash: string; registry_name: string | null; gateway_id: string | null; gpu_model: string | null; vram_gb: number | null; tee_type: string | null; status: string | null; registered_height: number | null; updated_height: number | null }[];
  live_offers: { count: number; min_escrow_planck?: string | null; max_turns?: number };
  recent_channels: Channel[];
  slashing: { scope: string; reason: string | null; amount_planck: string; height: number; method: string }[];
  listed_facts: Json | null; definitions: Record<string, string>; notes: string[];
};

export type Model = {
  model_hash: string; name: string; registry_name: string | null; registry_version: string | null; publisher: string | null; registry_status: string | null;
  architecture: string | null; params_billion: number | null; supported_precisions: Json | null; measured_roots: Json | null; gateway_listed: boolean; gateway_id: string | null;
  registry_reported: { online_miner_count: number; avg_price_per_gflop_planck: string | null; avg_latency_ms: number | null; p99_latency_ms: number | null; task_success_rate_ppm: number | null; total_tasks_completed: string | null; total_gflops_consumed: string | null; note: string };
  indexed: { window_hours: number; channels_opened: number; channels_settled: number; channels_refunded: number; payment_planck: string | null; refund_planck: string | null; escrow_locked_planck: string | null; work_gn: string | null; payers: number; miners: number };
  live_offers: { offers: number; providers: number; median_escrow_planck: string | null };
};
export type ModelList = { models: Model[]; window_hours: number; note: string };
export type ModelDetail = {
  model: { model_hash: string; registry_name: string | null; registry_version: string | null; publisher: string | null; registry_status: string | null; architecture: string | null; params_billion: number | null; supported_precisions: Json | null; measured_roots: Json | null; registered_height: number | null; verified_height: number | null; deprecated_height: number | null; revoked_height: number | null; registry: Json; market: Json | null; stats: Json | null };
  gateway: { id: string | null; first_seen_at: string | null; last_seen_at: string | null; entry: Json } | null;
  indexed: Record<string, number | string>;
  series: { hour: string; channels_opened: number; channels_settled: number; channels_refunded: number; payment_planck: string; refund_planck: string; escrow_locked_planck: string; work_gn: string; payers: number; miners: number }[];
  live_offers: Offer[];
  miners: { provider: string; channels: number; settled: number; escrow_planck: string }[];
  definitions: Record<string, string>; note: string;
};

export type ServiceEndpoint = { id: number; key: string; label: string; kind: string; kind_label: string; url: string; method: string; interval_seconds: number; enabled: boolean; probes: number; ok: number; failed: number; uptime_pct: number | null; avg_latency_ms: number | null; p95_latency_ms: number | null; max_latency_ms: number | null; last_probe: string | null; last_ok: boolean | null; last_detail: Json | null; status: "up" | "down" | "unobserved" };
export type Observatory = {
  window_hours: number; endpoints: ServiceEndpoint[];
  open_incidents: { id: number; label: string; key: string; title: string; severity: string; started_at: string; ended_at: string | null; failed_probes: number | null }[];
  indexer: { head: number | null; chain_finalized: number | null; lag: number | null; updated_at: string | null; backfill_target: number | null; unindexed_gaps: number };
  collectors: { name: string; last_run_at: string | null; last_run_seconds_ago: number | null; error: string | null; meta: Json }[];
  sources: { source: string; observed_at: string; ok: boolean; http_status: number | null; sha256: string | null; summary: Json }[];
  vantage: string; note: string;
};
export type Report = { id: number; key: string | null; kind: string; severity: string; status: string; title: string; body?: string; entities: Json[] | null; evidence: { evidenceId?: number }[] | null; confidence: string | null; methodology?: string; first_observed_at?: string; last_observed_at?: string; published_at: string; evidence_count?: number };
export type Evidence = { id: number; kind: string; locator: string; block_height: number | null; block_hash: string | null; event_index: number | null; observed_at: string; effective_at: string | null; payload: Json | null; validation_status: string; note: string | null };

export type MetricDefinition = { key: string; version: number; label: string; description: string; unit: string; includes?: string[] | null; excludes: string };

export type Config = {
  chain: { name: string | null; spec_name: string | null; genesis_hash: string | null; currency: { symbol: string; decimals: number }; ss58_prefix: number };
  rpc_endpoints: string[];
  indexer: { head: string; raw_window_hours: number; backfill_depth: number | string; database: string; off_chain_collectors: boolean };
  features: { full_raw_history: boolean; signed_offer_verification: boolean; storage_snapshots: boolean; deterministic_signals: boolean; miner_endpoint_probes: boolean };
  notes: string[];
};

/** One configured RPC endpoint as probed by the API. */
export type Endpoint = { url: string; healthy: boolean; latency_ms: number | null; height: number | null; client: string | null; chain: string | null; genesis_matches: boolean | null; error: string | null; priority: number; used_by_indexer: boolean; browser_direct?: boolean | null };
export type EndpointList = { indexer_rpc: string | null; chain_finalized: number | null; endpoints: Endpoint[]; api_rpc: RpcStatus[]; note: string };

export type SearchResult = { type: "block" | "extrinsic" | "account" | "channel" | "offer" | "model" | "agent" | "call" | "event"; id: string };

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function get<T>(path: string, timeoutMs = 20_000): Promise<T> {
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

const enc = encodeURIComponent;
const withQuery = (path: string, params: Record<string, string | number | undefined | null>) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") q.set(k, String(v));
  const s = q.toString();
  return s ? `${path}?${s}` : path;
};

// ── chain ──
export const getNetwork = () => get<Network>("/api/v1/stats");
export const getSeries = (hours = 24) => get<Series>(`/api/v1/series?hours=${hours}`);
export const getBlocks = (limit = 25, before?: number) => get<{ blocks: Block[] }>(withQuery("/api/v1/blocks", { limit, before }));
export const getBlockPage = (opts: { page: number; limit: number; order: "newest" | "oldest"; hours?: number; at?: string }) =>
  get<{ blocks: Block[]; total: number; page: number; at: string }>(withQuery("/api/v1/blocks", opts));
export const getBlock = (id: number | string) => get<BlockDetail>(`/api/v1/blocks/${enc(String(id))}`);
export const getExtrinsics = (opts: { limit?: number; before?: string; signer?: string; section?: string; method?: string } = {}) => get<{ extrinsics: Extrinsic[]; raw_window_from: number | null }>(withQuery("/api/v1/extrinsics", opts));
export type ExtrinsicSummary = {
  at: string; total: number; successful: number; failed: number; unknown: number;
  families: { section: string; calls: number }[]; top_family_hourly: number[];
};
export const getExtrinsicSummary = (hours: number) => get<ExtrinsicSummary>(withQuery("/api/v1/extrinsics/summary", { hours }));
export const getExtrinsicPage = (opts: { hours: number; page: number; limit: number; section?: string; method?: string; signer?: string; result?: string; anchor?: string }) =>
  get<{ total: number; page: number; anchor: string; extrinsics: (Extrinsic & { time: string | null })[] }>(withQuery("/api/v1/extrinsics/browse", opts));
export const getExtrinsic = (ref: string) => get<{ extrinsic: Extrinsic; events: ChainEvent[] }>(`/api/v1/extrinsics/${enc(ref)}`);
export type EventSummary = {
  total: number; previous: number; trend: number[]; average: number | null; blocks_sampled: number;
  unique_methods: number; sections: string[]; latest: Pick<ChainEvent, "height" | "event_index" | "section" | "method"> | null;
};
export const getEventSummary = (hours: number) => get<EventSummary>(withQuery("/api/v1/events/summary", { hours }));
export const getEventPage = (opts: { hours: number; page: number; limit: number; anchor?: number; section?: string; method?: string; group?: string; signer?: string; q?: string; order?: string }) =>
  get<{ total: number; page: number; anchor: number; events: ChainEvent[] }>(withQuery("/api/v1/events/browse", opts));
export const getEvents = (opts: { limit?: number; before?: string; section?: string; method?: string; signer?: string } = {}) => get<{ events: ChainEvent[]; raw_window_from: number | null }>(withQuery("/api/v1/events", opts));
export type TransferSummary = {
  total: number; volume_planck: string; senders: number; receivers: number; trend: number[];
  previous_total: number | null; previous_volume_planck: string | null; retention_hours: number;
};
export type TransferFilters = { hours: number; limit: number; page: number; anchor?: string; address?: string; direction?: string;
  asset?: string; min?: string; max?: string; q?: string; sort?: string };
export const getTransferSummary = (hours: number) => get<TransferSummary>(withQuery("/api/v1/transfers/summary", { hours }));
export const getTransferPage = (params: TransferFilters) =>
  get<{ transfers: Transfer[]; total: number; page: number; anchor: number }>(withQuery("/api/v1/transfers/browse", params));
export const getTransferCall = (height: number, index: number) =>
  get<{ ext_index: number | null; phase: string | null; section: string | null; method: string | null; args: Json | null; success: boolean | null }>(`/api/v1/transfers/${height}:${index}`);
export const getTransfers = (opts: { address?: string; limit?: number; before?: string } = {}) => get<{ transfers: Transfer[]; raw_window_from: number | null; note: string }>(withQuery("/api/v1/transfers", opts));
export const getAccountsList = (opts: { limit?: number; offset?: number; q?: string } = {}) => get<{ accounts: { address: string; extrinsics: number; first_height: number | null; last_height: number | null; miner: boolean }[]; total: number; limit: number; offset: number; window_from: number | null; note: string }>(withQuery("/api/v1/accounts", opts));
export const getAccountActivity = (address: string) => get<AccountActivity>(`/api/v1/accounts/${enc(address)}?view=activity`);
export const getAccountBalance = (address: string) => get<AccountBalance>(`/api/v1/accounts/${enc(address)}/balance`);
export const getDelegations = (address: string) => get<{ sessions: unknown[]; note: string }>(withQuery("/api/v1/delegations", { address }));

// ── compute ──
export const getComputeOverview = (hours = 24) => get<ComputeOverview>(`/api/v1/compute/overview?hours=${hours}`);
export type OfferFilters = { model?: string; provider?: string; state?: string; source?: string; anchor?: string };
export type OfferBucket = { offers: number; median_twice_planck: string | null; turns: number | null; duration: number | null };
export type OfferSummary = {
  offers: number; miners: number; live: number; at: number; min_escrow_planck: string | null; max_escrow_planck: string | null;
  lowest_live_escrow_planck: string | null; median_twice_planck: string | null; min_turns: number | null; max_turns: number | null;
  min_duration: number | null; max_duration: number | null; series: OfferBucket[];
};
export const getOfferSummary = (params: OfferFilters) => get<OfferSummary>(withQuery("/api/v1/offers/summary", params));
export const getOfferPage = (params: OfferFilters & { sort: string; dir: string; limit: number; page: number }) =>
  get<{ offers: Offer[]; total: number; page: number; anchor: number }>(withQuery("/api/v1/offers/browse", params));
export const getOffers = (opts: { limit?: number; model?: string; provider?: string; state?: string; source?: string; sort?: string; signature?: string } = {}) => get<OfferList>(withQuery("/api/v1/offers", opts));
export const getOfferMarket = () => get<OfferMarket>("/api/v1/offers/market");
export const getOffer = (key: string) => get<OfferDetail>(`/api/v1/offers/${enc(key)}`);
export const getChannels = (opts: { limit?: number; before?: string; status?: string; provider?: string; payer?: string; model?: string; open_method?: string } = {}) => get<ChannelList>(withQuery("/api/v1/channels", opts));
export const getChannel = (id: string) => get<ChannelDetail>(`/api/v1/channels/${enc(id)}`);
export const getSettlements = (opts: { limit?: number; before?: string; kind?: string; hours?: number } = {}) => get<SettlementList>(withQuery("/api/v1/settlements", opts));
export const getProviders = (opts: { hours?: number; limit?: number; offset?: number; page?: number; sort?: string; registered?: string; calibrated?: string; q?: string } = {}) => get<ProviderList>(withQuery("/api/v1/compute/providers", opts));
export const getProvider = (address: string, hours = 24) => get<ProviderDetail>(`/api/v1/compute/providers/${enc(address)}?hours=${hours}`);
export const getModels = (hours = 24) => get<ModelList>(`/api/v1/compute/models?hours=${hours}`);
export const getModel = (hash: string, hours = 24) => get<ModelDetail>(`/api/v1/compute/models/${enc(hash)}?hours=${hours}`);

// ── protocol, economy, verification ──
export const getMetrics = () => get<{ metrics: MetricDefinition[]; settlement_kinds: Record<string, SettlementKind>; note: string }>("/api/v1/metrics");
export type Dispute = { channel_id: string; opened_height: number; opened_at?: string | null; challenger: string | null; contested_turn: number | null; bisections: number; status: string; status_height?: number; resolved_height: number | null; provider?: string | null; payer?: string | null; model_hash?: string | null; channel_status?: string | null };
export const getDisputes = (status?: string) => get<{ disputes: Dispute[]; counts: Record<string, number>; note: string }>(withQuery("/api/v1/disputes", { status }));
export const getDispute = (channelId: string) => get<{ disputes: Dispute[]; events: { evidence: string; height: number; event_index: number; time: string | null; section: string; method: string; ext_index: number | null; ext_signer: string | null; data: Json }[] }>(`/api/v1/disputes/${enc(channelId)}`);
export const getRewards = (opts: { limit?: number; kind?: string; hours?: number } = {}) => get<{ rewards: { id: number; kind: string; recipient: string | null; amount_planck: string; gn_contribution: string | null; height: number; event_index: number; time: string | null; detail: Json }[]; summary: Record<string, { planck: string; records: number; recipients: number }>; window_hours: number; note: string }>(withQuery("/api/v1/rewards", opts));
export const getVouchers = (limit = 25) => get<{ records: { instrument: string; beneficiary: string | null; amount_planck: string; height: number; event_index: number; time: string | null }[]; indexed_range: { first_height: number; last_height: number; records: number } | null; by_instrument: { instrument: string; records: number; beneficiaries: number; amount_planck: string }[]; campaign: Json | null; campaign_observed: { at: string; height: number } | null; note: string }>(`/api/v1/vouchers?limit=${limit}`);
export const getSlashing = () => get<{ records: { scope: string; subject: string | null; channel_id: string | null; reason: string | null; amount_planck: string; blacklisted: boolean | null; height: number; event_index: number; time: string | null; method: string }[]; summary: Record<string, { records: number; subjects: number; planck: string }>; note: string }>("/api/v1/slashing");
export type Validator = {
  address: string; total_stake_planck: string | null; self_stake_planck: string | null; delegated_stake_planck: string | null;
  performance_score: number | null; epoch_joined: number | null; commission_rate_ppm: number | null;
  blacklisted: boolean | null; active: boolean; consensus: boolean; snapshot_at: string | null;
};
export const getValidators = (opts: { limit?: number; page?: number; q?: string; set?: string } = {}) => get<{
  validators: Validator[]; total_matching: number; page: number;
  summary: { registered: number; active: number; consensus: number; minimum_stake_planck: string | null }; note: string;
}>(withQuery("/api/v1/validators", opts));
export type AgentIdentity = {
  agent_id: string; owner: string | null; name: string | null; agent_type: string | null; status: string | null;
  verified_by: string | null; reputation_score: number | null; tasks_completed: number; task_failures: number;
  task_volume_planck: string; registered_height: number | null; updated_height: number | null;
};
export const getAgents = (opts: { limit?: number; offset?: number; page?: number; q?: string; type?: string; owner?: string } = {}) => get<{
  agents: AgentIdentity[]; total_matching: number; page: number; types: string[];
  summary: { registered: number; verified: number; owners: number }; coverage: string; note: string;
}>(withQuery("/api/v1/agents", opts));

// ── intelligence ──
export const getObservatory = (hours = 24) => get<Observatory>(`/api/v1/observatory/overview?hours=${hours}`);
export const getObservatoryHistory = (endpoint: number, hours = 24) => get<{ window_hours: number; observations: { observed_at: string; ok: boolean; latency_ms: number | null; method: string; detail: Json | null }[]; buckets: { t: string; probes: number; ok: number; avg_latency: number | null }[] }>(`/api/v1/observatory/history?endpoint=${endpoint}&hours=${hours}`);
export const getSources = (source?: string) => get<{ observations: { id: number; source: string; url: string; observed_at: string; ok: boolean; http_status: number | null; sha256: string | null; summary: Json }[]; note: string }>(withQuery("/api/v1/observatory/sources", { source }));
export const getProtocolTotals = () => get<{ snapshots: { observed_at: string; height: number; campaign_state: string | null; totals: Record<string, string | null> }[]; note: string }>("/api/v1/observatory/protocol-totals?limit=200");
export const getIncidents = (openOnly = true) => get<{ incidents: { id: number; label: string | null; key: string | null; title: string; body: string | null; severity: string; origin: string; started_at: string; ended_at: string | null; failed_probes: number | null }[]; open_only: boolean }>(`/api/v1/incidents${openOnly ? "" : "?open=false"}`);
export const getReports = () => get<{ reports: Report[]; note: string }>("/api/v1/reports");
export const getReport = (id: number) => get<{ report: Report; evidence: Evidence[] }>(`/api/v1/reports/${id}`);

// ── network and service ──
// The page's own origin: each endpoint's CORS policy is judged for this origin.
const ORIGIN_QUERY = (() => {
  try {
    return /^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(window.location.origin) ? `?origin=${encodeURIComponent(window.location.origin)}` : "";
  } catch {
    return "";
  }
})();
export const getEndpoints = () => get<EndpointList>(`/api/v1/endpoints${ORIGIN_QUERY}`);
export const getConfig = () => get<Config>("/api/v1/config");
export const search = (q: string) => get<SearchResult>(`/api/v1/search?q=${enc(q)}`);
