/**
 * Off-chain collectors: the sources that are not the chain.
 *
 *  - mailbox:  the official signed-offer listing. Every offer is verified
 *              here against the pallet preimage; the listing is never trusted.
 *  - gateway:  the inference gateway's model catalog (what it advertises).
 *  - faucet:   chain identity and published grant limits.
 *  - docs:     statements in the operator documentation about scoring and
 *              vouchers — the "reported" side of an investigation.
 *
 * Every response is untrusted data: bounded in size, parsed defensively, and
 * stored as a timestamped, hashed source observation so a later report can
 * point at exactly what a source said. Each collector also records a health
 * observation for its endpoint. Disabled together with COLLECTORS_OFF=1 for
 * air-gapped deployments.
 */
import { createHash } from "node:crypto";
import { normalizeOffer, offerKey, offerKind, precisionName, verifyOfferSignature } from "@sentinel-explorer/core";
import { sleep, type Ctx } from "./context";
import { recordHealth } from "./observatory";
import { every } from "./snapshots";
import { upsert } from "./persist";

const UA = "SentinelExplorer/0.1 (Pathrock Network; https://github.com/PathrockNetwork/sentinel-explorer)";
const MAX_BODY = 4 * 1024 * 1024;

export type Fetched = { status: number; text: string; ms: number };

/** One bounded GET. Identifies itself; never sends credentials; follows no redirects. */
export async function fetchBounded(url: string, timeoutMs = 15_000): Promise<Fetched> {
  const started = Date.now();
  const res = await fetch(url, {
    headers: { "user-agent": UA, accept: "application/json, text/html;q=0.8, text/plain;q=0.5" },
    redirect: "error",
    credentials: "omit",
    signal: AbortSignal.timeout(timeoutMs),
  });
  const reader = res.body?.getReader();
  if (!reader) return { status: res.status, text: "", ms: Date.now() - started };
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY) {
      await reader.cancel();
      throw new Error(`response larger than ${MAX_BODY} bytes`);
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    body.set(c, at);
    at += c.byteLength;
  }
  return { status: res.status, text: new TextDecoder().decode(body), ms: Date.now() - started };
}

/** Parse JSON defensively: a body that is not what the source promised yields null. */
const parseJson = <T>(text: string): T | null => {
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
};

const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

/** Store what a source said, when, and a hash of it. */
async function observe(
  ctx: Ctx,
  source: string,
  url: string,
  fetched: Fetched,
  summary: Record<string, unknown>,
  body?: unknown,
): Promise<void> {
  await ctx.pool.query(
    `insert into source_observations (source, url, observed_at, ok, http_status, sha256, body, summary)
     values ($1, $2, now(), $3, $4, $5, $6::jsonb, $7::jsonb)`,
    [source, url, fetched.status === 200, fetched.status, sha256(fetched.text), body === undefined ? null : JSON.stringify(body), JSON.stringify(summary)],
  );
}

type Meta = Record<string, unknown>;
const readMeta = async (ctx: Ctx, name: string): Promise<Meta> => {
  const { rows } = await ctx.pool.query<{ meta: Meta | null }>(`select meta from collector_checkpoints where name = $1`, [name]);
  return rows[0]?.meta ?? {};
};
const writeMeta = (ctx: Ctx, name: string, meta: Meta): Promise<unknown> =>
  ctx.pool.query(
    `insert into collector_checkpoints (name, last_value, meta, updated_at) values ($1, '', $2::jsonb, now())
     on conflict (name) do update set meta = excluded.meta, updated_at = now()`,
    [name, JSON.stringify(meta)],
  );

const envUrl = (name: string, fallback: string): string => (process.env[name] ?? fallback).trim().replace(/\/+$/, "");

// ─── mailbox: signed offers ─────────────────────────────────────────────────

type MailboxRow = { offer: Record<string, unknown>; minerSignature: string; publishedAt?: number; venue?: unknown; onChainFacts?: unknown };

/** Verify and store one listing row. Returns the offer key, or null if it is not a representable offer. */
async function takeOffer(ctx: Ctx, row: MailboxRow, finalized: number): Promise<{ key: string; valid: boolean } | null> {
  if (!row || typeof row !== "object" || !row.offer) return null;
  let offer;
  try {
    offer = normalizeOffer(row.offer);
  } catch {
    return null; // a row that is not an exact standing offer is not indexed as one
  }
  const key = offerKey(offer);
  const valid = await verifyOfferSignature(ctx.genesis, offer, row.minerSignature);
  const json = (v: unknown) => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x)));
  const client = await ctx.pool.connect();
  try {
    await upsert(
      client, "compute_offers",
      [{
        offer_key: key, kind: offerKind(offer), provider: offer.miner, model_hash: offer.modelHash, precision_index: offer.precision,
        precision: precisionName(offer.precision) ?? String(offer.precision), enclave_key: offer.enclaveKey,
        min_escrow_planck: offer.minEscrow.toString(), max_turns: offer.maxTurns, max_duration_blocks: Number(offer.maxDuration),
        reattest_every: offer.reattestEvery, capacity_hint: offer.capacityHint, expiry_block: Number(offer.expiry), nonce: offer.nonce.toString(),
        fee_profile: offer.feeProfile ?? null, forward: offer.forward ? json(offer.forward) : null, payload: json(offer),
        signature_hex: typeof row.minerSignature === "string" ? row.minerSignature.toLowerCase() : null, signature_valid: valid,
        signature_method: "local-sr25519", source: "mailbox", first_source: "mailbox", first_seen_height: finalized, last_seen_height: finalized,
        published_at: typeof row.publishedAt === "number" ? new Date(row.publishedAt).toISOString() : null,
        state: Number(offer.expiry) > finalized ? "live" : "expired", state_checked_at: new Date().toISOString(),
        venue: row.venue ?? null, reported_facts: row.onChainFacts ?? null,
      }],
      `on conflict (offer_key) do update set
         last_seen_height = greatest(compute_offers.last_seen_height, excluded.last_seen_height),
         first_seen_height = least(coalesce(compute_offers.first_seen_height, excluded.first_seen_height), excluded.first_seen_height),
         last_seen_at = now(),
         signature_valid = coalesce(compute_offers.signature_valid, excluded.signature_valid),
         signature_method = coalesce(compute_offers.signature_method, excluded.signature_method),
         source = case when compute_offers.source = excluded.source then compute_offers.source else 'both' end,
         published_at = coalesce(compute_offers.published_at, excluded.published_at),
         venue = coalesce(compute_offers.venue, excluded.venue),
         reported_facts = case when excluded.reported_facts is null then compute_offers.reported_facts else excluded.reported_facts end`,
      "",
      (r) => String(r.offer_key),
    );
  } finally {
    client.release();
  }
  return { key, valid };
}

async function mailboxTick(ctx: Ctx): Promise<void> {
  const base = envUrl("OFFER_MAILBOX_URL", "https://mailbox.testnet.flop.network");
  const meta = await readMeta(ctx, "offers:mailbox");
  const watermark = typeof meta.watermark === "number" ? meta.watermark : null;
  let offset = typeof meta.offset === "number" ? meta.offset : 0;
  const cap = Number(process.env.MAILBOX_BACKFILL_MAX ?? 60_000);
  let newest = watermark ?? 0;
  let seen = 0;
  let stored = 0;
  let invalid = 0;
  let pages = 0;
  let finished = false;
  const started = Date.now();
  for (; pages < 5 && !finished; pages++) {
    const url = `${base}/api/session-offers?limit=100&offset=${offset}`;
    const res = await fetchBounded(url);
    const ok = res.status === 200;
    const body = ok ? parseJson<{ data?: MailboxRow[]; pagination?: { total?: number; hasMore?: boolean } }>(res.text) : null;
    if (!body || !Array.isArray(body.data)) {
      await recordHealth(ctx, "mailbox", false, res.ms, "GET /api/session-offers → 200 with a data array", { status: res.status });
      throw new Error(`mailbox answered HTTP ${res.status} without an offer list`);
    }
    await recordHealth(ctx, "mailbox", true, res.ms, "GET /api/session-offers → 200 with a data array", { rows: body.data.length, total: body.pagination?.total ?? null });
    if (pages === 0) {
      await observe(ctx, "mailbox_listing", url, res, { rows: body.data.length, total: body.pagination?.total ?? null, listedMiners: new Set(body.data.map((r) => r.offer?.miner).filter(Boolean)).size });
    }
    for (const row of body.data) {
      seen++;
      newest = Math.max(newest, row.publishedAt ?? 0);
      const taken = await takeOffer(ctx, row, ctx.finalized());
      if (taken) {
        stored++;
        if (!taken.valid) invalid++;
      }
    }
    const hasMore = body.pagination?.hasMore ?? body.data.length === 100;
    if (watermark === null) {
      // First run: walk back through the listing once so the market has history.
      offset += body.data.length;
      if (!hasMore || offset >= cap) finished = true;
    } else {
      // Steady state: rows are newest first; stop at the first row already known.
      if (!hasMore || body.data.some((r) => (r.publishedAt ?? 0) <= watermark)) finished = true;
      else offset += body.data.length;
    }
  }
  await writeMeta(ctx, "offers:mailbox", { watermark: newest || watermark, offset: finished ? 0 : offset, lastTick: Date.now(), lastTickMs: Date.now() - started });
  if (stored) ctx.log("mailbox offers", { pages, seen, stored, invalidSignatures: invalid, watermark: newest || watermark });
}

// ─── gateway: advertised model catalog ──────────────────────────────────────

async function gatewayTick(ctx: Ctx): Promise<void> {
  const base = envUrl("GATEWAY_URL", "https://gateway.testnet.flop.network");
  const url = `${base}/v1/models`;
  const res = await fetchBounded(url);
  const body = res.status === 200 ? parseJson<{ data?: Record<string, any>[] }>(res.text) : null;
  const data = body?.data;
  const ok = Array.isArray(data);
  await recordHealth(ctx, "gateway", ok, res.ms, "GET /v1/models → 200 with a data array", ok ? { models: data.length } : { status: res.status });
  if (!ok) throw new Error(`gateway answered HTTP ${res.status} without a model catalog`);
  const now = new Date().toISOString();
  // A catalog entry with no registered hash is not a registry model; it is kept in the observation only.
  const keyed = data
    .map((m) => ({
      model_hash: String(m["x-flop"]?.model_hash ?? "").toLowerCase() || null,
      gateway_listed: true,
      gateway_id: (m.id ?? null) as string | null,
      gateway: m as Record<string, unknown>,
      gateway_last_seen_at: now,
    }))
    .filter((r): r is typeof r & { model_hash: string } => r.model_hash !== null);
  const client = await ctx.pool.connect();
  try {
    await upsert(client, "models", keyed.map((r) => ({ ...r })), `on conflict (model_hash) do update set gateway_listed = true, gateway_id = excluded.gateway_id,
      gateway = excluded.gateway, gateway_last_seen_at = excluded.gateway_last_seen_at,
      gateway_first_seen_at = coalesce(models.gateway_first_seen_at, excluded.gateway_last_seen_at)`);
    await client.query(`update models set gateway_listed = false where gateway_listed and model_hash <> all($1::text[])`, [keyed.map((r) => r.model_hash)]);
  } finally {
    client.release();
  }
  await observe(ctx, "gateway_catalog", url, res, {
    models: keyed.map((r) => ({ id: r.gateway_id, model_hash: r.model_hash })),
    note: "The gateway advertises these models; the catalog is not the whole network and listing is not proof of availability.",
  });
}

// ─── faucet: identity and limits ────────────────────────────────────────────

async function faucetTick(ctx: Ctx): Promise<void> {
  const base = envUrl("FAUCET_URL", "https://faucet.flop.network");
  const chain = await fetchBounded(`${base}/chain`);
  const identity = chain.status === 200 ? parseJson<{ network?: string; genesisHash?: string }>(chain.text) : null;
  const matches = identity?.genesisHash?.toLowerCase() === ctx.genesis.toLowerCase();
  await recordHealth(ctx, "faucet", matches, chain.ms, "GET /chain names the indexed genesis", matches ? { network: identity?.network } : { status: chain.status, genesis: identity?.genesisHash ?? null });
  const limits = await fetchBounded(`${base}/limits`);
  const parsed = limits.status === 200 ? parseJson<Record<string, any>>(limits.text) : null;
  const faucet = (parsed?.faucet ?? null) as Record<string, any> | null;
  const agent = (parsed?.agent ?? faucet?.agent ?? {}) as Record<string, any>;
  const guidance = String(agent.rewardGuidance ?? "");
  await observe(ctx, "faucet_limits", `${base}/limits`, limits, {
    status: faucet?.status ?? null,
    dailyCap: faucet?.dailyCap ?? null,
    anonymous: faucet?.anonymous ?? null,
    linked: faucet?.linked ?? null,
    agentGrant: agent.grantFlop ?? null,
    refill: agent.refillFlop ?? null,
    claimPath: agent.claimPath ?? null,
    eligibilityBlocks: [...guidance.matchAll(/[Bb]lock[s]?\s+([0-9][0-9,]*)/g)].map((m) => Number(m[1]!.replace(/,/g, ""))),
    guidance,
  }, parsed ?? undefined);
}

// ─── docs: what the documentation says about scoring ────────────────────────

const STATEMENT = /[^.!\n]*(unscored|voucher earning|voucher campaign|earn-to-unlock|eligib)[^.!\n]*[.!]?/gi;

/** Plain text from HTML, good enough to quote statements (tags and scripts removed). */
const htmlToText = (html: string): string =>
  html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/\s+/g, " ").trim();

async function docsTick(ctx: Ctx): Promise<void> {
  const url = envUrl("DOCS_STATUS_URL", "https://docs.flop.network/docs/official-links");
  const res = await fetchBounded(url);
  const ok = res.status === 200 && res.text.length > 500;
  await recordHealth(ctx, "docs", ok, res.ms, "GET status page → 200", { bytes: res.text.length, status: res.status });
  if (!ok) throw new Error(`documentation answered HTTP ${res.status}`);
  const text = htmlToText(res.text);
  const statements = [...new Set([...text.matchAll(STATEMENT)].map((m) => m[0].trim()).filter((s) => s.length > 20 && s.length < 600))].slice(0, 16);
  await observe(ctx, "docs_status", url, res, { statements, saysUnscored: statements.some((s) => /unscored/i.test(s)) }, { statements });
}

// ─── loop ───────────────────────────────────────────────────────────────────

export async function collectorsLoop(ctx: Ctx): Promise<void> {
  if (process.env.COLLECTORS_OFF === "1") {
    ctx.log("off-chain collectors disabled (COLLECTORS_OFF=1)");
    return;
  }
  while (!ctx.stopping()) {
    const run = async (name: string, everyMs: number, fn: () => Promise<void>) => {
      if (!(await every(ctx, `collector:${name}`, everyMs, async () => {
        try {
          await fn();
        } catch (err) {
          // A failed run is a health fact, not a crash: the source is reported down and retried later.
          ctx.log("collector error", { name, err: (err as Error).message.slice(0, 200) });
        }
      }))) {
        /* not due */
      }
    };
    await run("mailbox", Number(process.env.MAILBOX_POLL_MS ?? 45_000), () => mailboxTick(ctx));
    await run("gateway", 10 * 60_000, () => gatewayTick(ctx));
    await run("faucet", 5 * 60_000, () => faucetTick(ctx));
    await run("docs", 60 * 60_000, () => docsTick(ctx));
    await sleep(2_000, ctx.stopping);
  }
}
