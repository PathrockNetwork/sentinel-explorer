import { describe, expect, it } from "vitest";
import type { Network } from "../src/api";
import { dashboardState } from "../src/dashboardState";
const now = Date.parse("2026-10-27T00:00:00Z");
const net = { indexed_head: 30000, chain_finalized: 30000, lag_blocks: 0, blocks_indexed: 30001, earliest_indexed: 0, backfill_target: 0, indexer_updated_at: new Date(now).toISOString() } as Network;
describe("dashboard states", () => {
  it("is normal when the indexer is at the finalized head", () => expect(dashboardState(net, null, now)).toBe("normal"));
  it("treats a few blocks behind as normal while following a one-block-per-second chain", () => {
    expect(dashboardState({ ...net, lag_blocks: 1 }, null, now)).toBe("normal");
    expect(dashboardState({ ...net, lag_blocks: 10 }, null, now)).toBe("normal");
  });
  it("reports catching up only when the head lag is material", () => {
    expect(dashboardState({ ...net, lag_blocks: 11 }, null, now)).toBe("backfill");
    expect(dashboardState({ ...net, lag_blocks: 4000 }, null, now)).toBe("backfill");
  });
  it("does not claim a state from a lag it does not know", () => expect(dashboardState({ ...net, lag_blocks: null }, null, now)).toBe("normal"));
  it("surfaces request errors while preserving previously loaded data", () => expect(dashboardState(net, "failed", now)).toBe("dberror"));
  it("distinguishes loading from empty", () => { expect(dashboardState(null, null, now)).toBe("loading"); expect(dashboardState({ ...net, blocks_indexed: 0, indexed_head: null }, null, now)).toBe("empty"); });
  it("detects stale heartbeats independently of chain block timestamps", () => expect(dashboardState(net, null, now + 61000)).toBe("stopped"));
  it("reports a stopped indexer before a lagging one", () => expect(dashboardState({ ...net, lag_blocks: 500 }, null, now + 61000)).toBe("stopped"));
});
