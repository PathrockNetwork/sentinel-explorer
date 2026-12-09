# Off-chain sources — what was observed

Recorded on 2026-12-09 while building the collectors. Each source was probed
directly; shapes below are what it returned at the time. These are starting
points for the collectors, not a guaranteed contract: re-validate if a
collector starts failing.

## Signed-offer listing (mailbox)

- Base URL: `https://mailbox.testnet.flop.network` (the official Testnet
  listing). A community feed exists at `https://flopmesh.com`; it is not used.
- `GET /api/session-offers?limit=100&offset=0` → `{ data: Row[], pagination: { total, limit, offset, hasMore } }`.
  Filters accepted by the route: `miner` (SS58), `model` (registry hash),
  `minExpiry` (absolute block height).
- Row: `{ offer, minerSignature, venue, publishedAt, venueVerified, onChainFacts, recentPaidSettlementAt }`
  with `offer = { feeProfile, miner, modelHash, precision, enclaveKey,
  minEscrow, maxTurns, maxDuration, reattestEvery, capacityHint, expiry, nonce, forward }`.
- `expiry` is an absolute block height, `maxDuration` a number of blocks,
  `minEscrow` a decimal integer of planck. The nonce is single-use per miner.
- Listed rows at the time: about 19,500; roughly 200 distinct miners; offers
  expire about 500 blocks after publication and are republished every few minutes.
- **Every miner signature of every row tested verified locally** against the
  pallet preimage (1,000+ rows over several polls; 0 invalid).
- `onChainFacts` (stake, settled count, timeouts, ghost-task counts) and
  `venue` are the listing's assertions. The explorer stores them as
  *reported*, never as verified facts.
- No signed endpoint ad appeared in any observed row (`venue` was null
  throughout), so this source does not yield public miner endpoints.

## Signature preimages

Taken from `@flop-labs/sdk` 0.16.0 (`compute-channel/offers.ts`), which states
they are byte-exact with the pallet:

```
miner signs:   tag ‖ genesis(32) ‖ [feeProfile u8] ‖ StandingOffer
buyer signs:   accept-tag ‖ genesis(32) ‖ agent(32) ‖ [feeProfile u8] ‖ StandingOffer
               ‖ measuredRoot ‖ decodePolicyHash ‖ agentKey ‖ escrow u128 ‖ settlementClass u8

StandingOffer = miner(32) ‖ modelHash(32) ‖ precision(u8) ‖ enclaveKey(32)
              ‖ minEscrow u128 ‖ maxTurns u32 ‖ maxDuration u32 ‖ reattestEvery u32
              ‖ capacityHint u32 ‖ expiry u32 ‖ nonce u64 ‖ [forward terms]

tags: flop-session-offer-v1 (spot), -v3 (forward), -v4 (profiled)
      flop-session-offer-accept-v1 / -v3 / -v4
```

Both signatures are sr25519 and were reproduced against live data: 317 of 317
on-chain opens had a valid miner signature and a valid buyer acceptance.

## Gateway catalog

- `GET https://gateway.testnet.flop.network/v1/models` → OpenAI-style list.
  Each entry carries `x-flop` with `model_hash`, `precision`,
  `registry_model`, `registry_version`, `decode_policy_hash` and others.
- 10 models advertised at the time, all precision BF16, all priced at 0
  (`pricing.prompt` / `pricing.completion` = "0": inference is subsidised on
  Testnet). The on-chain registry holds 14 models, so the catalog is not the
  whole registry.

## Faucet

- `GET https://faucet.flop.network/chain` → `{ network, chain, genesisHash, caip2, ss58Format, decimals, tokenSymbol, rpc, … }`.
- `GET https://faucet.flop.network/limits` → grant sizes, cooldowns, pool
  limits and the agent `rewardGuidance` text.
- The limits response is the only public place seen that names a first
  eligible voucher block. It is captured, hashed and quoted as a *reported*
  statement; the explorer does not treat it as an eligibility rule.

## Documentation

- `https://docs.flop.network/docs/official-links` describes the Testnet
  opening as unscored, while chain storage shows the voucher campaign as
  `Active` (activation timestamp 2026-11-30T06:51:13Z). The explorer records
  this disagreement as a deterministic report with the chain read and both
  source captures as evidence.

## The public RPC does not allow browser requests

Measured against `https://testnet.flop.network`:

- A JSON-RPC POST answers normally but sends no `Access-Control-Allow-Origin`
  header, for any `Origin` tested.
- The CORS preflight (`OPTIONS`) returns **404**.

So a browser on another origin cannot call it directly, and a console that
posts from the browser would have every request blocked. (The GenLayer RPC the
explorer template came from sends `access-control-allow-origin: *`.)

The explorer handles this in two places:

- `GET /api/v1/endpoints?origin=<page origin>` asks each configured endpoint
  the same preflight and reports `browser_direct`.
- `GET /api/v1/rpc/<method>` relays a fixed whitelist of read-only methods to
  the configured RPC under the API's own budget; the RPC console uses it for
  endpoints where `browser_direct` is false, and calls anything else directly.

## polkadot.js v17 behaviours that matter for decoding

Found while building the decoder; each one silently corrupts data if missed:

- A decorated storage entry called with arguments returns a **length-prefixed**
  key, not the storage key. Derive keys from the metadata instead.
- A primitive passed to `createType` as a hex string is read as a *value*, so
  SCALE bytes for `u32`/`u64`/`u128` must be passed as `Uint8Array`. Reading
  totals the other way returns a byte-reversed number.
- Storage type ids must be read from `type.toJSON()`; for a `Plain` entry the
  variant value *is* the id.
- Event field names are not on the per-event metadata; index them from the
  pallet's event type definition.
- Metadata V14 stores a pallet's events and calls as type ids. Reading
  `events.items` yields an empty inventory without any error.
