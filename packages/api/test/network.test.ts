import { afterEach, expect, it, vi } from "vitest";
import Fastify from "fastify";
import { JsonRpc } from "@sentinel-explorer/core";
import { registerNetworkRoutes } from "../src/network";
import type pg from "pg";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

it("marks an RPC healthy only when it serves the expected chain identity", async () => {
  vi.stubEnv("RPC_URLS", "https://rpc.example.org");
  vi.spyOn(JsonRpc.prototype, "batch").mockImplementation(
    async (calls: { method: string }[]) =>
      calls.map((c) => (c.method === "system_chain" ? "FLOP Testnet" : "0x" + "ab".repeat(32))),
  );
  vi.spyOn(JsonRpc.prototype, "call").mockResolvedValue("0x" + "cd".repeat(32) as never);
  const app = Fastify();
  registerNetworkRoutes(app, {
    pool: { query: async () => ({ rows: [] }) } as unknown as pg.Pool,
    rpc: new JsonRpc(["https://rpc.example.org"], 10),
  });
  try {
    const res = await app.inject("/api/v1/endpoints");
    expect(res.json().endpoints[0]).toMatchObject({ healthy: true, error: null });
  } finally {
    await app.close();
  }
});

it("reports an endpoint unhealthy when it names a different chain", async () => {
  vi.stubEnv("RPC_URLS", "https://rpc.example.org");
  vi.spyOn(JsonRpc.prototype, "batch").mockResolvedValue(["Other Testnet", "0x" + "ab".repeat(32)] as never);
  vi.spyOn(JsonRpc.prototype, "call").mockResolvedValue("0x" + "cd".repeat(32) as never);
  const app = Fastify();
  registerNetworkRoutes(app, {
    pool: { query: async () => ({ rows: [] }) } as unknown as pg.Pool,
    rpc: new JsonRpc(["https://rpc.example.org"], 10),
  });
  try {
    const res = await app.inject("/api/v1/endpoints");
    expect(res.json().endpoints[0]).toMatchObject({ healthy: false, error: null });
  } finally {
    await app.close();
  }
});
