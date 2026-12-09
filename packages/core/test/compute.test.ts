import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractCompute, foldAgentIdentities, foldAgentSessions, mergeChannel, planck, SETTLEMENT_KINDS, variant, type ChannelState } from "../src/compute";
import type { ParsedBlock, ParsedEvent } from "../src/substrate";

/** Real FLOP Testnet blocks captured by scripts/capture-fixtures.ts (compute-relevant records only). */
const fixture = JSON.parse(readFileSync(new URL("./fixtures/blocks.json", import.meta.url), "utf8"));
const blocks: ParsedBlock[] = fixture.blocks.map((b: any) => ({ ...b, time: new Date(b.timestampMs) }));
const [first, second] = blocks as [ParsedBlock, ParsedBlock];
const extract = (block: ParsedBlock, extra: { campaignInstruments?: Set<string> } = {}) =>
  extractCompute(block, { genesis: fixture.genesis, ...extra });
const has = (block: ParsedBlock, section: string, method: string) => block.events.some((e) => e.section === section && e.method === method);

describe("compute extraction on captured blocks", () => {
  it("is deterministic: extracting twice yields identical records", async () => {
    const a = await extract(first);
    const b = await extract(first);
    const plain = (x: unknown) => JSON.stringify(x, (_k, v) => (v instanceof Map ? [...v.entries()] : v instanceof Date ? v.toISOString() : typeof v === "bigint" ? v.toString() : v));
    expect(plain(a)).toBe(plain(b));
  });

  it("keeps every compute event with named fields, its channel and both accounts", async () => {
    const out = await extract(first);
    const compute = first.events.filter((e) => e.section === "computeChannel");
    expect(out.computeEvents.length).toBeGreaterThanOrEqual(compute.length);
    for (const row of out.computeEvents) {
      expect(Object.keys(row.data).every((k) => k.length > 0)).toBe(true); // no anonymous `argN` keys
      if (row.section === "computeChannel" && row.method !== "ForwardOfferCancelled") expect(row.channelId).toMatch(/^0x[0-9a-f]{64}$/);
    }
    // Raw-chain noise (fees, balances) is not part of compute history.
    expect(out.computeEvents.some((r) => r.section === "balances" || r.section === "system")).toBe(false);
    const opened = out.computeEvents.filter((r) => r.method === "ChannelOpened");
    for (const row of opened) {
      expect(row.payer).toMatch(/^5[1-9A-HJ-NP-Za-km-z]{47}$/);
      expect(row.provider).toMatch(/^5[1-9A-HJ-NP-Za-km-z]{47}$/);
      expect(planck(row.data.escrow)).toMatch(/^\d+$/);
    }
  });

  it("records transfers from balances.Transfer only", async () => {
    const out = await extract(first);
    const transfers = first.events.filter((e) => e.section === "balances" && e.method === "Transfer");
    expect(out.transfers).toHaveLength(transfers.length);
    for (const t of out.transfers) expect(t.amountPlanck).toMatch(/^\d+$/);
  });

  it("establishes a channel from ChannelOpened: parties, escrow, model, state", async () => {
    const out = await extract(first);
    const opened = first.events.filter((e) => e.section === "computeChannel" && e.method === "ChannelOpened");
    expect(opened.length).toBeGreaterThan(0);
    for (const ev of opened) {
      const d = ev.data as Record<string, unknown>;
      const c = out.channels.get(d.channelId as string)!;
      expect(c).toBeDefined();
      expect(c.payer).toBe(d.agent);
      expect(c.provider).toBe(d.miner);
      expect(c.escrowPlanck).toBe(planck(d.escrow));
      expect(c.openedHeight).toBe(first.height);
      expect(c.kind).toBe("direct");
      expect(["open", "pending_ack", "settled", "refunded"]).toContain(c.status);
      expect(c.openMethod === "offer" || c.openMethod === "force" || c.openMethod === "direct").toBe(true);
    }
    // Channels opened or closed in this block carry their state with provenance.
    for (const c of out.channels.values()) {
      if (c.openedHeight === first.height || c.closedHeight === first.height) {
        expect(c.status).not.toBeNull();
        expect(c.statusAt![0]).toBe(first.height);
      }
    }
  });

  it("takes channel facts from the nested call of a batched force-open", async () => {
    const block = blocks.find((b) => b.extrinsics.some((x) => x.nested.some((c) => c.method === "forceOpen")));
    if (!block) return;
    const out = await extract(block);
    const batch = block.extrinsics.find((x) => x.nested.some((c) => c.method === "forceOpen"))!;
    const nested = batch.nested.find((c) => c.method === "forceOpen")!;
    const ev = block.events.find((e) => e.section === "computeChannel" && e.method === "ForceOpenRequested" && e.extIndex === batch.extIndex)!;
    const c = out.channels.get((ev.data as any).channelId)!;
    expect(c.openMethod).toBe("force");
    expect(c.status).toBe("pending_ack");
    expect(c.modelHash).toBe((nested.args as any).modelHash);
    expect(c.provider).toBe((nested.args as any).miner);
    expect(c.maxTurns).toBe((nested.args as any).sla.maxTurns);
    expect(c.escrowPlanck).toBe(planck((nested.args as any).escrow));
    expect(c.ackDeadlineBlock).toBe((ev.data as any).ackDeadline);
  });

  it("treats escrow as locked value and only settlement events as value movement", async () => {
    const out = await extract(first);
    const kinds = new Set(out.settlements.map((s) => s.kind));
    // A Settled event is a payment of exactly minerPaid (plus a burn only when non-zero).
    for (const ev of first.events.filter((e) => e.section === "computeChannel" && e.method === "Settled")) {
      const d = ev.data as Record<string, unknown>;
      const rows = out.settlements.filter((s) => s.eventIndex === ev.eventIndex);
      expect(rows.find((r) => r.kind === "payment")?.amountPlanck).toBe(planck(d.minerPaid));
      expect(rows.some((r) => r.kind === "burn")).toBe(planck(d.burned) !== "0");
      expect(rows.every((r) => r.channelId === d.channelId && r.method === "Settled")).toBe(true);
    }
    for (const ev of first.events.filter((e) => e.section === "computeChannel" && e.method === "TimedOutRefunded")) {
      const d = ev.data as Record<string, unknown>;
      const row = out.settlements.find((s) => s.eventIndex === ev.eventIndex)!;
      expect(row.kind).toBe("refund");
      expect(row.amountPlanck).toBe(planck(d.refunded));
      expect(out.channels.get(d.channelId as string)!.refundReason).toBe("timeout");
    }
    // Nothing else creates a settlement row: escrow, evidence, fees accrued before payment.
    const allowed = new Set(["Settled", "TimedOutRefunded", "ForceOpenExpired", "ForwardSettled", "UnrecoverableTranscriptVoided", "DegradedRefunded", "AuditDataForfeited", "AuditFeeClaimed", "AuditFeeEarmarked", "ValidatorFeeAccrued"]);
    expect(out.settlements.every((s) => allowed.has(s.method))).toBe(true);
    expect(kinds.has("payment")).toBe(true);
    // No settlement row is ever derived from an escrow field.
    expect(out.settlements.every((s) => s.field !== "escrow" && s.field !== "total" && s.field !== "added")).toBe(true);
  });

  it("closes channels in the order the chain closed them and never reopens them", async () => {
    const out = await extract(first);
    for (const ev of first.events.filter((e) => e.section === "computeChannel" && ["Settled", "TimedOutRefunded", "ForceOpenExpired"].includes(e.method))) {
      const c = out.channels.get((ev.data as any).channelId as string)!;
      expect(c.closedHeight).toBe(first.height);
      expect(["settled", "refunded"]).toContain(c.status);
    }
    // ForceOpenExpired names the miner even though the channel never reached ChannelOpened.
    if (has(second, "computeChannel", "ForceOpenExpired")) {
      const o = await extract(second);
      const ev = second.events.find((e) => e.section === "computeChannel" && e.method === "ForceOpenExpired")!;
      const c = o.channels.get((ev.data as any).channelId as string)!;
      expect(c.status).toBe("refunded");
      expect(c.refundReason).toBe("force_open_expired");
      expect(c.provider).toBe((ev.data as any).miner);
    }
  });

  it("verifies the miner signature of every offer submitted on chain and links it to its channel", async () => {
    const out = await extract(second);
    expect(out.offers.length).toBeGreaterThan(0);
    for (const offer of out.offers) {
      expect(offer.signatureValid).toBe(true);
      expect(offer.signatureMethod).toBe("local-sr25519");
      expect(offer.source).toBe("chain");
      expect(offer.acceptanceValid).toBe(true);
      expect(offer.offerKey).toMatch(/^0x[0-9a-f]{64}$/);
      expect(["FP32", "FP16", "BF16", "INT8", "INT4", "Mixed"]).toContain(offer.precision);
    }
    const accepted = second.events.filter((e) => e.section === "computeChannel" && e.method === "OfferAccepted");
    for (const ev of accepted) {
      const d = ev.data as any;
      const use = out.offerUses.find((u) => u.channelId === d.channelId && u.outcome === "accepted")!;
      expect(use).toBeDefined();
      expect(use.error).toBeNull();
      const c = out.channels.get(d.channelId)!;
      expect(c.offerKey).toBe(use.offerKey);
      expect(c.offerNonce).toBe(planck(d.offerNonce));
      expect(c.openMethod).toBe("offer");
    }
    // A failed open is a use with the runtime's error name, never an acceptance.
    const failed = out.offerUses.filter((u) => u.outcome === "failed");
    const failedOpens = second.extrinsics.filter((x) => x.success === false && [x, ...x.nested].some((c) => String(c.method).startsWith("openChannelWith")));
    expect(failed).toHaveLength(failedOpens.length);
    for (const use of failed) {
      expect(use.error).toMatch(/^computeChannel\./);
      // A failed open is a use of a validly signed offer, never a channel.
      expect(out.channels.get(use.channelId ?? "")?.status ?? null).not.toBe("open");
    }
    // Every accepted use and failed use points at an offer row extracted in the same block.
    for (const use of out.offerUses) expect(out.offers.some((o) => o.offerKey === use.offerKey)).toBe(true);
  });

  it("records voucher issuance only for the campaign's instruments", async () => {
    const issued = first.events.filter((e) => e.section === "assets" && e.method === "Issued");
    expect(issued.length).toBeGreaterThan(0);
    const all = await extract(first, { campaignInstruments: new Set(issued.map((e) => (e.data as any).assetId as string)) });
    const none = await extract(first);
    const some = await extract(first, { campaignInstruments: new Set([issued[0]!.data.assetId as string]) });
    expect(all.vouchers).toHaveLength(issued.length);
    expect(none.vouchers).toHaveLength(0);
    expect(some.vouchers.every((v) => v.instrument === issued[0]!.data.assetId)).toBe(true);
  });

  it("maps rewards, slashing, disputes and delegated keys from synthetic events", async () => {
    const block = synthetic([
      ["blockRewards", "RewardsDistributed", { periodBlocks: 600, totalReward: "0x1bc16d674ec80000", minerShare: 2, validatorShare: 1, agentShare: 1, stakerShare: 1, minersPaid: 3 }],
      ["blockRewards", "MinerRewarded", { miner: A, amount: 10, gnContribution: 99 }],
      ["flopSubsidy", "SubsidyPaid", { blockNumber: 7, labsAmount: 5, foundationAmount: 6 }],
      ["minerSlashing", "MinerSlashed", { miner: A, reason: { ProofForgery: "Null" }, amount: 12, blacklisted: true }],
      ["validators", "ValidatorSlashed", { validator: B, reason: { Downtime: "Null" }, amount: 3, ejected: false }],
      ["flopSessionKeys", "SessionCreated", { owner: B, delegate: C, spendingCap: 1000, perTxLimit: 50, dailyCap: 200, expiresAt: 5000 }],
      ["flopSessionKeys", "SessionCallExecuted", { owner: B, delegate: C, spent: 7, epochSpent: 14 }],
      ["flopSessionKeys", "SessionCallExecuted", { owner: B, delegate: C, spent: 5, epochSpent: 19 }],
      ["flopSessionKeys", "SessionRevoked", { owner: B, delegate: C }],
      ["computeChannel", "ForwardSettled", { channelId: CH, outcome: { Delivered: "Null" }, deliveredGn: 9, minerPaid: 40, buyerRefunded: 8, buyerDamages: 2, backupBounty: 1, bondReleased: 11, bondSlashed: 3 }],
      ["computeChannel", "DisputeOpened", { challenger: B, channelId: CH, contestedTurn: 4 }],
      ["computeChannel", "BisectionOpened", { channelId: CH, challenger: B, lo: 0, hi: 8 }],
      ["computeChannel", "FraudUpheld", { channelId: CH, miner: A, slashed: 77 }],
      ["computeChannel", "AuditFeeClaimed", { channelId: CH, validator: B, amount: 9, evidence: "0x" + "ab".repeat(32) }],
      ["computeChannel", "ValidatorFeeAccrued", { channelId: CH, source: A, feeAccount: B, amount: 6 }],
    ]);
    const out = await extract(block);
    expect(out.settlements.map((s) => `${s.kind}:${s.amountPlanck}`).sort()).toEqual(
      ["audit_fee_paid:9", "bond_release:11", "bounty:1", "damages:2", "payment:40", "refund:8", "slash:3", "slash:77", "validator_fee_accrued:6"],
    );
    expect(out.rewards.map((r) => `${r.kind}:${r.amountPlanck}`).sort()).toEqual(["distribution:2000000000000000000", "miner:10", "subsidy:5", "subsidy:6"]);
    expect(out.rewards.find((r) => r.kind === "distribution")!.detail.minersPaid).toBe(3);
    expect(out.settlements.filter((s) => s.kind === "payment").map((s) => s.counterparty)).toEqual([null]);
    expect(out.settlements.find((s) => s.kind === "audit_fee_paid")!.counterparty).toBe(B);
    expect(out.disputeOpens).toHaveLength(1);
    expect(out.disputeUpdates.map((u) => `${u.status}:${u.bisection}`)).toEqual(["null:true", "fraud_upheld:false"]);
    expect(out.slashing.map((s) => s.scope).sort()).toEqual(["channel", "stake", "validator"]);
    // Delegated-key and identity counters fold over the events the indexer inserted.
    const session = [...foldAgentSessions(out.computeEvents).values()][0]!;
    expect(session.calls).toBe(2);
    expect(session.spentPlanck).toBe("12");
    expect(session.status).toBe("revoked");
    expect(out.channels.get(CH)!.status).toBe("fraud_upheld");
    expect(out.channels.get(CH)!.forward).toBeNull();
  });

  it("folds the on-chain agent identity registry from events, counting only what it was given", async () => {
    const id = "0x" + "77".repeat(32);
    const agent = (method: string, data: Record<string, unknown>, height: number): [string, string, Record<string, unknown>] => ["agentIdentity", method, { agentId: id, ...data }];
    const make = async (events: [string, string, Record<string, unknown>][]) => (await extract(synthetic(events))).computeEvents;
    const first = await make([
      agent("AgentRegistered", { owner: A, name: "0x626f74", did: "0x6469643a78", agentType: { Autonomous: "Null" } }, 10),
      agent("TaskCompleted", { success: true, flopVolume: 5 }, 11),
      agent("TaskCompleted", { success: false, flopVolume: 7 }, 12),
    ]);
    const identities = foldAgentIdentities(first);
    expect(identities.size).toBe(1);
    expect(identities.get(id)).toMatchObject({ owner: A, name: "bot", did: "did:x", agentType: "Autonomous", tasksCompleted: 1, taskFailures: 1, taskVolumePlanck: "12", registeredHeight: 1_000_000, updatedHeight: 1_000_000 });
    // Folding an empty set (a block that was already persisted) adds nothing.
    expect([...foldAgentIdentities([]).values()]).toEqual([]);
    const later = await make([agent("AgentVerified", { verifiedBy: B }, 20), agent("ReputationEvent", { eventType: { Good: "Null" }, scoreChange: 3, newScore: 9 }, 21)]);
    expect(foldAgentIdentities(later).get(id)).toMatchObject({ verifiedBy: B, verifiedHeight: 1_000_000, reputationScore: 9, tasksCompleted: 0 });
  });

  it("merges out-of-order blocks into the same channel state", async () => {
    const opening: ChannelState = { ...(await extract(second)).channels.values().next().value! };
    const closed = { ...opening, status: "settled", statusAt: [opening.openedHeight! + 9, 3] as [number, number], closedHeight: opening.openedHeight! + 9, settlementKind: "Settled" };
    const forwardOrder = mergeChannel(mergeChannel(null, opening), closed);
    const backfillOrder = mergeChannel(mergeChannel(null, { ...closed, payer: null, provider: null, openedHeight: null, openedAt: null }), opening);
    expect(backfillOrder.status).toBe("settled");
    expect(backfillOrder.closedHeight).toBe(closed.closedHeight);
    expect(backfillOrder.payer).toBe(opening.payer);
    expect(backfillOrder.provider).toBe(opening.provider);
    expect(mergeChannel(null, opening)).toEqual(opening);
    expect(forwardOrder.status).toBe("settled");
  });

  it("has a documented meaning for every settlement kind", () => {
    for (const [kind, def] of Object.entries(SETTLEMENT_KINDS)) {
      expect(def.label.length).toBeGreaterThan(3);
      expect(def.note).toMatch(/\./);
      expect(typeof def.revenue).toBe("boolean");
    }
    expect(Object.values(SETTLEMENT_KINDS).filter((d) => d.revenue).map((d) => d.label)).toEqual(["Payment to miner"]);
  });

  it("parses every integer spelling exactly", () => {
    expect(planck(0)).toBe("0");
    expect(planck(1_000_000)).toBe("1000000");
    expect(planck("4390000000000000000")).toBe("4390000000000000000");
    expect(planck("0x3cec69bda3f70000")).toBe("4390000000000000000");
    expect(planck("0x46a64f373b84e91e")).toBe("5090843527429286174");
    expect(planck(1.5)).toBeNull();
    expect(planck("-1")).toBeNull();
    expect(planck(undefined)).toBeNull();
    expect(variant({ BF16: "Null" })).toBe("BF16");
    expect(variant("Standard")).toBe("Standard");
    expect(variant({ a: 1, b: 2 })).toBeNull();
  });
});

const A = "5CahamFLKXZYh6FWz5Pf6H1voZsbAyPNVULMKbFqkGjEq4ms";
const B = "5DPqkut6NK4TPNj1Q5vZVuew6ZXCYCpHTtcHtS2ZBpWRvXwY";
const C = "5EYCAe5givRj4J2LCBnVZ53aisbMcqiXBWiWV2kCMrLbGkVw";
const CH = "0x" + "11".repeat(32);

/** A minimal block holding just the given events (no extrinsics). */
function synthetic(events: [section: string, method: string, data: Record<string, unknown>][]): ParsedBlock {
  return {
    height: 1_000_000, hash: "0x" + "22".repeat(32), parentHash: "0x" + "33".repeat(32), stateRoot: "0x" + "44".repeat(32),
    extrinsicsRoot: "0x" + "55".repeat(32), specVersion: 1, timestampMs: 1_700_000_000_000, time: new Date(1_700_000_000_000),
    extrinsics: [],
    events: events.map(([section, method, data], i): ParsedEvent => ({ eventIndex: i, section, method, phase: "initialization", extIndex: null, data })),
  };
}
