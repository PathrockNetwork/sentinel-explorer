import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { makeRuntime } from "../src/substrate";
import { JsonRpc } from "../src/rpc";
import { StorageReader } from "../src/storage";

/**
 * Real chain storage keys and values (scripts/capture-fixtures.ts), replayed
 * offline against the metadata snapshot kept in docs/discovery. This pins the
 * two behaviours that silently corrupt data when wrong: key derivation (the
 * decorated entry call in polkadot v17 returns a length-prefixed key) and
 * primitive decoding (a hex string is read as a value, not as SCALE bytes).
 */
const fixture = JSON.parse(readFileSync(new URL("./fixtures/storage-keys.json", import.meta.url), "utf8"));
const discovery = fileURLToPath(new URL("../../../docs/discovery/", import.meta.url));
const metadataFile = existsSync(discovery) ? readdirSync(discovery).find((f) => /^metadata\.v\d+\.hex$/.test(f)) : undefined;

/** An in-memory chain holding exactly the captured keys. */
function stubRpc(entries: Map<string, string>): JsonRpc {
  const rpc = Object.create(JsonRpc.prototype) as JsonRpc;
  (rpc as any).call = async (method: string, params: unknown[]) => {
    if (method === "state_getKeysPaged") {
      const [prefix, count, after] = params as [string, number, string | null];
      return [...entries.keys()].filter((k) => k.startsWith(prefix) && (after === null || k > after)).sort().slice(0, count);
    }
    if (method === "state_getStorageAt") return entries.get((params as string[])[0]!) ?? null;
    throw new Error(`unexpected ${method}`);
  };
  (rpc as any).batch = async (calls: { method: string; params: unknown[] }[]) => {
    for (const c of calls) if (c.method !== "state_getStorageAt") throw new Error(`unexpected ${c.method}`);
    return calls.map((c) => entries.get((c.params as string[])[0]!) ?? null);
  };
  return rpc;
}

describe.skipIf(!metadataFile)("storage reader against chain-produced key vectors", () => {
  const runtime = makeRuntime(readFileSync(`${discovery}${metadataFile}`, "utf8").trim(), fixture.specVersion);
  const maps = fixture.vectors.filter((v: any) => v.key);
  const plains = fixture.vectors.filter((v: any) => v.raw);
  const bare = new StorageReader(runtime, undefined as never);
  const entries = new Map<string, string>([
    ...maps.map((v: any) => [v.key, "0x00"] as [string, string]), // key vectors: only the key is asserted
    ...plains.map((v: any) => [bare.key(v.pallet, v.item, [], true), v.raw] as [string, string]),
  ]);
  const reader = new StorageReader(runtime, stubRpc(entries));

  it("derives exactly the key the chain produced, for single, enum and multi-part keys", () => {
    expect(maps.length).toBeGreaterThanOrEqual(8);
    for (const v of maps) {
      const args = Array.isArray(v.parts) ? v.parts : [v.parts];
      expect(reader.key(v.pallet, v.item, args), `${v.pallet}.${v.item}`).toBe(v.key);
    }
    const twoPart = maps.filter((v: any) => Array.isArray(v.parts));
    expect(twoPart.length).toBeGreaterThanOrEqual(2);
    expect(maps.some((v: any) => v.parts === "TextGeneration")).toBe(true);
  });

  it("recovers the key parts from a storage key", () => {
    for (const v of maps) expect(reader.decodeKey(v.pallet, v.item, v.key)).toEqual(v.parts);
  });

  it("enumerates a map and decodes its values", async () => {
    const v = maps.find((x: any) => x.pallet === "modelRegistry" && x.item === "modelsByTaskType");
    const rows = await reader.list(v.pallet, v.item);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.key).toBe(v.key);
    expect(reader.decodeKey(v.pallet, v.item, rows[0]!.key)).toBe("TextGeneration");
  });

  it("reads a plain value by its derived key", async () => {
    const v = plains.find((x: any) => x.pallet === "minerStaking");
    expect(await reader.get(v.pallet, v.item)).toBe(v.value);
  });

  it("decodes primitive SCALE bytes little-endian, never as a hex value", () => {
    for (const v of plains) {
      expect(reader.decode(v.pallet, v.item, v.raw).toJSON(), v.pallet).toEqual(v.value);
    }
    // d4 20 00 00 is 8404; read as a hex "value" it would be 3,556,767,744.
    const totalMiners = plains.find((x: any) => x.item === "totalMiners");
    expect(totalMiners.raw).toMatch(/^0x[0-9a-f]{8}$/);
    expect(totalMiners.value).toBe(Number.parseInt([...totalMiners.raw.slice(2).match(/../g)!].reverse().join(""), 16));
    // A 16-byte u128 stays an exact integer: canonical hex equal to the little-endian bytes.
    const paid = plains.find((x: any) => x.item === "totalMinerPaid");
    const le = BigInt("0x" + [...paid.raw.slice(2).match(/../g)!].reverse().join(""));
    expect(BigInt(paid.value)).toBe(le);
    expect(paid.value).toMatch(/^0x0{10,}/); // a sane token total (~7.9M FLOP), not a byte-swapped giant
  });

  it("refuses keys it cannot derive rather than guessing", () => {
    expect(() => reader.key("minerStaking", "miners", ["not-an-address"])).toThrow();
    expect(() => reader.key("nope", "missing", [])).toThrow(/not in this runtime/);
  });
});
