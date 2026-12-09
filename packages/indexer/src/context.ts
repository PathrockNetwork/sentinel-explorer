/** Shared handles for the indexer's loops. */
import type { DbClient, JsonRpc, SubstrateChain } from "@sentinel-explorer/core";

export type Ctx = DbClient & {
  rpc: JsonRpc;
  chain: SubstrateChain;
  /** A separate, small request budget for storage snapshots, so they never
   *  compete with the follower for tokens (and never slow ingestion down). */
  slowRpc: JsonRpc;
  slowChain: SubstrateChain;
  log: (msg: string, extra?: Record<string, unknown>) => void;
  stopping: () => boolean;
  /** Newest block ingested by the follower, and the chain's finalized height. */
  head: () => number | null;
  finalized: () => number;
  genesis: string;
  /** Instrument ids of the on-chain voucher campaign; empty until the first chain snapshot. */
  campaignInstruments: () => ReadonlySet<string>;
};

/** Sleep that returns early on shutdown, so stopping never waits on a timer. */
export const sleep = async (ms: number, stopping: () => boolean = () => false): Promise<void> => {
  const end = Date.now() + ms;
  while (Date.now() < end && !stopping()) await new Promise<void>((r) => setTimeout(r, Math.min(250, Math.max(0, end - Date.now()))));
};

/** The follower counts as caught up within this many blocks of finalized. */
export const CAUGHT_UP_BLOCKS = 10;

export const caughtUp = (ctx: Ctx): boolean => {
  const h = ctx.head();
  return h !== null && ctx.finalized() - h <= CAUGHT_UP_BLOCKS;
};
