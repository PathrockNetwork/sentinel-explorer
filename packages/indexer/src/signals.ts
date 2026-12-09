/**
 * Deterministic signals: reports this explorer derives itself from recorded
 * observations, with no model in the loop. Each has a stable key, so it is
 * updated in place while its condition holds and marked resolved when it ends.
 *
 * The signal implemented here is the investigation the product proposal uses
 * as its example: a documentation page describing the testnet one way while a
 * public service and the chain state say another. It reports what each source
 * said and when — it does not decide who is eligible for anything.
 */
import { sleep, type Ctx } from "./context";
import { every } from "./snapshots";

type Snapshot = { id: number; observed_at: Date; height: number; block_hash: string; data: { campaign?: { state?: string; activatedAt?: number | null; instruments?: string[] } | null } };
type Source = { id: number; observed_at: Date; url: string; sha256: string | null; summary: Record<string, any> };

/** Keep one evidence row per (kind, locator, observation) so a re-run adds nothing. */
async function evidence(ctx: Ctx, kind: string, locator: string, fields: { blockHeight?: number | null; blockHash?: string | null; observedAt: Date; effectiveAt?: Date | null; payload?: unknown; validationStatus?: string; note?: string }): Promise<number> {
  const { rows } = await ctx.pool.query<{ id: number }>(
    `insert into public_evidence (kind, locator, block_height, block_hash, observed_at, effective_at, payload, validation_status, note)
     values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)
     on conflict do nothing returning id`,
    [kind, locator, fields.blockHeight ?? null, fields.blockHash ?? null, fields.observedAt, fields.effectiveAt ?? null, fields.payload === undefined ? null : JSON.stringify(fields.payload), fields.validationStatus ?? "verified", fields.note ?? null],
  );
  if (rows[0]) return Number(rows[0].id);
  const found = await ctx.pool.query<{ id: number }>(
    `select id from public_evidence where kind = $1 and locator = $2 and observed_at = $3 limit 1`,
    [kind, locator, fields.observedAt],
  );
  return Number(found.rows[0]?.id ?? 0);
}

async function campaignSignal(ctx: Ctx): Promise<void> {
  const chain = (await ctx.pool.query<Snapshot>(`select id, observed_at, height, block_hash, data from chain_snapshots where data ? 'campaign' order by id desc limit 1`)).rows[0];
  const faucet = (await ctx.pool.query<Source>(`select id, observed_at, url, sha256, summary from source_observations where source = 'faucet_limits' and ok order by id desc limit 1`)).rows[0];
  const docs = (await ctx.pool.query<Source>(`select id, observed_at, url, sha256, summary from source_observations where source = 'docs_status' and ok order by id desc limit 1`)).rows[0];
  if (!chain || !faucet) return;

  const state = chain.data.campaign?.state ?? "unknown";
  const activatedAt = chain.data.campaign?.activatedAt ?? null;
  const faucetBlocks: number[] = Array.isArray(faucet.summary.eligibilityBlocks) ? faucet.summary.eligibilityBlocks : [];
  const saysUnscored = docs?.summary.saysUnscored === true;
  const disagree = state === "Active" && saysUnscored;

  const ids = [
    await evidence(ctx, "storage", `campaign.campaign @ ${chain.height}`, {
      blockHeight: chain.height, blockHash: chain.block_hash, observedAt: new Date(chain.observed_at), effectiveAt: activatedAt ? new Date(activatedAt) : null,
      payload: chain.data.campaign, note: "On-chain campaign storage as read at this finalized block.",
    }),
    await evidence(ctx, "source_snapshot", faucet.url, {
      observedAt: new Date(faucet.observed_at), payload: faucet.summary, validationStatus: "reported",
      note: "Faucet limits endpoint response (sha256 " + (faucet.sha256 ?? "") + ").",
    }),
  ];
  if (docs) {
    ids.push(await evidence(ctx, "source_snapshot", docs.url, {
      observedAt: new Date(docs.observed_at), payload: docs.summary, validationStatus: "reported",
      note: "Documentation statements (sha256 " + (docs.sha256 ?? "") + ").",
    }));
  }

  const when = (d: number | Date | null | undefined) => (d ? new Date(d).toISOString() : "unknown");
  const blockList = faucetBlocks.map((b) => b.toLocaleString("en-US")).join(", ");
  const blockText = blockList ? "block" + (faucetBlocks.length > 1 ? "s" : "") + " " + blockList : "no block";
  const activated = activatedAt ? " (activation timestamp " + when(activatedAt) + ")" : "";
  const body = [
    `On-chain state: the campaign storage record reads "${state}"${activated} at finalized block ${chain.height.toLocaleString("en-US")}.`,
    `Faucet: its published limits name ${blockText} in the reward guidance, observed ${when(faucet.observed_at)}.`,
    docs
      ? `Documentation: the status page ${saysUnscored ? "describes the testnet opening as unscored" : "no longer describes the opening as unscored"}, observed ${when(docs.observed_at)}.`
      : "Documentation: no status observation recorded yet.",
    disagree
      ? "Observation: the documentation page and the chain state disagree. This explorer records the discrepancy; it does not establish eligibility, activation or voucher rules for any account."
      : "Observation: the recorded sources are consistent as far as this signal checks.",
  ].join("\n\n");
  const references = ids.filter((id) => id > 0).map((id) => ({ evidenceId: id }));
  const entities = [
    { type: "campaign", id: "campaign", label: `On-chain campaign (${state})` },
    { type: "source", id: "faucet", label: "Faucet limits" },
    ...(docs ? [{ type: "source", id: "docs", label: "Status documentation" }] : []),
  ];

  await ctx.pool.query(
    `insert into intelligence_reports (key, kind, severity, status, title, body, entities, evidence, confidence, methodology, first_observed_at, last_observed_at)
     values ('campaign.sources_consistency', 'deterministic', $1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8, now(), now())
     on conflict (key) do update set severity = excluded.severity, status = excluded.status, body = excluded.body, evidence = excluded.evidence,
       last_observed_at = now()`,
    [
      disagree ? "info" : "info",
      disagree ? "open" : "resolved",
      "Voucher campaign: documentation, faucet and chain state",
      body,
      JSON.stringify(entities),
      JSON.stringify(references),
      "Observed facts only; sources are quoted as observed and the chain record is read directly. Block numbers in the faucet guidance are not independently confirmed by this explorer.",
      "Compares the latest chain snapshot of campaign storage with the latest faucet limits and documentation observations. Deterministic: no model output is involved.",
    ],
  );
}

export async function signalsLoop(ctx: Ctx): Promise<void> {
  while (!ctx.stopping()) {
    try {
      await every(ctx, "signal:campaign", 5 * 60_000, () => campaignSignal(ctx));
    } catch (err) {
      ctx.log("signal error", { err: (err as Error).message });
    }
    await sleep(30_000, ctx.stopping);
  }
}
