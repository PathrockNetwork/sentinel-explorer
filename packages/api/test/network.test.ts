import { afterEach, describe, expect, it, vi } from "vitest";
import Fastify from "fastify";
import { JsonRpc } from "@sentinel-explorer/core";
import { browserDirectAllowed, registerNetworkRoutes } from "../src/network";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

const PAGE = "https://sentinel.explorer.pathrocknetwork.xyz";

describe("browser-direct support, judged from an endpoint's preflight answer", () => {
  it("is false when the preflight itself fails, as the public FLOP RPC does", () => {
    expect(browserDirectAllowed(404, null, null, null, PAGE)).toBe(false);
    expect(browserDirectAllowed(403, "*", "POST", "content-type", PAGE)).toBe(false);
  });

  it("is true only when origin, method and headers are all allowed for this page", () => {
    expect(browserDirectAllowed(204, "*", "POST, GET", "content-type, accept", PAGE)).toBe(true);
    expect(browserDirectAllowed(200, PAGE, "post", "CONTENT-TYPE", PAGE)).toBe(true);
    // Any one missing piece means the browser will block the call.
    expect(browserDirectAllowed(204, "*", "GET", "content-type", PAGE)).toBe(false);
    expect(browserDirectAllowed(204, "*", "POST", "accept", PAGE)).toBe(false);
    expect(browserDirectAllowed(204, "https://other.example", "POST", "content-type", PAGE)).toBe(false);
    expect(browserDirectAllowed(204, "null", "POST", "content-type", PAGE)).toBe(false);
  });
});

const GENESIS = "0x" + "cd".repeat(32);

/** An RPC that names "FLOP Testnet" at height 16 and serves the given genesis block. */
function appFor(servesGenesis: string, indexed: { name: string; genesis: string } | null) {
  vi.stubEnv("RPC_URLS", "https://rpc.example.org");
  vi.spyOn(JsonRpc.prototype, "batch").mockResolvedValue(["FLOP Testnet", "0x" + "ab".repeat(32), servesGenesis] as never);
  vi.spyOn(JsonRpc.prototype, "call").mockResolvedValue({ number: "0x10" } as never);
  const app = Fastify();
  const pool = { query: vi.fn(async () => ({ rows: indexed ? [{ name: indexed.name, genesis_hash: indexed.genesis }] : [] })) } as never;
  registerNetworkRoutes(app, { pool, rpc: new JsonRpc(["https://rpc.example.org"], 10) });
  return app;
}

const endpoint = async (app: ReturnType<typeof Fastify>) => {
  try {
    const res = await app.inject("/api/v1/endpoints");
    expect(res.statusCode).toBe(200);
    return res.json().endpoints[0];
  } finally {
    await app.close();
  }
};

it("is healthy only when the endpoint names the indexed chain and serves its genesis block", async () => {
  const e = await endpoint(appFor(GENESIS, { name: "FLOP Testnet", genesis: GENESIS }));
  expect(e).toMatchObject({ healthy: true, genesis_matches: true, height: 16, chain: "FLOP Testnet", error: null, priority: 1 });
});

it("is not healthy when the endpoint serves another genesis, even under the right chain name", async () => {
  const e = await endpoint(appFor("0x" + "ef".repeat(32), { name: "FLOP Testnet", genesis: GENESIS }));
  expect(e).toMatchObject({ healthy: false, genesis_matches: false, height: 16 });
});

it("is not healthy under the right genesis when it names another chain", async () => {
  vi.stubEnv("RPC_URLS", "https://rpc.example.org");
  vi.spyOn(JsonRpc.prototype, "batch").mockResolvedValue(["Other Testnet", "0x" + "ab".repeat(32), GENESIS] as never);
  vi.spyOn(JsonRpc.prototype, "call").mockResolvedValue({ number: "0x10" } as never);
  const app = Fastify();
  registerNetworkRoutes(app, { pool: { query: async () => ({ rows: [{ name: "FLOP Testnet", genesis_hash: GENESIS }] }) } as never, rpc: new JsonRpc(["https://rpc.example.org"], 10) });
  try {
    expect((await app.inject("/api/v1/endpoints")).json().endpoints[0]).toMatchObject({ healthy: false, genesis_matches: true, chain: "Other Testnet" });
  } finally {
    await app.close();
  }
});

it("does not claim health when no network has been indexed yet: a name alone is not an identity", async () => {
  const e = await endpoint(appFor(GENESIS, null));
  expect(e).toMatchObject({ healthy: false, genesis_matches: null, chain: "FLOP Testnet" });
});

it("reports an unreachable endpoint as unhealthy with its error", async () => {
  vi.stubEnv("RPC_URLS", "https://rpc.example.org");
  vi.spyOn(JsonRpc.prototype, "batch").mockRejectedValue(new Error("ECONNREFUSED"));
  const app = Fastify();
  registerNetworkRoutes(app, { pool: { query: async () => ({ rows: [] }) } as never, rpc: new JsonRpc(["https://rpc.example.org"], 10) });
  try {
    const e = (await app.inject("/api/v1/endpoints")).json().endpoints[0];
    expect(e).toMatchObject({ healthy: false, latency_ms: null, height: null });
    expect(e.error).toMatch(/ECONNREFUSED/);
  } finally {
    await app.close();
  }
});
