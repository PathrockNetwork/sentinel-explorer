/**
 * Compute-native extraction: turns one decoded finalized block into the
 * records this explorer keeps as history.
 *
 * Pure — no I/O, no clocks beyond the block's own timestamp — so it is
 * unit-tested against captured blocks. The indexer only persists what this
 * returns, which keeps the semantics (what counts as a payment, which event
 * closes a channel, what an offer proves) in one reviewable place.
 *
 * Rules, per the product proposal:
 *  - Escrow is locked value, not spend. Only settlement events move money.
 *  - Every value movement carries its event field name, so a metric is a sum
 *    over named kinds (SETTLEMENT_KINDS → metric_definitions), never an
 *    interpretation made at read time.
 *  - Nothing is inferred: a channel's model is the one named on chain, or null.
 *  - Rows are keyed by (height, event_index), so persisting a block twice is a
 *    no-op. Counters are therefore never accumulated here; the indexer derives
 *    them from rows it actually inserted.
 */
import type { CallDesc, ParsedBlock, ParsedEvent } from "./substrate";
import { normalizeOffer, offerKey, offerKind, verifyAcceptanceSignature, verifyOfferSignature } from "./offers";

/** Event sections kept forever as compute-native history (runtime camelCase names). */
export const COMPUTE_EVENT_SECTIONS = new Set([
  "computeChannel", "minerStaking", "minerSlashing", "hwCalibration", "modelRegistry", "blockRewards",
  "flopSessionKeys", "agentWallet", "agentIdentity", "validators", "campaign", "flopSubsidy",
  "syntheticTasks", "daRegistry", "meteringVerifier", "workVesting", "airdropVesting", "hasStation",
  "settlementGroth16Pallet", "settlementRisc0Pallet", "settlementUltraplonkPallet", "settlementPlonky2Pallet",
  "settlementFFlonkPallet", "settlementSp1Pallet", "settlementUltrahonkPallet", "settlementEzklPallet", "settlementTeePallet",
]);

// ─── value helpers ──────────────────────────────────────────────────────────

type D = Record<string, unknown>;

const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);
const lower = (v: unknown): string | null => (typeof v === "string" && v.length > 2 && /^0x[0-9a-fA-F]+$/.test(v) ? v.toLowerCase() : null);
const small = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isSafeInteger(v)) return v;
  if (typeof v === "string" && /^0x[0-9a-fA-F]{1,13}$/.test(v)) return Number(BigInt(v));
  if (typeof v === "string" && /^\d{1,13}$/.test(v)) return Number(v);
  return null;
};
/** Planck as an exact decimal string: safe numbers, decimal strings and canonical hex all accepted. */
export const planck = (v: unknown): string | null => {
  if (typeof v === "number" && Number.isSafeInteger(v) && v >= 0) return String(v);
  if (typeof v === "string" && /^\d{1,39}$/.test(v)) return v;
  if (typeof v === "string" && /^0x[0-9a-fA-F]{1,32}$/.test(v)) return BigInt(v).toString();
  return null;
};
const flag = (v: unknown): boolean | null => (typeof v === "boolean" ? v : null);
/** Enum values decode as `{ variantName: value }`; return the variant name. */
export const variant = (v: unknown): string | null => {
  if (typeof v === "string") return v;
  if (v && typeof v === "object" && !Array.isArray(v)) {
    const keys = Object.keys(v as D);
    return keys.length === 1 ? keys[0]! : null;
  }
  return null;
};
/** `Bytes` decode as hex of UTF-8 bytes; render as text when it is valid UTF-8. */
export const bytes = (v: unknown): string | null => {
  const hex = lower(v);
  if (!hex) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(hex.slice(2).match(/../g)!.map((b) => Number.parseInt(b, 16))));
  } catch {
    return hex;
  }
};
const pick = (d: D, keys: string[]): D => Object.fromEntries(keys.filter((k) => d[k] !== undefined).map((k) => [k, d[k]]));
const json = (v: unknown): D => JSON.parse(JSON.stringify(v ?? {}, (_k, x) => (typeof x === "bigint" ? x.toString() : x))) as D;

// ─── settlement semantics ───────────────────────────────────────────────────

/**
 * Which event fields move value and how each kind may be used. This table is
 * the single source for `settlements.kind`; metric_definitions are generated
 * from it so the UI, the API and the sums cannot drift apart.
 *
 * Only `revenue` kinds count as compute revenue (value paid to a miner for
 * work). Everything else is reported separately: refunds return the payer's
 * own locked funds, burns and slashes destroy value, accrued and earmarked
 * amounts are accounted but not yet paid, and forward claims have semantics
 * this explorer has not independently verified.
 */
export const SETTLEMENT_KINDS = {
  payment: { label: "Payment to miner", revenue: true, note: "Settled, ForwardSettled, UnrecoverableTranscriptVoided: value actually paid to the miner for work." },
  burn: { label: "Burned", revenue: false, note: "Settled.burned: destroyed at settlement; revenue to no one." },
  refund: { label: "Refund to payer", revenue: false, note: "Locked escrow returned to the paying account (timeouts, expiry, degradation, voids)." },
  slash: { label: "Slashed", revenue: false, note: "Value destroyed for upheld fraud or forfeited audit data." },
  damages: { label: "Buyer damages", revenue: false, note: "ForwardSettled: damages credited to the buyer." },
  bounty: { label: "Backup bounty", revenue: false, note: "ForwardSettled: bounty credited to a backup miner." },
  bond_release: { label: "Bond released", revenue: false, note: "A miner's forward bond returned after delivery or cancellation." },
  forward_claim: { label: "Forward claim", revenue: false, note: "ForwardAvailabilityClaimed, ForwardDistributionClaimed: semantics not independently verified; never counted as revenue." },
  audit_fee_paid: { label: "Audit fee paid", revenue: false, note: "AuditFeeClaimed: paid to the auditing validator." },
  audit_fee_earmarked: { label: "Audit fee earmarked", revenue: false, note: "AuditFeeEarmarked: reserved for audit, not yet paid." },
  validator_fee_accrued: { label: "Validator fee accrued", revenue: false, note: "ValidatorFeeAccrued: accounted to a fee account; not a transfer." },
} as const;
export type SettlementKind = keyof typeof SETTLEMENT_KINDS;

type Rule = { kind: SettlementKind; field: string; counterparty?: string };
const RULES: Record<string, Rule[]> = {
  Settled: [{ kind: "payment", field: "minerPaid" }, { kind: "burn", field: "burned" }],
  ForwardSettled: [
    { kind: "payment", field: "minerPaid" },
    { kind: "refund", field: "buyerRefunded" },
    { kind: "damages", field: "buyerDamages" },
    { kind: "bounty", field: "backupBounty" },
    { kind: "bond_release", field: "bondReleased" },
    { kind: "slash", field: "bondSlashed" },
  ],
  UnrecoverableTranscriptVoided: [{ kind: "payment", field: "minerPaid" }, { kind: "refund", field: "agentRefunded" }],
  TimedOutRefunded: [{ kind: "refund", field: "refunded" }],
  ForceOpenExpired: [{ kind: "refund", field: "refunded" }],
  DegradedRefunded: [{ kind: "refund", field: "refunded" }],
  ToplocEscalationTimedOut: [{ kind: "refund", field: "refunded" }],
  AuditDataForfeited: [{ kind: "refund", field: "agentRefunded" }, { kind: "slash", field: "slashed" }],
  FraudUpheld: [{ kind: "slash", field: "slashed" }],
  ToplocFraudUpheld: [{ kind: "slash", field: "slashed" }],
  ForwardBondReleased: [{ kind: "bond_release", field: "amount" }],
  ForwardAvailabilityClaimed: [{ kind: "forward_claim", field: "amount" }],
  ForwardDistributionClaimed: [{ kind: "forward_claim", field: "amount", counterparty: "holder" }],
  AuditFeeClaimed: [{ kind: "audit_fee_paid", field: "amount", counterparty: "validator" }],
  AuditFeeEarmarked: [{ kind: "audit_fee_earmarked", field: "amount" }],
  ValidatorFeeAccrued: [{ kind: "validator_fee_accrued", field: "amount", counterparty: "feeAccount" }],
};

// ─── channel lifecycle ──────────────────────────────────────────────────────

/** Terminal states rank highest, so an out-of-order backfill cannot reopen a closed channel. */
export const STATUS_RANK: Record<string, number> = {
  pending_ack: 1, open: 2, disputed: 3, settlement_posted: 4,
  settled: 6, certificate_settled: 6, forward_settled: 6, refunded: 6, voided: 6, fraud_upheld: 7,
};

type Provenance = [height: number, eventIndex: number];

export type OpenMethod = "offer" | "force" | "direct" | "forward";

/** Events that establish a channel, and the state they leave it in. */
const OPENING: Record<string, { kind: "direct" | "forward"; status: string; method: OpenMethod }> = {
  ForceOpenRequested: { kind: "direct", status: "pending_ack", method: "force" },
  ChannelOpened: { kind: "direct", status: "open", method: "direct" },
  ForwardChannelOpened: { kind: "forward", status: "open", method: "forward" },
};
/** State changes; the newest (height, event) wins. */
const STATUS_OF: Record<string, string> = {
  Settled: "settled",
  CertificateSettled: "certificate_settled",
  ForwardSettled: "forward_settled",
  TimedOutRefunded: "refunded",
  ForceOpenExpired: "refunded",
  UnrecoverableTranscriptVoided: "voided",
  DisputeOpened: "disputed",
  DisputeDismissed: "open",
  FraudUpheld: "fraud_upheld",
  ToplocFraudUpheld: "fraud_upheld",
  SettlementPosted: "settlement_posted",
};
const REFUND_REASON: Record<string, string> = {
  TimedOutRefunded: "timeout",
  ForceOpenExpired: "force_open_expired",
  DegradedRefunded: "degraded",
};

export type ChannelState = {
  channelId: string;
  kind: "direct" | "forward" | null;
  payer: string | null;
  provider: string | null;
  escrowPlanck: string | null;
  escrowAt: Provenance | null;
  openedHeight: number | null;
  openedAt: Date | null;
  openedExtIndex: number | null;
  openMethod: OpenMethod | null;
  measuredRoot: string | null;
  modelHash: string | null;
  precision: string | null;
  agentKey: string | null;
  enclaveKey: string | null;
  maxTurns: number | null;
  maxDurationBlocks: number | null;
  reattestEvery: number | null;
  settlementClass: string | null;
  feeProfile: number | null;
  assuranceClass: string | null;
  offerKey: string | null;
  offerNonce: string | null;
  offerExpiryBlock: number | null;
  calibration: D | null;
  forward: D | null;
  ackDeadlineBlock: number | null;
  status: string | null;
  statusAt: Provenance | null;
  refundReason: string | null;
  closedHeight: number | null;
  closedAt: Date | null;
  settlementKind: string | null;
  finalRoot: string | null;
  settlementPostedHeight: number | null;
  challengeEndBlock: number | null;
  aggregateGn: string | null;
  cooperative: boolean | null;
  certCommitment: string | null;
  turnsCommitted: number | null;
};

const emptyChannel = (channelId: string): ChannelState => ({
  channelId, kind: null, payer: null, provider: null, escrowPlanck: null, escrowAt: null, openedHeight: null, openedAt: null,
  openedExtIndex: null, openMethod: null, measuredRoot: null, modelHash: null, precision: null, agentKey: null, enclaveKey: null,
  maxTurns: null, maxDurationBlocks: null, reattestEvery: null, settlementClass: null, feeProfile: null, assuranceClass: null,
  offerKey: null, offerNonce: null, offerExpiryBlock: null, calibration: null, forward: null, ackDeadlineBlock: null,
  status: null, statusAt: null, refundReason: null, closedHeight: null, closedAt: null, settlementKind: null, finalRoot: null,
  settlementPostedHeight: null, challengeEndBlock: null, aggregateGn: null, cooperative: null, certCommitment: null, turnsCommitted: null,
});

/** Is `(h, e)` not older than recorded provenance? Missing provenance always loses. */
export const notOlder = (recorded: Provenance | null, h: number, e: number): boolean =>
  recorded === null || h > recorded[0] || (h === recorded[0] && e >= recorded[1]);

const FILLED = [
  "kind", "payer", "provider", "measuredRoot", "modelHash", "precision", "agentKey", "enclaveKey", "maxTurns", "maxDurationBlocks",
  "reattestEvery", "settlementClass", "feeProfile", "assuranceClass", "offerKey", "offerNonce", "offerExpiryBlock", "calibration",
  "forward", "ackDeadlineBlock", "refundReason", "settlementKind", "finalRoot", "settlementPostedHeight", "challengeEndBlock",
  "aggregateGn", "cooperative", "certCommitment", "turnsCommitted",
] as const satisfies readonly (keyof ChannelState)[];

/**
 * Merge a block's view of a channel into stored state. Facts fill in when
 * missing; state and escrow follow the newest event; opening facts come from
 * the earliest opening event. Blocks can therefore be persisted in any order
 * (backfill after follow) and converge on the same row.
 */
export function mergeChannel(stored: ChannelState | null, incoming: ChannelState): ChannelState {
  if (!stored) return incoming;
  const out: ChannelState = { ...stored };
  const target = out as unknown as Record<string, unknown>;
  for (const key of FILLED) {
    const value = incoming[key] as unknown;
    if (value !== null && value !== undefined) target[key] = value;
  }
  if (incoming.openMethod === "offer" || stored.openMethod === null) out.openMethod = incoming.openMethod ?? stored.openMethod;
  if (incoming.openedHeight !== null && (stored.openedHeight === null || incoming.openedHeight <= stored.openedHeight)) {
    out.openedHeight = incoming.openedHeight;
    out.openedAt = incoming.openedAt;
    out.openedExtIndex = incoming.openedExtIndex;
  }
  if (incoming.escrowAt && notOlder(stored.escrowAt, incoming.escrowAt[0], incoming.escrowAt[1])) {
    out.escrowPlanck = incoming.escrowPlanck;
    out.escrowAt = incoming.escrowAt;
  }
  if (incoming.statusAt && incoming.status && notOlder(stored.statusAt, incoming.statusAt[0], incoming.statusAt[1])) {
    out.status = incoming.status;
    out.statusAt = incoming.statusAt;
    if ((STATUS_RANK[incoming.status] ?? 0) >= 6 && incoming.closedHeight !== null) {
      out.closedHeight = incoming.closedHeight;
      out.closedAt = incoming.closedAt;
    }
  }
  return out;
}

/** Chain-level facts of one block, kept on the block row so history survives the raw window. */
export function blockSummary(block: ParsedBlock): { feesPlanck: string; tipsPlanck: string; transfers: number; signers: number } {
  let fees = 0n;
  let tips = 0n;
  let transfers = 0;
  const signers = new Set<string>();
  for (const ev of block.events) {
    if (ev.section === "transactionPayment" && ev.method === "TransactionFeePaid") {
      fees += BigInt(planck((ev.data as D).actualFee) ?? "0");
      tips += BigInt(planck((ev.data as D).tip) ?? "0");
    } else if (ev.section === "balances" && ev.method === "Transfer") transfers++;
  }
  for (const e of block.extrinsics) if (e.isSigned && e.signer) signers.add(e.signer);
  return { feesPlanck: fees.toString(), tipsPlanck: tips.toString(), transfers, signers: signers.size };
}

// ─── row shapes (what the indexer persists) ─────────────────────────────────

export type ComputeEventRow = {
  height: number; eventIndex: number; blockHash: string; time: Date | null; section: string; method: string;
  /** Channel the event belongs to, when it names one. */
  channelId: string | null;
  /** Accounts the event names on each side, for per-account timelines. */
  provider: string | null;
  payer: string | null;
  extIndex: number | null;
  extSigner: string | null;
  data: D;
};

export type SettlementRow = {
  channelId: string | null; kind: SettlementKind; field: string; amountPlanck: string; counterparty: string | null;
  height: number; eventIndex: number; time: Date | null; section: string; method: string; extIndex: number | null;
};

export type OfferRow = {
  offerKey: string; kind: "profiled" | "forward" | "spot"; provider: string; modelHash: string;
  precisionIndex: number; precision: string; enclaveKey: string; minEscrowPlanck: string; maxTurns: number;
  maxDurationBlocks: number; reattestEvery: number; capacityHint: number; expiryBlock: number; nonce: string;
  feeProfile: number | null; forward: D | null; payload: D; signatureHex: string | null; signatureValid: boolean | null;
  signatureMethod: string | null; acceptanceValid: boolean | null; source: "chain"; firstSeenHeight: number; lastSeenHeight: number;
};

export type OfferUseRow = {
  offerKey: string; channelId: string | null; height: number; extIndex: number; time: Date | null;
  outcome: "accepted" | "failed"; error: string | null;
};

export type TransferRow = { height: number; eventIndex: number; time: Date | null; fromAddress: string | null; toAddress: string | null; amountPlanck: string };

export type ProviderModelRow = {
  provider: string; modelHash: string; gpuModel: string | null; vramGb: number | null; teeType: string | null;
  status: string | null; registeredHeight: number | null; updatedHeight: number;
};

export type ModelEventRow = {
  modelHash: string; height: number; eventIndex: number; registeredHeight?: number; verifiedHeight?: number;
  deprecatedHeight?: number; revokedHeight?: number; registryName?: string | null; version?: string | null; publisher?: string | null;
};

export type RewardRow = {
  kind: "distribution" | "miner" | "agent_pool" | "staker_pool" | "miner_staking" | "subsidy" | "consensus";
  recipient: string | null; amountPlanck: string; gnContribution: string | null; height: number; eventIndex: number;
  time: Date | null; section: string; method: string; detail: D;
};

export type SlashingRow = {
  scope: "channel" | "stake" | "validator" | "da"; subject: string | null; channelId: string | null; reason: string | null;
  amountPlanck: string; blacklisted: boolean | null; height: number; eventIndex: number; time: Date | null; method: string;
};

export type DisputeOpenRow = { channelId: string; openedHeight: number; openedAt: Date | null; challenger: string | null; contestedTurn: number | null };
export type DisputeUpdateRow = { channelId: string; height: number; eventIndex: number; time: Date | null; status: "dismissed" | "fraud_upheld" | null; bisection: boolean };

/** Per-block delta for a delegated spending key, folded from inserted events only. */
export type AgentSessionRow = {
  owner: string; delegate: string; createdHeight: number | null; createdAt: Date | null; spendingCapPlanck: string | null;
  perTxLimitPlanck: string | null; dailyCapPlanck: string | null; expiresAtBlock: number | null;
  /** Calls and spend in these events — safe to add, because the events are new rows. */
  calls: number; spentPlanck: string;
  status: string | null; statusAt: Provenance | null; lastHeight: number;
};

export type Extracted = {
  computeEvents: ComputeEventRow[];
  /** Per-block view of each channel touched; merged into storage by the indexer. */
  channels: Map<string, ChannelState>;
  settlements: SettlementRow[];
  offers: OfferRow[];
  offerUses: OfferUseRow[];
  transfers: TransferRow[];
  /** Accounts named by compute events or calls, and the height they were first seen at. */
  accounts: Map<string, { firstHeight: number }>;
  providerModels: ProviderModelRow[];
  modelEvents: ModelEventRow[];
  rewards: RewardRow[];
  slashing: SlashingRow[];
  disputeOpens: DisputeOpenRow[];
  disputeUpdates: DisputeUpdateRow[];
  vouchers: { instrument: string; beneficiary: string | null; amountPlanck: string; height: number; eventIndex: number; time: Date | null }[];
};

/** A compute event as the indexer reads back the rows it inserted. */
export type FoldEvent = { height: number; eventIndex: number; time: Date | null; section: string; method: string; data: D };

// ─── extraction ─────────────────────────────────────────────────────────────

export type ExtractOptions = {
  /** Genesis hash, bound into every offer signature. */
  genesis: string;
  /** Campaign instrument ids (from on-chain `campaign` storage) whose issuance is recorded. */
  campaignInstruments?: ReadonlySet<string>;
};

/** One call that opens or funds with a signed offer. */
type Open = {
  extIndex: number;
  call: CallDesc;
  kind: "offer" | "direct" | "force" | "forward";
  /** Account the channel is being opened with (offer.miner / args.miner). */
  provider: string | null;
  nonce: string | null;
  offerKey: string | null;
  consumed: boolean;
  args: D;
};

const OFFER_CALLS = new Set(["openChannelWithOffer", "openChannelWithProfiledOffer", "fundForwardOffer"]);
const kindOf = (method: string): Open["kind"] =>
  method === "fundForwardOffer" ? "forward" : method.startsWith("openChannelWith") ? "offer" : method === "forceOpen" ? "force" : "direct";

/**
 * Extract every compute-native record from one decoded block. Never throws on
 * an unexpected event shape: a missing field yields null, and an offer that
 * cannot be represented exactly is skipped rather than guessed.
 */
export async function extractCompute(block: ParsedBlock, opts: ExtractOptions): Promise<Extracted> {
  const out: Extracted = {
    computeEvents: [], channels: new Map(), settlements: [], offers: [], offerUses: [], transfers: [], accounts: new Map(),
    providerModels: [], modelEvents: [], rewards: [], slashing: [], disputeOpens: [], disputeUpdates: [], vouchers: [],
  };
  const H = block.height;
  const see = (address: string | null | undefined): void => {
    if (address && !out.accounts.has(address)) out.accounts.set(address, { firstHeight: H });
  };
  const channel = (id: string | null): ChannelState | null => {
    if (!id) return null;
    let c = out.channels.get(id);
    if (!c) out.channels.set(id, (c = emptyChannel(id)));
    return c;
  };
  const extAt = (extIndex: number | null): (ParsedBlock["extrinsics"][number] | undefined) =>
    extIndex === null ? undefined : block.extrinsics.find((e) => e.extIndex === extIndex);

  // Pass 1 — calls that open or fund with a signed offer (top-level and batched).
  const opens: Open[] = [];
  for (const ext of block.extrinsics) {
    for (const call of [ext, ...ext.nested]) {
      // A miner registering for a model declares its GPU model and VRAM (a declaration, not an attestation).
      if (call.section === "modelRegistry" && call.method === "registerMiner" && ext.success !== false) {
        out.providerModels.push({
          provider: ext.signer ?? "", modelHash: lower(call.args.modelHash) ?? "", gpuModel: bytes(call.args.gpuModel),
          vramGb: small(call.args.vramGb), teeType: variant(call.args.teeType), status: null, registeredHeight: H, updatedHeight: H,
        });
        see(ext.signer);
      }
      if (call.section !== "computeChannel") continue;
      if (["openChannel", "forceOpen", ...OFFER_CALLS].includes(call.method)) {
        const a = call.args as D;
        const offer = a.offer as D | undefined;
        const nonce = planck(offer?.nonce) ?? planck(a.nonce);
        const provider = str(offer?.miner) ?? str(a.miner) ?? null;
        let offerKey_: string | null = null;
        if (offer) {
          try {
            offerKey_ = offerKey(normalizeOffer(offer as Record<string, any>, a.feeProfile));
          } catch {
            offerKey_ = null; // not representable: still indexed as a channel open, never as an offer
          }
        }
        opens.push({ extIndex: ext.extIndex, call, kind: kindOf(call.method), provider, nonce, offerKey: offerKey_, consumed: false, args: a });
        see(provider);
        see(ext.signer);
      }
      if (OFFER_CALLS.has(call.method) && call.method !== "fundForwardOffer") {
        const a = call.args as D;
        let normalized;
        try {
          normalized = normalizeOffer(a.offer as Record<string, any>, a.feeProfile);
        } catch {
          continue;
        }
        const signatureHex = lower(a.minerSignature);
        const valid = signatureHex ? await verifyOfferSignature(opts.genesis, normalized, signatureHex) : null;
        let acceptanceValid: boolean | null = null;
        const escrow = planck(a.escrow);
        if (ext.signer && escrow !== null) {
          acceptanceValid = await verifyAcceptanceSignature(opts.genesis, normalized, {
            agent: ext.signer,
            measuredRoot: lower(a.measuredRoot) ?? "",
            decodePolicyHash: lower(a.decodePolicyHash) ?? "",
            agentKey: lower(a.agentKey) ?? "",
            escrow: BigInt(escrow),
            settlementClass: String(a.settlementClass),
          }, a.agentSignature);
        }
        out.offers.push({
          offerKey: offerKey(normalized), kind: offerKind(normalized), provider: normalized.miner, modelHash: normalized.modelHash,
          precisionIndex: normalized.precision, precision: ["FP32", "FP16", "BF16", "INT8", "INT4", "Mixed"][normalized.precision]!,
          enclaveKey: normalized.enclaveKey, minEscrowPlanck: normalized.minEscrow.toString(), maxTurns: normalized.maxTurns,
          maxDurationBlocks: Number(normalized.maxDuration), reattestEvery: normalized.reattestEvery, capacityHint: normalized.capacityHint,
          expiryBlock: Number(normalized.expiry), nonce: normalized.nonce.toString(), feeProfile: normalized.feeProfile ?? null,
          forward: normalized.forward ? (json(normalized.forward) as D) : null, payload: json(normalized), signatureHex, signatureValid: valid,
          signatureMethod: valid === null ? null : "local-sr25519", acceptanceValid, source: "chain", firstSeenHeight: H, lastSeenHeight: H,
        });
      }
    }
  }

  // Pass 2 — pre-read offer acceptances so an open can be matched to its call inside a batch.
  const accepted = new Map<string, { nonce: string | null; provider: string | null; extIndex: number | null; expiry: number | null; eventIndex: number }>();
  for (const ev of block.events) {
    if (ev.section !== "computeChannel" || ev.method !== "OfferAccepted") continue;
    const d = ev.data as D;
    const id = lower(d.channelId);
    if (id) accepted.set(id, { nonce: planck(d.offerNonce), provider: str(d.miner), extIndex: ev.extIndex, expiry: small(d.expiry), eventIndex: ev.eventIndex });
  }
  /** Find the call that produced a channel event: by offer nonce when one was accepted, else the next unconsumed call for that miner. */
  const takeOpen = (extIndex: number | null, provider: string | null, channelId: string): Open | undefined => {
    const acc = accepted.get(channelId);
    const byNonce = acc?.nonce ? opens.find((o) => o.extIndex === extIndex && o.nonce === acc.nonce && o.provider === provider) : undefined;
    if (byNonce) return byNonce;
    return opens.find((o) => !o.consumed && o.extIndex === extIndex && o.kind !== "forward" && o.provider === provider);
  };
  /** Copy what the opening call establishes onto the channel record. */
  const applyOpen = (c: ChannelState, open: Open | undefined): void => {
    if (!open) return;
    open.consumed = true;
    const a = open.args;
    const offer = a.offer as D | undefined;
    const sla = ((offer?.sla ?? a.sla) ?? {}) as D;
    c.modelHash = lower(offer?.modelHash) ?? lower(a.modelHash) ?? c.modelHash;
    c.precision = variant(offer?.precision) ?? variant(a.precision) ?? c.precision;
    c.enclaveKey = lower(offer?.enclaveKey) ?? lower(a.enclaveKey) ?? c.enclaveKey;
    c.maxTurns = small(sla.maxTurns) ?? c.maxTurns;
    c.maxDurationBlocks = small(sla.maxDuration) ?? c.maxDurationBlocks;
    c.reattestEvery = small(sla.reattestEvery) ?? c.reattestEvery;
    c.agentKey = lower(a.agentKey) ?? c.agentKey;
    c.settlementClass = variant(a.settlementClass) ?? c.settlementClass;
    c.feeProfile = small(a.feeProfile) ?? c.feeProfile;
    c.measuredRoot = lower(offer?.measuredRoot) ?? lower(a.measuredRoot) ?? c.measuredRoot;
    if (open.kind === "offer" || open.kind === "forward") {
      c.offerKey = open.offerKey;
      c.offerNonce = open.nonce;
      c.openMethod = "offer";
    }
  };

  // Pass 3 — events.
  for (const ev of block.events) {
    const d = (ev.data ?? {}) as D;
    const { section, method } = ev;
    const extIndex = ev.extIndex;
    const ext = extAt(extIndex);
    const signer = ext?.signer ?? null;
    if (section === "balances" && method === "Transfer") {
      const amount = planck(d.amount);
      if (amount !== null) out.transfers.push({ height: H, eventIndex: ev.eventIndex, time: block.time, fromAddress: str(d.from), toAddress: str(d.to), amountPlanck: amount });
      continue;
    }
    // Voucher issuance: the campaign's own instruments, as named by on-chain campaign storage.
    if (section === "assets" && method === "Issued" && opts.campaignInstruments?.size) {
      const instrument = lower(d.assetId);
      const amount = planck(d.amount);
      if (instrument && opts.campaignInstruments.has(instrument) && amount) {
        out.vouchers.push({ instrument, beneficiary: str(d.owner), amountPlanck: amount, height: H, eventIndex: ev.eventIndex, time: block.time });
      }
      continue;
    }
    if (!COMPUTE_EVENT_SECTIONS.has(section)) continue;

    // Which side of the market each named account is on.
    const provider =
      section === "computeChannel" ? str(d.miner)
      : ["modelRegistry", "daRegistry"].includes(section) ? str(d.miner) ?? str(d.provider) ?? str(d.publisher)
      : str(d.miner) ?? str(d.who) ?? str(d.targetMiner) ?? null;
    const payer = section === "computeChannel" ? str(d.agent) ?? str(d.buyer) : section === "agentWallet" ? str(d.agent) : null;
    const channelId = lower(d.channelId);
    out.computeEvents.push({
      height: H, eventIndex: ev.eventIndex, blockHash: block.hash, time: block.time, section, method,
      channelId: channelId ?? null, provider, payer, extIndex, extSigner: signer, data: d,
    });
    see(provider);
    see(payer);
    if (section === "flopSessionKeys") {
      see(str(d.owner));
      see(str(d.delegate));
    }

    // — compute channels —
    if (section === "computeChannel") {
      const c = channel(channelId);
      const opening = OPENING[method];
      const escrow = planck(d.escrow);
      if (c && opening) {
        c.kind = opening.kind;
        c.payer ??= payer;
        c.provider ??= provider;
        c.openedHeight = H;
        c.openedAt = block.time;
        c.openedExtIndex = extIndex;
        c.openMethod = opening.method;
        c.measuredRoot = lower(d.measuredRoot) ?? c.measuredRoot;
        if (escrow !== null) {
          c.escrowPlanck = escrow;
          c.escrowAt = [H, ev.eventIndex];
        }
        if (opening.kind === "forward") {
          c.forward = {
            startBlock: small(d.startBlock), endBlock: small(d.endBlock), durationSeconds: planck(d.durationSeconds),
            quotaTotal: planck(d.quotaTotal), pricePerGnPlanck: planck(d.pricePerGn), paymentPlanck: escrow, bondPlanck: planck(d.bond),
          };
          c.escrowPlanck = planck(d.payment) ?? escrow;
        }
        if (method === "ForceOpenRequested") c.ackDeadlineBlock = small(d.ackDeadline);
        const open = takeOpen(extIndex, provider, c.channelId);
        applyOpen(c, open);
        if (c.status === null || (STATUS_RANK[opening.status] ?? 0) > (STATUS_RANK[c.status] ?? 0)) {
          c.status = opening.status;
          c.statusAt = [H, ev.eventIndex];
        }
      }
      if (method === "OfferAccepted" && c) {
        c.offerNonce = planck(d.offerNonce);
        c.offerExpiryBlock = small(d.expiry);
        c.provider ??= provider;
        c.openMethod = "offer";
        const open = opens.find((o) => o.extIndex === extIndex && o.nonce === c.offerNonce && o.provider === provider);
        c.offerKey = open?.offerKey ?? c.offerKey;
      }
      if (method === "EscrowToppedUp" && c && planck(d.total) !== null) {
        c.escrowPlanck = planck(d.total);
        c.escrowAt = [H, ev.eventIndex];
      }
      if (method === "CalibrationSnapshotted" && c) {
        c.calibration = {
          capGflopsPerSec: small(d.capGflopsPerSec), assuranceTier: variant(d.assuranceTier),
          calibrationVersion: small(d.calibrationVersion), softTierSpotCheckRatePpm: small(d.softTierSpotCheckRatePpm),
        };
      }
      if (method === "AssuranceClassPinned" && c) c.assuranceClass = variant(d.class);
      if (method === "ChannelFeeProfilePinned" && c) c.feeProfile = small(d.profile);
      if (method === "ToplocEvidenceSubmitted" && c) c.turnsCommitted = small(d.turnsCommitted);
      if (method === "SettlementPosted" && c) {
        c.finalRoot = lower(d.finalRoot);
        c.settlementPostedHeight = H;
        c.challengeEndBlock = small(d.challengeEnd);
        c.aggregateGn = planck(d.aggregateGn) ?? c.aggregateGn;
      }
      const status = STATUS_OF[method];
      if (status && c && notOlder(c.statusAt, H, ev.eventIndex)) {
        c.status = status;
        c.statusAt = [H, ev.eventIndex];
        if (REFUND_REASON[method]) c.refundReason = REFUND_REASON[method]!;
        if ((STATUS_RANK[status] ?? 0) >= 6) {
          c.closedHeight = H;
          c.closedAt = block.time;
          c.settlementKind = method;
        }
      }
      if (method === "Settled" && c) {
        c.aggregateGn = planck(d.aggregateGn) ?? c.aggregateGn;
        c.cooperative = flag(d.cooperative);
      }
      if (method === "CertificateSettled" && c) {
        c.aggregateGn = planck(d.aggregateGn) ?? c.aggregateGn;
        c.certCommitment = lower(d.certCommitment);
      }
      if (method === "ForwardSettled" && c?.forward) c.forward.outcome = variant(d.outcome);

      for (const rule of RULES[method] ?? []) {
        const amount = planck(d[rule.field]);
        if (amount === null || amount === "0") continue;
        out.settlements.push({
          channelId: method === "ForwardOfferCancelled" ? null : channelId ?? null, kind: rule.kind, field: rule.field, amountPlanck: amount,
          counterparty: rule.counterparty ? (str(d[rule.counterparty]) ?? null) : null,
          height: H, eventIndex: ev.eventIndex, time: block.time, section, method, extIndex,
        });
      }
      if (method === "DisputeOpened" && channelId) {
        out.disputeOpens.push({ channelId, openedHeight: H, openedAt: block.time, challenger: str(d.challenger), contestedTurn: small(d.contestedTurn) });
      } else if (["BisectionOpened", "BisectionResponded", "BisectionChallenged"].includes(method) && channelId) {
        out.disputeUpdates.push({ channelId, height: H, eventIndex: ev.eventIndex, time: block.time, status: null, bisection: true });
      } else if (["DisputeDismissed", "FraudUpheld", "ToplocFraudUpheld"].includes(method) && channelId) {
        out.disputeUpdates.push({
          channelId, height: H, eventIndex: ev.eventIndex, time: block.time,
          status: method === "DisputeDismissed" ? "dismissed" : "fraud_upheld", bisection: false,
        });
      }
      if (["FraudUpheld", "ToplocFraudUpheld", "AuditDataForfeited"].includes(method) && provider) {
        out.slashing.push({
          scope: "channel", subject: provider, channelId: channelId ?? null, reason: method, amountPlanck: planck(d.slashed) ?? "0",
          blacklisted: null, height: H, eventIndex: ev.eventIndex, time: block.time, method,
        });
      }
    }

    // — models and miner model-registrations —
    if (section === "modelRegistry") {
      const modelHash = lower(d.modelHash);
      if (modelHash) {
        const row: ModelEventRow = { modelHash, height: H, eventIndex: ev.eventIndex };
        if (method === "ModelRegistered") Object.assign(row, { registeredHeight: H, registryName: bytes(d.modelName), publisher: str(d.publisher) });
        if (method === "ModelVerified") row.verifiedHeight = H;
        if (method === "ModelDeprecated") row.deprecatedHeight = H;
        if (method === "ModelRevoked") row.revokedHeight = H;
        if (method === "VersionRegistered") row.version = bytes(d.version);
        if (method === "ModelRegistered" || row.verifiedHeight || row.deprecatedHeight || row.revokedHeight || row.version) out.modelEvents.push(row);
        if (provider && ["MinerRegistered", "MinerAvailabilityUpdated", "MinerUnregistered"].includes(method)) {
          out.providerModels.push({
            provider, modelHash, gpuModel: null, vramGb: null, teeType: null,
            status: method === "MinerUnregistered" ? "Unregistered" : method === "MinerRegistered" ? "Registered" : variant(d.status),
            registeredHeight: method === "MinerRegistered" ? H : null, updatedHeight: H,
          });
        }
      }
    }

    // — rewards and subsidies (never counted as compute revenue) —
    if (section === "blockRewards" && method === "RewardsDistributed") {
      out.rewards.push({
        kind: "distribution", recipient: null, amountPlanck: planck(d.totalReward) ?? "0", gnContribution: null, height: H,
        eventIndex: ev.eventIndex, time: block.time, section, method,
        detail: pick(d, ["periodBlocks", "minerShare", "validatorShare", "agentShare", "stakerShare", "minersPaid"]),
      });
    } else if (section === "blockRewards" && method === "MinerRewarded") {
      out.rewards.push({ kind: "miner", recipient: provider, amountPlanck: planck(d.amount) ?? "0", gnContribution: planck(d.gnContribution), height: H, eventIndex: ev.eventIndex, time: block.time, section, method, detail: {} });
    } else if (section === "blockRewards" && (method === "AgentPoolRewarded" || method === "StakerPoolRewarded")) {
      out.rewards.push({ kind: method === "AgentPoolRewarded" ? "agent_pool" : "staker_pool", recipient: str(d.pool), amountPlanck: planck(d.amount) ?? "0", gnContribution: null, height: H, eventIndex: ev.eventIndex, time: block.time, section, method, detail: {} });
    } else if (section === "minerStaking" && method === "MinerRewarded") {
      out.rewards.push({ kind: "miner_staking", recipient: provider, amountPlanck: planck(d.totalReward) ?? "0", gnContribution: null, height: H, eventIndex: ev.eventIndex, time: block.time, section, method, detail: pick(d, ["commission", "delegatorRewards"]) });
    } else if (section === "flopSubsidy" && method === "SubsidyPaid") {
      const blockNumber = small(d.blockNumber);
      for (const [recipient, amount] of [["labs", planck(d.labsAmount)], ["foundation", planck(d.foundationAmount)]] as const) {
        if (amount && amount !== "0") out.rewards.push({ kind: "subsidy", recipient, amountPlanck: amount, gnContribution: null, height: H, eventIndex: ev.eventIndex, time: block.time, section, method, detail: { blockNumber } });
      }
    } else if (section === "validators" && method === "ConsensusRewardDistributed") {
      out.rewards.push({ kind: "consensus", recipient: null, amountPlanck: planck(d.total) ?? "0", gnContribution: null, height: H, eventIndex: ev.eventIndex, time: block.time, section, method, detail: pick(d, ["recipients"]) });
    }

    // — slashing outside channels —
    if (section === "minerSlashing" && method === "MinerSlashed" && provider) {
      out.slashing.push({ scope: "stake", subject: provider, channelId: null, reason: variant(d.reason), amountPlanck: planck(d.amount) ?? "0", blacklisted: flag(d.blacklisted), height: H, eventIndex: ev.eventIndex, time: block.time, method });
    } else if (section === "validators" && method === "ValidatorSlashed" && str(d.validator)) {
      out.slashing.push({ scope: "validator", subject: str(d.validator), channelId: null, reason: variant(d.reason), amountPlanck: planck(d.amount) ?? "0", blacklisted: flag(d.ejected), height: H, eventIndex: ev.eventIndex, time: block.time, method });
    } else if (section === "daRegistry" && method === "AuditSlashEnacted" && provider) {
      out.slashing.push({ scope: "da", subject: provider, channelId: null, reason: "AuditMissed", amountPlanck: planck(d.slashed) ?? "0", blacklisted: null, height: H, eventIndex: ev.eventIndex, time: block.time, method });
    }

  }
  // Pass 4 — offer uses: every submitted offer, with its on-chain outcome.
  const failedOpenSeen = new Set<string>();
  for (const ev of block.events) {
    if (ev.section !== "computeChannel" || ev.method !== "OfferOpenFailed") continue;
    const d = ev.data as D;
    const open = opens.find((o) => o.kind === "offer" && o.extIndex === ev.extIndex && o.provider === (str(d.miner) ?? null) && o.offerKey && !failedOpenSeen.has(o.offerKey));
    if (open?.offerKey) {
      failedOpenSeen.add(open.offerKey);
      out.offerUses.push({ offerKey: open.offerKey, channelId: lower(d.channelId), height: H, extIndex: ev.extIndex ?? -1, time: block.time, outcome: "failed", error: extAt(ev.extIndex)?.error ?? null });
    }
  }
  for (const open of opens) {
    if (open.kind !== "offer" && open.kind !== "forward") continue;
    if (open.kind === "forward" || !open.offerKey) continue; // funded forward offers are used by later channels
    if (out.offerUses.some((u) => u.offerKey === open.offerKey && u.extIndex === open.extIndex && u.outcome === "failed")) continue;
    const acc = [...accepted.values()].find((x) => x.extIndex === open.extIndex && x.nonce === open.nonce && x.provider === open.provider);
    const ext = extAt(open.extIndex);
    if (acc) {
      const channelId = [...accepted.entries()].find(([, x]) => x === acc)![0];
      out.offerUses.push({ offerKey: open.offerKey, channelId, height: H, extIndex: open.extIndex, time: block.time, outcome: "accepted", error: null });
    } else if (ext?.success === false) {
      out.offerUses.push({ offerKey: open.offerKey, channelId: null, height: H, extIndex: open.extIndex, time: block.time, outcome: "failed", error: ext.error ?? null });
    }
  }
  return out;
}

// ─── folds over inserted rows ───────────────────────────────────────────────

/**
 * Delegated spending keys (flopSessionKeys): an owner lets a delegate key
 * spend within caps, so a channel's paying key may be acting for someone
 * else — one reason a paying key is not an "agent". Folded from the events
 * the indexer actually inserted, so the counts cannot double on a re-run.
 */
export function foldAgentSessions(inserted: FoldEvent[]): Map<string, AgentSessionRow> {
  const out = new Map<string, AgentSessionRow>();
  for (const ev of inserted) {
    if (ev.section !== "flopSessionKeys") continue;
    const d = ev.data as D;
    const owner = str(d.owner);
    const delegate = str(d.delegate);
    if (!owner || !delegate) continue;
    const key = `${owner}:${delegate}`;
    let s = out.get(key);
    if (!s) {
      s = {
        owner, delegate, createdHeight: null, createdAt: null, spendingCapPlanck: null, perTxLimitPlanck: null, dailyCapPlanck: null,
        expiresAtBlock: null, calls: 0, spentPlanck: "0", status: null, statusAt: null, lastHeight: ev.height,
      };
      out.set(key, s);
    }
    s.lastHeight = Math.max(s.lastHeight, ev.height);
    const status = methodStatus(ev.method);
    if (status && notOlder(s.statusAt, ev.height, ev.eventIndex)) {
      s.status = status;
      s.statusAt = [ev.height, ev.eventIndex];
    }
    if (ev.method === "SessionCreated") {
      s.createdHeight = ev.height;
      s.createdAt = ev.time;
      s.spendingCapPlanck = planck(d.spendingCap);
      s.perTxLimitPlanck = planck(d.perTxLimit);
      s.dailyCapPlanck = planck(d.dailyCap);
      s.expiresAtBlock = small(d.expiresAt);
    } else if (ev.method === "SessionCallExecuted") {
      s.calls++;
      s.spentPlanck = (BigInt(s.spentPlanck) + BigInt(planck(d.spent) ?? "0")).toString();
    }
  }
  return out;
}

const methodStatus = (method: string): string | null =>
  method === "SessionCreated" ? "active" : method === "SessionRevoked" ? "revoked" : method === "SessionExpired" ? "expired" : null;

/** Per-block delta for an on-chain agent identity, folded from inserted events only. */
export type AgentIdentityRow = {
  agentId: string; owner: string | null; name: string | null; did: string | null; agentType: string | null;
  /** Latest status named by these events. */
  status: string | null; verifiedBy: string | null; verifiedHeight: number | null; reputationScore: number | null;
  tasksCompleted: number; taskFailures: number; taskVolumePlanck: string; registeredHeight: number | null; updatedHeight: number;
};

/**
 * The on-chain agent identity registry: what identities were declared and, by
 * whom, verified. A registry entry is a declared identity, not proof that a
 * key is an autonomous agent.
 */
export function foldAgentIdentities(inserted: FoldEvent[]): Map<string, AgentIdentityRow> {
  const out = new Map<string, AgentIdentityRow>();
  for (const ev of inserted) {
    if (ev.section !== "agentIdentity") continue;
    const d = ev.data as D;
    const agentId = lower(d.agentId);
    if (!agentId) continue;
    let a = out.get(agentId);
    if (!a) {
      a = {
        agentId, owner: null, name: null, did: null, agentType: null, status: null, verifiedBy: null, verifiedHeight: null,
        reputationScore: null, tasksCompleted: 0, taskFailures: 0, taskVolumePlanck: "0", registeredHeight: null, updatedHeight: ev.height,
      };
      out.set(agentId, a);
    }
    a.updatedHeight = Math.max(a.updatedHeight, ev.height);
    if (ev.method === "AgentRegistered") {
      a.owner = str(d.owner);
      a.name = bytes(d.name);
      a.did = bytes(d.did);
      a.agentType = variant(d.agentType);
      a.registeredHeight = ev.height;
    }
    // Within a block, events are ordered; across blocks the indexer merges by height.
    if (ev.method === "AgentStatusChanged") a.status = variant(d.newStatus);
    if (ev.method === "AgentRevoked") a.status = "Revoked";
    if (ev.method === "AgentVerified") {
      a.verifiedBy = str(d.verifiedBy);
      a.verifiedHeight = ev.height;
    }
    if (ev.method === "ReputationEvent") a.reputationScore = small(d.newScore);
    if (ev.method === "TaskCompleted") {
      if (d.success === true) a.tasksCompleted++;
      else a.taskFailures++;
      a.taskVolumePlanck = (BigInt(a.taskVolumePlanck) + BigInt(planck(d.flopVolume) ?? "0")).toString();
    }
  }
  return out;
}
