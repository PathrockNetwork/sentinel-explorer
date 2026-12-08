/**
 * Live FLOP runtime + API discovery audit — the Phase 0 deliverable.
 *
 * Probes the configured Substrate RPC, snapshots the runtime metadata, and
 * decodes one finalized block end-to-end. Everything it learns is written to
 * docs/discovery so the schema and indexer are grounded in observed reality,
 * never guesses. Read-only against the chain: system_*, chain_*, state_get*
 * queries only.
 *
 * Usage (from repo root):
 *   pnpm --filter @sentinel-explorer/core exec tsx src/audit.ts
 * Flags: FLOP_RPC=<url> (default: public FLOP testnet) · AUDIT_OUT=<dir>
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { JsonRpc } from "./rpc";
import {
  SubstrateChain,
  makeRuntime,
} from "./substrate";

const URL = process.env.FLOP_RPC ?? "https://testnet.flop.network";
const OUT = path.resolve(
  process.env.AUDIT_OUT ?? path.join(process.cwd(), "..", "..", "docs", "discovery"),
);
const hexNum = (h: string | undefined | null): number =>
  h == null ? 0 : Number.parseInt(h, 16);
const w = async (name: string, data: unknown) =>
  writeFile(path.join(OUT, name), typeof data === "string" ? data : JSON.stringify(data, null, 2) + "\n");

const probe = async (label: string, fn: () => Promise<string>) => {
  try {
    return { label, ok: true, value: await fn() };
  } catch (e) {
    return { label, ok: false, value: (e as Error).message };
  }
};

async function main() {
  await mkdir(OUT, { recursive: true });
  const rpc = new JsonRpc([URL], 3);
  const chain = new SubstrateChain(rpc);
  const started = Date.now();
  console.log(`auditing ${URL} → ${OUT}\n`);

  // 1. Chain identity — refuse to guess when it doesn't match the docs.
  const identity = await chain.identity();
  const [chainType, nodeName, nodeVersion, health, peers, nodeRoles, rpcMethods] = await Promise.all([
    rpc.call<string>("system_chainType", []),
    rpc.call<string>("system_name", []),
    rpc.call<string>("system_version", []),
    rpc.call<any>("system_health", []),
    rpc.call<any[]>("system_peers", []).catch(() => null),
    rpc.call<any>("system_nodeRoles", []).catch(() => null),
    rpc.call<{ methods: string[] }>("rpc_methods", []),
  ]);

  // 2. Finality + retention probes: how far back can we actually read?
  const finalizedHash = await rpc.call<string>("chain_getFinalizedHead", []);
  const finalizedHeader = await rpc.call<any>("chain_getHeader", [finalizedHash]);
  const finalizedHeight = hexNum(finalizedHeader.number);
  const probes = await Promise.all(
    [1, 1_000, 100_000, 500_000, 1_000_000, finalizedHeight - 10].map((h) =>
      probe(`chain_getBlockHash(${h})`, () => rpc.call<string>("chain_getBlockHash", [h])),
    ),
  );

  // 3. Runtime + metadata snapshot.
  const runtime = await rpc.call<any>("state_getRuntimeVersion", [finalizedHash]);
  const specVersion = hexNum(runtime.specVersion);
  const metadataHex = await rpc.call<string>("state_getMetadata", [finalizedHash]);
  const bundle = makeRuntime(metadataHex, specVersion, hexNum(runtime.transactionVersion));
  const metadataJson: any = JSON.parse(
    JSON.stringify(bundle.registry.createType("Metadata", metadataHex).toJSON()),
  );
  const metaVersion = Number(Object.keys(metadataJson.metadata ?? {})[0]?.replace("v", "") ?? 0);

  // 4. Pallet inventory from the portable registry (names, not semantics).
  const latestJson: any = (metadataJson.metadata ?? {})[`v${metaVersion}`];
  const types: any[] = latestJson.types ?? [];
  const resolveType = (id: unknown): unknown => {
    const t = types.find((x) => Number(x.id) === Number(id));
    if (!t) return { id };
    if (t.def?.variant?.variants) {
      return { id: t.id, path: t.path, variants: t.def.variant.variants.map((v: any) => v.name) };
    }
    if (t.def?.composite) return { id: t.id, path: t.path, composite: t.def.composite.fields.map((f: any) => f.typeName ?? f.type) };
    if (t.def?.primitive) return { id: t.id, primitive: t.def.primitive };
    if (t.def?.array) return { id: t.id, array: [t.def.array.len, t.def.array.type] };
    if (t.def?.sequence) return { id: t.id, sequence: t.def.sequence.type };
    if (t.def?.tuple) return { id: t.id, tuple: t.def.tuple };
    return { id: t.id, path: t.path };
  };
  const storageItem = (s: any) => ({
    name: s.name,
    modifier: s.modifier,
    type: s.type.plain
      ? resolveType(s.type.plain.type)
      : {
          map: {
            hashers: s.type.map?.hashers,
            key: resolveType(s.type.map?.key),
            value: resolveType(s.type.map?.value),
            linked: s.type.map?.linked,
          },
        },
    default: s.default,
    docs: s.docs?.join(" ")?.slice(0, 240),
  });
  const pallets = (latestJson.pallets ?? []).map((p: any) => ({
    name: p.name,
    index: p.index,
    storage: p.storage?.items?.map(storageItem) ?? [],
    calls: p.calls?.items?.map((c: any) => ({ name: c.name, docs: c.docs?.join(" ")?.slice(0, 240) })) ?? [],
    events: p.events?.items?.map((e: any) => ({ name: e.name, docs: e.docs?.join(" ")?.slice(0, 240) })) ?? [],
    errors: p.errors?.items?.map((e: any) => ({ name: e.name, docs: e.docs?.join(" ")?.slice(0, 240) })) ?? [],
    constants: p.constants?.map((c: any) => ({ name: c.name, type: resolveType(c.type), docs: c.docs?.join(" ")?.slice(0, 240) })) ?? [],
  }));

  // 5. Decode one finalized block end-to-end — the real proof.
  const sampleHeight = finalizedHeight - 5;
  const sampleHash = await rpc.call<string>("chain_getBlockHash", [sampleHeight]);
  const eventsKey = await chain.systemEventsKey();
  const [sampleBlockRaw, sampleEvents] = await rpc.batch<any>([
    { method: "chain_getBlock", params: [sampleHash] },
    { method: "state_getStorageAt", params: [eventsKey ?? "", sampleHash] },
  ]);
  const sample = await chain.fetchBlock(sampleHeight);

  // 6. Write everything out.
  const header = (s: string) => console.log(s);
  header(`chain        ${identity.name} (${chainType})`);
  header(`genesis      ${identity.genesisHash}`);
  header(`runtime      ${runtime.specName} spec ${specVersion} tx v${hexNum(runtime.transactionVersion)} · metadata V${metaVersion}`);
  header(`token        ${identity.tokenSymbol} (${identity.tokenDecimals} decimals) · ss58 ${identity.ss58Prefix}`);
  header(`node         ${nodeName} ${nodeVersion} · ${health.peers} peers`);
  header(`finalized    ${finalizedHeight} (${finalizedHash})`);
  header(`pallets      ${pallets.length}`);
  header(`sample block ${sampleHeight}: ${sample.extrinsics.length} extrinsics, ${sample.events.length} events, ts=${sample.timestampMs}`);

  await w("rpc-methods.json", rpcMethods.methods.sort());
  await w("identity.json", {
    url: URL,
    audited_at: new Date().toISOString(),
    ...identity,
    chain_type: chainType,
    node: { name: nodeName, version: nodeVersion, health, peers: peers?.length ?? null, nodeRoles },
    runtime: {
      specName: runtime.specName,
      implName: runtime.implName,
      specVersion,
      transactionVersion: hexNum(runtime.transactionVersion),
      authoringVersion: hexNum(runtime.authoringVersion),
      stateVersion: hexNum(runtime.stateVersion),
      apis: runtime.apis,
    },
    finalized: { height: finalizedHeight, hash: finalizedHash },
    retention_probes: probes,
  });
  await w(`metadata.v${specVersion}.hex`, metadataHex);
  await w("pallets.json", { specVersion, metaVersion, pallets, types });
  await w("sample-block.json", {
    height: sampleHeight,
    raw: { block: sampleBlockRaw, eventsHex: sampleEvents },
    parsed: {
      hash: sample.hash,
      parentHash: sample.parentHash,
      stateRoot: sample.stateRoot,
      extrinsicsRoot: sample.extrinsicsRoot,
      timestampMs: sample.timestampMs,
      specVersion: sample.specVersion,
      extrinsics: sample.extrinsics,
      events: sample.events,
    },
  });

  // pallets.md — the checked-in inventory a human can read.
  const lines: string[] = [
    `# FLOP runtime pallet inventory`,
    ``,
    `Audited ${new Date().toISOString()} against \`${URL}\` — specVersion ${specVersion}, metadata V${metaVersion}.`,
    `Names are as reported by the chain; no pallet/event names are invented here.`,
    ``,
  ];
  for (const p of pallets) {
    lines.push(`## ${p.name} (index ${p.index})`);
    if (p.storage.length) {
      lines.push(`**Storage**: ${p.storage.map((s: any) => s.name).join(", ")}`);
    }
    if (p.calls.length) lines.push(`**Calls**: ${p.calls.map((c: any) => c.name).join(", ")}`);
    if (p.events.length) lines.push(`**Events**: ${p.events.map((e: any) => e.name).join(", ")}`);
    if (p.errors.length) lines.push(`**Errors**: ${p.errors.slice(0, 20).map((e: any) => e.name).join(", ")}`);
    if (p.constants.length) lines.push(`**Constants**: ${p.constants.map((c: any) => c.name).join(", ")}`);
    lines.push(``);
  }
  await w("pallets.md", lines.join("\n") + "\n");

  const interesting = pallets.filter((p: any) =>
    /miner|compute|session|channel|settle|payment|offer|model|calibr|station|proof|dispute|reward|vouch|faucet|market|gpu|inference|ai\b|agentic/i.test(
      p.name,
    ),
  );
  console.log(`\ncompute-relevant pallets:`);
  for (const p of interesting) {
    console.log(
      `  ${p.name}: storage=[${p.storage.map((s: any) => s.name).join(", ")}] events=[${p.events.map((e: any) => e.name).join(", ")}] calls=[${p.calls.map((c: any) => c.name).join(", ")}]`,
    );
  }
  console.log(`\naudit complete in ${Date.now() - started}ms → ${OUT}`);
}

main().catch((err) => {
  console.error("audit failed:", err);
  process.exit(1);
});