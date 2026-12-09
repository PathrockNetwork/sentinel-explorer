# Sentinel Explorer

**Explore the decentralized compute economy.**

Sentinel Explorer is an independent intelligence explorer for decentralized AI
compute, built by [Pathrock Network](https://pathrocknetwork.org/) and
initially focused on **FLOP Testnet**. It indexes the finalized chain
(blocks, extrinsics, events), the observable compute-market lifecycle
(signed offers, miners, models, channels, settlements), and its own
infrastructure health observations — then exposes all of it through a REST
API and an evidence-first UI.

It is not a generic block explorer. It is an observability layer for the
decentralized compute economy: every metric states its window and source,
missing history is reported as gaps rather than hidden, and nothing here
ever claims live GPU utilization, the exact number of AI agents, or anything
else public data cannot honestly support.

- Runtime: Substrate (FLOP testnet, spec `flop-testnet`, FLOP 18 decimals, SS58 42)
- Live discovery audit: `docs/discovery/` — pallet inventory, compute surface,
  off-chain sources, decoded sample block
- Status: MVP-shaped. Chain indexing with runtime-aware decoding, the full
  compute-market model (offers with local signature verification, sessions,
  settlements), off-chain collectors, observatory probes and deterministic
  reports all run against the live testnet.

## Layout

```
packages/core       schema (Drizzle), JSON-RPC client, Substrate decoding,
                    signed-offer verification, storage reader, audit tool
packages/indexer    finalized-head follower, backfill, retention, hourly rollups,
                    chain-state snapshots, off-chain collectors, observatory
                    probes, offer liveness, deterministic signals
packages/api        Fastify REST API at /api/v1/* (serves the web build; hosts
                    the read-only RPC relay)
packages/web        React SPA (Vite) — explorer UI
deploy/             systemd unit templates (api + indexer)
docs/discovery/     live FLOP runtime audit, compute surface, off-chain sources
```

## How the data is built

- **Ingestion** follows the finalized head only. Raw extrinsics, events and
  transfers are a rolling window (`EVENT_RETAIN_HOURS`); block summaries,
  hourly rollups and every compute-native record are kept for the whole
  indexed range. Heights the RPC refuses are recorded in `ingestion_gaps`,
  never skipped silently.
- **Decoding** uses the runtime metadata that was live at each block,
  persisted per specVersion, so history stays decodable across upgrades.
- **Signed offers** are verified locally against the pallet's signature
  preimages — from the official listing and from on-chain opens alike. The
  listing is never trusted: `signature_valid` is this explorer's own check.
- **Rollups** are recomputed whole per dirty hour from the kept tables, so
  they are exact however blocks arrived.
- **Chain-state snapshots** (models, miner registration, validators, agent
  identities, protocol totals) are read from storage on a gentle separate
  budget, page by page.
- **Off-chain collectors** capture the offer listing, gateway catalog, faucet
  limits and documentation statements — timestamped and hashed. Third-party
  numbers (stake, settled counts) are stored as *reported*, next to this
  explorer's own verification.
- **Deterministic signals** compare recorded observations (for example: the
  documentation's "unscored" statement against the on-chain campaign state)
  and publish reports whose every claim links to an evidence row.
- **The RPC console** reaches the public testnet RPC through a read-only
  relay (`/api/v1/rpc/*`, whitelisted methods), because that RPC sends no
  CORS headers; custom endpoints are called directly from the browser when
  they allow it. See `docs/discovery/off-chain-sources.md`.

## Quick start

```bash
pnpm install
pnpm typecheck          # all packages
pnpm test               # vitest across packages
pnpm build              # builds the web bundle (vite)

# Live runtime + API discovery audit against the FLOP testnet RPC (read-only)
pnpm discover

# Postgres: create a database, then
cp .env.example .env     # set DATABASE_URL
pnpm db:migrate          # apply migrations
pnpm --filter @sentinel-explorer/indexer start    # follow + backfill finalized blocks
pnpm --filter @sentinel-explorer/api start        # API + UI on 127.0.0.1:3006
```

## Data honesty

Data sources are separated by design and labeled everywhere:

1. **On-chain** — finalized blocks, extrinsics, events, recorded settlement.
2. **Signed off-chain records** — compute offers, stored verbatim with their
   signature-validation state. A signed offer proves its signer committed to
   the terms — nothing more.
3. **Independent observations** — Sentinel's own bounded health probes,
   timestamped from this deployment's vantage point.
4. **Reported data** — provider declarations and benchmarks: claims, not
   verified utilization.
5. **Derived analytics** — aggregates over clearly identified inputs.
6. **Private or unavailable data** — prompts, responses, execution traces:
   excluded by design.

Unknown values are `null`, never zero. Escrow is locked value, not spend; a
channel may cover many inference turns; paying accounts are distinct observed
signers, never "unique AI agents". Runtime metadata is persisted per
specVersion so history stays decodable across upgrades.

## Deployment (Pathrock)

- Two systemd units per deployment (`deploy/sentinel-{api,indexer}.service`),
  loopback only (nginx is the public reverse proxy), all state in Postgres.
- Services run as `pathrock` with `ProtectSystem=strict`; units read
  `/etc/opt/pathrock/sentinel.env`.
- Deploy flow: build → `db:migrate` → flip the `current` release symlink →
  restart both services. Never edit anything under a release directory.

## Related

- [Pathrock Network](https://pathrocknetwork.org/) — the operator.
- The other Pathrock explorers (Mezo, Secret, Monad, Gno.land, GenLayer) share
  this codebase family; Sentinel extends the template with a compute-native
  information architecture (market, miners, models, sessions, observatory).

## License

TBD — open decision (see the product proposal; repository is public, licensing
to be chosen before broader distribution).