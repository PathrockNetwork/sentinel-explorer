import {
  bigint,
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

/*
 * Sentinel Explorer database, initial schema.
 *
 * Scope: one deployment indexes one network (FLOP Testnet, identified by its
 * genesis hash in `networks`). The explorer product is network-agnostic; a
 * second network would be a new deployment, and cross-network tables are a
 * future additive migration — not this schema's problem.
 *
 * Data-source honesty (see docs/DECISIONS.md): rows record what was publicly
 * observable and when it was observed. Planck amounts are numeric (strings),
 * never floats; unknown values stay null; zero is a real answer, not a
 * placeholder for "unknown". Off-chain records keep their raw payload, the
 * signature-validation result and their observation time, so every displayed
 * claim can be traced back to source.
 */

// ─── Network identity ───────────────────────────────────────────────────────

/** One row per indexed network, keyed by genesis hash. FLOP Testnet only today. */
export const networks = pgTable("networks", {
  genesisHash: text("genesis_hash").primaryKey(),
  name: text("name").notNull(), // e.g. "FLOP Testnet"
  specName: text("spec_name").notNull(), // e.g. "flop-testnet"
  tokenSymbol: text("token_symbol").notNull(), // FLOP
  tokenDecimals: integer("token_decimals").notNull(),
  ss58Prefix: integer("ss58_prefix").notNull(),
  firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
  lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
});

/** Runtime metadata snapshots, one per observed specVersion. Decoding must
 *  use the metadata that was live at the block's height, so history stays
 *  replayable after runtime upgrades. */
export const runtimeMetadata = pgTable(
  "runtime_metadata",
  {
    specVersion: integer("spec_version").primaryKey(),
    blockHash: text("block_hash").notNull(), // first block carrying this runtime
    blockHeight: bigint("block_height", { mode: "number" }),
    transactionVersion: integer("transaction_version"),
    metadataHex: text("metadata_hex").notNull(),
    sizeBytes: integer("size_bytes"),
    apis: jsonb("apis"),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ byHeight: index("runtime_metadata_height_idx").on(t.blockHeight) }),
);

// ─── Chain core ──────────────────────────────────────────────────────────────

/** Finalized blocks. No unfinalized data is ever ingested, so no reorgs. */
export const blocks = pgTable(
  "blocks",
  {
    height: bigint("height", { mode: "number" }).primaryKey(),
    hash: text("hash").notNull(),
    parentHash: text("parent_hash").notNull(),
    stateRoot: text("state_root").notNull(),
    extrinsicsRoot: text("extrinsics_root").notNull(),
    /** `timestamp` set inherent, unix ms. Null only for pre-inherent blocks. */
    timestampMs: bigint("timestamp_ms", { mode: "number" }),
    time: timestamp("time", { withTimezone: true }), // derived from timestampMs
    /** Runtime specVersion live at this block (drives which metadata decodes it). */
    specVersion: integer("spec_version").notNull(),
    extrinsicCount: integer("extrinsic_count").notNull(),
    eventCount: integer("event_count").notNull(),
    ingestedAt: timestamp("ingested_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    byHash: index("blocks_hash_idx").on(t.hash),
    byTime: index("blocks_time_idx").on(t.time),
  }),
);

/** Decoded extrinsics (signed transactions, unsigned + inherent). */
export const extrinsics = pgTable(
  "extrinsics",
  {
    height: bigint("height", { mode: "number" }).notNull(),
    extIndex: integer("ext_index").notNull(),
    blockHash: text("block_hash").notNull(),
    time: timestamp("time", { withTimezone: true }),
    section: text("section").notNull(),
    method: text("method").notNull(),
    isSigned: boolean("is_signed").notNull(),
    /** SS58 address (prefix 42) of the signer; null for unsigned. */
    signer: text("signer"),
    signerPubkey: text("signer_pubkey"),
    signatureType: text("signature_type"),
    /** Transaction tip in planck, null when absent. */
    tip: numeric("tip"),
    /** Decoded call args; values that exceed JSON's safe range stay strings. */
    args: jsonb("args"),
    /** Dispatch outcome, null when not yet known (post-hoc enrichment). */
    success: boolean("success"),
    ingestedAt: timestamp("ingested_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.height, t.extIndex] }),
    bySigner: index("extrinsics_signer_idx").on(t.signer, t.height),
    bySection: index("extrinsics_call_idx").on(t.section, t.method, t.height),
    byBlockHash: index("extrinsics_block_hash_idx").on(t.blockHash),
  }),
);

/** Decoded system events, keyed by position in the block's event list. */
export const events = pgTable(
  "events",
  {
    height: bigint("height", { mode: "number" }).notNull(),
    eventIndex: integer("event_index").notNull(),
    blockHash: text("block_hash").notNull(),
    time: timestamp("time", { withTimezone: true }),
    section: text("section").notNull(),
    method: text("method").notNull(),
    /** Phase: "apply"|"finalize"|"initial" extrinsic index, or "initialization". */
    phase: text("phase"),
    /** Extrinsic position this event belongs to, when the phase names one. */
    extIndex: integer("ext_index"),
    /** Decoded event data (metadata-derived shape). */
    data: jsonb("data"),
    ingestedAt: timestamp("ingested_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.height, t.eventIndex] }),
    bySection: index("events_kind_idx").on(t.section, t.method, t.height),
    byExt: index("events_ext_idx").on(t.height, t.extIndex),
  }),
);

/** Accounts seen on chain, with last-checked balance state (planck as strings). */
export const accounts = pgTable(
  "accounts",
  {
    address: text("address").primaryKey(), // SS58 (prefix 42)
    pubkey: text("pubkey"),
    firstSeenHeight: bigint("first_seen_height", { mode: "number" }),
    lastSeenHeight: bigint("last_seen_height", { mode: "number" }),
    /** Sum of observed signed extrinsics. */
    extCount: integer("ext_count").notNull().default(0),
    nonce: bigint("nonce", { mode: "number" }),
    free: numeric("free"),
    reserved: numeric("reserved"),
    /** free + reserved, stored denormalized for cheap ordering. */
    total: numeric("total"),
    /** Roles inferred from observed chain activity ("miner", "buyer", ...). */
    roles: jsonb("roles"),
    balanceCheckedHeight: bigint("balance_checked_height", { mode: "number" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ byTotal: index("accounts_total_idx").on(t.total) }),
);

// ─── Compute entities (FLOP) ─────────────────────────────────────────────────
/*
 * Application-level names — deliberately not the runtime's storage names.
 * These tables are the scaffold for the compute-native views; the discovery
 * audit (docs/discovery) pins the real pallets, and refining columns happens
 * through additive migrations as indexing lands. Nullable = not yet observed,
 * never "zero".
 */

/** Registered miners / compute providers. Population: on-chain registration
 *  plus observed settlement activity — these are different groups and the
 *  status column distinguishes them. */
export const providers = pgTable(
  "providers",
  {
    address: text("address").primaryKey(), // SS58
    firstSeenHeight: bigint("first_seen_height", { mode: "number" }),
    registeredHeight: bigint("registered_height", { mode: "number" }),
    /** raw registration record as decoded (declared hardware etc.) */
    registration: jsonb("registration"),
    declaredVramGb: integer("declared_vram_gb"),
    declaredGpus: integer("declared_gpus"),
    /** Latest decoded calibration record; declared benchmark, not live utilization. */
    calibration: jsonb("calibration"),
    calibrationHeight: bigint("calibration_height", { mode: "number" }),
    /** registered | advertising | settling — different populations, not a rank. */
    status: text("status").notNull().default("seen"),
    lastOfferAt: timestamp("last_offer_at", { withTimezone: true }),
    lastSettlementHeight: bigint("last_settlement_height", { mode: "number" }),
    settlementCount: integer("settlement_count").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ byStatus: index("providers_status_idx").on(t.status) }),
);

/** Signed off-chain compute offers, preserved verbatim with validation results.
 *  A signed offer proves the signer committed to these terms — nothing more. */
export const computeOffers = pgTable(
  "compute_offers",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    provider: text("provider").notNull(), // SS58
    /** Full raw offer payload, exactly as observed. */
    payload: jsonb("payload").notNull(),
    signatureValid: boolean("signature_valid"),
    signatureType: text("signature_type"),
    modelHash: text("model_hash"),
    /** Decoded terms: precision, minEscrow, maxSessionSecs, maxTurns, capacity… */
    terms: jsonb("terms"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    source: text("source").notNull(), // mailbox / dht / api — where it was seen
    firstObservedAt: timestamp("first_observed_at", { withTimezone: true }).notNull().defaultNow(),
    lastObservedAt: timestamp("last_observed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    byProvider: index("compute_offers_provider_idx").on(t.provider, t.lastObservedAt),
    byModel: index("compute_offers_model_idx").on(t.modelHash),
    byExpiry: index("compute_offers_expiry_idx").on(t.expiresAt),
  }),
);

/** Model versions: reconciled from offers, gateway catalog and runtime records. */
export const modelVersions = pgTable(
  "model_versions",
  {
    modelHash: text("model_hash").primaryKey(),
    name: text("name"),
    repo: text("repo"),
    revision: text("revision"),
    precision: text("precision"),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    providerCount: integer("provider_count").notNull().default(0),
  },
);

/** Inference compute channels — the observable economic lifecycle, not the
 *  AI execution trace. One channel may cover many turns or requests. */
export const computeChannels = pgTable(
  "compute_channels",
  {
    channelId: text("channel_id").primaryKey(),
    payer: text("payer"),
    provider: text("provider"),
    modelHash: text("model_hash"),
    openedHeight: bigint("opened_height", { mode: "number" }),
    openedAt: timestamp("opened_at", { withTimezone: true }),
    escrowPlanck: numeric("escrow_planck"),
    maxTurns: integer("max_turns"),
    maxDurationSecs: integer("max_duration_secs"),
    /** open | settled | refunded | expired — as observed on chain. */
    status: text("status"),
    closedHeight: bigint("closed_height", { mode: "number" }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    ingestedAt: timestamp("ingested_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    byPayer: index("compute_channels_payer_idx").on(t.payer),
    byProvider: index("compute_channels_provider_idx").on(t.provider),
    byOpen: index("compute_channels_open_idx").on(t.openedHeight),
  }),
);

/** Money movements attributed to channels: payments, refunds, rewards. Escrow
 *  locking is NOT a settlement — it is recorded on the channel, not here. */
export const settlements = pgTable(
  "settlements",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    channelId: text("channel_id").notNull(),
    kind: text("kind").notNull(), // payment | refund | reward
    amountPlanck: numeric("amount_planck").notNull(),
    height: bigint("height", { mode: "number" }).notNull(),
    time: timestamp("time", { withTimezone: true }),
    /** chain event that recorded this settlement */
    section: text("section"),
    method: text("method"),
    extIndex: integer("ext_index"),
    ingestedAt: timestamp("ingested_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    byChannel: index("settlements_channel_idx").on(t.channelId, t.height),
    byHeight: index("settlements_height_idx").on(t.height),
  }),
);

// ─── Observability ──────────────────────────────────────────────────────────

/** Services Sentinel probes (its own vantage point, conservative intervals). */
export const serviceEndpoints = pgTable("service_endpoints", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  label: text("label").notNull(),
  /** rpc | gateway | faucet | mailbox | indexer-self */
  kind: text("kind").notNull(),
  url: text("url").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Timestamped, bounded health observations. A healthy probe only ever says
 *  the measured method answered in that latency — not that inference works. */
export const healthObservations = pgTable(
  "health_observations",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    endpointId: bigint("endpoint_id", { mode: "number" }).notNull(),
    observedAt: timestamp("observed_at", { withTimezone: true }).notNull().defaultNow(),
    ok: boolean("ok").notNull(),
    latencyMs: integer("latency_ms"),
    /** e.g. system_chain, faucet_limits, gateway_models */
    method: text("method"),
    detail: jsonb("detail"),
  },
  (t) => ({
    byEndpoint: index("health_obs_endpoint_idx").on(t.endpointId, t.observedAt),
    byTime: index("health_obs_time_idx").on(t.observedAt),
  }),
);

/** Outages and notable events, written from health observations + manual entry. */
export const incidents = pgTable("incidents", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  endpointId: bigint("endpoint_id", { mode: "number" }),
  title: text("title").notNull(),
  body: text("body"),
  severity: text("severity").notNull().default("info"),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  sourceUrl: text("source_url"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Evidence-linked intelligence reports (published by Sentinel agents or humans).
 *  `body` is analysis; `evidence` carries the underlying observations. */
export const intelligenceReports = pgTable(
  "intelligence_reports",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    /** affected entities: {type, id, label}[] */
    entities: jsonb("entities"),
    /** evidence references: {kind, locator, observedAt}[] */
    evidence: jsonb("evidence"),
    /** stated confidence/uncertainty in the report's own terms */
    confidence: text("confidence"),
    publishedAt: timestamp("published_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ byTime: index("intelligence_reports_time_idx").on(t.publishedAt) }),
);

// ─── Indexer bookkeeping ──────────────────────────────────────────────────────

/** Single-row indexer state (id = 1). */
export const syncState = pgTable("sync_state", {
  id: integer("id").primaryKey(),
  genesisHash: text("genesis_hash"),
  /** Newest block ingested by the follower. */
  headHeight: bigint("head_height", { mode: "number" }),
  /** Oldest block the backfill should reach (moves with retention). */
  backfillTarget: bigint("backfill_target", { mode: "number" }),
  /** Newest finalized height the RPC reported at the last poll. */
  chainFinalized: bigint("chain_finalized", { mode: "number" }),
  activeRpc: text("active_rpc"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Explicitly recorded missing ranges, so "not indexed yet" is never silent.
 *  Rows disappear when backfilled; a live row means an honest gap exists. */
export const ingestionGaps = pgTable(
  "ingestion_gaps",
  {
    fromHeight: bigint("from_height", { mode: "number" }),
    toHeight: bigint("to_height", { mode: "number" }),
    reason: text("reason").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (t) => ({ pk: primaryKey({ columns: [t.fromHeight, t.toHeight] }) }),
);

/** Hourly block/extrinsic/event activity rollups for cheap day-scale charts. */
export const chainHourly = pgTable(
  "chain_hourly",
  {
    hour: timestamp("hour", { withTimezone: true }).notNull(),
    blocks: integer("blocks").notNull(),
    extrinsics: integer("extrinsics").notNull(),
    events: integer("events").notNull(),
    /** sum over signed extrinsics whose call could not be decoded (decode failures) */
    undecoded: integer("undecoded").notNull().default(0),
  },
  (t) => ({ pk: primaryKey({ columns: [t.hour] }) }),
);

/** Offer/catalog/health collector checkpoints: what was last collected, when. */
export const collectorCheckpoints = pgTable(
  "collector_checkpoints",
  {
    name: text("name").primaryKey(),
    lastValue: text("last_value"),
    meta: jsonb("meta"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
);

