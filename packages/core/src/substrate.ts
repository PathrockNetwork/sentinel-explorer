/**
 * Substrate chain client + metadata-aware decoding for the Sentinel indexer.
 *
 * Transport: the shared JsonRpc (rate-limited, failover, batches) — HTTP only;
 * finalized-head polling is enough for ingestion and avoids a second transport.
 * Decoding: @polkadot/types 17 with a registry built from the runtime metadata
 * snapshot that was live at the decoded block, so history stays decodable
 * across runtime upgrades (metadata is persisted per specVersion).
 *
 * Amounts: kept as integers (planck) end to end. Codec `toJSON` keeps
 * out-of-safe-range values as integer strings; nothing here divides, rounds or
 * formats with floats.
 */
import { TypeRegistry } from "@polkadot/types";
import { Metadata, expandMetadata } from "@polkadot/types/metadata";
import { decodeAddress, encodeAddress } from "@polkadot/util-crypto";
import { hexToU8a, u8aToHex } from "@polkadot/util";
import type { JsonRpc } from "./rpc";
import { StorageReader } from "./storage";

export const DEFAULT_SS58_PREFIX = 42;

export type RuntimeInfo = {
  specVersion: number;
  transactionVersion: number;
  blockHash: string;
};

/** Decode bundle for one runtime (specVersion). */
export type Runtime = {
  specVersion: number;
  transactionVersion: number;
  registry: TypeRegistry;
  /** decorated storage — calling an entry with its map args derives its key. */
  query: ReturnType<typeof expandMetadata>["query"];
  /**
   * Event field names by `section.method` (both lower-cased), from the pallet
   * event type definitions. v17 does not expose them on the per-event meta.
   */
  eventNames: Map<string, string[]>;
};

/** `DaRegistry` → `daRegistry`: how the runtime names event/call sections. */
const sectionOf = (palletName: string): string => palletName.charAt(0).toLowerCase() + palletName.slice(1);

/** Index every pallet's event variants → field names, once per runtime. */
export function buildEventNameIndex(registry: TypeRegistry, metadata: InstanceType<typeof Metadata>): Map<string, string[]> {
  const index = new Map<string, string[]>();
  try {
    const latest: any = metadata.asLatest;
    for (const pallet of latest.pallets as unknown as any[]) {
      const events: any = pallet.events;
      if (!events || !events.isSome) continue;
      const typeId = Number(String(events.unwrap().type));
      const def = registry.lookup.getTypeDef(typeId);
      const section = sectionOf(String(pallet.name)).toLowerCase();
      for (const variant of (def.sub ?? []) as any[]) {
        index.set(`${section}.${String(variant.name).toLowerCase()}`, (variant.sub ?? []).map((f: any) => String(f.name ?? "")));
      }
    }
  } catch {
    // a runtime without decodable event names still yields positional `argN` keys
  }
  return index;
}

/** Build a decode bundle from a raw metadata hex snapshot. */
export type HexString = `0x${string}`;

export function makeRuntime(
  metadataHex: HexString | string,
  specVersion: number,
  transactionVersion = 0,
): Runtime {
  const registry = new TypeRegistry();
  const metadata = new Metadata(registry, metadataHex as HexString);
  // setMetadata attaches the PortableRegistry + signed extensions to the
  // registry — without it, expandMetadata/createType cannot resolve types.
  registry.setMetadata(metadata);
  const { query } = expandMetadata(registry, metadata);
  return { specVersion, transactionVersion, registry, query, eventNames: buildEventNameIndex(registry, metadata) };
}

/** Current runtime version at a block hash (state_getRuntimeVersion). */
export async function runtimeVersionAt(
  rpc: JsonRpc,
  blockHash: string,
): Promise<RuntimeInfo> {
  const v = await rpc.call<any>("state_getRuntimeVersion", [blockHash]);
  return {
    specVersion: hexNum(v.specVersion),
    transactionVersion: hexNum(v.transactionVersion),
    blockHash,
  };
}

// ─── Decoding primitives ─────────────────────────────────────────────────────

/** `miner_signature` → `minerSignature`; already-camelCase names pass through. */
export const camelCase = (name: string): string =>
  name.includes("_") ? name.replace(/_+([a-zA-Z0-9])/g, (_m, c: string) => c.toUpperCase()) : name;

const hexNum = (h: string | undefined | null): number =>
  h == null ? 0 : Number.parseInt(h, 16);

/** JSON-safe serialization of a decoded codec.
 *  `toJSON` keeps out-of-safe-range integers as integer strings and compound
 *  values as plain objects/arrays — the shape stored in `extrinsics.args` and
 *  `events.data`. Nothing is formatted or rounded. */
export function codecToArgs(codec: unknown): unknown {
  if (codec === null || codec === undefined) return null;
  if (typeof codec === "boolean" || typeof codec === "string") return codec;
  if (typeof codec === "number") return codec;
  if (typeof codec === "bigint") return codec.toString();
  try {
    return sanitizeJson((codec as { toJSON?: () => unknown }).toJSON?.());
  } catch {
    return null;
  }
}

function sanitizeJson(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  const t = typeof value;
  if (t === "boolean" || t === "string") return value;
  if (t === "number") return value;
  if (t === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map(sanitizeJson);
  // toJSON can surface BN instances inside compound values.
  const v = value as { toBigInt?: () => bigint; toString?: (r: number) => string; constructor?: { name?: string } };
  if (v && typeof v.toBigInt === "function") return (v.toBigInt() as bigint).toString();
  if (v && v.constructor?.name === "BN") return v.toString!(10);
  if (t === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(value as Record<string, unknown>)) out[k] = sanitizeJson(val);
    return out;
  }
  return String(value);
}

/** SS58 address from an extrinsic signer (MultiAddress: id | address32 | address20).
 *  Polkadot v17 enums expose lowercase variants; AccountId serializes to the
 *  SS58 string itself in toJSON — handled here rather than per-variant getters. */
export function ss58Of(signer: unknown): string | null {
  const s = signer as { toJSON?: () => unknown; toString?: () => string } | null | undefined;
  if (!s) return null;
  try {
    const direct = s.toString?.();
    if (typeof direct === "string" && SS58_RE.test(direct)) return direct;
    const j = s.toJSON?.();
    if (typeof j === "string" && SS58_RE.test(j)) return j;
    if (j && typeof j === "object" && !Array.isArray(j)) {
      for (const v of Object.values(j as Record<string, unknown>)) {
        if (typeof v === "string" && SS58_RE.test(v)) return v;
        if (typeof v === "string" && /^0x[0-9a-fA-F]{40,64}$/.test(v)) {
          try {
            return encodeAddress(v, DEFAULT_SS58_PREFIX);
          } catch {
            // not a valid key form
          }
        }
      }
    }
  } catch {
    // fall through
  }
  return null;
}

const SS58_RE = /^5[1-9A-HJ-NP-Za-km-z]{47}$/;

/** Raw pubkey hex from an SS58 address (decodeAddress round-trip). */
export function pubkeyOf(ss58: string | null): string | null {
  if (!ss58) return null;
  try {
    return u8aToHex(decodeAddress(ss58));
  } catch {
    return null;
  }
}

// ─── Parsed records (schema-shaped) ─────────────────────────────────────────

/** A decoded call: top-level extrinsic call, or one nested in a utility batch. */
export type CallDesc = {
  section: string;
  method: string;
  /** Named arguments (metadata order). Large integers stay canonical hex strings. */
  args: Record<string, unknown>;
  /** Calls inside utility.batch / batchAll / forceBatch, same shape. */
  nested: CallDesc[];
};

export type ParsedExtrinsic = CallDesc & {
  extIndex: number;
  isSigned: boolean;
  signer: string | null;
  signerPubkey: string | null;
  signatureType: string | null;
  tip: string | null;
  success: boolean | null;
  /** For a failed extrinsic: `section.method` of the runtime error, when metadata names it. */
  error: string | null;
};

export type ParsedEvent = {
  eventIndex: number;
  section: string;
  method: string;
  phase: string | null;
  /** Extrinsic this event belongs to (apply phase); null for initialization/finalization. */
  extIndex: number | null;
  /** Event fields keyed by their metadata names (camelCase, e.g. `channelId`). */
  data: Record<string, unknown>;
};

export type ParsedBlock = {
  height: number;
  hash: string;
  parentHash: string;
  stateRoot: string;
  extrinsicsRoot: string;
  specVersion: number;
  timestampMs: number | null;
  time: Date | null;
  extrinsics: ParsedExtrinsic[];
  events: ParsedEvent[];
};

/** The System.Events storage key derived from the runtime metadata itself
 *  (twox128 pallet + entry names), never a hardcoded string. */
export function systemEventsKey(bundle: Runtime): string | null {
  try {
    const entry = (bundle.query as any).system?.events;
    // For a plain (unmapped) entry the key IS the keyPrefix — calling the
    // entry instead appends a compact-encoded empty-args marker.
    if (typeof entry?.keyPrefix !== "function") return null;
    return u8aToHex(entry.keyPrefix() as Uint8Array);
  } catch {
    return null;
  }
}

/** Decode one block's records: extrinsics + system events.
 *  `eventsHex` is the raw storage value at the System.Events key. */
export function decodeBlock(
  runtime: Runtime,
  height: number,
  blockJson: any,
  eventsHex: string | null,
): ParsedBlock {
  const { registry } = runtime;
  const header = blockJson?.block?.header;
  if (!header) throw new Error(`chain_getBlock: no header at height ${height}`);
  const rawExts: string[] = blockJson?.block?.extrinsics ?? [];

  // Events: Vec<EventRecord>; the phase names the extrinsic position.
  const events: ParsedEvent[] = [];
  const successByIndex = new Map<number, boolean>();
  const errorByIndex = new Map<number, string>();
  if (eventsHex) {
    const records = registry.createType("Vec<EventRecord>", eventsHex as HexString);
    let idx = 0;
    for (const record of records as unknown as any[]) {
      const p = record?.phase;
      let phaseName = "initialization";
      let extIndex: number | null = null;
      // Phase = ApplyExtrinsic(u32) | Finalization(u32) | Initialization
      if (p?.isApplyExtrinsic) {
        phaseName = "apply";
        extIndex = Number(p.asApplyExtrinsic?.toString?.() ?? p.asApplyExtrinsic);
      } else if (p?.isFinalization) {
        phaseName = "finalize"; // no owning extrinsic
      }
      const ev = record?.event;
      const section = String(ev?.section ?? "unknown");
      const method = String(ev?.method ?? "unknown");
      if (section.toLowerCase() === "system" && extIndex !== null) {
        if (method === "ExtrinsicSuccess") successByIndex.set(extIndex, true);
        if (method === "ExtrinsicFailed") {
          successByIndex.set(extIndex, false);
          // A module error names its pallet and error through the metadata.
          const raw: any = (ev?.data?.[0] as any)?.toJSON?.();
          const mod = raw?.module;
          if (mod && /^0x[0-9a-fA-F]{8}$/.test(String(mod.error))) {
            try {
              const bytes = hexToU8a(`${mod.error}` as `0x${string}`);
              const meta = registry.findMetaError(new Uint8Array([Number(mod.index), ...bytes]));
              errorByIndex.set(extIndex, `${String(meta.section)}.${String(meta.method)}`);
            } catch {
              errorByIndex.set(extIndex, `module ${mod.index} error ${mod.error}`);
            }
          } else if (raw && typeof raw === "object") {
            errorByIndex.set(extIndex, Object.keys(raw)[0] ?? "unknown");
          }
        }
      }
      // Field names come from the runtime's event type definitions; values are positional.
      const values: any[] = Array.from((ev?.data ?? []) as Iterable<unknown>);
      const names = runtime.eventNames.get(`${section.toLowerCase()}.${method.toLowerCase()}`) ?? [];
      const data: Record<string, unknown> = {};
      values.forEach((value, i) => {
        const name = names[i];
        data[name ? camelCase(name) : `arg${i}`] = codecToArgs(value);
      });
      events.push({ eventIndex: idx++, section, method, phase: phaseName, extIndex, data });
    }
  }

  /** Named args + nested utility.batch calls, straight from the call codecs. */
  const describeCall = (call: any): CallDesc => {
    const entries: [string, unknown][] = Array.from((call?.argsEntries ?? []) as Iterable<[string, unknown]>);
    const args: Record<string, unknown> = {};
    const nested: CallDesc[] = [];
    for (const [rawName, codec] of entries) {
      const name = camelCase(rawName);
      args[name] = codecToArgs(codec);
      if (
        String(call?.section) === "utility" &&
        ["batch", "batchAll", "forceBatch"].includes(String(call?.method)) &&
        name === "calls"
      ) {
        for (const inner of Array.from((codec ?? []) as Iterable<any>)) nested.push(describeCall(inner));
      }
    }
    return { section: String(call?.section ?? "unknown"), method: String(call?.method ?? "unknown"), args, nested };
  };

  // Extrinsics: decode each raw hex against the live metadata.
  const extrinsics: ParsedExtrinsic[] = rawExts.map((hex, i) => {
    const ext: any = registry.createType("Extrinsic", hex as HexString);
    const call = ext.method;
    const isSigned = !!ext.isSigned;
    const signer = isSigned ? ss58Of(ext.signer) : null;
    let tip: string | null = null;
    if (isSigned && ext.tip != null) {
      const big = typeof ext.tip?.toBigInt === "function" ? ext.tip.toBigInt() : BigInt(String(ext.tip));
      tip = big.toString();
    }
    const desc = describeCall(call);
    return {
      ...desc,
      extIndex: i,
      isSigned,
      signer,
      signerPubkey: isSigned ? pubkeyOf(signer) : null,
      signatureType: isSigned ? String((ext.signature as any)?.type ?? "unknown") : null,
      tip,
      success: successByIndex.get(i) ?? null,
      error: errorByIndex.get(i) ?? null,
    };
  });

  // Timestamp: the `timestamp.set(now)` inherent names the unix-ms value.
  const tsExt = extrinsics.find((e) => e.section.toLowerCase() === "timestamp" && e.method === "set");
  const nowArg = tsExt ? (tsExt.args as Record<string, unknown>)?.now : null;
  const timestampMs =
    tsExt && nowArg != null && /^\d+$/.test(String(nowArg)) ? Number(String(nowArg)) : null;

  return {
    height,
    hash: blockJson.hash ?? header.parentHash,
    parentHash: header.parentHash,
    stateRoot: header.stateRoot,
    extrinsicsRoot: header.extrinsicsRoot,
    specVersion: runtime.specVersion,
    timestampMs,
    time: timestampMs ? new Date(timestampMs) : null,
    extrinsics,
    events,
  };
}

// ─── SubstrateChain: chain client on the shared JsonRpc transport ────────────

export type ChainIdentity = {
  name: string;
  specName: string;
  genesisHash: string;
  tokenSymbol: string;
  tokenDecimals: number;
  ss58Prefix: number;
};

export class SubstrateChain {
  private runtime: Runtime | null = null;
  private metadataHex = new Map<number, string>();
  private eventsKey: string | null | undefined;

  constructor(
    readonly rpc: JsonRpc,
    readonly ss58Prefix = DEFAULT_SS58_PREFIX,
  ) {}

  /** Verify identity (house rule: refuse to index the wrong chain). */
  async identity(expectedGenesis?: string): Promise<ChainIdentity> {
    const [name, props, genesis, runtime] = await this.rpc.batch<any>([
      { method: "system_chain", params: [] },
      { method: "system_properties", params: [] },
      { method: "chain_getBlockHash", params: [0] },
      { method: "state_getRuntimeVersion", params: [] },
    ]);
    if (expectedGenesis && genesis !== expectedGenesis) {
      throw new Error(
        `RPC serves a different chain (genesis ${genesis}, expected ${expectedGenesis})`,
      );
    }
    return {
      name: String(name ?? "unknown"),
      specName: String(runtime?.specName ?? "unknown"),
      genesisHash: String(genesis),
      tokenSymbol: String(props?.tokenSymbol ?? "UNIT"),
      tokenDecimals: Number(props?.tokenDecimals ?? 12),
      ss58Prefix: Number(props?.ss58Format ?? DEFAULT_SS58_PREFIX),
    };
  }

  /** Height of the finalized head (two sequential calls). */
  async finalizedHeight(): Promise<number> {
    const hash = await this.rpc.call<string>("chain_getFinalizedHead", []);
    const header = await this.rpc.call<any>("chain_getHeader", [hash]);
    if (!header) throw new Error("finalized head hash has no header");
    return hexNum(header.number);
  }

  /** Metadata hex for a specVersion, fetched once and cached in-process. */
  async metadataFor(specVersion: number, at?: string): Promise<string> {
    const cached = this.metadataHex.get(specVersion);
    if (cached) return cached;
    const hex = await this.rpc.call<string>("state_getMetadata", at ? [at] : []);
    this.metadataHex.set(specVersion, hex);
    return hex;
  }

  /** Metadata hex already fetched for a specVersion (null if not fetched yet). */
  metadataHexFor(specVersion: number): string | undefined {
    return this.metadataHex.get(specVersion);
  }

  /** Decode bundle for a runtime, rebuilt when the specVersion changes. */
  async runtimeBundle(info: RuntimeInfo): Promise<Runtime> {
    if (this.runtime?.specVersion === info.specVersion) return this.runtime;
    const hex = await this.metadataFor(info.specVersion, info.blockHash);
    this.runtime = makeRuntime(hex, info.specVersion, info.transactionVersion);
    this.eventsKey = undefined; // re-derive for the new runtime
    return this.runtime;
  }

  /** Typed storage reader for the current runtime (fetches metadata once). */
  async storage(): Promise<StorageReader> {
    const bundle = this.runtime ?? (await this.currentRuntime());
    if (!bundle) throw new Error("runtime metadata is not available yet");
    return new StorageReader(bundle, this.rpc);
  }

  /** System.Events key for the active runtime (null if the pallet is absent). */
  async systemEventsKey(): Promise<string | null> {
    if (this.eventsKey !== undefined) return this.eventsKey;
    const bundle = this.runtime ?? (await this.currentRuntime());
    this.eventsKey = bundle ? systemEventsKey(bundle) : null;
    return this.eventsKey;
  }

  private async currentRuntime(): Promise<Runtime | null> {
    if (this.runtime) return this.runtime;
    const hash = await this.rpc.call<string>("chain_getFinalizedHead", []);
    const info = await runtimeVersionAt(this.rpc, hash);
    return this.runtimeBundle(info);
  }

  /** Fetch + decode one finalized block with its events. */
  async fetchBlock(height: number): Promise<ParsedBlock> {
    const hash = await this.rpc.call<string>("chain_getBlockHash", [height]);
    if (!hash || /^0x0+$/.test(hash)) {
      throw new Error(`block ${height} not available (pruned or ahead of finalized head)`);
    }
    const [block, runtime] = await this.rpc.batch<any>([
      { method: "chain_getBlock", params: [hash] },
      { method: "state_getRuntimeVersion", params: [hash] },
    ]);
    const info: RuntimeInfo = {
      specVersion: hexNum(runtime?.specVersion),
      transactionVersion: hexNum(runtime?.transactionVersion),
      blockHash: hash,
    };
    const bundle = await this.runtimeBundle(info);
    const key = await this.systemEventsKey();
    const eventsHex = key
      ? await this.rpc.call<string | null>("state_getStorageAt", [key, hash]).catch(() => null)
      : null;
    return decodeBlock(bundle, height, block, eventsHex);
  }
}