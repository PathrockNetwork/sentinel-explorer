import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  normalizeOffer,
  offerAcceptanceMessage,
  offerKey,
  offerKind,
  offerLiveness,
  sessionOfferMessage,
  verifyAcceptanceSignature,
  verifyOfferSignature,
  type Acceptance,
} from "../src/offers";

/** Public signed data from FLOP Testnet (see the fixture's `_source`). */
const fixture = JSON.parse(readFileSync(new URL("./fixtures/signed-offers.json", import.meta.url), "utf8"));
const GENESIS: string = fixture.genesis;

describe("signed standing offers", () => {
  it("verifies the miner signature of a mailbox offer and pins its key", async () => {
    for (const row of fixture.mailbox) {
      const offer = normalizeOffer(row.offer);
      expect(await verifyOfferSignature(GENESIS, offer, row.minerSignature)).toBe(true);
      expect(offerKey(offer)).toMatch(/^0x[0-9a-f]{64}$/);
      expect(offerKind(offer)).toBe("profiled");
    }
  });

  it("rejects a tampered term, another chain, a bad signature and a different miner", async () => {
    const row = fixture.mailbox[0];
    const offer = normalizeOffer(row.offer);
    const otherChain = "0x" + "11".repeat(32);
    const { minerSignature } = row;
    expect(await verifyOfferSignature(otherChain, offer, minerSignature)).toBe(false);
    expect(await verifyOfferSignature(GENESIS, { ...offer, minEscrow: offer.minEscrow + 1n }, minerSignature)).toBe(false);
    expect(await verifyOfferSignature(GENESIS, { ...offer, expiry: offer.expiry + 1n }, minerSignature)).toBe(false);
    expect(await verifyOfferSignature(GENESIS, { ...offer, nonce: offer.nonce + 1n }, minerSignature)).toBe(false);
    expect(await verifyOfferSignature(GENESIS, { ...offer, feeProfile: 2 }, minerSignature)).toBe(false);
    expect(await verifyOfferSignature(GENESIS, offer, "0x" + "00".repeat(64))).toBe(false);
    expect(await verifyOfferSignature(GENESIS, offer, "0x1234")).toBe(false);
  });

  it("verifies both signatures of an accepted on-chain open", async () => {
    const { args, signer } = fixture.onchain;
    const offer = normalizeOffer(args.offer, args.feeProfile);
    expect(await verifyOfferSignature(GENESIS, offer, args.minerSignature)).toBe(true);

    const acceptance: Acceptance = {
      agent: signer,
      measuredRoot: args.measuredRoot,
      decodePolicyHash: args.decodePolicyHash,
      agentKey: args.agentKey,
      escrow: BigInt(args.escrow),
      settlementClass: args.settlementClass,
    };
    expect(await verifyAcceptanceSignature(GENESIS, offer, acceptance, args.agentSignature)).toBe(true);
    // The acceptance binds the escrow and the paying account, not just the offer.
    expect(
      await verifyAcceptanceSignature(GENESIS, offer, { ...acceptance, escrow: acceptance.escrow + 1n }, args.agentSignature),
    ).toBe(false);
    expect(await verifyAcceptanceSignature(GENESIS, { ...offer, maxTurns: 1 }, acceptance, args.agentSignature)).toBe(false);
  });

  it("accepts the decoded extrinsic shape and the mailbox shape of the same terms", () => {
    const flat = {
      miner: "5CahamFLKXZYh6FWz5Pf6H1voZsbAyPNVULMKbFqkGjEq4ms",
      modelHash: "0x4f8fcb1427199f8eaeaab751b6df123366a5792d021a695223c2c78e9e2634ce",
      precision: 2,
      enclaveKey: "0x7c85f911d0b9da6bbf46486c4a425396aff37903bf40691c45d80908db706138",
      minEscrow: "4390000000000000000",
      maxTurns: 1024,
      maxDuration: "1200",
      reattestEvery: 1,
      capacityHint: 1,
      expiry: "1133367",
      nonce: "5090843527429286174",
      feeProfile: 1,
    };
    const nested = {
      miner: flat.miner,
      modelHash: flat.modelHash,
      precision: "BF16",
      enclaveKey: flat.enclaveKey,
      minEscrow: "0x3cec69bda3f70000", // canonical hex of 4,390,000,000,000,000,000
      sla: { maxTurns: 1024, maxDuration: 1200, reattestEvery: 1 },
      capacityHint: 1,
      expiry: 1133367,
      nonce: "0x46a64f373b84e91e", // canonical hex of 5090843527429286174
      forward: null,
    };
    const a = normalizeOffer(flat);
    const b = normalizeOffer(nested, 1);
    expect(offerKey(a)).toBe(offerKey(b));
    expect(sessionOfferMessage(GENESIS, a)).toEqual(sessionOfferMessage(GENESIS, b));
  });

  it("refuses terms it cannot represent exactly", () => {
    const base = fixture.mailbox[0].offer;
    expect(() => normalizeOffer({ ...base, minEscrow: 1.5 })).toThrow();
    expect(() => normalizeOffer({ ...base, minEscrow: "-5" })).toThrow();
    expect(() => normalizeOffer({ ...base, precision: 9 })).toThrow();
    expect(() => normalizeOffer({ ...base, modelHash: "0x1234" })).toThrow();
    expect(() => normalizeOffer({ ...base, feeProfile: 1, forward: { startBlock: 1 } })).toThrow();
    expect(() => normalizeOffer(null as never)).toThrow();
  });

  it("encodes forward terms after the spot body", () => {
    const spot = normalizeOffer(fixture.mailbox[0].offer);
    const forward = normalizeOffer(
      { ...fixture.mailbox[0].offer, feeProfile: undefined, forward: { startBlock: 10, endBlock: 20, durationSeconds: 10, quotaTotal: 5, pricePerGn: 7, bond: 11, backup: null } },
      undefined,
    );
    const spotBytes = sessionOfferMessage(GENESIS, spot).subarray("flop-session-offer-v4".length + 32 + 1);
    const forwardBytes = sessionOfferMessage(GENESIS, forward).subarray("flop-session-offer-v3".length + 32);
    expect(forwardBytes.subarray(0, spotBytes.length)).toEqual(spotBytes);
    expect(forwardBytes[spotBytes.length]).toBe(1);
    expect(offerKind(forward)).toBe("forward");
    expect(offerAcceptanceMessage(GENESIS, forward, { agent: forward.miner, measuredRoot: "0x" + "00".repeat(32), decodePolicyHash: "0x" + "00".repeat(32), agentKey: "0x" + "00".repeat(32), escrow: 0n, settlementClass: "CertificatePremium" }).at(-1)).toBe(1);
  });

  it("keeps liveness a chain fact: consumed beats expiry, unknown use is not proof", () => {
    const o = normalizeOffer(fixture.mailbox[0].offer);
    const expiry = Number(o.expiry);
    expect(offerLiveness(o, expiry - 1, null)).toBe("live");
    expect(offerLiveness(o, expiry, null)).toBe("expired");
    expect(offerLiveness(o, expiry - 1, expiry - 5)).toBe("consumed");
  });
});
