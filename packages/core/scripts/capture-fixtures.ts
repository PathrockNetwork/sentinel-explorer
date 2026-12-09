/**
 * Capture decoded finalized blocks as test fixtures for the extraction tests.
 *
 * Read-only against the chain. Picks recent blocks that together cover each
 * lifecycle path (accepted open, settlement, refund, force-open, batched
 * calls, failed open, delegated keys, reward and voucher events) and stores
 * only the compute-relevant extrinsics and events, with indices intact, so the
 * fixtures stay small while remaining real chain data.
 *
 * Usage (from repo root): pnpm --filter @sentinel-explorer/core fixtures
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { JsonRpc } from "../src/rpc";
import { COMPUTE_EVENT_SECTIONS } from "../src/compute";
import { SubstrateChain, makeRuntime, type ParsedBlock } from "../src/substrate";
import { StorageReader } from "../src/storage";

const SCAN = Number(process.env.FIXTURE_SCAN ?? 240);
const OUT = path.resolve(process.env.FIXTURE_OUT ?? path.join(process.cwd(), "test", "fixtures", "blocks.json"));

/** Features a block can exhibit, and how to recognise them. */
const FEATURES = {
  acceptedOpen: (b: ParsedBlock) => b.events.some((e) => e.section === "computeChannel" && e.method === "OfferAccepted"),
  settled: (b: ParsedBlock) => b.events.some((e) => e.section === "computeChannel" && e.method === "Settled" && String(e.data.burned) !== "0x00"),
  timeoutRefund: (b: ParsedBlock) => b.events.some((e) => e.section === "computeChannel" && e.method === "TimedOutRefunded"),
  forceOpen: (b: ParsedBlock) => b.events.some((e) => e.section === "computeChannel" && e.method === "ForceOpenRequested"),
  forceExpired: (b: ParsedBlock) => b.events.some((e) => e.section === "computeChannel" && e.method === "ForceOpenExpired"),
  batchedCalls: (b: ParsedBlock) => b.extrinsics.some((x) => x.nested.some((c) => c.section === "computeChannel")),
  failedOpen: (b: ParsedBlock) => b.extrinsics.some((x) => x.success === false && [x, ...x.nested].some((c) => c.section === "computeChannel" && String(c.method).startsWith("openChannel"))),
  offerOpenFailed: (b: ParsedBlock) => b.events.some((e) => e.section === "computeChannel" && e.method === "OfferOpenFailed"),
  delegatedKey: (b: ParsedBlock) => b.events.some((e) => e.section === "flopSessionKeys"),
  vouchers: (b: ParsedBlock) => b.events.some((e) => e.section === "assets" && e.method === "Issued"),
  rewards: (b: ParsedBlock) => b.events.some((e) => e.section === "blockRewards" && e.method !== "MinerRewarded"),
  dispute: (b: ParsedBlock) => b.events.some((e) => e.section === "computeChannel" && /Dispute|Fraud|Bisection/.test(e.method)),
  topUp: (b: ParsedBlock) => b.events.some((e) => e.section === "computeChannel" && e.method === "EscrowToppedUp"),
  evidence: (b: ParsedBlock) => b.events.some((e) => e.section === "computeChannel" && e.method === "SessionEvidenceRegistered"),
} as const;
type Feature = keyof typeof FEATURES;

/** Keep only what extraction reads; indices stay those of the real block. */
function trim(b: ParsedBlock, keepExt: Set<number>): unknown {
  const keepEvent = (e: ParsedBlock["events"][number]) =>
    COMPUTE_EVENT_SECTIONS.has(e.section) ||
    (e.section === "balances" && e.method === "Transfer") ||
    (e.section === "assets" && e.method === "Issued") ||
    (e.section === "system" && e.method === "ExtrinsicFailed");
  return {
    height: b.height, hash: b.hash, parentHash: b.parentHash, stateRoot: b.stateRoot, extrinsicsRoot: b.extrinsicsRoot,
    specVersion: b.specVersion, timestampMs: b.timestampMs,
    extrinsics: b.extrinsics.filter((x) => keepExt.has(x.extIndex)).map((x) => ({ ...x, args: x.args })),
    events: b.events.filter(keepEvent),
  };
}

async function main(): Promise<void> {
  const rpc = new JsonRpc([process.env.FLOP_RPC ?? "https://testnet.flop.network"], 6);
  const chain = new SubstrateChain(rpc);
  const head = await chain.finalizedHeight();
  const identity = await chain.identity();
  const blocks: ParsedBlock[] = [];
  for (let h = head - SCAN; h < head; h++) blocks.push(await chain.fetchBlock(h));

  // Greedy set cover: repeatedly take the block covering the most uncovered features.
  const uncovered = new Set(Object.keys(FEATURES) as Feature[]);
  const chosen: ParsedBlock[] = [];
  while (uncovered.size && chosen.length < 10) {
    let best: { block: ParsedBlock; hits: Feature[] } | null = null;
    for (const block of blocks) {
      const hits = [...uncovered].filter((f) => FEATURES[f](block));
      if (hits.length && (!best || hits.length > best.hits.length)) best = { block, hits };
    }
    if (!best) break;
    chosen.push(best.block);
    for (const f of best.hits) uncovered.delete(f);
  }
  if (!chosen.length) throw new Error("no blocks captured");

  // Extrinsics referenced by kept events or carrying compute calls.
  const serialized = chosen.map((b) => {
    const keepExt = new Set<number>();
    for (const e of b.events) {
      const relevant =
        COMPUTE_EVENT_SECTIONS.has(e.section) ||
        ((e.section === "assets" && e.method === "Issued") || (e.section === "balances" && e.method === "Transfer") || (e.section === "system" && e.method === "ExtrinsicFailed"));
      if (relevant && e.extIndex !== null) keepExt.add(e.extIndex);
    }
    for (const x of b.extrinsics) {
      if ([x, ...x.nested].some((c) => c.section === "computeChannel" || c.section === "modelRegistry")) keepExt.add(x.extIndex);
    }
    return trim(b, keepExt);
  });
  const out = {
    _source: `Public FLOP Testnet data captured ${new Date().toISOString()} by scripts/capture-fixtures.ts. Compute-relevant extrinsics and events only; indices are those of the real blocks.`,
    genesis: identity.genesisHash,
    features: Object.fromEntries(chosen.map((b, i) => [serialized[i]!.height, (Object.keys(FEATURES) as Feature[]).filter((f) => FEATURES[f](b))])),
    blocks: serialized,
  };
  writeFileSync(OUT, JSON.stringify(out) + "\n");

  // Storage key vectors: real keys with their decoded parts and raw values,
  // so key derivation and value decoding are tested against chain output.
  const headHash = await rpc.call<string>("chain_getBlockHash", [head]);
  const runtimeVersion = await rpc.call<any>("state_getRuntimeVersion", [headHash]);
  const runtime = await chain.runtimeBundle({
    specVersion: Number.parseInt(runtimeVersion.specVersion, 16), transactionVersion: 0, blockHash: headHash,
  });
  const reader = new StorageReader(runtime, rpc);
  const vectors: Record<string, unknown>[] = [];
  for (const [pallet, item] of [
    ["minerStaking", "miners"], ["validators", "validators"], ["modelRegistry", "models"], ["hwCalibration", "benchmarkBurstCaps"],
    ["agentIdentity", "agents"], ["modelRegistry", "modelsByTaskType"], ["modelRegistry", "measuredRoots"],
    ["minerStaking", "delegatorStakeMap"], ["computeChannel", "usedOfferNonces"],
  ] as const) {
    const rows = await reader.list(pallet, item, { at: headHash, pageSize: 1, max: 1 });
    if (!rows.length) continue;
    vectors.push({ pallet, item, key: rows[0]!.key, parts: reader.decodeKey(pallet, item, rows[0]!.key), value: rows[0]!.value });
  }
  for (const [pallet, item] of [
    ["minerStaking", "totalMiners"], ["modelRegistry", "modelCount"], ["computeChannel", "totalMinerPaid"], ["validators", "currentEpoch"],
  ] as const) {
    const hex = await rpc.call<string | null>("state_getStorageAt", [reader.key(pallet, item, [], true), headHash]);
    if (hex !== null) vectors.push({ pallet, item, raw: hex, value: reader.decode(pallet, item, hex).toJSON() });
  }
  const storageOut = path.join(path.dirname(OUT), "storage-keys.json");
  writeFileSync(
    storageOut,
    JSON.stringify({ _source: `Public FLOP Testnet storage keys and values captured ${new Date().toISOString()} (spec ${runtime.specVersion}).`, specVersion: runtime.specVersion, vectors }, null, 1) + "\n",
  );
  console.log(`captured ${vectors.length} storage vectors → ${path.relative(process.cwd(), storageOut)}`);
  console.log(`captured ${chosen.length} blocks → ${path.relative(process.cwd(), OUT)}`);
  for (const [height, features] of Object.entries(out.features)) console.log(`  ${height}: ${features.join(", ")}`);
  if (uncovered.size) console.log(`  not found in the last ${SCAN} blocks: ${[...uncovered].join(", ")}`);
}

main().catch((err) => {
  console.error("capture failed:", err);
  process.exit(1);
});
