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
- Live discovery audit: `docs/discovery/` — pallet inventory, RPC surface, decoded sample block
- Status: pre-MVP. Chain indexing, decode and API are in place; compute-market
  collectors (offers, gateway catalog, faucet) and the observatory probes are
  the next phase.

## Layout

```
packages/core       schema (Drizzle), JSON-RPC client, Substrate decoding, audit tool
packages/indexer    finalized-head follower + backfill + retention + hourly rollup
packages/api        Fastify REST API at /api/v1/* (serves the web build)
packages/web        React SPA (Vite) — explorer UI
deploy/             systemd unit templates (api + indexer)
docs/discovery/    live FLOP runtime audit — checked-in inventory
```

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