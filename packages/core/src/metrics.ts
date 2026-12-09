import { SETTLEMENT_KINDS } from "./compute";

/**
 * The metrics this explorer publishes, with their meaning. The indexer seeds
 * these into `metric_definitions` and every metric the API returns names the
 * definition it was computed under, so a number can never be read with the
 * wrong meaning (revenue vs. escrow vs. refunds).
 *
 * Money metrics are sums over named settlement kinds — nothing else. In
 * particular escrow is never summed into a payment metric, and rewards,
 * subsidies and fees are reported apart from inference revenue.
 */
export type MetricDef = {
  key: string;
  version: number;
  label: string;
  description: string;
  unit: "planck" | "count" | "gn";
  /** Settlement kinds summed, when the metric is a settlement sum. */
  includes?: string[];
  excludes: string;
};

export const METRICS: MetricDef[] = [
  {
    key: "compute_revenue", version: 1, label: "Compute revenue", unit: "planck",
    description: "Value paid to miners for inference work, as recorded by settlement events in the indexed range.",
    includes: Object.entries(SETTLEMENT_KINDS).filter(([, d]) => d.revenue).map(([k]) => k),
    excludes: "escrow, refunds, burns, slashes, damages, bounties, bond releases, forward claims, audit and validator fees, rewards, subsidies, transaction fees.",
  },
  {
    key: "refunded", version: 1, label: "Refunded to payers", unit: "planck",
    description: "Locked escrow returned to paying accounts (timeouts, force-open expiry, degradation, voids, forward buyer refunds).",
    includes: ["refund"], excludes: "escrow still locked, payments, burns, slashes.",
  },
  { key: "burned", version: 1, label: "Burned", unit: "planck", description: "Value destroyed at settlement (Settled.burned).", includes: ["burn"], excludes: "every other movement." },
  { key: "slashed", version: 1, label: "Slashed", unit: "planck", description: "Value destroyed for upheld fraud or forfeited audit data (channel scope).", includes: ["slash"], excludes: "stake slashing recorded in slashing_records, refunds." },
  {
    key: "escrow_locked", version: 1, label: "Escrow locked", unit: "planck",
    description: "Escrow of channels that are open, pending acknowledgement, disputed or awaiting settlement finality. Locked value, not spend and not revenue.",
    excludes: "payments, refunds (a closed channel's escrow is no longer locked).",
  },
  { key: "channels_opened", version: 1, label: "Channels opened", unit: "count", description: "Channels whose opening event (ChannelOpened, ForwardChannelOpened, ForceOpenRequested) is in the range.", excludes: "force-open requests that expired before acknowledgement are counted as opened and as refunded." },
  { key: "channels_settled", version: 1, label: "Channels settled", unit: "count", description: "Channels with a terminal settlement event (Settled, CertificateSettled, ForwardSettled).", excludes: "refunded and voided channels." },
  { key: "channels_refunded", version: 1, label: "Channels refunded", unit: "count", description: "Channels closed by a full refund (timeout, force-open expiry).", excludes: "voided channels, partial refunds." },
  {
    key: "paying_keys", version: 1, label: "Paying accounts", unit: "count",
    description: "Distinct accounts recorded as the paying side of a channel (runtime field `agent`) or of an accepted offer. A paying key may be a delegated session key, a shared broker wallet or a one-off key: this is not a count of agents, users or people.",
    excludes: "unique agents, unique users.",
  },
  { key: "miners_settling", version: 1, label: "Miners with settlements", unit: "count", description: "Distinct providers with at least one payment settlement in the range.", excludes: "registered, calibrated or advertising miners without a settlement." },
  { key: "offers_live", version: 1, label: "Live offers", unit: "count", description: "Signed offers whose expiry is above the finalized head and whose nonce has no indexed use. A live offer is not proof of available capacity.", excludes: "expired offers, consumed offers (as far as this explorer indexed)." },
  {
    key: "rewards_distributed", version: 1, label: "Rewards distributed", unit: "planck",
    description: "Block-reward and staking distributions as recorded on chain (miners, pools, delegators). Protocol emissions, kept apart from inference revenue.",
    excludes: "subsidies, inference payments, voucher face values, eligibility.",
  },
  { key: "subsidies", version: 1, label: "Protocol subsidies", unit: "planck", description: "Per-block inference subsidies paid by Labs and the Foundation (flopSubsidy.SubsidyPaid). Not miner revenue from buyers.", excludes: "rewards, inference payments." },
  { key: "fees_paid", version: 1, label: "Transaction fees", unit: "planck", description: "Network fees paid by extrinsic signers (TransactionFeePaid.actualFee), excluding tips.", excludes: "tips, escrow, inference payments." },
  { key: "work_gn", version: 1, label: "Verified work (G_n)", unit: "gn", description: "Sum of aggregateGn recorded at settlement. G_n is the protocol's verified work unit as reported by the settlement event.", excludes: "escrow, turn counts." },
];

/** Metric key → definition, for annotating API responses. */
export const metricOf = (key: string): MetricDef => {
  const m = METRICS.find((x) => x.key === key);
  if (!m) throw new Error(`unknown metric ${key}`);
  return m;
};

/** `key@version` reference carried by every metric value in the API. */
export const metricRef = (key: string): string => `${key}@${metricOf(key).version}`;
