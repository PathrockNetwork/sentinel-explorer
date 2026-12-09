/**
 * Chain-state snapshots: what only storage can tell us.
 *
 * Events show what happened in a block; storage shows the current state of
 * things that were registered earlier — models, miner stakes, validator sets,
 * agent identities, protocol totals and the voucher campaign. Each item is
 * re-read on its own cadence through a separate, small RPC budget so the
 * follower is never starved. Large maps are swept with a stored cursor, a
 * bounded page per tick, always at one fixed block per pass for consistency.
 */
import { METRICS, type StorageEntry } from "@sentinel-explorer/core";
import { sleep, type Ctx } from "./context";
import { upsert } from "./persist";

type SweepState = { after: string | null; at: string | null; finishedAt: number | null; total: number };

const sweepState = async (ctx: Ctx, name: string): Promise<SweepState> => {
  const { rows } = await ctx.pool.query<{ meta: SweepState | null }>(`select meta from collector_checkpoints where name = $1`, [name]);
  return rows[0]?.meta ?? { after: null, at: null, finishedAt: null, total: 0 };
};

/**
 * Advance one bounded page of a map sweep. A full pass reads at one block
 * hash; when the map is exhausted the pass is recorded and the next starts
 * after `intervalMs`.
 */
async function sweep(
  ctx: Ctx,
  name: string,
  pallet: string,
  item: string,
  apply: (entries: StorageEntry[]) => Promise<void>,
  opts: { page: number; intervalMs: number },
): Promise<void> {
  const state = await sweepState(ctx, name);
  if (state.finishedAt !== null && Date.now() - state.finishedAt < opts.intervalMs) return;
  const at = state.at ?? (await ctx.slowRpc.call<string>("chain_getBlockHash", [ctx.finalized()]));
  const reader = await ctx.slowChain.storage();
  const { entries, next } = await reader.page(pallet, item, { count: opts.page, after: state.after, at });
  await apply(entries);
  const done = next === null;
  const fresh: SweepState = done
    ? { after: null, at: null, finishedAt: Date.now(), total: 0 }
    : { after: next, at, finishedAt: null, total: state.total + entries.length };
  await ctx.pool.query(
    `insert into collector_checkpoints (name, last_value, meta, updated_at) values ($1, $2, $3, now())
     on conflict (name) do update set last_value = excluded.last_value, meta = excluded.meta, updated_at = now()`,
    [name, String(ctx.finalized()), JSON.stringify(fresh)],
  );
  if (done) ctx.log(`snapshot pass complete`, { name, entries: state.total + entries.length });
}

/** Run `fn` at most once per `intervalMs`; records the last run and last error. */
export async function every(ctx: Ctx, name: string, intervalMs: number, fn: () => Promise<void>): Promise<boolean> {
  const { rows } = await ctx.pool.query<{ meta: { lastRun?: number; error?: string } | null }>(`select meta from collector_checkpoints where name = $1`, [name]);
  const meta = rows[0]?.meta;
  if (meta?.lastRun && Date.now() - meta.lastRun < intervalMs) return false;
  try {
    await fn();
    await ctx.pool.query(
      `insert into collector_checkpoints (name, last_value, meta, updated_at) values ($1, now()::text, jsonb_build_object('lastRun', $2::bigint), now())
       on conflict (name) do update set last_value = excluded.last_value, meta = coalesce(collector_checkpoints.meta, '{}'::jsonb) || jsonb_build_object('lastRun', $2::bigint), updated_at = now()`,
      [name, Date.now()],
    );
    return true;
  } catch (err) {
    const message = (err as Error).message;
    await ctx.pool.query(
      `insert into collector_checkpoints (name, last_value, meta, updated_at) values ($1, '', jsonb_build_object('lastRun', $2::bigint, 'error', $3::text), now())
       on conflict (name) do update set meta = coalesce(collector_checkpoints.meta, '{}'::jsonb) || jsonb_build_object('lastRun', $2::bigint, 'error', $3::text), updated_at = now()`,
      [name, Date.now(), message.slice(0, 300)],
    );
    ctx.log("collector failed", { name, err: message.slice(0, 200) });
    return false;
  }
}

/** Campaign instrument ids and protocol totals: read before ingestion starts. */
export async function initialChainSnapshot(ctx: Ctx): Promise<void> {
  try {
    await protocolState(ctx);
  } catch (err) {
    ctx.log("initial chain snapshot failed; voucher issuance is not recorded until it succeeds", { err: (err as Error).message });
  }
}

let campaignInstruments = new Set<string>();

/** Replace the in-memory campaign instrument set from chain storage. */
export function trackCampaign(instruments: readonly string[]): void {
  campaignInstruments = new Set(instruments.map((i) => i.toLowerCase()));
}

async function protocolState(ctx: Ctx): Promise<void> {
  const height = ctx.finalized();
  const blockHash = await ctx.slowRpc.call<string>("chain_getBlockHash", [height]);
  const reader = await ctx.slowChain.storage();
  const names = [
    ["computeChannel", "totalEscrowReserved"], ["computeChannel", "totalMinerPaid"], ["computeChannel", "totalBurned"],
    ["computeChannel", "totalRefunded"], ["computeChannel", "totalGnCredited"], ["minerStaking", "totalMiners"], ["minerStaking", "totalStake"],
    ["modelRegistry", "modelCount"], ["agentIdentity", "agentCount"], ["blockRewards", "totalMinerRewards"], ["blockRewards", "totalValidatorRewards"],
    ["validators", "minimumValidatorStake"], ["validators", "currentEpoch"], ["flopSubsidy", "subsidyActive"], ["flopSubsidy", "subsidyEndBlock"],
  ] as const;
  const values = await Promise.all(names.map(async ([pallet, item]) => [`${pallet}.${item}`, await reader.get(pallet, item, [], blockHash)] as const));
  const campaign = (await reader.get("campaign", "campaign", [], blockHash)) as {
    active?: { deployment?: { instruments?: string[]; genesis?: string; environment?: string }; activatedAt?: number; expiresAt?: number };
  } | null;
  const active = campaign?.active;
  trackCampaign(active?.deployment?.instruments ?? []);
  await ctx.pool.query(
    `insert into chain_snapshots (observed_at, height, block_hash, data) values (now(), $1, $2, $3::jsonb)`,
    [height, blockHash, JSON.stringify({
      totals: Object.fromEntries(values),
      campaign: campaign ? { state: active ? "Active" : Object.keys(campaign)[0] ?? "unknown", activatedAt: active?.activatedAt ?? null, expiresAt: active?.expiresAt ?? null, instruments: active?.deployment?.instruments ?? [], genesis: active?.deployment?.genesis ?? null, environment: active?.deployment?.environment ?? null } : null,
    })],
  );
}

async function modelsSnapshot(ctx: Ctx): Promise<void> {
  const blockHash = await ctx.slowRpc.call<string>("chain_getBlockHash", [ctx.finalized()]);
  const reader = await ctx.slowChain.storage();
  const at = blockHash;
  const [registry, versions, markets, stats, roots] = await Promise.all([
    reader.list("modelRegistry", "models", { at, max: 500 }),
    reader.list("modelRegistry", "modelVersions", { at, max: 500 }),
    reader.list("modelRegistry", "marketStates", { at, max: 500 }),
    reader.list("modelRegistry", "modelStats", { at, max: 500 }),
    reader.list("modelRegistry", "measuredRoots", { at, max: 2_000 }),
  ]);
  type Registry = Record<string, any>;
  const byHash = new Map<string, Registry>(registry.map((e) => [String(reader.decodeKey("modelRegistry", "models", e.key)), e.value as Registry]));
  const versionOf = new Map(versions.map((e) => [String(reader.decodeKey("modelRegistry", "modelVersions", e.key)), e.value as Registry]));
  const marketOf = new Map(markets.map((e) => [String(reader.decodeKey("modelRegistry", "marketStates", e.key)), e.value as Registry]));
  const statsOf = new Map(stats.map((e) => [String(reader.decodeKey("modelRegistry", "modelStats", e.key)), e.value as Registry]));
  const rootsOf = new Map<string, Record<string, string>>();
  for (const e of roots) {
    const parts = reader.decodeKey("modelRegistry", "measuredRoots", e.key) as [string, string] | null;
    if (!parts) continue;
    rootsOf.set(parts[0], { ...(rootsOf.get(parts[0]) ?? {}), [String(parts[1])]: String(e.value) });
  }
  const hexText = (v: unknown): string | null => {
    if (typeof v !== "string" || !v.startsWith("0x")) return null;
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(v.slice(2).match(/../g)!.map((b) => Number.parseInt(b, 16))));
    } catch {
      return v;
    }
  };
  const client = await ctx.pool.connect();
  try {
    const rows = [...byHash.entries()].map(([modelHash, m]) => ({
      model_hash: modelHash,
      registry_name: hexText(m.modelName),
      registry_version: hexText(versionOf.get(modelHash)?.version ?? m.version),
      publisher: m.publisher ?? null,
      registry: m,
      registry_status: typeof m.status === "string" ? m.status : Object.keys(m.status ?? {})[0] ?? null,
      architecture: typeof m.architecture === "string" ? m.architecture : Object.keys(m.architecture ?? {})[0] ?? null,
      params_billion: m.paramsBillion ?? null,
      supported_precisions: m.supportedPrecisions ?? null,
      gflops_per_token: String(m.gflopsPerToken ?? ""),
      min_vram_gb: m.minVramGb ?? null,
      online_miner_count: m.onlineMinerCount ?? 0,
      avg_price_per_gflop_planck: typeof m.avgPricePerGflop === "number" ? String(m.avgPricePerGflop) : (m.avgPricePerGflop ?? null),
      avg_latency_ms: m.avgLatencyMs ?? null,
      p99_latency_ms: m.p99LatencyMs ?? null,
      task_success_rate_ppm: m.taskSuccessRate ?? null,
      total_tasks_completed: String(m.totalTasksCompleted ?? "0"),
      total_gflops_consumed: String(m.totalGflopsConsumed ?? "0"),
      market: marketOf.get(modelHash) ?? null,
      stats: statsOf.get(modelHash) ?? null,
      measured_roots: rootsOf.get(modelHash) ?? null,
      snapshot_at: new Date().toISOString(),
    }));
    await upsert(
      client, "models", rows,
      `on conflict (model_hash) do update set registry_name = excluded.registry_name, registry_version = excluded.registry_version,
         publisher = coalesce(excluded.publisher, models.publisher), registry = excluded.registry, registry_status = excluded.registry_status,
         architecture = excluded.architecture, params_billion = excluded.params_billion, supported_precisions = excluded.supported_precisions,
         gflops_per_token = excluded.gflops_per_token, min_vram_gb = excluded.min_vram_gb, online_miner_count = excluded.online_miner_count,
         avg_price_per_gflop_planck = excluded.avg_price_per_gflop_planck, avg_latency_ms = excluded.avg_latency_ms,
         p99_latency_ms = excluded.p99_latency_ms, task_success_rate_ppm = excluded.task_success_rate_ppm,
         total_tasks_completed = excluded.total_tasks_completed, total_gflops_consumed = excluded.total_gflops_consumed,
         market = excluded.market, stats = excluded.stats, measured_roots = excluded.measured_roots, snapshot_at = excluded.snapshot_at`,
      "",
      (r) => String(r.model_hash),
    );
  } finally {
    client.release();
  }
}

async function validatorsSnapshot(ctx: Ctx): Promise<void> {
  const blockHash = await ctx.slowRpc.call<string>("chain_getBlockHash", [ctx.finalized()]);
  const reader = await ctx.slowChain.storage();
  const [entries, active, consensus] = await Promise.all([
    reader.list("validators", "validators", { at: blockHash, max: 5_000 }),
    reader.get("validators", "activeValidators", [], blockHash) as Promise<string[] | null>,
    reader.get("session", "validators", [], blockHash) as Promise<string[] | null>,
  ]);
  const activeSet = new Set(active ?? []);
  const consensusSet = new Set(consensus ?? []);
  const client = await ctx.pool.connect();
  try {
    const rows = entries.map((e) => {
      const address = String(reader.decodeKey("validators", "validators", e.key));
      const v = e.value as Record<string, any>;
      return {
        address, total_stake_planck: v.totalStake ?? null, self_stake_planck: v.selfStake ?? null, delegated_stake_planck: v.delegatedStake ?? null,
        performance_score: v.performanceScore ?? null, epoch_joined: v.epochJoined ?? null, commission_rate_ppb: v.commission ?? null,
        blacklisted: v.blacklisted ?? false, active: activeSet.has(address), consensus: consensusSet.has(address), snapshot_at: new Date().toISOString(),
      };
    });
    for (const address of consensusSet) {
      if (!rows.some((r) => r.address === address)) {
        rows.push({
          address, total_stake_planck: null, self_stake_planck: null, delegated_stake_planck: null, performance_score: null, epoch_joined: null,
          commission_rate_ppb: null, blacklisted: false, active: false, consensus: true, snapshot_at: new Date().toISOString(),
        });
      }
    }
    await upsert(
      client, "validators", rows,
      `on conflict (address) do update set total_stake_planck = excluded.total_stake_planck, self_stake_planck = excluded.self_stake_planck,
         delegated_stake_planck = excluded.delegated_stake_planck, performance_score = excluded.performance_score, epoch_joined = excluded.epoch_joined,
         commission_rate_ppb = excluded.commission_rate_ppb, blacklisted = excluded.blacklisted, active = excluded.active, consensus = excluded.consensus,
         snapshot_at = excluded.snapshot_at`,
      "",
      (r) => String(r.address),
    );
    // A validator that left the sets since the last pass keeps its record but loses the flags.
    await client.query(
      `update validators set active = false, consensus = false where address <> all($1::text[]) and (active or consensus)`,
      [[...activeSet, ...consensusSet]],
    );
  } finally {
    client.release();
  }
}

export async function snapshotLoop(ctx: Ctx): Promise<void> {
  while (!ctx.stopping()) {
    let worked = false;
    try {
      worked = (await every(ctx, "chain:protocol", 10 * 60_000, () => protocolState(ctx))) || worked;
      worked = (await every(ctx, "chain:models", 15 * 60_000, () => modelsSnapshot(ctx))) || worked;
      worked = (await every(ctx, "chain:validators", 15 * 60_000, () => validatorsSnapshot(ctx))) || worked;
      // Large maps advance one bounded page per tick; a pass restarts at most every 45 minutes.
      await sweep(ctx, "chain:miners", "minerStaking", "miners", async (entries) => {
        const reader = await ctx.slowChain.storage();
        const client = await ctx.pool.connect();
        try {
          await upsert(
            client, "providers",
            entries.map((e) => {
              const v = e.value as Record<string, any>;
              return {
                address: String(reader.decodeKey("minerStaking", "miners", e.key)),
                self_stake_planck: v.selfStake ?? null, delegated_stake_planck: v.delegatedStake ?? null, commission_rate_ppb: v.commissionRate ?? null,
                is_active: v.isActive ?? null, total_rewards_earned_planck: v.totalRewardsEarned ?? null,
                registered_height: v.registeredAt ?? null, snapshot_at: new Date().toISOString(),
              };
            }),
            `on conflict (address) do update set self_stake_planck = excluded.self_stake_planck,
              delegated_stake_planck = excluded.delegated_stake_planck, commission_rate_ppb = excluded.commission_rate_ppb,
              is_active = excluded.is_active, total_rewards_earned_planck = excluded.total_rewards_earned_planck,
              registered_height = excluded.registered_height, snapshot_at = excluded.snapshot_at`,
              "",
              (r) => String(r.address),
          );
        } finally {
          client.release();
        }
      }, { page: 100, intervalMs: 45 * 60_000 });
      await sweep(ctx, "chain:calibration", "hwCalibration", "benchmarkBurstCaps", async (entries) => {
        const reader = await ctx.slowChain.storage();
        const client = await ctx.pool.connect();
        try {
          await upsert(
            client, "providers",
            entries.map((e) => {
              const v = e.value as Record<string, any>;
              return {
                address: String(reader.decodeKey("hwCalibration", "benchmarkBurstCaps", e.key)), benchmark_cap: v,
                calibration_version: v.calibrationVersion ?? null, cap_gflops_per_sec: v.capGflopsPerSec ?? null,
                assurance_tier: typeof v.assuranceTier === "string" ? v.assuranceTier : null, snapshot_at: new Date().toISOString(),
              };
            }),
            `on conflict (address) do update set benchmark_cap = excluded.benchmark_cap, calibration_version = excluded.calibration_version,
              cap_gflops_per_sec = excluded.cap_gflops_per_sec, assurance_tier = excluded.assurance_tier, snapshot_at = excluded.snapshot_at`,
              "",
              (r) => String(r.address),
          );
        } finally {
          client.release();
        }
      }, { page: 100, intervalMs: 45 * 60_000 });
      await sweep(ctx, "chain:agents", "agentIdentity", "agents", async (entries) => {
        const reader = await ctx.slowChain.storage();
        const client = await ctx.pool.connect();
        try {
          await upsert(
            client, "agent_identities",
            entries.map((e) => {
              const v = e.value as Record<string, any>;
              const text = (x: unknown) => (typeof x === "string" && /^0x/.test(x) ? Buffer.from(x.slice(2), "hex").toString("utf8") : null);
              return {
                agent_id: String(reader.decodeKey("agentIdentity", "agents", e.key)), owner: v.owner ?? null, name: text(v.name),
                did: typeof v.did === "string" ? v.did : v.did?.didString ? text(v.did.didString) : null,
                agent_type: typeof v.agentType === "string" ? v.agentType : Object.keys(v.agentType ?? {})[0] ?? null,
                status: typeof v.status === "string" ? v.status : Object.keys(v.status ?? {})[0] ?? null,
                reputation_score: v.reputationScore ?? null, tasks_completed: 0, task_failures: 0, task_volume_planck: "0",
                registered_height: v.registeredAt ?? null, updated_height: ctx.finalized(),
              };
            }),
            // Registry facts come from storage; event-derived counters are left untouched.
            `on conflict (agent_id) do update set owner = coalesce(excluded.owner, agent_identities.owner),
              name = coalesce(excluded.name, agent_identities.name), did = coalesce(excluded.did, agent_identities.did),
              agent_type = coalesce(excluded.agent_type, agent_identities.agent_type), status = coalesce(excluded.status, agent_identities.status),
              reputation_score = coalesce(excluded.reputation_score, agent_identities.reputation_score),
              registered_height = coalesce(excluded.registered_height, agent_identities.registered_height)`,
              "",
              (r) => String(r.agent_id),
          );
        } finally {
          client.release();
        }
      }, { page: 100, intervalMs: 6 * 60 * 60_000 });
    } catch (err) {
      ctx.log("snapshot error", { err: (err as Error).message });
      await sleep(15_000, ctx.stopping);
      continue;
    }
    await sleep(worked ? 1_000 : 10_000, ctx.stopping);
  }
}

/** Seed the metric definitions this indexer publishes (idempotent). */
export async function seedMetrics(ctx: Ctx): Promise<void> {
  const client = await ctx.pool.connect();
  try {
    await upsert(client, "metric_definitions", METRICS.map((m) => ({ key: m.key, version: m.version, label: m.label, description: m.description, unit: m.unit, includes: m.includes ?? null, excludes: m.excludes })));
  } finally {
    client.release();
  }
}

/** Campaign instrument ids as last read from chain storage. */
export const getCampaignInstruments = (): ReadonlySet<string> => campaignInstruments;
