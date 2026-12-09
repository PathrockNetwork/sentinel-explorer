import { describe, expect, it } from "vitest";
import { API_ENDPOINTS, apiPreview, apiRequestPath, filterApiEndpoints, paramPattern } from "../src/apiReference";

const byId = (id: string) => {
  const e = API_ENDPOINTS.find((x) => x.id === id);
  if (!e) throw new Error(`no endpoint ${id}`);
  return e;
};

describe("the API reference catalog", () => {
  it("lists unique ids and paths, with every category used", () => {
    const ids = API_ENDPOINTS.map((e) => e.id);
    const paths = API_ENDPOINTS.map((e) => e.path);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(paths).size).toBe(paths.length);
    const categories = new Set(API_ENDPOINTS.map((e) => e.category));
    for (const c of categories) expect(API_ENDPOINTS.some((e) => e.overview || e.category === c)).toBe(true);
    expect(API_ENDPOINTS.filter((e) => e.overview).length).toBeGreaterThan(5);
  });

  it("gives every parameter a description and unique names per endpoint", () => {
    for (const e of API_ENDPOINTS) {
      const names = (e.parameters ?? []).map((p) => p.name);
      expect(new Set(names).size, e.id).toBe(names.length);
      for (const p of e.parameters ?? []) expect(p.description.length, `${e.id}.${p.name}`).toBeGreaterThan(4);
      for (const p of e.parameters ?? []) if (p.location === "path") expect(e.path, `${e.id}.${p.name}`).toContain(`:${p.name}`);
    }
  });

  it("shows the overview endpoints first, then whole categories, and searches every field", () => {
    const overview = filterApiEndpoints("Overview", "");
    expect(overview.every((e) => e.overview)).toBe(true);
    expect(filterApiEndpoints("Sessions", "").map((e) => e.id)).toEqual(["channels", "channel", "settlements"]);
    expect(filterApiEndpoints("Overview", "slashing").map((e) => e.id)).toContain("slashing");
    expect(filterApiEndpoints("Overview", "zzzz")).toEqual([]);
  });
});

describe("request paths", () => {
  it("builds a path with validated identifiers and only non-default query values", () => {
    const r = apiRequestPath(byId("account"), { address: "5CahamFLKXZYh6FWz5Pf6H1voZsbAyPNVULMKbFqkGjEq4ms" });
    expect(r.path).toBe("/api/v1/accounts/5CahamFLKXZYh6FWz5Pf6H1voZsbAyPNVULMKbFqkGjEq4ms");
    const offers = apiRequestPath(byId("offers"), { limit: "10", state: "live", sort: "min_escrow" });
    expect(offers.path).toBe("/api/v1/offers?limit=10&sort=min_escrow"); // state equals its default: omitted
    expect(apiRequestPath(byId("channels"), { limit: "25", before: "1137918:7" }).path).toBe("/api/v1/channels?before=1137918%3A7");
  });

  it("refuses identifiers this chain does not use", () => {
    const evm = "0x" + "ab".repeat(20);
    expect(apiRequestPath(byId("account"), { address: evm })).toEqual({ error: "address must be an SS58 address." });
    expect(apiRequestPath(byId("channel"), { id: "1137918" })).toEqual({ error: "id must be a 0x-prefixed 32-byte hash." });
    expect(apiRequestPath(byId("extrinsic"), { ref: "abc" })).toEqual({ error: "ref must be <height>:<index>." });
    expect(apiRequestPath(byId("block"), { id: "1137918" }).path).toBe("/api/v1/blocks/1137918");
    expect(apiRequestPath(byId("block"), { id: "0x" + "cd".repeat(32) }).path).toBe(`/api/v1/blocks/0x${"cd".repeat(32)}`);
  });

  it("requires required parameters and checks choices", () => {
    expect(apiRequestPath(byId("offer"), { key: "" })).toEqual({ error: "key is required." });
    expect(apiRequestPath(byId("offers"), { state: "bogus" })).toEqual({ error: "state must be one of live, expired, consumed, all." });
    expect(apiRequestPath(byId("observatory-history"), { endpoint: "abc" })).toEqual({ error: "endpoint must be a number." });
  });

  it("knows the shape of each identifier kind", () => {
    expect(paramPattern("address", "/api/v1/accounts/:address")!.test("5GrwvaEF...")).toBe(false);
    expect(paramPattern("hash", "/api/v1/compute/models/:hash")!.test("0x" + "00".repeat(32))).toBe(true);
    expect(paramPattern("unknown", "/x")!).toBeNull();
  });

  it("previews long responses and keeps copying separate", () => {
    const body = Array.from({ length: 12 }, (_, i) => `{ "line": ${i} }`).join("\n");
    const preview = apiPreview(body, 7);
    expect(preview.split("\n")).toHaveLength(8);
    expect(preview.endsWith("… 5 more lines")).toBe(true);
    expect(apiPreview("{}", 7)).toBe("{}");
  });
});
