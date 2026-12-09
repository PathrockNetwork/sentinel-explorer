/**
 * FLOP standing offers — the signed compute offer — and independent
 * signature verification.
 *
 * A standing offer is what a miner signs to advertise terms: model hash,
 * precision, enclave key, minimum escrow, SLA (max turns / duration /
 * reattest), capacity hint, expiry block, nonce and fee profile. This module
 * reproduces the pallet's signature preimages byte for byte (as published by
 * @flop-labs/sdk `compute-channel/offers`), so every offer — whether read
 * from the mailbox listing or from an on-chain `open_channel_with_offer`
 * extrinsic — can be verified locally instead of trusted.
 *
 * What verification proves: the miner account named in the offer signed
 * exactly these terms for this chain. It does not prove the hardware exists,
 * that the model is served now, or that a request will succeed. `expiry` is an
 * absolute block height and the nonce is single-use, so liveness is a
 * separate, on-chain question (see `nonceState`).
 */
import { blake2AsU8a, cryptoWaitReady, decodeAddress, sr25519Verify } from "@polkadot/util-crypto";
import { u8aToHex } from "@polkadot/util";

/** Registry precision discriminants, in runtime order. */
export const PRECISIONS = ["FP32", "FP16", "BF16", "INT8", "INT4", "Mixed"] as const;
export type Precision = (typeof PRECISIONS)[number];
export const precisionName = (index: number): Precision | null => PRECISIONS[index] ?? null;
export const precisionIndex = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value < PRECISIONS.length) return value;
  if (typeof value === "string") {
    const i = PRECISIONS.indexOf(value as Precision);
    if (i >= 0) return i;
    if (/^\d$/.test(value)) return Number(value) < PRECISIONS.length ? Number(value) : null;
  }
  return null;
};

export type ForwardTerms = {
  startBlock: bigint;
  endBlock: bigint;
  durationSeconds: bigint;
  quotaTotal: bigint;
  pricePerGn: bigint;
  bond: bigint;
  backup: string | null;
};

export type StandingOffer = {
  /** Miner account (SS58). */
  miner: string;
  /** `0x` + 64 hex. */
  modelHash: string;
  /** Registry discriminant 0..5. */
  precision: number;
  /** TEE/enclave signing key, `0x` + 64 hex. */
  enclaveKey: string;
  /** Minimum escrow in planck — a floor, not a price. */
  minEscrow: bigint;
  maxTurns: number;
  /** Maximum session duration in blocks. */
  maxDuration: bigint;
  reattestEvery: number;
  capacityHint: number;
  /** Absolute block height at which the offer stops being usable. */
  expiry: bigint;
  /** Single-use per miner. */
  nonce: bigint;
  /** Present only for profiled offers (the current fee profile). */
  feeProfile?: number;
  forward?: ForwardTerms | null;
};

/** `profiled` (fee profile, spot), `forward` (dated capacity), or plain `spot`. */
export type OfferKind = "profiled" | "forward" | "spot";
export const offerKind = (o: StandingOffer): OfferKind =>
  o.feeProfile !== undefined ? "profiled" : o.forward ? "forward" : "spot";

const TAGS: Record<OfferKind, string> = {
  profiled: "flop-session-offer-v4",
  forward: "flop-session-offer-v3",
  spot: "flop-session-offer-v1",
};
const ACCEPT_TAGS: Record<OfferKind, string> = {
  profiled: "flop-session-offer-accept-v4",
  forward: "flop-session-offer-accept-v3",
  spot: "flop-session-offer-accept-v1",
};

// ─── encoding helpers ───────────────────────────────────────────────────────

const encoder = new TextEncoder();
const le = (value: bigint, bytes: number): Uint8Array => {
  if (value < 0n || value >= 1n << BigInt(bytes * 8)) throw new RangeError(`value ${value} does not fit u${bytes * 8}`);
  const out = new Uint8Array(bytes);
  let v = value;
  for (let i = 0; i < bytes; i++) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
};
const concat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
const hex32 = (value: string, label: string): Uint8Array => {
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(value)) throw new TypeError(`${label} must be 0x + 64 hex`);
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = Number.parseInt(value.slice(2 + i * 2, 4 + i * 2), 16);
  return out;
};
const account = (ss58: string): Uint8Array => decodeAddress(ss58) as Uint8Array;

/** Exact unsigned integer from a JSON value: safe number, decimal string, or canonical hex string. */
export const uint = (value: unknown, label = "quantity"): bigint => {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return BigInt(value);
  if (typeof value === "bigint" && value >= 0n) return value;
  if (typeof value === "string") {
    if (/^\d{1,39}$/.test(value)) return BigInt(value);
    if (/^0x[0-9a-fA-F]{1,32}$/i.test(value)) return BigInt(value);
  }
  throw new TypeError(`${label} must be an exact unsigned integer, got ${String(value)}`);
};

const u32 = (value: unknown, label: string): number => {
  const n = uint(value, label);
  if (n > 0xffff_ffffn) throw new RangeError(`${label} does not fit u32`);
  return Number(n);
};

function encodeForward(t: ForwardTerms): Uint8Array {
  return concat(
    le(t.startBlock, 4),
    le(t.endBlock, 4),
    le(t.durationSeconds, 8),
    le(t.quotaTotal, 16),
    le(t.pricePerGn, 16),
    le(t.bond, 16),
    t.backup ? concat(Uint8Array.of(1), account(t.backup)) : Uint8Array.of(0),
  );
}

/** The pallet `StandingOffer` body, field order exactly as encoded on chain. */
export function encodeOffer(o: StandingOffer): Uint8Array {
  const spot = concat(
    account(o.miner),
    hex32(o.modelHash, "modelHash"),
    Uint8Array.of(o.precision),
    hex32(o.enclaveKey, "enclaveKey"),
    le(o.minEscrow, 16),
    le(BigInt(o.maxTurns), 4),
    le(o.maxDuration, 4),
    le(BigInt(o.reattestEvery), 4),
    le(BigInt(o.capacityHint), 4),
    le(o.expiry, 4),
    le(o.nonce, 8),
  );
  if (!o.forward) return spot;
  return concat(spot, Uint8Array.of(1), encodeForward(o.forward));
}

/** Bytes the miner signs: domain tag ‖ genesis hash ‖ [fee profile] ‖ offer. */
export function sessionOfferMessage(genesisHash: string, o: StandingOffer): Uint8Array {
  return concat(
    encoder.encode(TAGS[offerKind(o)]),
    hex32(genesisHash, "genesisHash"),
    ...(o.feeProfile !== undefined ? [Uint8Array.of(o.feeProfile)] : []),
    encodeOffer(o),
  );
}

/** What the accepting side signs: the offer plus exactly what is being opened. */
export type Acceptance = {
  /** Paying account that signs the acceptance (SS58). */
  agent: string;
  measuredRoot: string;
  decodePolicyHash: string;
  agentKey: string;
  escrow: bigint;
  settlementClass: string;
};

export function offerAcceptanceMessage(genesisHash: string, o: StandingOffer, a: Acceptance): Uint8Array {
  return concat(
    encoder.encode(ACCEPT_TAGS[offerKind(o)]),
    hex32(genesisHash, "genesisHash"),
    account(a.agent),
    ...(o.feeProfile !== undefined ? [Uint8Array.of(o.feeProfile)] : []),
    encodeOffer(o),
    hex32(a.measuredRoot, "measuredRoot"),
    hex32(a.decodePolicyHash, "decodePolicyHash"),
    hex32(a.agentKey, "agentKey"),
    le(a.escrow, 16),
    Uint8Array.of(a.settlementClass === "CertificatePremium" ? 1 : 0),
  );
}

/**
 * Content key: blake2b-256 of the signed offer body (with the fee-profile
 * byte when present). The same offer seen in the mailbox and on chain yields
 * the same key, so sources dedupe without trusting either.
 */
export function offerKey(o: StandingOffer): string {
  const body = o.feeProfile !== undefined ? concat(encodeOffer(o), Uint8Array.of(o.feeProfile)) : encodeOffer(o);
  return u8aToHex(blake2AsU8a(body, 256));
}

// ─── normalization ──────────────────────────────────────────────────────────

/**
 * Build a `StandingOffer` from either source shape:
 *  - a mailbox row (`offer` with decimal strings, `maxTurns`/`maxDuration` flat);
 *  - a decoded extrinsic argument (`precision: "BF16"`, nested `sla`, hex integers).
 * Unknown or out-of-range values throw rather than being guessed.
 */
export function normalizeOffer(raw: Record<string, any>, feeProfile?: unknown): StandingOffer {
  if (!raw || typeof raw !== "object") throw new TypeError("offer must be an object");
  const precision = precisionIndex(raw.precision);
  if (precision === null) throw new TypeError("offer precision must be a registry discriminant (0..5)");
  const sla = raw.sla ?? raw;
  const modelHash = typeof raw.modelHash === "string" ? raw.modelHash.toLowerCase() : "";
  const enclaveKey = typeof raw.enclaveKey === "string" ? raw.enclaveKey.toLowerCase() : "";
  if (!/^0x[0-9a-f]{64}$/.test(modelHash) || !/^0x[0-9a-f]{64}$/.test(enclaveKey)) {
    throw new TypeError("offer modelHash and enclaveKey must be 0x + 64 hex");
  }
  let forward: ForwardTerms | null = null;
  if (raw.forward && typeof raw.forward === "object") {
    const f = raw.forward;
    forward = {
      startBlock: uint(f.startBlock, "forward.startBlock"),
      endBlock: uint(f.endBlock, "forward.endBlock"),
      durationSeconds: uint(f.durationSeconds, "forward.durationSeconds"),
      quotaTotal: uint(f.quotaTotal, "forward.quotaTotal"),
      pricePerGn: uint(f.pricePerGn, "forward.pricePerGn"),
      bond: uint(f.bond, "forward.bond"),
      backup: f.backup ? String(f.backup) : null,
    };
  }
  const offer: StandingOffer = {
    miner: String(raw.miner),
    modelHash,
    precision,
    enclaveKey,
    minEscrow: uint(raw.minEscrow, "minEscrow"),
    maxTurns: u32(sla.maxTurns, "maxTurns"),
    maxDuration: uint(sla.maxDuration, "maxDuration"),
    reattestEvery: u32(sla.reattestEvery, "reattestEvery"),
    capacityHint: u32(raw.capacityHint, "capacityHint"),
    expiry: uint(raw.expiry, "expiry"),
    nonce: uint(raw.nonce, "nonce"),
    forward,
  };
  const profile = feeProfile ?? raw.feeProfile;
  if (profile !== undefined && profile !== null) {
    // Profiled offers are spot-only; the runtime rejects any other combination.
    if (forward) throw new TypeError("profiled offers cannot carry forward terms");
    if (!/^\d{1,3}$/.test(String(profile)) || Number(profile) > 255) throw new TypeError("feeProfile must be a u8");
    offer.feeProfile = Number(profile);
  }
  return offer;
}

// ─── verification ───────────────────────────────────────────────────────────

let ready: Promise<void> | null = null;
/** Load the sr25519 WASM once per process. */
export const cryptoReady = (): Promise<void> => (ready ??= cryptoWaitReady().then(() => undefined));

/**
 * Verify the miner's sr25519 signature over the offer preimage.
 * Malformed input yields `false`; a broken WASM runtime rejects.
 */
export async function verifyOfferSignature(
  genesisHash: string,
  o: StandingOffer,
  signatureHex: unknown,
): Promise<boolean> {
  if (typeof signatureHex !== "string" || !/^0x[0-9a-fA-F]{128}$/.test(signatureHex)) return false;
  await cryptoReady();
  try {
    return sr25519Verify(sessionOfferMessage(genesisHash, o), signatureHex as `0x${string}`, account(o.miner));
  } catch {
    return false;
  }
}

/** Verify the paying side's acceptance signature against `agentKey`. */
export async function verifyAcceptanceSignature(
  genesisHash: string,
  o: StandingOffer,
  a: Acceptance,
  signatureHex: unknown,
): Promise<boolean> {
  if (typeof signatureHex !== "string" || !/^0x[0-9a-fA-F]{128}$/.test(signatureHex)) return false;
  await cryptoReady();
  try {
    return sr25519Verify(offerAcceptanceMessage(genesisHash, o, a), signatureHex as `0x${string}`, hex32(a.agentKey, "agentKey"));
  } catch {
    return false;
  }
}

/**
 * Liveness is a chain fact, not a listing fact: an offer is usable only while
 * `expiry` is above the finalized head and its single-use nonce is unspent.
 * `usedAtHeight` is what this explorer indexed (`OfferAccepted`), so `null`
 * there means "no use observed in the indexed range" — never proof of absence.
 */
export function offerLiveness(
  o: StandingOffer,
  finalizedHeight: number,
  usedAtHeight: number | null,
): "live" | "expired" | "consumed" {
  if (usedAtHeight !== null) return "consumed";
  return o.expiry > BigInt(finalizedHeight) ? "live" : "expired";
}
