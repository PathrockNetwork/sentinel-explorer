import { sql } from "drizzle-orm";
import {
  bigint, bigserial, boolean, index, integer, jsonb, numeric, pgTable, primaryKey, smallint, text, timestamp, uniqueIndex,
} from "drizzle-orm/pg-core";

/*
 * Sentinel Explorer database.
 *
 * One deployment indexes one network (FLOP Testnet, identified by genesis
 * hash in `networks`); cross-network tables are a future additive migration.
 *
 * Two retention classes, because this chain is dense (~45 extrinsics and
 * ~360 events per block, about one block per second):
 *
 *   ROLLING WINDOW  — generic chain data (extrinsics, events, transfers).
 *     Summaries (`blocks`, `chain_hourly`) are kept forever, the raw rows are
 *     swept after EVENT_RETAIN_HOURS.
 *   KEPT FOREVER     — compute-native records: channels and their lifecycle
 *     events, settlements, offers, providers, models, rewards, disputes,
 *     delegated keys, agent identities, vouchers. This is the history the
 *     product is about.
 *
 * Honesty rules baked into the columns: amounts are planck integers stored as
 * numeric (never floats); unknown values stay null — zero is a real answer;
 * every off-chain record keeps its raw payload, validation result and
 * observation time; every value movement names the event field it came from.
 */

const tz = <T extends string>(name: T) => timestamp(name, { withTimezone: true });
const height = (name: string) => bigint(name, { mode: "number" });

// ─── Network identity ───────────────────────────────────────────────────────

/** One row per indexed network, keyed by genesis hash. */
export const networks = pgTable("networks", {
  genesisHash: text("genesis_hash").primaryKey(),
  name: text("name").notNull(),
  specName: text("spec_name").notNull(),
  tokenSymbol: text("token_symbol").notNull(),
  tokenDecimals: integer("token_decimals").notNull(),
  ss58Prefix: integer("ss58_prefix").notNull(),
  firstSeenAt: tz("first_seen_at").notNull().defaultNow(),
  lastCheckedAt: tz("last_checked_at"),
});

/** Runtime metadata per observed specVersion: the right metadata decodes each
 *  block, so history stays replayable across runtime upgrades. */
export const runtimeMetadata = pgTable(
  "runtime_metadata",
  {
    specVersion: integer("spec_version").primaryKey(),
    blockHash: text("block_hash").notNull(),
    blockHeight: height("block_height"),
    transactionVersion: integer("transaction_version"),
    metadataHex: text("metadata_hex").notNull(),
    sizeBytes: integer("size_bytes"),
    apis: jsonb("apis"),
    fetchedAt: tz("fetched_at").notNull().defaultNow(),
  },
  (t) => ({ byHeight: index("runtime_metadata_height_idx").on(t.blockHeight) }),
);

// ─── Chain: kept summaries + rolling raw window ─────────────────────────────

/** Finalized blocks. No unfinalized data is ever ingested, so there are no reorgs. */
export const blocks = pgTable(
  "blocks",
  {
    height: height("height").primaryKey(),
    hash: text("hash").notNull(),
    parentHash: text("parent_hash").notNull(),
    stateRoot: text("state_root").notNull(),
    extrinsicsRoot: text("extrinsics_root").notNull(),
    timestampMs: height("timestamp_ms"),
    time: tz("time"),
    specVersion: integer("spec_version").notNull(),
    extrinsicCount: integer("extrinsic_count").notNull(),
    eventCount: integer("event_count").notNull(),
    /** Network fees and tips paid in this block (TransactionFeePaid), as exact integers. */
    feesPlanck: numeric("fees_planck").notNull().default("0"),
    tipsPlanck: numeric("tips_planck").notNull().default("0"),
    /** balances.Transfer events in this block. */
    transfers: integer("transfers").notNull().default(0),
    /** Distinct signing accounts in this block. */
    signers: integer("signers").notNull().default(0),
    ingestedAt: tz("ingested_at").notNull().defaultNow(),
  },
  (t) => ({
    byHash: index("blocks_hash_idx").on(t.hash),
    byTime: index("blocks_time_idx").on(t.time),
  }),
);

/** Decoded extrinsics. Rolling window. */
export const extrinsics = pgTable(
  "extrinsics",
  {
    height: height("height").notNull(),
    extIndex: integer("ext_index").notNull(),
    blockHash: text("block_hash").notNull(),
    section: text("section").notNull(),
    method: text("method").notNull(),
    isSigned: boolean("is_signed").notNull(),
    /** SS58 address of the signer; null for unsigned and inherent extrinsics. */
    signer: text("signer"),
    signerPubkey: text("signer_pubkey"),
    tip: numeric("tip"),
    /** Decoded call arguments by metadata name. Large integers stay canonical hex strings. */
    args: jsonb("args"),
    /** Calls inside utility.batch / batchAll / forceBatch, same shape. */
    nested: jsonb("nested"),
    success: boolean("success"),
    /** For a failed extrinsic: the runtime error as `section.method`. */
    error: text("error"),
    ingestedAt: tz("ingested_at").notNull().defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.height, t.extIndex] }),
    bySigner: index("extrinsics_signer_idx").on(t.signer, t.height),
    byCall: index("extrinsics_call_idx").on(t.section, t.method, t.height),
    byBlockHash: index("extrinsics_block_hash_idx").on(t.blockHash),
  }),
);

/** Decoded events with named fields. Rolling window. */
export const events = pgTable(
  "events",
  {
    height: height("height").notNull(),
    eventIndex: integer("event_index").notNull(),
    blockHash: text("block_hash").notNull(),
    section: text("section").notNull(),
    method: text("method").notNull(),
    phase: text("phase"),
    extIndex: integer("ext_index"),
    data: jsonb("data"),
    ingestedAt: tz("ingested_at").notNull().defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.height, t.eventIndex] }),
    byKind: index("events_kind_idx").on(t.section, t.method, t.height),
    byExt: index("events_ext_idx").on(t.height, t.extIndex),
  }),
);

/** `balances.Transfer` movements. Rolling window (transfers are not settlements). */
export const transfers = pgTable(
  "transfers",
  {
    height: height("height").notNull(),
    eventIndex: integer("event_index").notNull(),
    time: tz("time"),
    fromAddress: text("from_address").notNull(),
    toAddress: text("to_address").notNull(),
    amountPlanck: numeric("amount_planck").notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.height, t.eventIndex] }),
    byFrom: index("transfers_from_idx").on(t.fromAddress, t.height),
    byTo: index("transfers_to_idx").on(t.toAddress, t.height),
  }),
);

/** Hourly chain activity, kept forever. Fees and tips come from TransactionFeePaid. */
export const chainHourly = pgTable(
  "chain_hourly",
  {
    hour: tz("hour").notNull(),
    blocks: integer("blocks").notNull(),
    extrinsics: integer("extrinsics").notNull(),
    events: integer("events").notNull(),
    transfers: integer("transfers").notNull(),
    feesPlanck: numeric("fees_planck").notNull(),
    tipsPlanck: numeric("tips_planck").notNull(),
    /** Sum of per-block distinct signers: an upper bound on distinct accounts, not an exact count per hour. */
    signers: integer("signers").notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.hour] }) }),
);

// ─── Indexer bookkeeping ────────────────────────────────────────────────────

/** Single-row indexer state (id = 1). */
export const syncState = pgTable("sync_state", {
  id: integer("id").primaryKey(),
  genesisHash: text("genesis_hash"),
  headHeight: height("head_height"),
  backfillTarget: height("backfill_target"),
  chainFinalized: height("chain_finalized"),
  activeRpc: text("active_rpc"),
  updatedAt: tz("updated_at").notNull().defaultNow(),
});

/** Explicitly recorded missing ranges: "not indexed" is never silent. A live
 *  row is an honest gap; it disappears when the range is backfilled. */
export const ingestionGaps = pgTable(
  "ingestion_gaps",
  {
    fromHeight: height("from_height").notNull(),
    toHeight: height("to_height").notNull(),
    reason: text("reason").notNull(),
    createdAt: tz("created_at").notNull().defaultNow(),
    resolvedAt: tz("resolved_at"),
  },
  (t) => ({ pk: primaryKey({ columns: [t.fromHeight, t.toHeight] }) }),
);

/** Hours whose aggregates need recomputing. Every persisted block marks its
 *  hour; the rollup recomputes each from the kept tables and clears it. This
 *  makes rollups exact regardless of the order blocks arrived in (follow,
 *  backfill, re-run) and independent of the rolling raw window. */
export const dirtyHours = pgTable("dirty_hours", {
  hour: tz("hour").primaryKey(),
  markedAt: tz("marked_at").notNull().defaultNow(),
});

/** Collector cursors and last-run bookkeeping (each off-chain source). */
export const collectorCheckpoints = pgTable("collector_checkpoints", {
  name: text("name").primaryKey(),
  lastValue: text("last_value"),
  meta: jsonb("meta"),
  updatedAt: tz("updated_at").notNull().defaultNow(),
});

// ─── Compute-native history (kept forever) ──────────────────────────────────

/**
 * Every event of the compute-native pallets, with its channel and the account
 * on each side. This is the evidence log the projections below summarize, and
 * the source a session timeline or an investigation links back to.
 */
export const computeEvents = pgTable(
  "compute_events",
  {
    height: height("height").notNull(),
    eventIndex: integer("event_index").notNull(),
    blockHash: text("block_hash").notNull(),
    time: tz("time"),
    section: text("section").notNull(),
    method: text("method").notNull(),
    channelId: text("channel_id"),
    provider: text("provider"),
    payer: text("payer"),
    extIndex: integer("ext_index"),
    extSigner: text("ext_signer"),
    data: jsonb("data"),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.height, t.eventIndex] }),
    byChannel: index("compute_events_channel_idx").on(t.channelId, t.height, t.eventIndex),
    byProvider: index("compute_events_provider_idx").on(t.provider, t.height),
    byPayer: index("compute_events_payer_idx").on(t.payer, t.height),
    byKind: index("compute_events_kind_idx").on(t.section, t.method, t.height),
  }),
);

/**
 * Inference compute channels: the observable economic lifecycle, not the AI
 * execution trace. The runtime calls the paying account `agent`; it is a
 * paying key like any other (possibly a delegated one) and is never counted as
 * a unique autonomous agent.
 */
export const computeChannels = pgTable(
  "compute_channels",
  {
    channelId: text("channel_id").primaryKey(),
    kind: text("kind"), // direct | forward
    payer: text("payer"),
    provider: text("provider"),
    /** Locked value. Never a payment. */
    escrowPlanck: numeric("escrow_planck"),
    openedHeight: height("opened_height"),
    openedAt: tz("opened_at"),
    openedExtIndex: integer("opened_ext_index"),
    /** offer (consented, miner-signed) | force (unconsented, awaits ack) | direct | forward */
    openMethod: text("open_method"),
    measuredRoot: text("measured_root"),
    modelHash: text("model_hash"),
    precision: text("precision"),
    agentKey: text("agent_key"),
    enclaveKey: text("enclave_key"),
    maxTurns: integer("max_turns"),
    maxDurationBlocks: integer("max_duration_blocks"),
    reattestEvery: integer("reattest_every"),
    settlementClass: text("settlement_class"),
    feeProfile: integer("fee_profile"),
    assuranceClass: text("assurance_class"),
    offerKey: text("offer_key"),
    offerNonce: text("offer_nonce"),
    offerExpiryBlock: height("offer_expiry_block"),
    /** Declared at open from the miner's accepted benchmark; not live utilization. */
    calibration: jsonb("calibration"),
    forward: jsonb("forward"),
    ackDeadlineBlock: height("ack_deadline_block"),
    /** pending_ack | open | disputed | settlement_posted | settled | certificate_settled | forward_settled | refunded | voided | fraud_upheld */
    status: text("status"),
    statusHeight: height("status_height"),
    statusEventIndex: integer("status_event_index"),
    refundReason: text("refund_reason"),
    closedHeight: height("closed_height"),
    closedAt: tz("closed_at"),
    settlementKind: text("settlement_kind"),
    finalRoot: text("final_root"),
    settlementPostedHeight: height("settlement_posted_height"),
    challengeEndBlock: height("challenge_end_block"),
    aggregateGn: numeric("aggregate_gn"),
    cooperative: boolean("cooperative"),
    certCommitment: text("cert_commitment"),
    turnsCommitted: integer("turns_committed"),
    evidenceCount: integer("evidence_count").notNull().default(0),
    firstSeenAt: tz("first_seen_at").notNull().defaultNow(),
    updatedAt: tz("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    byProvider: index("compute_channels_provider_idx").on(t.provider, t.openedHeight),
    byPayer: index("compute_channels_payer_idx").on(t.payer, t.openedHeight),
    byModel: index("compute_channels_model_idx").on(t.modelHash, t.openedHeight),
    byStatus: index("compute_channels_status_idx").on(t.status, t.openedHeight),
    byOpened: index("compute_channels_open_idx").on(t.openedHeight),
    byOffer: index("compute_channels_offer_idx").on(t.offerKey),
  }),
);

/**
 * Value movements with their meaning. One row per (event field) that moves
 * value; `kind` says how it may be used. Escrow is never here, refunds are not
 * revenue, and only kind = payment counts as compute revenue.
 */
export const settlements = pgTable(
  "settlements",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    channelId: text("channel_id"),
    kind: text("kind").notNull(),
    /** Event field the amount came from (minerPaid, refunded, …). */
    field: text("field").notNull(),
    amountPlanck: numeric("amount_planck").notNull(),
    /** Named counterparty when the event has one (auditor, fee account, holder). */
    counterparty: text("counterparty"),
    height: height("height").notNull(),
    eventIndex: integer("event_index").notNull(),
    time: tz("time"),
    section: text("section").notNull(),
    method: text("method").notNull(),
    extIndex: integer("ext_index"),
  },
  (t) => ({
    row: uniqueIndex("settlements_row_key").on(t.height, t.eventIndex, t.kind, t.field),
    byChannel: index("settlements_channel_idx").on(t.channelId, t.height),
    byKind: index("settlements_kind_idx").on(t.kind, t.height),
    byTime: index("settlements_time_idx").on(t.time),
  }),
);

/**
 * Signed standing offers. Sources: `chain` (read from an open-channel
 * extrinsic) and `mailbox` (the official listing). The same terms from both
 * yield one row (`offer_key` is a content hash). `signature_valid` is this
 * explorer's own verification — never the listing's claim.
 */
export const computeOffers = pgTable(
  "compute_offers",
  {
    offerKey: text("offer_key").primaryKey(),
    /** profiled (fee profile, spot) | forward (dated capacity) | spot */
    kind: text("kind").notNull(),
    provider: text("provider").notNull(),
    modelHash: text("model_hash").notNull(),
    precisionIndex: smallint("precision_index").notNull(),
    precision: text("precision").notNull(),
    enclaveKey: text("enclave_key").notNull(),
    /** A floor the payer must cover; not a price. */
    minEscrowPlanck: numeric("min_escrow_planck").notNull(),
    maxTurns: integer("max_turns").notNull(),
    maxDurationBlocks: integer("max_duration_blocks").notNull(),
    reattestEvery: integer("reattest_every").notNull(),
    capacityHint: integer("capacity_hint").notNull(),
    expiryBlock: height("expiry_block").notNull(),
    nonce: text("nonce").notNull(),
    feeProfile: smallint("fee_profile"),
    forward: jsonb("forward"),
    payload: jsonb("payload").notNull(),
    signatureHex: text("signature_hex"),
    signatureValid: boolean("signature_valid"),
    signatureMethod: text("signature_method"),
    /** The buyer's acceptance signature, when the offer was read on chain. */
    acceptanceValid: boolean("acceptance_valid"),
    /** chain | mailbox | both */
    source: text("source").notNull(),
    firstSource: text("first_source").notNull(),
    firstSeenHeight: height("first_seen_height"),
    firstSeenAt: tz("first_seen_at").notNull().defaultNow(),
    lastSeenHeight: height("last_seen_height"),
    lastSeenAt: tz("last_seen_at").notNull().defaultNow(),
    publishedAt: tz("published_at"),
    /** live | expired | consumed — recomputed against the finalized head. */
    state: text("state").notNull().default("live"),
    stateCheckedAt: tz("state_checked_at"),
    usesAccepted: integer("uses_accepted").notNull().default(0),
    usesFailed: integer("uses_failed").notNull().default(0),
    /** Venue metadata supplied alongside the listing (endpoint ads, slugs). Untrusted. */
    venue: jsonb("venue"),
    /** Facts the listing asserts about the miner. Reported, not verified here. */
    reportedFacts: jsonb("reported_facts"),
  },
  (t) => ({
    byProvider: index("compute_offers_provider_idx").on(t.provider, t.lastSeenAt),
    byModel: index("compute_offers_model_idx").on(t.modelHash, t.state),
    byExpiry: index("compute_offers_expiry_idx").on(t.expiryBlock),
    byState: index("compute_offers_state_idx").on(t.state, t.lastSeenAt),
    live: index("compute_offers_live_idx").on(t.modelHash, t.minEscrowPlanck).where(sql`${t.state} = 'live'`),
  }),
);

/** Each time an offer was observed in a source, with the finalized head at the time. */
export const offerObservations = pgTable(
  "offer_observations",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    offerKey: text("offer_key").notNull(),
    source: text("source").notNull(),
    observedAt: tz("observed_at").notNull().defaultNow(),
    finalizedHeight: height("finalized_height"),
    /** Offer expiry was still ahead of the finalized head when observed. */
    unexpired: boolean("unexpired"),
    publishedAt: tz("published_at"),
  },
  (t) => ({ byOffer: index("offer_observations_offer_idx").on(t.offerKey, t.observedAt) }),
);

/** On-chain uses of an offer: accepted (a channel opened) or failed (with the runtime error). */
export const offerUses = pgTable(
  "offer_uses",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    offerKey: text("offer_key").notNull(),
    channelId: text("channel_id"),
    height: height("height").notNull(),
    extIndex: integer("ext_index").notNull(),
    time: tz("time"),
    outcome: text("outcome").notNull(),
    error: text("error"),
  },
  (t) => ({
    row: uniqueIndex("offer_uses_row_key").on(t.offerKey, t.height, t.extIndex),
    byChannel: index("offer_uses_channel_idx").on(t.channelId),
  }),
);

/**
 * Miners (compute providers). Fields come from chain storage snapshots and
 * events; activity counts live in provider_hourly. Nothing here is a rank. Declared or attested hardware and benchmark caps are claims and
 * calibrated ceilings — never live GPU utilization.
 */
export const providers = pgTable(
  "providers",
  {
    address: text("address").primaryKey(),
    firstSeenHeight: height("first_seen_height"),
    lastSeenHeight: height("last_seen_height"),
    // — registration (minerStaking storage) —
    registeredHeight: height("registered_height"),
    registeredAt: tz("registered_at"),
    selfStakePlanck: numeric("self_stake_planck"),
    delegatedStakePlanck: numeric("delegated_stake_planck"),
    commissionRatePpb: integer("commission_rate_ppb"),
    isActive: boolean("is_active"),
    totalRewardsEarnedPlanck: numeric("total_rewards_earned_planck"),
    retiredHeight: height("retired_height"),
    // — hardware and calibration (hwCalibration storage) —
    attestedInventory: jsonb("attested_inventory"),
    attestedGpuCount: integer("attested_gpu_count"),
    benchmarkCap: jsonb("benchmark_cap"),
    calibrationVersion: integer("calibration_version"),
    capGflopsPerSec: numeric("cap_gflops_per_sec"),
    assuranceTier: text("assurance_tier"),
    hardwareFingerprint: text("hardware_fingerprint"),
    blacklisted: boolean("blacklisted").notNull().default(false),
    snapshotAt: tz("snapshot_at"),
    // — observed endpoint (only when a signed endpoint ad was verified) —
    endpoint: text("endpoint"),
    endpointAd: jsonb("endpoint_ad"),
    endpointVerifiedAt: tz("endpoint_verified_at"),
    updatedAt: tz("updated_at").notNull().defaultNow(),
  },
  (t) => ({ bySeen: index("providers_seen_idx").on(t.lastSeenHeight) }),
);

/** Per-provider activity for one hour, recomputed whole from the kept tables
 *  whenever the hour changes. List and profile views sum hours, so a window is
 *  exact however the blocks behind it arrived. */
export const providerHourly = pgTable(
  "provider_hourly",
  {
    provider: text("provider").notNull(),
    hour: tz("hour").notNull(),
    /** Distinct paying keys that opened a channel with this provider in the hour (not additive). */
    payers: integer("payers").notNull(),
    models: integer("models").notNull(),
    channelsOpened: integer("channels_opened").notNull(),
    channelsSettled: integer("channels_settled").notNull(),
    channelsRefunded: integer("channels_refunded").notNull(),
    channelsVoided: integer("channels_voided").notNull(),
    paymentPlanck: numeric("payment_planck").notNull(),
    refundPlanck: numeric("refund_planck").notNull(),
    slashPlanck: numeric("slash_planck").notNull(),
    workGn: numeric("work_gn").notNull(),
    evidenceRegistered: integer("evidence_registered").notNull(),
    disputesOpened: integer("disputes_opened").notNull(),
    fraudUpheld: integer("fraud_upheld").notNull(),
    failedAcks: integer("failed_acks").notNull(),
    offerOpensFailed: integer("offer_opens_failed").notNull(),
    offersAccepted: integer("offers_accepted").notNull(),
    ghostCompleted: integer("ghost_completed").notNull(),
    ghostExpired: integer("ghost_expired").notNull(),
    ghostIncorrect: integer("ghost_incorrect").notNull(),
    rewardsPlanck: numeric("rewards_planck").notNull(),
    slashedPlanck: numeric("slashed_planck").notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.provider, t.hour] }) }),
);

/** Per-model demand for one hour, from the channels that name the model. */
export const modelHourly = pgTable(
  "model_hourly",
  {
    modelHash: text("model_hash").notNull(),
    hour: tz("hour").notNull(),
    payers: integer("payers").notNull(),
    miners: integer("miners").notNull(),
    channelsOpened: integer("channels_opened").notNull(),
    channelsSettled: integer("channels_settled").notNull(),
    channelsRefunded: integer("channels_refunded").notNull(),
    paymentPlanck: numeric("payment_planck").notNull(),
    refundPlanck: numeric("refund_planck").notNull(),
    escrowLockedPlanck: numeric("escrow_locked_planck").notNull(),
    workGn: numeric("work_gn").notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.modelHash, t.hour] }) }),
);

/** A miner's registration for one model in the model registry (declared GPU / VRAM). */
export const providerModels = pgTable(
  "provider_models",
  {
    provider: text("provider").notNull(),
    modelHash: text("model_hash").notNull(),
    gpuModel: text("gpu_model"),
    vramGb: integer("vram_gb"),
    teeType: text("tee_type"),
    status: text("status"),
    registeredHeight: height("registered_height"),
    updatedHeight: height("updated_height").notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.provider, t.modelHash] }),
    byModel: index("provider_models_model_idx").on(t.modelHash),
  }),
);

/**
 * Models: the on-chain registry record, the gateway catalog entry, and
 * registry-reported market statistics. Registry numbers are what participants
 * and the protocol recorded — reported data, not this explorer's measurements.
 */
export const models = pgTable(
  "models",
  {
    modelHash: text("model_hash").primaryKey(),
    registryName: text("registry_name"),
    registryVersion: text("registry_version"),
    publisher: text("publisher"),
    registeredHeight: height("registered_height"),
    verifiedHeight: height("verified_height"),
    deprecatedHeight: height("deprecated_height"),
    revokedHeight: height("revoked_height"),
    // — registry-reported (modelRegistry storage) —
    registry: jsonb("registry"),
    registryStatus: text("registry_status"),
    architecture: text("architecture"),
    paramsBillion: integer("params_billion"),
    supportedPrecisions: jsonb("supported_precisions"),
    gflopsPerToken: numeric("gflops_per_token"),
    minVramGb: integer("min_vram_gb"),
    onlineMinerCount: integer("online_miner_count"),
    avgPricePerGflopPlanck: numeric("avg_price_per_gflop_planck"),
    avgLatencyMs: numeric("avg_latency_ms"),
    p99LatencyMs: numeric("p99_latency_ms"),
    taskSuccessRatePpm: integer("task_success_rate_ppm"),
    totalTasksCompleted: numeric("total_tasks_completed"),
    totalGflopsConsumed: numeric("total_gflops_consumed"),
    market: jsonb("market"),
    stats: jsonb("stats"),
    measuredRoots: jsonb("measured_roots"),
    snapshotAt: tz("snapshot_at"),
    // — gateway catalog —
    gatewayListed: boolean("gateway_listed").notNull().default(false),
    gatewayId: text("gateway_id"),
    gateway: jsonb("gateway"),
    gatewayFirstSeenAt: tz("gateway_first_seen_at"),
    gatewayLastSeenAt: tz("gateway_last_seen_at"),
    firstSeenAt: tz("first_seen_at").notNull().defaultNow(),
    updatedAt: tz("updated_at").notNull().defaultNow(),
  },
  (t) => ({ byGateway: index("models_gateway_idx").on(t.gatewayListed) }),
);

/** Disputes over a channel's work: opened by a challenger, resolved on chain. */
export const disputes = pgTable(
  "disputes",
  {
    channelId: text("channel_id").notNull(),
    openedHeight: height("opened_height").notNull(),
    openedAt: tz("opened_at"),
    challenger: text("challenger"),
    contestedTurn: integer("contested_turn"),
    bisections: integer("bisections").notNull().default(0),
    /** open | dismissed | fraud_upheld */
    status: text("status").notNull(),
    statusHeight: height("status_height").notNull(),
    resolvedHeight: height("resolved_height"),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.channelId, t.openedHeight] }),
    byChallenger: index("disputes_challenger_idx").on(t.challenger, t.openedHeight),
    byStatus: index("disputes_status_idx").on(t.status, t.openedHeight),
  }),
);

/**
 * Delegated spending keys (flopSessionKeys): an owner lets a delegate key
 * spend within caps. A channel's paying key may be one of these, which is one
 * reason a paying key is not an "agent".
 */
export const agentSessions = pgTable(
  "agent_sessions",
  {
    owner: text("owner").notNull(),
    delegate: text("delegate").notNull(),
    /** Null when the session was created before this explorer's coverage began. */
    createdHeight: height("created_height"),
    createdAt: tz("created_at"),
    spendingCapPlanck: numeric("spending_cap_planck"),
    perTxLimitPlanck: numeric("per_tx_limit_planck"),
    dailyCapPlanck: numeric("daily_cap_planck"),
    expiresAtBlock: height("expires_at_block"),
    callsExecuted: integer("calls_executed").notNull().default(0),
    spentPlanck: numeric("spent_planck").notNull().default("0"),
    status: text("status"),
    statusHeight: height("status_height"),
    lastHeight: height("last_height").notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.owner, t.delegate] }),
    byDelegate: index("agent_sessions_delegate_idx").on(t.delegate, t.createdHeight),
  }),
);

/** On-chain agent identity registry (agentIdentity): declared identities, not proof of autonomy. */
export const agentIdentities = pgTable(
  "agent_identities",
  {
    agentId: text("agent_id").primaryKey(),
    owner: text("owner"),
    name: text("name"),
    did: text("did"),
    agentType: text("agent_type"),
    status: text("status"),
    verifiedBy: text("verified_by"),
    verifiedHeight: height("verified_height"),
    reputationScore: integer("reputation_score"),
    tasksCompleted: integer("tasks_completed").notNull().default(0),
    taskFailures: integer("task_failures").notNull().default(0),
    taskVolumePlanck: numeric("task_volume_planck").notNull().default("0"),
    registeredHeight: height("registered_height"),
    updatedHeight: height("updated_height").notNull(),
  },
  (t) => ({ byOwner: index("agent_identities_owner_idx").on(t.owner) }),
);

/** Validator registry (validators storage) and consensus set (session storage). */
export const validators = pgTable(
  "validators",
  {
    address: text("address").primaryKey(),
    totalStakePlanck: numeric("total_stake_planck"),
    selfStakePlanck: numeric("self_stake_planck"),
    delegatedStakePlanck: numeric("delegated_stake_planck"),
    performanceScore: integer("performance_score"),
    epochJoined: height("epoch_joined"),
    commissionRatePpb: integer("commission_rate_ppb"),
    blacklisted: boolean("blacklisted"),
    /** In `validators.activeValidators` (staking registry). */
    active: boolean("active").notNull().default(false),
    /** In `session.validators` (the set actually authoring/finalizing). */
    consensus: boolean("consensus").notNull().default(false),
    firstSeenHeight: height("first_seen_height"),
    snapshotAt: tz("snapshot_at"),
  },
);

/**
 * Rewards and subsidies as recorded on chain. These are emissions and
 * protocol distributions — never inference revenue. Voucher eligibility is
 * not evaluated here.
 */
export const rewardRecords = pgTable(
  "reward_records",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    /** distribution | miner | agent_pool | staker_pool | miner_staking | subsidy | consensus */
    kind: text("kind").notNull(),
    recipient: text("recipient"),
    amountPlanck: numeric("amount_planck").notNull(),
    gnContribution: numeric("gn_contribution"),
    height: height("height").notNull(),
    eventIndex: integer("event_index").notNull(),
    time: tz("time"),
    detail: jsonb("detail"),
  },
  (t) => ({
    row: uniqueIndex("reward_records_row_key").on(t.height, t.eventIndex, t.kind, t.recipient),
    byRecipient: index("reward_records_recipient_idx").on(t.recipient, t.height),
    byKind: index("reward_records_kind_idx").on(t.kind, t.height),
  }),
);

/** Slashings across scopes (channel fraud, miner stake, validators, storage providers). */
export const slashingRecords = pgTable(
  "slashing_records",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    scope: text("scope").notNull(),
    subject: text("subject"),
    channelId: text("channel_id"),
    reason: text("reason"),
    amountPlanck: numeric("amount_planck").notNull(),
    blacklisted: boolean("blacklisted"),
    height: height("height").notNull(),
    eventIndex: integer("event_index").notNull(),
    time: tz("time"),
    method: text("method").notNull(),
  },
  (t) => ({
    row: uniqueIndex("slashing_records_row_key").on(t.height, t.eventIndex, t.scope),
    bySubject: index("slashing_records_subject_idx").on(t.subject, t.height),
  }),
);

/**
 * Issuance of the voucher campaign's instruments (assets.Issued for an
 * instrument named in on-chain campaign storage). An observed issuance record;
 * this explorer does not determine who was eligible or what a voucher is worth.
 */
export const voucherRecords = pgTable(
  "voucher_records",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    instrument: text("instrument").notNull(),
    beneficiary: text("beneficiary"),
    amountPlanck: numeric("amount_planck").notNull(),
    height: height("height").notNull(),
    eventIndex: integer("event_index").notNull(),
    time: tz("time"),
  },
  (t) => ({
    row: uniqueIndex("voucher_records_row_key").on(t.height, t.eventIndex),
    byBeneficiary: index("voucher_records_beneficiary_idx").on(t.beneficiary, t.height),
  }),
);

/** Hourly compute activity, kept forever: the basis for day-scale charts. */
export const computeHourly = pgTable(
  "compute_hourly",
  {
    hour: tz("hour").notNull(),
    channelsOpened: integer("channels_opened").notNull(),
    channelsSettled: integer("channels_settled").notNull(),
    channelsRefunded: integer("channels_refunded").notNull(),
    channelsVoided: integer("channels_voided").notNull(),
    paymentPlanck: numeric("payment_planck").notNull(),
    burnPlanck: numeric("burn_planck").notNull(),
    refundPlanck: numeric("refund_planck").notNull(),
    slashPlanck: numeric("slash_planck").notNull(),
    escrowLockedPlanck: numeric("escrow_locked_planck").notNull(),
    evidenceRegistered: integer("evidence_registered").notNull(),
    offersAccepted: integer("offers_accepted").notNull(),
    offersFailed: integer("offers_failed").notNull(),
    /** Distinct paying keys opening a channel in the hour (not additive). */
    payers: integer("payers").notNull(),
    /** Distinct miners with a channel opened in the hour (not additive). */
    miners: integer("miners").notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.hour] }) }),
);

/** Periodic on-chain totals and protocol state (protocol-reported, with the block they were read at). */
export const chainSnapshots = pgTable(
  "chain_snapshots",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    observedAt: tz("observed_at").notNull().defaultNow(),
    height: height("height").notNull(),
    blockHash: text("block_hash").notNull(),
    /** e.g. computeChannel totals, campaign state, miner / model counts */
    data: jsonb("data").notNull(),
  },
  (t) => ({ byTime: index("chain_snapshots_time_idx").on(t.observedAt) }),
);

// ─── Observability and intelligence ─────────────────────────────────────────

/** Services Sentinel probes from its own vantage point. */
export const serviceEndpoints = pgTable("service_endpoints", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  /** Stable key for the seeded row (rpc:0, gateway, faucet, mailbox). */
  key: text("key").notNull().unique(),
  label: text("label").notNull(),
  /** rpc | gateway | faucet | mailbox */
  kind: text("kind").notNull(),
  url: text("url").notNull(),
  /** What the probe measures, in one line (shown in the UI). */
  method: text("method").notNull(),
  intervalSeconds: integer("interval_seconds").notNull().default(60),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: tz("created_at").notNull().defaultNow(),
});

/** Timestamped, bounded health observations. `ok` means the measured method
 *  answered as expected — never that a service works end to end. */
export const healthObservations = pgTable(
  "health_observations",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    endpointId: bigint("endpoint_id", { mode: "number" }).notNull(),
    observedAt: tz("observed_at").notNull().defaultNow(),
    ok: boolean("ok").notNull(),
    latencyMs: integer("latency_ms"),
    /** What was measured, e.g. system_chain + genesis match */
    method: text("method"),
    detail: jsonb("detail"),
  },
  (t) => ({
    byEndpoint: index("health_observations_endpoint_idx").on(t.endpointId, t.observedAt),
    byTime: index("health_observations_time_idx").on(t.observedAt),
  }),
);

/** Outages and degradations derived from consecutive failed probes, or entered by hand. */
export const incidents = pgTable("incidents", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  endpointId: bigint("endpoint_id", { mode: "number" }),
  title: text("title").notNull(),
  body: text("body"),
  severity: text("severity").notNull().default("degraded"),
  /** probe (derived from health observations) | manual | reported (third-party source) */
  origin: text("origin").notNull().default("probe"),
  startedAt: tz("started_at").notNull(),
  endedAt: tz("ended_at"),
  /** Consecutive failed probes when the incident opened. */
  failedProbes: integer("failed_probes"),
  sourceUrl: text("source_url"),
  createdAt: tz("created_at").notNull().defaultNow(),
});

/**
 * Timestamped captures of off-chain sources (faucet limits, gateway catalog,
 * mailbox listing, documentation pages): what a source said, when, and a hash
 * of the body. Evidence for investigations; third-party text is data.
 */
export const sourceObservations = pgTable(
  "source_observations",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    source: text("source").notNull(),
    url: text("url").notNull(),
    observedAt: tz("observed_at").notNull().defaultNow(),
    ok: boolean("ok").notNull(),
    httpStatus: integer("http_status"),
    sha256: text("sha256"),
    /** Kept only for small, high-value bodies (faucet limits, doc statements). */
    body: jsonb("body"),
    /** Extracted, comparable summary — a change here is a catalog or policy change. */
    summary: jsonb("summary"),
  },
  (t) => ({ bySource: index("source_observations_source_idx").on(t.source, t.observedAt) }),
);

/**
 * Evidence an intelligence report rests on: a pointer to the record a claim
 * comes from, with when it was observed and how it was validated.
 */
export const publicEvidence = pgTable(
  "public_evidence",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    /** chain_event | extrinsic | storage | offer | source_snapshot | health */
    kind: text("kind").notNull(),
    /** How to find it: `block:height:event:index`, a storage key, a URL + sha256, an offer key. */
    locator: text("locator").notNull(),
    blockHeight: height("block_height"),
    blockHash: text("block_hash"),
    eventIndex: integer("event_index"),
    /** When this explorer observed it. */
    observedAt: tz("observed_at").notNull().defaultNow(),
    /** When it took effect on chain or in the source. */
    effectiveAt: tz("effective_at"),
    payload: jsonb("payload"),
    /** verified (checked here) | reported (as the source stated) */
    validationStatus: text("validation_status").notNull().default("verified"),
    note: text("note"),
  },
  (t) => ({ byKind: index("public_evidence_kind_idx").on(t.kind, t.blockHeight) }),
);

/** Versioned meanings of the metrics this explorer publishes. */
export const metricDefinitions = pgTable("metric_definitions", {
  key: text("key").primaryKey(),
  version: integer("version").notNull(),
  label: text("label").notNull(),
  description: text("description").notNull(),
  unit: text("unit").notNull(),
  /** Settlement kinds summed into the metric. */
  includes: jsonb("includes"),
  excludes: text("excludes"),
  createdAt: tz("created_at").notNull().defaultNow(),
});

/** Intelligence reports. `deterministic` ones are generated from observations
 *  by this explorer; `analysis` ones are written by the Sentinel agent or a human. */
export const intelligenceReports = pgTable(
  "intelligence_reports",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    /** Stable identity for a deterministic signal, so it updates instead of duplicating. */
    key: text("key").unique(),
    kind: text("kind").notNull().default("analysis"),
    severity: text("severity").notNull().default("info"),
    status: text("status").notNull().default("open"),
    title: text("title").notNull(),
    body: text("body").notNull(),
    /** affected entities: {type, id, label}[] */
    entities: jsonb("entities"),
    /** references into public_evidence: {evidenceId, kind, locator, observedAt}[] */
    evidence: jsonb("evidence"),
    /** stated confidence / uncertainty, in the report's own terms */
    confidence: text("confidence"),
    /** how the conclusion was reached */
    methodology: text("methodology"),
    firstObservedAt: tz("first_observed_at").notNull().defaultNow(),
    lastObservedAt: tz("last_observed_at").notNull().defaultNow(),
    publishedAt: tz("published_at").notNull().defaultNow(),
  },
  (t) => ({ byTime: index("intelligence_reports_time_idx").on(t.publishedAt) }),
);
