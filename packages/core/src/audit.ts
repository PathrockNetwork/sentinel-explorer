/**
 * Live FLOP runtime + API discovery audit — the Phase 0 deliverable.
 *
 * Probes the configured Substrate RPC, snapshots the runtime metadata, and
 * decodes finalized blocks end-to-end. Everything it learns is written to
 * docs/discovery so the schema and indexer are grounded in observed reality,
 * never guesses. Read-only against the chain: system_*, chain_*, state_get*
 * queries only, at a conservative request rate.
 *
 * Usage (from repo root):
 *   pnpm audit
 * Flags: FLOP_RPC=<url> (default: public FLOP testnet) · AUDIT_OUT=<dir>
 *
 * Metadata V14+ stores a pallet's events and calls as type ids, not item
 * lists: both are resolved through the portable registry here. An earlier
 * version read `events.items` and silently produced an empty inventory.
 */
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { u8aToHex } from "@polkadot/util";
import type { TypeRegistry } from "@polkadot/types";
import { Metadata } from "@polkadot/types/metadata";
import { JsonRpc } from "./rpc";
import { SubstrateChain, makeRuntime, type ParsedBlock } from "./substrate";
import { COMPUTE_EVENT_SECTIONS } from "./compute";

const URL = process.env.FLOP_RPC ?? "https://testnet.flop.network";
const OUT = path.resolve(process.env.AUDIT_OUT ?? path.join(process.cwd(), "..", "..", "docs", "discovery"));
const SAMPLE_BLOCKS = Number(process.env.AUDIT_SAMPLE_BLOCKS ?? 60);
/** Pallets documented field-by-field in compute-surface.md. */
export const COMPUTE_PALLETS = [
  "ComputeChannel", "MinerStaking", "MinerSlashing", "HwCalibration", "ModelRegistry", "ModelRegistrars",
  "CalibrationOracles", "BlockRewards", "FlopSessionKeys", "AgentWallet", "AgentIdentity", "Validators",
  "Session", "SyntheticTasks", "DaRegistry", "MeteringVerifier", "WorkVesting", "AirdropVesting",
  "Campaign", "FlopSubsidy", "HasStation", "Attest",
];

const hexNum = (h: string | undefined | null): number => (h == null ? 0 : Number.parseInt(h, 16));
const write = async (name: string, data: unknown) =>
  writeFile(path.join(OUT, name), typeof data === "string" ? data : JSON.stringify(data, null, 2) + "\n");

type Field = { name: string; typeName: string | null; type: string };
type Variant = { name: string; docs: string; fields: Field[] };

/** Field-level rendering of a pallet's call / event / error variant type. */
function variants(registry: TypeRegistry, typeId: number): Variant[] {
  const def = registry.lookup.getTypeDef(typeId);
  return ((def.sub ?? []) as any[]).map((v) => ({
    name: String(v.name),
    docs: (v.docs ?? []).join(" ").replace(/\s+/g, " ").trim(),
    fields: ((v.sub ?? []) as any[]).map((f) => ({
      name: String(f.name ?? ""),
      typeName: f.typeName ? String(f.typeName) : null,
      type: String(f.type),
    })),
  }));
}

function typeIdOf(option: any): number | null {
  try {
    if (!option) return null;
    if (option.isSome) return Number(String(option.unwrap().type));
    const j = option.toJSON?.();
    return j && j.type !== undefined ? Number(j.type) : null;
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  await mkdir(OUT, { recursive: true });
  const rpc = new JsonRpc([URL], 3);
  const chain = new SubstrateChain(rpc);
  const started = Date.now();
  console.log(`auditing ${URL} → ${OUT}\n`);

  // 1. Chain identity — refuse to guess when it doesn't match the docs.
  const identity = await chain.identity();
  const [chainType, nodeName, nodeVersion, health, rpcMethods] = await Promise.all([
    rpc.call<string>("system_chainType", []),
    rpc.call<string>("system_name", []),
    rpc.call<string>("system_version", []),
    rpc.call<any>("system_health", []),
    rpc.call<{ methods: string[] }>("rpc_methods", []),
  ]);

  // 2. Finality + retention: how far back can this RPC actually read?
  const finalizedHash = await rpc.call<string>("chain_getFinalizedHead", []);
  const finalizedHeader = await rpc.call<any>("chain_getHeader", [finalizedHash]);
  const finalizedHeight = hexNum(finalizedHeader.number);
  const retention = await Promise.all(
    [0, 1, 1_000, 100_000, 448_897, 1_000_000, finalizedHeight - 10].map(async (h) => {
      try {
        const hash = await rpc.call<string | null>("chain_getBlockHash", [h]);
        return { height: h, available: !!hash && !/^0x0+$/.test(hash) };
      } catch (e) {
        return { height: h, available: false, error: (e as Error).message.slice(0, 120) };
      }
    }),
  );

  // 3. Runtime + metadata snapshot.
  const runtime = await rpc.call<any>("state_getRuntimeVersion", [finalizedHash]);
  const specVersion = hexNum(runtime.specVersion);
  const metadataHex = await rpc.call<string>("state_getMetadata", [finalizedHash]);
  const bundle = makeRuntime(metadataHex, specVersion, hexNum(runtime.transactionVersion));
  const metadata = new Metadata(bundle.registry, metadataHex as `0x${string}`);
  const metaVersion = Number.parseInt(String(metadata.version), 10);
  const registry: any = bundle.registry;
  /** Readable type string for a portable-registry id. */
  const typeOf = (id: unknown): string => String(registry.lookup.getTypeDef(Number(id)).type);

  // 4. Pallet inventory with resolved calls / events / errors / storage types.
  const pallets = ((metadata.asLatest ?? metadata.asV14).pallets as unknown as any[]).map((p: any) => {
    const storage = p.storage?.isSome ? p.storage.unwrap() : null;
    const items = ((storage?.items ?? []) as any[]).map((item: any) => {
      // Type ids are read from the JSON form: for a Plain entry the variant
      // value *is* the id in v17 (`.type` there is undefined for half the runtime).
      const t = item.type.toJSON() as any;
      const kind = t.plain !== undefined ? "Plain" : t.map ? "Map" : t.nMap ? "NMap" : "Unknown";
      return {
        name: String(item.name),
        modifier: String(item.modifier),
        kind,
        type:
          kind === "Plain"
            ? typeOf(t.plain)
            : kind === "Map"
              ? `map ${typeOf(t.map.key)} → ${typeOf(t.map.value)}`
              : `nMap [${(t.nMap?.key_vec ?? []).map(typeOf).join(", ")}] → ${typeOf(t.nMap?.value)}`,
        hashers: [...(t.map?.hashers ?? t.nMap?.hashers ?? [])].map(String),
        docs: [...(item.docs ?? [])].join(" ").replace(/\s+/g, " ").trim().slice(0, 400),
      };
    });
    const evId = typeIdOf(p.events);
    const callId = typeIdOf(p.calls);
    const errId = typeIdOf(p.errors);
    return {
      name: String(p.name),
      index: Number(p.index),
      prefix: String(p.storage?.prefix ?? ""),
      storage: items,
      calls: callId === null ? [] : variants(bundle.registry, callId),
      events: evId === null ? [] : variants(bundle.registry, evId),
      errors: errId === null ? [] : variants(bundle.registry, errId),
      constants: ((p.constants ?? []) as any[]).map((c: any) => ({
        name: String(c.name),
        type: typeOf(c.toJSON().type),
        value: String(c.value),
        docs: [...(c.docs ?? [])].join(" ").replace(/\s+/g, " ").trim().slice(0, 300),
      })),
    };
  });

  // 5. Decode finalized blocks end-to-end — the proof, and a volume sample
  //    for capacity planning (this chain is far denser than an EVM testnet).
  const sample: ParsedBlock[] = [];
  for (let h = finalizedHeight - SAMPLE_BLOCKS + 1; h <= finalizedHeight; h++) {
    sample.push(await chain.fetchBlock(h));
  }
  const sum = (f: (b: ParsedBlock) => number) => sample.reduce((n, b) => n + f(b), 0);
  const count = (section: string, method: string) =>
    sum((b) => b.events.filter((e) => e.section === section && e.method === method).length);
  const isCompute = (e: { section: string }): boolean => COMPUTE_EVENT_SECTIONS.has(e.section);
  const volume = {
    blocks: sample.length,
    span_seconds: sample.length > 1 ? (sample.at(-1)!.timestampMs! - sample[0].timestampMs!) / 1000 : null,
    extrinsics_per_block: sum((b) => b.extrinsics.length) / sample.length,
    events_per_block: sum((b) => b.events.length) / sample.length,
    compute_events_per_block: sum((b) => b.events.filter(isCompute).length) / sample.length,
    channels_opened_per_block: (count("computeChannel", "ChannelOpened") + count("computeChannel", "ForwardChannelOpened")) / sample.length,
    settled_per_block: (count("computeChannel", "Settled") + count("computeChannel", "CertificateSettled") + count("computeChannel", "ForwardSettled")) / sample.length,
    new_signers_per_block: 0,
    max_block_ms: Math.max(...sample.map((b) => b.timestampMs ?? 0)),
  };
  volume.new_signers_per_block = sum((b) => new Set(b.extrinsics.filter((e) => e.isSigned).map((e) => e.signer)).size) / sample.length;
  const byKind = new Map<string, number>();
  for (const b of sample) for (const e of b.events) byKind.set(`${e.section}.${e.method}`, (byKind.get(`${e.section}.${e.method}`) ?? 0) + 1);
  const eventKinds = [...byKind].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, n]) => ({ kind: k, per_block: Math.round((n / sample.length) * 100) / 100 }));
  const dense = sample.reduce((a, b) => (b.events.length > a.events.length ? b : a), sample[0]!);
  const light = sample.reduce((a, b) => (b.events.length < a.events.length ? b : a), sample[0]!);

  // 6. Write everything out.
  const p = (s: string) => console.log(s);
  p(`chain        ${identity.name} (${chainType})`);
  p(`genesis      ${identity.genesisHash}`);
  p(`runtime      ${identity.specName} spec ${specVersion} tx v${hexNum(runtime.transactionVersion)} · metadata V${metaVersion}`);
  p(`token        ${identity.tokenSymbol} (${identity.tokenDecimals} decimals) · ss58 ${identity.ss58Prefix}`);
  p(`node         ${nodeName} ${nodeVersion} · ${health.peers} peers`);
  p(`finalized    ${finalizedHeight} (${finalizedHash})`);
  p(`pallets      ${pallets.length} · ${pallets.reduce((n, x) => n + x.events.length, 0)} events · ${pallets.reduce((n, x) => n + x.calls.length, 0)} calls`);
  p(`volume       ${volume.extrinsics_per_block.toFixed(1)} exts/block · ${volume.events_per_block.toFixed(0)} events/block · ${volume.channels_opened_per_block.toFixed(2)} channels/block · ${volume.settled_per_block.toFixed(2)} settles/block`);
  p(`sample       ${dense.height} (dense: ${dense.extrinsics.length} exts / ${dense.events.length} events) · ${light.height} (light: ${light.extrinsics.length} / ${light.events.length})`);

  await write("rpc-methods.json", [...rpcMethods.methods].sort());
  await write("identity.json", {
    url: URL,
    audited_at: new Date().toISOString(),
    ...identity,
    chain_type: chainType,
    node: { name: nodeName, version: nodeVersion, health },
    runtime: {
      specName: runtime.specName,
      implName: runtime.implName,
      specVersion,
      transactionVersion: hexNum(runtime.transactionVersion),
      authoringVersion: hexNum(runtime.authoringVersion),
      stateVersion: hexNum(runtime.stateVersion),
      apis: runtime.apis,
      metadata_version: metaVersion,
    },
    finalized: { height: finalizedHeight, hash: finalizedHash },
    retention_probes: retention,
    volume_sample: { ...volume, event_kinds: eventKinds, note: "Averages over the sampled finalized blocks; this chain runs synthetic load, so figures describe the testnet as observed, not a capacity target." },
  });
  // Keep only the current runtime's metadata snapshot.
  for (const f of await readdir(OUT)) if (/^metadata\.v\d+\.hex$/.test(f) && f !== `metadata.v${specVersion}.hex`) await rm(path.join(OUT, f));
  await write(`metadata.v${specVersion}.hex`, metadataHex);
  await write("pallets.json", { specVersion, metaVersion, pallets });
  await write("sample-block.json", {
    height: dense.height,
    parsed: { hash: dense.hash, parentHash: dense.parentHash, stateRoot: dense.stateRoot, extrinsicsRoot: dense.extrinsicsRoot, timestampMs: dense.timestampMs, specVersion: dense.specVersion, extrinsics: dense.extrinsics, events: dense.events },
  });

  // pallets.md — the whole-runtime inventory a human can read.
  const lines: string[] = [
    `# FLOP runtime pallet inventory`,
    ``,
    `Audited ${new Date().toISOString()} against \`${URL}\` — specVersion ${specVersion}, metadata V${metaVersion}.`,
    `Names, fields and types are as reported by the chain's own metadata; nothing here is inferred.`,
    `Field-level detail for the compute-native pallets lives in [compute-surface.md](./compute-surface.md).`,
    ``,
  ];
  for (const x of pallets) {
    lines.push(`## ${x.name} (index ${x.index})`);
    lines.push("");
    if (x.storage.length) lines.push(`- Storage (${x.storage.length}): ${x.storage.map((s: any) => s.name).join(", ")}`);
    if (x.calls.length) lines.push(`- Calls (${x.calls.length}): ${x.calls.map((c: any) => c.name).join(", ")}`);
    if (x.events.length) lines.push(`- Events (${x.events.length}): ${x.events.map((e: any) => e.name).join(", ")}`);
    if (x.errors.length) lines.push(`- Errors (${x.errors.length}): ${x.errors.map((e: any) => e.name).join(", ")}`);
    if (x.constants.length) lines.push(`- Constants (${x.constants.length}): ${x.constants.map((c: any) => c.name).join(", ")}`);
    lines.push("");
  }
  await write("pallets.md", lines.join("\n") + "\n");

  // compute-surface.md — what the indexer's projections are built from.
  const cs: string[] = [
    `# FLOP compute surface — observed runtime records`,
    ``,
    `Generated by \`pnpm audit\` on ${new Date().toISOString()} from live metadata (specVersion ${specVersion}).`,
    `Every name below is read from the chain. Amounts are planck integers (1 FLOP = 10^18); block numbers are absolute heights.`,
    ``,
    `## Volume as observed`,
    ``,
    `| Measure | Per block | Per day (extrapolated) |`,
    `|---|---|---|`,
    `| Extrinsics | ${volume.extrinsics_per_block.toFixed(1)} | ${Math.round(volume.extrinsics_per_block * 86_400).toLocaleString("en-US")} |`,
    `| Events (all) | ${volume.events_per_block.toFixed(0)} | ${Math.round(volume.events_per_block * 86_400).toLocaleString("en-US")} |`,
    `| Compute-channel events | ${volume.compute_events_per_block.toFixed(0)} | ${Math.round(volume.compute_events_per_block * 86_400).toLocaleString("en-US")} |`,
    `| Channels opened | ${volume.channels_opened_per_block.toFixed(2)} | ${Math.round(volume.channels_opened_per_block * 86_400).toLocaleString("en-US")} |`,
    `| Settlements | ${volume.settled_per_block.toFixed(2)} | ${Math.round(volume.settled_per_block * 86_400).toLocaleString("en-US")} |`,
    `| Fresh signing keys | ${volume.new_signers_per_block.toFixed(1)} | ${Math.round(volume.new_signers_per_block * 86_400).toLocaleString("en-US")} |`,
    ``,
    `Sample: ${volume.blocks} finalized blocks (${volume.span_seconds?.toFixed(0)} s). Consequence for this explorer: generic raw events are kept`,
    `as a rolling window, while compute-native records (channels, settlements, offers, rewards) are the history that is kept.`,
    ``,
    `Most frequent events: ${eventKinds.slice(0, 12).map((e) => `${e.kind} (${e.per_block}/blk)`).join(", ")}.`,
    ``,
  ];
  for (const name of COMPUTE_PALLETS) {
    const x = pallets.find((p) => p.name === name);
    if (!x) {
      cs.push(`## ${name}`, "", `_Not present in this runtime._`, "");
      continue;
    }
    cs.push(`## ${name} (index ${x.index})`, "");
    if (x.storage.length) {
      cs.push(`### Storage`, "", `| Entry | Type | Docs |`, `|---|---|---|`);
      for (const s of x.storage) cs.push(`| \`${s.name}\` | \`${s.type.replace(/\|/g, "\\|").slice(0, 400)}\` | ${s.docs.slice(0, 160)} |`);
      cs.push("");
    }
    if (x.events.length) {
      cs.push(`### Events`, "", `| Event | Fields |`, `|---|---|`);
      for (const e of x.events) cs.push(`| \`${e.name}\` | ${e.fields.map((f) => `\`${f.name}: ${f.type}\``).join(", ")} |`);
      cs.push("");
    }
    if (x.calls.length) {
      cs.push(`### Calls`, "", `| Call | Arguments |`, `|---|---|`);
      for (const c of x.calls) cs.push(`| \`${c.name}\` | ${c.fields.map((f) => `\`${f.name}: ${f.type}\``).join(", ")} |`);
      cs.push("");
    }
    if (x.constants.length) {
      cs.push(`### Constants`, "", x.constants.map((c) => `\`${c.name}\``).join(", "), "");
    }
  }
  await write("compute-surface.md", cs.join("\n") + "\n");

  console.log(`\naudit complete in ${Date.now() - started}ms → ${OUT}`);
}

main().catch((err) => {
  console.error("audit failed:", err);
  process.exit(1);
});
