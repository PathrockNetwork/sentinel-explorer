/**
 * Runtime storage reads: typed access to chain state through plain RPC calls.
 *
 * Keys are derived from the runtime's own metadata (never hardcoded), values
 * are decoded against the metadata's value type, and maps can be enumerated
 * page by page. Everything goes through the shared rate-limited JsonRpc.
 *
 * Two polkadot-js v17 details this encapsulates (both learned the hard way):
 *  - a storage entry's type ids must be read from `type.toJSON()`; for a
 *    Plain entry the variant value *is* the id;
 *  - a primitive passed as a hex string is read as a *value*, so SCALE bytes
 *    for u32/u64/u128 must be handed over as a Uint8Array. Reading totals the
 *    other way silently returns a byte-reversed number.
 */
import { decodeAddress, encodeAddress } from "@polkadot/util-crypto";
import { blake2AsU8a, xxhashAsU8a } from "@polkadot/util-crypto";
import { hexToU8a, u8aToHex } from "@polkadot/util";
import type { JsonRpc } from "./rpc";
import type { Runtime } from "./substrate";

export type StorageShape = {
  kind: "plain" | "map";
  valueId: number;
  keyIds: number[];
  hashers: string[];
};

export type StorageEntry = { key: string; value: unknown };

/** A value as JSON-safe data: integers above 2^53 stay canonical hex strings. */
const toPlain = (codec: any): unknown => {
  try {
    const j = codec.toJSON();
    return j === undefined ? null : JSON.parse(JSON.stringify(j));
  } catch {
    return null;
  }
};

export class StorageReader {
  constructor(
    readonly runtime: Runtime,
    readonly rpc: JsonRpc,
  ) {}

  private entry(pallet: string, item: string): any {
    const fn = (this.runtime.query as any)?.[pallet]?.[item];
    if (typeof fn !== "function") throw new Error(`storage ${pallet}.${item} is not in this runtime`);
    return fn;
  }

  /** Shape of an entry: how its key is hashed and which types decode key and value. */
  shape(pallet: string, item: string): StorageShape {
    const t = this.entry(pallet, item).meta.type.toJSON() as any;
    if (t.plain !== undefined) return { kind: "plain", valueId: Number(t.plain), keyIds: [], hashers: [] };
    const registry: any = this.runtime.registry;
    // A hasher can cover several key fields, named as one tuple type; the
    // hashers say how many key parts there are, so expand until they line up.
    const expand = (id: number): number[] => {
      const def = registry.lookup.getSiType(id).def.toJSON() as Record<string, unknown>;
      return Array.isArray(def.tuple) ? (def.tuple as number[]).flatMap(expand) : [id];
    };
    const map = t.map ?? t.nMap;
    const hashers: string[] = [...(map.hashers ?? [])].map(String);
    const keyIds = (t.map ? [Number(t.map.key)] : [...t.nMap.key_vec].map(Number)).flatMap(expand);
    return { kind: "map", valueId: Number(map.value), keyIds, hashers };
  }

  /** Raw storage key of an entry (`prefixOnly` = the whole key for a plain value). */
  key(pallet: string, item: string, args: unknown[] = [], prefixOnly = false): string {
    const fn = this.entry(pallet, item);
    if (prefixOnly) return u8aToHex(fn.keyPrefix());
    const shape = this.shape(pallet, item);
    const registry: any = this.runtime.registry;
    // One hasher over a tuple key hashes the concatenation; N hashers hash each part.
    const flat: unknown[] = shape.hashers.length > 1 && args.length === 1 && Array.isArray(args[0]) ? (args[0] as unknown[]) : args;
    const parts =
      shape.hashers.length === 1
        ? [this.encodeTupleArg(shape.keyIds, flat)]
        : shape.keyIds.map((id, i) => this.encodeArg(id, flat[i]));
    const key = new Uint8Array([
      ...fn.keyPrefix(),
      ...parts.flatMap((bytes, i) => [...this.hash(bytes, shape.hashers[Math.min(i, shape.hashers.length - 1)]!)]),
    ]);
    return u8aToHex(key);
  }

  /** One hasher over several key fields: SCALE-encode the fields in order, concatenated. */
  private encodeTupleArg(keyIds: number[], args: unknown[]): Uint8Array {
    if (keyIds.length === 1 && args.length === 1 && !Array.isArray(args[0])) return this.encodeArg(keyIds[0]!, args[0]);
    return new Uint8Array(keyIds.flatMap((id, i) => [...this.encodeArg(id, args[i])]));
  }

  /** SCALE bytes of a map key argument, by the shape of its type. */
  encodeArg(typeId: number, value: unknown): Uint8Array {
    const registry: any = this.runtime.registry;
    const def = registry.lookup.getTypeDef(typeId) as { info: number; type: string; lookupIndex?: number; sub?: unknown[] };
    const si = registry.lookup.getSiType(typeId);
    const raw = si.def.toJSON() as Record<string, unknown>;
    const [variant, argument] = Object.entries(raw)[0]!;
    if (variant === "primitive") return this.encodePrimitive(String(argument), value);
    if (variant === "array") return this.encodeFixed(Number((argument as { len: number }).len), value);
    const name = def.type;
    if (/^(AccountId32|H256|T256|U256|EcdsaPublicKey|Sr25519PublicKey|Ed25519PublicKey)$/.test(name)) return this.encodeFixed(32, value);
    if (name === "AccountId20") return this.encodeFixed(20, value);
    if (name === "bool") return Uint8Array.of(value ? 1 : 0);
    if (name.startsWith("{") && (typeof value === "string" || (typeof value === "number" && Number.isInteger(value)))) {
      // A fieldless enum keys by variant index: `_enum` is a name list or a name→type map.
      const spec = JSON.parse(name)._enum as string[] | Record<string, unknown>;
      const variants = Array.isArray(spec) ? spec : Object.keys(spec);
      return Uint8Array.of(typeof value === "number" ? value : Math.max(0, variants.indexOf(value)));
    }
    if (Array.isArray(def.sub) && value !== null && typeof value === "object" && !Array.isArray(value)) {
      // Enum with payload: one byte for the variant, then its fields in order.
      const [variantName, payload] = Object.entries(value as Record<string, unknown>)[0]!;
      const spec = (def.sub as { name: string; type: unknown }[]).find((x) => x.name === variantName);
      const ids: unknown[] = spec && typeof spec.type === "object" ? Object.values(spec.type as object) : [];
      const subs = Array.isArray(payload) ? payload : [payload];
      const bytes = (def.sub as { name: string }[]).findIndex((x) => x.name === variantName);
      return new Uint8Array([Math.max(0, bytes), ...subs.flatMap((v, i) => [...this.encodeArg(Number(ids[i] ?? (spec!.type as { sub: { lookupIndex: number }[] }).sub?.[i]?.lookupIndex), v)])]);
    }
    if (Array.isArray(value)) {
      const subs = (def.sub ?? []) as { lookupIndex?: number }[];
      const joined = new Uint8Array(value.flatMap((v, i) => [...this.encodeArg(Number(subs[i]?.lookupIndex ?? 0), v)]));
      return joined;
    }
    throw new Error(`cannot encode storage key argument of type ${name}`);
  }

  private encodePrimitive(name: string, value: unknown): Uint8Array {
    if (name === "bool") return Uint8Array.of(value ? 1 : 0);
    const bits = Number(name.slice(1));
    if (!Number.isInteger(bits) || bits % 8 !== 0) throw new Error(`cannot encode primitive ${name}`);
    const n = typeof value === "bigint" ? value : BigInt(String(value));
    const out = new Uint8Array(bits / 8);
    let v = n;
    for (let i = 0; i < out.length; i++) {
      out[i] = Number(v & 0xffn);
      v >>= 8n;
    }
    return out;
  }

  private encodeFixed(bytes: number, value: unknown): Uint8Array {
    const raw = typeof value === "string" && /^5[1-9A-HJ-NP-Za-km-z]{47}$/.test(value) ? (decodeAddress(value) as Uint8Array) : hexToU8a(String(value));
    if (raw.length !== bytes) throw new Error(`expected ${bytes} bytes for a storage key, got ${raw.length}`);
    return raw;
  }

  private hash(bytes: Uint8Array, hasher: string): Uint8Array {
    switch (hasher) {
      case "Blake2_128Concat": return new Uint8Array([...blake2AsU8a(bytes, 128), ...bytes]);
      case "Twox64Concat": return new Uint8Array([...xxhashAsU8a(bytes, 64), ...bytes]);
      case "Twox128": return xxhashAsU8a(bytes, 128);
      case "Blake2_128": return blake2AsU8a(bytes, 128);
      case "Identity": return bytes;
      default: throw new Error(`unsupported storage hasher ${hasher}`);
    }
  }

  /** Decode a raw value of this entry. */
  decode(pallet: string, item: string, hex: string): any {
    const { valueId } = this.shape(pallet, item);
    const registry: any = this.runtime.registry;
    const def = registry.lookup.getSiType(valueId).def.toJSON() as Record<string, unknown>;
    const [variant, argument] = Object.entries(def)[0]!;
    // `primitive: "U128"` → a UInt from SCALE bytes; anything else by lookup id.
    return variant === "primitive" ? registry.createType(String(argument).toLowerCase(), hexToU8a(hex)) : registry.createType(`Lookup${valueId}`, hex);
  }

  /** Read one entry: a plain value, or a map value (null when unset). */
  async get(pallet: string, item: string, args: unknown[] = [], at?: string | null): Promise<unknown> {
    const hex = await this.rpc.call<string | null>("state_getStorageAt", [this.key(pallet, item, args), at ?? null]);
    return hex === null ? null : toPlain(this.decode(pallet, item, hex));
  }

  /** Read several map entries of one storage item in a single request. */
  async getMany(pallet: string, item: string, argSets: unknown[][], at?: string | null): Promise<unknown[]> {
    if (!argSets.length) return [];
    const hexes = await this.rpc.batch<string | null>(
      argSets.map((args) => ({ method: "state_getStorageAt", params: [this.key(pallet, item, args), at ?? null] })),
    );
    return hexes.map((hex) => (hex === null ? null : toPlain(this.decode(pallet, item, hex))));
  }

  /**
   * Decode the key of a map entry from its storage key. Only possible when
   * the hasher concatenates the raw key after the hash (Blake2_128Concat).
   */
  /**
   * Decode the key parts of a map entry from its storage key. Possible only
   * when each hasher concatenates its raw key after the hash
   * (Blake2_128Concat / Twox64Concat). Returns the single part, or an array
   * for multi-part keys.
   */
  decodeKey(pallet: string, item: string, storageKey: string): unknown {
    const shape = this.shape(pallet, item);
    if (shape.kind !== "map" || !shape.hashers.every((h) => h === "Blake2_128Concat" || h === "Twox64Concat" || h === "Identity")) return null;
    const widths = shape.keyIds.map((id) => this.keyWidth(id));
    if (widths.some((w) => w === null)) return null;
    const hashLen = (h: string) => (h === "Blake2_128Concat" ? 16 : h === "Twox64Concat" ? 8 : 0);
    const bytes = hexToU8a(storageKey).subarray(this.entry(pallet, item).keyPrefix().length);
    const parts: unknown[] = [];
    let at = 0;
    shape.keyIds.forEach((typeId, i) => {
      const hasher = shape.hashers[Math.min(i, shape.hashers.length - 1)]!;
      at += hashLen(hasher);
      const raw = bytes.subarray(at, at + widths[i]!);
      at += widths[i]!;
      parts.push(this.decodePart(typeId, raw));
    });
    return parts.length === 1 ? parts[0] : parts;
  }

  /** Byte width of a fixed-size key type; null when the type is variable-size. */
  private keyWidth(typeId: number): number | null {
    const registry: any = this.runtime.registry;
    const def = registry.lookup.getTypeDef(typeId) as { type: string };
    const raw = registry.lookup.getSiType(typeId).def.toJSON() as Record<string, unknown>;
    const [variant, argument] = Object.entries(raw)[0]!;
    if (variant === "primitive") return String(argument) === "bool" ? 1 : Number(String(argument).slice(1)) / 8;
    if (variant === "array") return Number((argument as { len: number }).len);
    if (/^(AccountId32|H256|T256|U256)$/.test(def.type)) return 32;
    if (def.type === "AccountId20") return 20;
    if (def.type.startsWith("{")) {
      const spec = JSON.parse(def.type)._enum as string[] | Record<string, unknown>;
      return Array.isArray(spec) || Object.values(spec).every((v) => v === "Null") ? 1 : null;
    }
    return null;
  }

  private decodePart(typeId: number, raw: Uint8Array): unknown {
    const registry: any = this.runtime.registry;
    const def = registry.lookup.getTypeDef(typeId) as { type: string };
    if (def.type === "AccountId32" || def.type === "AccountId20") return encodeAddress(raw, 42);
    if (/^(H256|T256|U256)$/.test(def.type)) return u8aToHex(raw);
    const rawDef = registry.lookup.getSiType(typeId).def.toJSON() as Record<string, unknown>;
    const [variant, argument] = Object.entries(rawDef)[0]!;
    if (variant === "primitive") {
      if (String(argument) === "bool") return raw[0] === 1;
      let v = 0n;
      for (let i = raw.length - 1; i >= 0; i--) v = (v << 8n) | BigInt(raw[i]!);
      return v.toString();
    }
    if (def.type.startsWith("{")) {
      const spec = JSON.parse(def.type)._enum as string[] | Record<string, unknown>;
      return (Array.isArray(spec) ? spec : Object.keys(spec))[raw[0]!] ?? null;
    }
    return null;
  }

  /** One page of a map: entries after `after` (a storage key), plus the cursor for the next page. */
  async page(
    pallet: string,
    item: string,
    opts: { count: number; after?: string | null; at?: string | null } = { count: 100 },
  ): Promise<{ entries: StorageEntry[]; next: string | null }> {
    const count = Math.min(Math.max(1, opts.count), 1_000);
    const keys: string[] = await this.rpc.call("state_getKeysPaged", [this.key(pallet, item, [], true), count, opts.after ?? null, opts.at ?? null]);
    const entries: StorageEntry[] = [];
    for (let i = 0; i < keys.length; i += 50) {
      const slice = keys.slice(i, i + 50);
      const hexes = await this.rpc.batch<string | null>(slice.map((k) => ({ method: "state_getStorageAt", params: [k, opts.at ?? null] })));
      slice.forEach((key, j) => {
        const hex = hexes[j];
        if (hex !== null) entries.push({ key, value: toPlain(this.decode(pallet, item, hex)) });
      });
    }
    return { entries, next: keys.length === count ? keys.at(-1)! : null };
  }

  /**
   * Enumerate a map page by page: `state_getKeysPaged` for keys, then the
   * values in batches. Bounded by `max`; returns fewer if the map is smaller.
   */
  async list(
    pallet: string,
    item: string,
    opts: { at?: string | null; pageSize?: number; max?: number; after?: string | null } = {},
  ): Promise<StorageEntry[]> {
    const pageSize = Math.min(opts.pageSize ?? 100, 1_000);
    const max = opts.max ?? 1_000;
    const at = opts.at ?? null;
    const out: StorageEntry[] = [];
    let after: string | null = opts.after ?? null;
    for (;;) {
      const want = Math.min(pageSize, max - out.length);
      if (want <= 0) break;
      const keys: string[] = await this.rpc.call("state_getKeysPaged", [this.key(pallet, item, [], true), want, after, at]);
      if (!keys.length) break;
      for (let i = 0; i < keys.length; i += 50) {
        const slice = keys.slice(i, i + 50);
        const hexes = await this.rpc.batch<string | null>(slice.map((k) => ({ method: "state_getStorageAt", params: [k, at] })));
        slice.forEach((key, j) => {
          const hex = hexes[j];
          if (hex !== null) out.push({ key, value: toPlain(this.decode(pallet, item, hex)) });
        });
      }
      after = keys.at(-1)!;
      if (keys.length < want) break;
    }
    return out;
  }
}
