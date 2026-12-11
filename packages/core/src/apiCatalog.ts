/**
 * The read API this explorer publishes — one catalog for the API itself
 * (`GET /api/v1/meta/endpoints`), the reference page and the Sentinel Agent.
 *
 * Every endpoint is a public, read-only GET. Amounts are exact decimal strings
 * of planck; metrics name their definition (`key@version`); what is not
 * indexed is a 404, never a substitute value.
 */
export type ApiParameter = {
  name: string;
  location: "path" | "query";
  description: string;
  default?: string;
  min?: number;
  max?: number;
  choices?: string[];
  required?: boolean;
};

export type ApiEndpoint = {
  id: string;
  method: "GET";
  path: string;
  title: string;
  description: string;
  response: string;
  category: string;
  tags: string[];
  overview?: boolean;
  parameters?: ApiParameter[];
};

export const API_BASE = "/api/v1";
export const API_CATEGORIES = [
  "Overview", "Chain", "Accounts", "Offers", "Sessions", "Participants", "Models", "Economy", "Verification", "Intelligence", "Network", "Service",
] as const;

const registryPage: ApiParameter = { name: "page", location: "query", description: "One-based page clamped to the last matching page." };
const limit: ApiParameter = { name: "limit", location: "query", default: "25", min: 1, max: 100, description: "Rows returned (1–100, default 25)." };
const hours: ApiParameter = { name: "hours", location: "query", default: "24", min: 1, max: 720, description: "Time window in hours (1–720, default 24)." };
const before: ApiParameter = { name: "before", location: "query", description: "Cursor: the height (or height:position) of the previous page's last row. Rows come back newest first." };
const ss58: ApiParameter = { name: "address", location: "path", required: true, description: "SS58 address." };
const hash: ApiParameter = { name: "hash", location: "path", required: true, description: "0x-prefixed 32-byte value." };

export const API_ENDPOINTS: ApiEndpoint[] = [
  // ── Overview ──
  { id: "stats", method: "GET", path: "/api/v1/stats", title: "Indexer and chain snapshot", category: "Overview", overview: true, tags: ["indexer", "chain"],
    description: "Finalized head, indexer lag, indexed range, the raw window, explicit unindexed gaps, 24-hour counts, distinct signing accounts and RPC status.",
    response: "indexed_head, chain_finalized, lag_blocks, earliest_indexed, raw_window_from, blocks_24h, extrinsics_24h, paying_keys_24h, gaps[], recent_minutes[], rpc[], definitions{}, note" },
  { id: "compute-overview", method: "GET", path: "/api/v1/compute/overview", title: "Compute economy overview", category: "Overview", overview: true, tags: ["compute", "metrics"],
    description: "Every published compute metric for a window — revenue, refunds, escrow locked, channels, paying keys, live offers, rewards, subsidies, fees — each with its definition, next to the runtime's own totals and miner populations.",
    response: "window_hours, metrics{value, definition, …}, populations{}, protocol_reported{}, settlement_kinds{}, note", parameters: [hours] },
  { id: "series", method: "GET", path: "/api/v1/series", title: "Hourly activity series", category: "Overview", overview: true, tags: ["series"],
    description: "Hourly blocks, extrinsics, events, fees and tips with channel openings, settlements, payments, refunds and escrow, plus per-minute blocks for short windows.",
    response: "hours, points[], minutes[]?, definitions{}, note", parameters: [hours] },
  { id: "metrics", method: "GET", path: "/api/v1/metrics", title: "Metric definitions", category: "Overview", tags: ["metrics"],
    description: "The meaning of every metric this explorer publishes, with the settlement kinds each sums and what it excludes.",
    response: "metrics[], settlement_kinds{}, note" },
  { id: "search", method: "GET", path: "/api/v1/search", title: "Search", category: "Overview", overview: true, tags: ["search"],
    description: "Resolve a block height, <height>:<index>, a 0x hash (block, channel, offer, model or agent), an SS58 address, or section.method (a call, or else an event) to a page. Unknown input is a 404, never a guess.",
    response: "{ type, id }", parameters: [{ name: "q", location: "query", required: true, description: "Free-text query." }] },

  // ── Chain ──
  { id: "blocks", method: "GET", path: "/api/v1/blocks", title: "Blocks", category: "Chain", overview: true, tags: ["blocks"], description: "Finalized blocks, newest first, with per-block fee, tip, transfer and signer summaries.", response: "blocks[], plus total, page and at in numbered-page mode", parameters: [limit, before,
    { name: "page", location: "query", min: 1, description: "Numbered page of indexed blocks. Omit before when using page." },
    { name: "order", location: "query", choices: ["newest", "oldest"], default: "newest", description: "Height order for numbered pages." },
    { name: "hours", location: "query", choices: ["24", "168", "720"], description: "Filter numbered pages by block time. Omit for all history." },
    { name: "at", location: "query", description: "Reuse the ISO timestamp returned with a numbered page to keep the same window and ingestion cutoff." }] },
  { id: "block", method: "GET", path: "/api/v1/blocks/:id", title: "Block detail", category: "Chain", tags: ["blocks"],
    description: "One block with its decoded extrinsics and events while they are inside the raw window; the block summary itself is kept forever.", response: "block, raw_retained, extrinsics[], events[], event_kinds[], note?",
    parameters: [{ name: "id", location: "path", required: true, description: "Block height or 0x block hash." }] },
  { id: "extrinsics", method: "GET", path: "/api/v1/extrinsics", title: "Extrinsics", category: "Chain", overview: true, tags: ["extrinsics"], description: "Decoded extrinsics with named arguments, nested batch calls and dispatch outcome.", response: "extrinsics[], raw_window_from", parameters: [limit, before, { name: "signer", location: "query", description: "SS58 address filter." }, { name: "section", location: "query", description: "Pallet section filter." }, { name: "method", location: "query", description: "Call filter; requires section." }] },
  { id: "extrinsics-summary", method: "GET", path: "/api/v1/extrinsics/summary", title: "Extrinsic activity", category: "Chain", tags: ["extrinsics"],
    description: "Outcome counts and call families for retained decoded extrinsics. The leading family's chart covers the latest 24 hourly buckets.",
    response: "at, total, successful, failed, unknown, families[], top_family_hourly[]",
    parameters: [{ name: "hours", location: "query", choices: ["0", "24", "168", "720"], default: "24", description: "Block time window. Zero includes all retained calls." }] },
  { id: "extrinsics-browse", method: "GET", path: "/api/v1/extrinsics/browse", title: "Browse extrinsics", category: "Chain", tags: ["extrinsics"],
    description: "Numbered pages of retained decoded calls, newest first, with block timestamps.", response: "extrinsics[], total, page, anchor",
    parameters: [{ ...limit, default: "10", description: "Rows per page." }, { name: "page", location: "query", min: 1, description: "Page number." },
      { name: "hours", location: "query", choices: ["0", "24", "168", "720"], default: "24", description: "Block time window. Zero includes all retained calls." },
      { name: "section", location: "query", description: "Call family." }, { name: "method", location: "query", description: "Method within the selected family." },
      { name: "signer", location: "query", description: "Case-sensitive signer address or prefix." },
      { name: "result", location: "query", choices: ["success", "failed", "unknown"], description: "Dispatch outcome." },
      { name: "anchor", location: "query", description: "Reuse the returned anchor to hold the head and time window while paging." }] },
  { id: "extrinsic", method: "GET", path: "/api/v1/extrinsics/:ref", title: "Extrinsic detail", category: "Chain", tags: ["extrinsics"], description: "One extrinsic and the events it emitted.", response: "extrinsic, events[]", parameters: [{ name: "ref", location: "path", required: true, description: "<height>:<index> or <blockHash>:<index>." }] },
  { id: "events-summary", method: "GET", path: "/api/v1/events/summary", title: "Event activity", category: "Chain", tags: ["events"],
    description: "Indexed event counts for the selected and preceding windows, activity buckets, distinct retained event types and the latest event. Average is over the latest 1,000 indexed blocks.",
    response: "total, previous, trend[], average, blocks_sampled, unique_methods, sections[], latest", parameters: [{ name: "hours", location: "query", choices: ["24", "168", "720"], default: "24", description: "Block time window." }] },
  { id: "events-browse", method: "GET", path: "/api/v1/events/browse", title: "Browse events", category: "Chain", tags: ["events"],
    description: "Numbered pages of retained events. Search by method, metadata field name or full signer address.", response: "events[], total, page, anchor",
    parameters: [{ ...limit, default: "10" }, { name: "hours", location: "query", choices: ["24", "168", "720"], default: "24", description: "Block time window." },
      { name: "page", location: "query", min: 1, description: "Page number." }, { name: "anchor", location: "query", description: "Server timestamp returned on the first page." },
      { name: "section", location: "query", description: "Exact runtime section." }, { name: "method", location: "query", description: "Exact method within section." },
      { name: "group", location: "query", choices: ["compute"], description: "Runtime sections starting with compute." }, { name: "signer", location: "query", description: "Owning extrinsic signer." },
      { name: "order", location: "query", choices: ["newest", "oldest"], description: "Block and event index order." }, { name: "q", location: "query", description: "Method, field name or SS58 signer." }] },
  { id: "events", method: "GET", path: "/api/v1/events", title: "Events", category: "Chain", tags: ["events"], description: "Decoded events with fields named by the runtime metadata.", response: "events[], raw_window_from", parameters: [limit, before, { name: "section", location: "query", description: "Pallet section filter." }, { name: "method", location: "query", description: "Event filter; requires section." }, { name: "signer", location: "query", description: "Only events of extrinsics signed by this SS58 address." }] },

  // ── Accounts ──
  { id: "accounts", method: "GET", path: "/api/v1/accounts", title: "Accounts directory", category: "Accounts", overview: true, tags: ["accounts"],
    description: "Distinct signing accounts observed in the raw window, busiest first, with a miner flag from the providers table. A signing key may be a delegated session key or a one-off key: not a count of agents.",
    response: "accounts[] { address, extrinsics, first_height, last_height, miner }, total, limit, offset, window_from, note",
    parameters: [limit, { name: "offset", location: "query", description: "Page offset." }, { name: "q", location: "query", description: "SS58 address prefix." }] },
  { id: "account", method: "GET", path: "/api/v1/accounts/:address", title: "Account", category: "Accounts", overview: true, tags: ["accounts"],
    description: "A live balance read at the finalized head, the account's roles as observed (payer, miner, delegated key, …), its channels, transfers, delegated sessions, agent identities, rewards, slashing and voucher issuance.",
    response: "address, indexed, roles[], balance{}, miner?, extrinsics{}, transfers{}, channels{}, delegated_sessions[], agent_identities[], rewards[], note", parameters: [ss58, { name: "view", location: "query", choices: ["full", "activity"], default: "full", description: "Activity returns indexed data with balance=null and skips the chain RPC. In the full view, unavailable balance figures are null." }] },
  { id: "account-balance", method: "GET", path: "/api/v1/accounts/:address/balance", title: "Finalized account balance", category: "Accounts", tags: ["accounts"],
    description: "Read a balance at the finalized head. A successful read reports whether a storage record exists. An unavailable RPC returns HTTP 503.",
    response: "exists, free_planck, reserved_planck, frozen_planck, nonce, read_at_height, source", parameters: [ss58] },
  { id: "transfer-summary", method: "GET", path: "/api/v1/transfers/summary", title: "Transfer activity", category: "Chain", tags: ["transfers"],
    description: "Retained native transfers, volume, distinct sender and receiver accounts and 24 activity buckets. Previous figures require coverage of the preceding window.",
    response: "total, volume_planck, senders, receivers, trend[], previous_total, previous_volume_planck, retention_hours",
    parameters: [{ name: "hours", location: "query", choices: ["24", "168", "720"], default: "24", description: "Block time window." }] },
  { id: "transfer-browse", method: "GET", path: "/api/v1/transfers/browse", title: "Browse transfers", category: "Chain", tags: ["transfers"],
    description: "Page through retained native balance transfers. Amounts in filters use FLOP with up to 18 decimal places.", response: "transfers[], total, page, anchor",
    parameters: [{ ...limit, default: "10", description: "Rows per page." }, { name: "hours", location: "query", choices: ["24", "168", "720"], default: "24", description: "Block time window." },
      { name: "page", location: "query", min: 1, description: "Page number." }, { name: "anchor", location: "query", description: "First page timestamp for subsequent pages." },
      { name: "address", location: "query", description: "SS58 account." }, { name: "direction", location: "query", choices: ["all","in","out"], description: "Direction relative to the selected account." },
      { name: "asset", location: "query", choices: ["all","FLOP"], description: "Indexed native asset." }, { name: "min", location: "query", description: "Inclusive minimum FLOP." },
      { name: "max", location: "query", description: "Inclusive maximum FLOP." }, { name: "q", location: "query", description: "Full SS58 address, block hash or exact FLOP amount." },
      { name: "sort", location: "query", choices: ["newest","amount-desc","amount-asc"], description: "Ordering, with event position breaking ties." }] },
  { id: "transfer-call", method: "GET", path: "/api/v1/transfers/:ref", title: "Transfer call", category: "Chain", tags: ["transfers"],
    description: "The emitting event’s phase and parent extrinsic, including its decoded arguments and dispatch result.", response: "ext_index, phase, section, method, args, success",
    parameters: [{ name: "ref", location: "path", required: true, description: "<height>:<event index>." }] },
  { id: "transfers", method: "GET", path: "/api/v1/transfers", title: "Transfers", category: "Chain", tags: ["accounts", "transfers"], description: "Balance transfers inside the raw window. Omit address for recent transfers across the chain; with it, an account's sent and received. Escrow and settlements are not transfers.", response: "transfers[], raw_window_from, note", parameters: [{ name: "address", location: "query", description: "SS58 address — omit for recent transfers across the chain." }, limit, before] },
  { id: "delegations", method: "GET", path: "/api/v1/delegations", title: "Delegated spending keys", category: "Accounts", tags: ["accounts"], description: "Session keys an address owns or acts as, with caps and observed spend.", response: "sessions[], indexed_total, note", parameters: [{ ...ss58, location: "query" }] },

  // ── Offers ──
  { id: "offers", method: "GET", path: "/api/v1/offers", title: "Signed offers", category: "Offers", overview: true, tags: ["offers"],
    description: "Standing offers with their terms and this explorer's own signature verification, plus a term summary over the same filter. Only signature-verified offers are returned unless signature=any.",
    response: "offers[], summary{}, note",
    parameters: [limit, { name: "model", location: "query", description: "Model hash filter." }, { name: "provider", location: "query", description: "Miner SS58 address filter." }, { name: "state", location: "query", default: "live", choices: ["live", "expired", "consumed", "all"], description: "Liveness against the finalized head: live, expired, consumed, or all." }, { name: "source", location: "query", choices: ["chain", "mailbox", "both"], description: "Where the offer was observed: on chain, in the listing, or both." }, { name: "sort", location: "query", default: "newest", choices: ["newest", "min_escrow", "max_turns", "duration", "expiry"], description: "Term to order by." }, { name: "signature", location: "query", default: "valid", choices: ["valid", "any"], description: "Only offers whose miner signature this explorer verified, unless any." }] },
  { id: "offers-browse", method: "GET", path: "/api/v1/offers/browse", title: "Browse signed offers", category: "Offers", tags: ["offers"],
    description: "Numbered pages of verified offers. On-chain and off-chain filters each include offers observed in both sources.", response: "offers[], total, page, anchor",
    parameters: [{ ...limit, default: "12", description: "Offers per page." }, { name: "page", location: "query", min: 1, description: "Page number." },
      { name: "anchor", location: "query", description: "First-seen cutoff in Unix milliseconds returned with the page. State and subsequent observations can update." },
      { name: "state", location: "query", choices: ["all","live","expired","consumed"], default: "all", description: "Current indexed state." },
      { name: "source", location: "query", choices: ["on-chain","off-chain","chain","mailbox","both"], description: "Observation channel or exact source." },
      { name: "provider", location: "query", description: "Full SS58 miner address." }, { name: "model", location: "query", description: "Model hash." },
      { name: "sort", location: "query", choices: ["newest","min_escrow","max_turns","duration","expiry","key","miner","model"], description: "Order for matching offers." },
      { name: "dir", location: "query", choices: ["asc","desc"], description: "Override the default sort direction." }] },
  { id: "offers-summary", method: "GET", path: "/api/v1/offers/summary", title: "Signed offer metrics", category: "Offers", tags: ["offers"],
    description: "Terms, miners and live offers across the filter, with twelve two-hour cohorts by first observation. Divide median_twice_planck by two for the exact median escrow in planck.",
    response: "offers, miners, live, min_escrow_planck, median_twice_planck, max_escrow_planck, lowest_live_escrow_planck, min_turns, max_turns, min_duration, max_duration, at, series[]",
    parameters: [{ name: "model", location: "query", description: "Model hash." }, { name: "provider", location: "query", description: "Miner SS58 address." },
      { name: "state", location: "query", choices: ["all","live","expired","consumed"], default: "all", description: "Current indexed state." },
      { name: "source", location: "query", choices: ["on-chain","off-chain","chain","mailbox","both"], description: "Observation channel or exact source." },
      { name: "anchor", location: "query", description: "First-seen cutoff in Unix milliseconds." }] },
  { id: "offers-market", method: "GET", path: "/api/v1/offers/market", title: "Live offers by model", category: "Offers", tags: ["offers", "models"], description: "Where capacity is advertised and on what terms: live signature-verified offers grouped by model.", response: "market[], note" },
  { id: "offer", method: "GET", path: "/api/v1/offers/:key", title: "Offer detail", category: "Offers", tags: ["offers"], description: "One offer, how it was verified, every on-chain use (accepted or failed with the runtime error), and what the listing reports about the miner.", response: "offer, uses[], verification{}, listed_facts?, note", parameters: [{ name: "key", location: "path", required: true, description: "Offer key: the content hash of the signed offer." }] },

  // ── Sessions ──
  { id: "channels", method: "GET", path: "/api/v1/channels", title: "Sessions (channels)", category: "Sessions", overview: true, tags: ["channels"],
    description: "Compute channels — the observable economic lifecycle of inference sessions — with status counts for the filter.", response: "channels[], counts_24h{}, note",
    parameters: [limit, before, { name: "status", location: "query", description: "pending_ack, open, disputed, settlement_posted, settled, certificate_settled, forward_settled, refunded, voided, fraud_upheld." }, { name: "provider", location: "query", description: "Miner SS58 address." }, { name: "payer", location: "query", description: "Paying account SS58 address." }, { name: "model", location: "query", description: "Model hash." }, { name: "open_method", location: "query", description: "offer, force, direct or forward." }] },
  { id: "channel", method: "GET", path: "/api/v1/channels/:id", title: "Session detail", category: "Sessions", overview: true, tags: ["channels"],
    description: "One channel with its full lifecycle as a timeline of chain events (each locatable by block and event index), its settlements by kind, the offer used, the opening extrinsic and any dispute.",
    response: "channel, timeline[], settlements[], settlement_sums_planck{}, offer?, disputes[], opening_extrinsic?, model?, evidence_note, note", parameters: [{ name: "id", location: "path", required: true, description: "Channel (session) identifier: a 0x-prefixed 32-byte hash." }] },
  { id: "settlements", method: "GET", path: "/api/v1/settlements", title: "Settlements", category: "Sessions", overview: true, tags: ["settlements", "metrics"],
    description: "Value movements with their meaning (payment, burn, refund, slash, …) and sums by kind for a window. Only kind=payment is compute revenue.", response: "settlements[], sums{}, sums_window_hours, definitions{}, kinds{}", parameters: [limit, before, hours, { name: "kind", location: "query", description: "payment, burn, refund, slash, damages, bounty, bond_release, forward_claim, audit_fee_paid, audit_fee_earmarked, validator_fee_accrued." }] },

  // ── Participants ──
  { id: "providers", method: "GET", path: "/api/v1/compute/providers", title: "Miners", category: "Participants", overview: true, tags: ["miners"],
    description: "Miners with activity in a window, their registration and calibration from chain storage, and the populations they belong to (registered, calibrated, advertising, settling).", response: "providers[], total_active_in_window, total_matching, top_payment_planck, page, registration_snapshot{}, window_hours, definitions{}, note",
    parameters: [hours, limit, { name: "page", location: "query", min: 1, description: "Numbered page of matching miners, clamped to the last page. Use page or offset." }, { name: "offset", location: "query", description: "Row offset." }, { name: "sort", location: "query", default: "paid", choices: ["paid", "settlements", "opened", "work", "registered"], description: "Measure to order miners by." }, { name: "registered", location: "query", choices: ["true", "false"], description: "Filter by registration in the staking registry." }, { name: "calibrated", location: "query", choices: ["true"], description: "Only miners with an accepted benchmark cap." }, { name: "q", location: "query", description: "Address prefix or GPU model." }] },
  { id: "provider", method: "GET", path: "/api/v1/compute/providers/:address", title: "Miner profile", category: "Participants", overview: true, tags: ["miners"],
    description: "Registration and stake, hardware and calibration records, model registrations, activity in a window and since coverage began, live offers, recent sessions, slashing, and what the listing reports.", response: "provider{}, window{}, indexed_total{}, populations{}, models[], live_offers{}, recent_channels[], slashing[], listed_facts?, notes[]", parameters: [ss58, hours] },
  { id: "validators", method: "GET", path: "/api/v1/validators", title: "Validators", category: "Participants", tags: ["validators"], description: "The staking registry and the consensus set as read from chain storage.", response: "validators[], summary{}, total_matching, page, note", parameters: [registryPage, { name: "limit", location: "query", description: "Up to 500 rows when omitted. Set to 1–100 to paginate." }, { name: "q", location: "query", description: "Case-sensitive address substring." }, { name: "set", location: "query", description: "active, consensus, outside (outside consensus), or blacklisted." }] },
  { id: "agents", method: "GET", path: "/api/v1/agents", title: "Agent identities", category: "Participants", tags: ["agents"], description: "Entries of the on-chain agent identity registry: declared identities and who verified them. Not a count of autonomous agents.", response: "agents[], summary{}, total_matching, page, types[], coverage, note", parameters: [limit, registryPage, { name: "type", location: "query", description: "Declared agent type, as listed in types." }, { name: "offset", location: "query", description: "Row offset, used in place of page." }, { name: "owner", location: "query", description: "Owner SS58 address." }, { name: "q", location: "query", description: "Name, id or owner search." }] },

  // ── Models ──
  { id: "models", method: "GET", path: "/api/v1/compute/models", title: "Models", category: "Models", overview: true, tags: ["models"], description: "Models with their registry record, the gateway catalog entry, registry-reported statistics and the demand this explorer indexed.", response: "models[], window_hours, note", parameters: [hours] },
  { id: "model", method: "GET", path: "/api/v1/compute/models/:hash", title: "Model detail", category: "Models", tags: ["models"], description: "One model: registry and gateway record, indexed demand and its series, live offers and the miners serving it.", response: "model{}, gateway?, indexed{}, series[], live_offers[], miners[], definitions{}, note", parameters: [hash, hours] },

  // ── Economy ──
  { id: "rewards", method: "GET", path: "/api/v1/rewards", title: "Rewards and subsidies", category: "Economy", overview: true, tags: ["rewards"], description: "Block-reward and staking distributions and per-block subsidies as recorded on chain, with sums by kind. Protocol emissions, not inference revenue.", response: "rewards[], summary{}, window_hours, note", parameters: [limit, before, hours, { name: "kind", location: "query", description: "distribution, miner, agent_pool, staker_pool, miner_staking, subsidy, consensus." }] },
  { id: "vouchers", method: "GET", path: "/api/v1/vouchers", title: "Voucher issuance records", category: "Economy", tags: ["vouchers"], description: "Observed issuance of the voucher campaign's instruments and the on-chain campaign state. Not an eligibility determination.", response: "records[], indexed_range?, by_instrument[], campaign?, campaign_observed?, note", parameters: [limit, before] },
  { id: "protocol-totals", method: "GET", path: "/api/v1/observatory/protocol-totals", title: "Protocol totals over time", category: "Economy", tags: ["protocol"], description: "Runtime-maintained totals read from chain storage at each snapshot.", response: "snapshots[], note", parameters: [limit] },

  // ── Verification ──
  { id: "disputes", method: "GET", path: "/api/v1/disputes", title: "Disputes", category: "Verification", overview: true, tags: ["disputes"], description: "Bonded challenges over a channel's work and how the runtime resolved them.", response: "disputes[], counts{}, note", parameters: [limit, { name: "status", location: "query", description: "open, dismissed or fraud_upheld." }] },
  { id: "channel-disputes", method: "GET", path: "/api/v1/disputes/:channelId", title: "Dispute record", category: "Verification", tags: ["disputes"], description: "A channel's disputes and the dispute, bisection, escalation and fraud events behind them, each locatable on chain.", response: "disputes[], events[]", parameters: [{ name: "channelId", location: "path", required: true, description: "Channel (session) identifier: a 0x-prefixed 32-byte hash." }] },
  { id: "slashing", method: "GET", path: "/api/v1/slashing", title: "Slashing records", category: "Verification", tags: ["slashing"], description: "Slashes across scopes: channel fraud, miner stake, validators, storage providers.", response: "records[], summary{}, note", parameters: [limit, { name: "scope", location: "query", description: "channel, stake, validator or da." }, { name: "address", location: "query", description: "Subject SS58 address." }] },

  // ── Intelligence ──
  { id: "observatory", method: "GET", path: "/api/v1/observatory/overview", title: "Observatory", category: "Intelligence", overview: true, tags: ["health"], description: "Per-endpoint probe counts, uptime and latency from this deployment's vantage point, open incidents, indexer status, collector state and the latest capture of each source.", response: "window_hours, endpoints[], open_incidents[], indexer{}, collectors[], sources[], vantage, note", parameters: [{ ...hours, max: 168 }] },
  { id: "observatory-history", method: "GET", path: "/api/v1/observatory/history", title: "Probe history", category: "Intelligence", tags: ["health"], description: "Raw and bucketed probe history for one endpoint.", response: "window_hours, observations[], buckets[]", parameters: [{ name: "endpoint", location: "query", required: true, description: "Endpoint id from the observatory overview." }, { ...hours, max: 168 }, limit] },
  { id: "sources", method: "GET", path: "/api/v1/observatory/sources", title: "Source observations", category: "Intelligence", tags: ["sources"], description: "Timestamped, hashed captures of third-party sources: faucet limits, gateway catalog, offer listing, documentation statements.", response: "observations[], note", parameters: [limit, { name: "source", location: "query", description: "faucet_limits, gateway_catalog, mailbox_listing, docs_status." }] },
  { id: "source", method: "GET", path: "/api/v1/observatory/sources/:id", title: "Source observation", category: "Intelligence", tags: ["sources"], description: "One capture with its stored body.", response: "observation{}", parameters: [{ name: "id", location: "path", required: true, description: "Observation id." }] },
  { id: "incidents", method: "GET", path: "/api/v1/incidents", title: "Incidents", category: "Intelligence", tags: ["incidents"], description: "Outages derived from consecutive failed probes; open only unless open=false.", response: "incidents[], open_only", parameters: [{ name: "open", location: "query", default: "true", choices: ["true", "false"], description: "Open incidents only, unless false." }] },
  { id: "reports", method: "GET", path: "/api/v1/reports", title: "Intelligence reports", category: "Intelligence", overview: true, tags: ["reports"], description: "Deterministic signals and analyses, each listing the evidence it rests on.", response: "reports[], note" },
  { id: "report", method: "GET", path: "/api/v1/reports/:id", title: "Report detail", category: "Intelligence", tags: ["reports"], description: "One report with its evidence rows resolved.", response: "report{}, evidence[]", parameters: [{ name: "id", location: "path", required: true, description: "Report id." }] },
  { id: "evidence", method: "GET", path: "/api/v1/evidence/:id", title: "Evidence", category: "Intelligence", tags: ["evidence"], description: "One evidence record: what it is, where to find it, when it was observed and whether it was verified here or merely reported.", response: "evidence{}", parameters: [{ name: "id", location: "path", required: true, description: "Evidence id." }] },

  // ── Network and service ──
  { id: "endpoints", method: "GET", path: "/api/v1/endpoints", title: "RPC endpoint health", category: "Network", overview: true, tags: ["network", "rpc"], description: "Live probe of each configured RPC endpoint: healthy only if it names the expected chain and serves the expected genesis block.", response: "indexer_rpc, chain_finalized, endpoints[], api_rpc[], note" },
  { id: "config", method: "GET", path: "/api/v1/config", title: "Deployment configuration", category: "Network", tags: ["network"], description: "Chain identity, configured RPC endpoints (redacted), retention and collector settings, and the features this deployment provides.", response: "chain{}, rpc_endpoints[], indexer{}, features{}, notes[]" },
  { id: "rpc", method: "GET", path: "/api/v1/rpc", title: "RPC relay: allowed methods", category: "Network", tags: ["rpc", "relay"],
    description: "The read-only Substrate methods this explorer relays to its configured RPC endpoints. The public FLOP testnet RPC does not allow browser-direct requests, so the RPC console uses this relay for them.",
    response: "methods[], note" },
  { id: "rpc-call", method: "GET", path: "/api/v1/rpc/:method", title: "RPC relay: call", category: "Network", overview: true, tags: ["rpc", "relay"],
    description: "Relay one whitelisted read-only method to the explorer's configured RPC under the API's own request budget. The answer is the node's answer. Anything outside the whitelist is refused without being sent.",
    response: "{ method, params, result }",
    parameters: [
      { name: "method", location: "path", required: true, description: "A method from the relay list." },
      { name: "params", location: "query", default: "[]", description: "Positional parameters as a JSON array (at most 4 KB, 16 simple values)." },
    ] },
  { id: "meta-endpoints", method: "GET", path: "/api/v1/meta/endpoints", title: "This catalog", category: "Service", tags: ["service"], description: "The machine-readable list of every endpoint, its parameters and its response fields.", response: "{ base, categories[], endpoints[] }" },
  { id: "health", method: "GET", path: "/health", title: "Liveness", category: "Service", tags: ["service"], description: "Whether the API can reach its database.", response: "{ ok: true }" },
  { id: "version", method: "GET", path: "/api/v1/version", title: "Bundle version", category: "Service", tags: ["service"], description: "Which web bundle is deployed, so long-lived tabs can offer a reload.", response: "{ web: string | null }" },
];

/** The catalog as served to machines. */
export const apiCatalogJson = () => ({ base: API_BASE, categories: API_CATEGORIES, endpoints: API_ENDPOINTS });
