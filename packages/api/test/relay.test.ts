import { afterEach, describe, expect, it, vi } from "vitest";
import Fastify from "fastify";
import type { JsonRpc } from "@sentinel-explorer/core";
import { RELAY_METHODS, registerRelayRoutes } from "../src/relay";

const apps: ReturnType<typeof Fastify>[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(apps.splice(0).map((a) => a.close()));
});

/** An app whose "node" records what it is asked and answers with a fixed value. */
function appWith(answer: unknown = "FLOP Testnet") {
  const call = vi.fn(async () => answer);
  const app = Fastify();
  apps.push(app);
  registerRelayRoutes(app, { rpc: { call } as unknown as JsonRpc });
  return { app, call };
}

describe("read-only RPC relay", () => {
  it("relays a whitelisted method and returns the node's answer with the request", async () => {
    const { app, call } = appWith({ number: "0x11" });
    const res = await app.inject("/api/v1/rpc/chain_getHeader?params=" + encodeURIComponent('["0x' + "ab".repeat(32) + '"]'));
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ method: "chain_getHeader", params: ["0x" + "ab".repeat(32)], result: { number: "0x11" } });
    expect(call).toHaveBeenCalledWith("chain_getHeader", ["0x" + "ab".repeat(32)]);
  });

  it("sends an empty parameter list when none is given", async () => {
    const { app, call } = appWith("FLOP Testnet");
    const res = await app.inject("/api/v1/rpc/system_chain");
    expect(res.statusCode).toBe(200);
    expect(res.json().result).toBe("FLOP Testnet");
    expect(call).toHaveBeenCalledWith("system_chain", []);
  });

  it("refuses anything that could change state, without forwarding it", async () => {
    const { app, call } = appWith();
    for (const method of [
      "author_submitExtrinsic", "author_submitAndWatchExtrinsic", "author_insertKey", "author_removeExtrinsic", "author_rotateKeys",
      "system_addReservedPeer", "system_removeReservedPeer", "system_addLogFilter", "system_resetLogFilter", "system_dryRun", "system_dryRunAt",
      "offchain_localStorageSet", "offchain_localStorageClear", "state_call", "state_traceBlock", "transaction_v1_broadcast", "not_a_method",
    ]) {
      const res = await app.inject(`/api/v1/rpc/${method}`);
      expect(res.statusCode, method).toBe(403);
    }
    expect(call).not.toHaveBeenCalled();
  });

  it("lists only read-only methods", () => {
    for (const m of RELAY_METHODS) {
      expect(m).not.toMatch(/submit|insert|remove|rotate|reservedpeer|logfilter|dryrun|localstorage|watch|broadcast|traceblock/i);
    }
    const { app } = appWith();
    return app.inject("/api/v1/rpc").then((res) => {
      expect(res.statusCode).toBe(200);
      expect(res.json().methods).toEqual(RELAY_METHODS);
    });
  });

  it("validates parameters before they can reach the node", async () => {
    const { app, call } = appWith();
    const bad = [
      "not json",
      JSON.stringify({ key: "0x00" }), // an object, not positional params
      JSON.stringify([[[[[[[[[1]]]]]]]]]), // too deep
      JSON.stringify([10n.toString().repeat(10).repeat(500)]), // too large
      JSON.stringify(Array.from({ length: 17 }, (_, i) => i)), // too many items
    ];
    for (const params of bad) {
      const res = await app.inject(`/api/v1/rpc/state_getStorage?params=${encodeURIComponent(params)}`);
      expect([400, 413], params.slice(0, 30)).toContain(res.statusCode);
    }
    expect(call).not.toHaveBeenCalled();
    // A null and a nested block-hash argument are fine.
    const ok = await app.inject(`/api/v1/rpc/state_getStorageAt?params=${encodeURIComponent(JSON.stringify(["0x01", null]))}`);
    expect(ok.statusCode).toBe(200);
  });

  it("reports the node's own failure instead of inventing an answer", async () => {
    const app = Fastify();
    apps.push(app);
    registerRelayRoutes(app, { rpc: { call: vi.fn(async () => { throw new Error("Client error: Invalid params"); }) } as unknown as JsonRpc });
    const res = await app.inject("/api/v1/rpc/chain_getHeader");
    expect(res.statusCode).toBe(502);
    expect(res.json()).toMatchObject({ error: "Client error: Invalid params", method: "chain_getHeader" });
  });

  it("does not return a response larger than its bound", async () => {
    const { app } = appWith("x".repeat(2 * 1024 * 1024 + 10));
    const res = await app.inject("/api/v1/rpc/state_getMetadata");
    expect(res.statusCode).toBe(413);
    expect(res.json().error).toMatch(/larger than this relay returns/);
  });
});
