import Fastify from "fastify";
import { describe, expect, it, vi } from "vitest";
import { registerRoutes, type Deps } from "../src/routes";

const address = "5E1zCVL5CXLoqM2R8ara1ZG96yeMbchNHTeRnKdTgtgVShD3";

describe("account activity during a balance RPC outage", () => {
  it("serves indexed records independently and distinguishes unavailable balances from absent accounts", async () => {
    const call = vi.fn().mockRejectedValue(new Error("HTTP 429"));
    let received = 1;
    const pool = {
      async query(sql: string) {
        if (sql.includes("as payer_channels")) return { rows: [{ payer_channels: 0, provider_channels: 0 }] };
        if (sql.includes("from transfers")) return { rows: [{ sent: 0, received }] };
        return { rows: [] };
      },
    };
    const app = Fastify();
    registerRoutes(app, { rpc: { call }, pool } as unknown as Deps);
    const path = "/api/v1/accounts/" + address;
    try {
      const activity = await app.inject(path + "?view=activity");
      expect(activity.statusCode).toBe(200);
      expect(activity.json()).toMatchObject({ indexed: true, balance: null, transfers: { received: 1 } });
      expect(call).not.toHaveBeenCalled();

      const combined = await app.inject(path);
      expect(combined.statusCode).toBe(200);
      expect(combined.json().balance).toMatchObject({ free_planck: null, nonce: null, read_at_height: null });
      expect((await app.inject(path + "/balance")).statusCode).toBe(503);

      received = 0;
      expect((await app.inject(path)).statusCode).toBe(503);
    } finally { await app.close(); }
  });
});
