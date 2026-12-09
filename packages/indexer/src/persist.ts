/**
 * Persist one decoded finalized block.
 *
 * Everything a block produces is written in a single transaction:
 *  - the raw rolling window (extrinsics, events, transfers),
 *  - the compute-native history from `extractCompute` (channels and their
 *    lifecycle events, settlements, offers and their uses, models, disputes,
 *    rewards, slashing, voucher issuance).
 *
 * Two invariants make it safe to persist blocks in any order and more than once:
 *  - every event-derived row is keyed by (height, event_index) with
 *    on-conflict-do-nothing, so a re-run inserts nothing;
 *  - counters are folded only from rows this call actually inserted, and
 *    channel state is merged under a row lock with newest-event-wins rules.
 */
import type pg from "pg";
import {
  blockSummary,
  extractCompute,
  foldAgentIdentities,
  type FoldEvent,
  foldAgentSessions,
  mergeChannel,
  planck,
  type ChannelState,
  type ParsedBlock,
} from "@sentinel-explorer/core";
import type { Ctx } from "./context";

/**
 * Insert plain-object rows; `onConflict` is the `on conflict …` clause.
 *
 * Rows are grouped by their key set and inserted with an explicit column
 * list, so columns a row does not mention take their table default (a bare
 * `select * from json_populate_recordset(...)` would write NULL over every
 * default). When `key` is given, rows that collide on it are merged first —
 * later non-null values win — because one statement may not touch the same
 * row twice.
 */
export async function upsert(
  client: pg.PoolClient,
  table: string,
  rows: Record<string, unknown>[],
  onConflict = "on conflict do nothing",
  returning = "",
  key?: (row: Record<string, unknown>) => string,
): Promise<Record<string, any>[]> {
  if (!rows.length) return [];
  let source = rows;
  if (key) {
    const merged = new Map<string, Record<string, unknown>>();
    for (const row of rows) {
      const id = key(row);
      const previous = merged.get(id);
      if (!previous) merged.set(id, { ...row });
      else for (const [k, v] of Object.entries(row)) if (v !== null && v !== undefined) previous[k] = v;
    }
    source = [...merged.values()];
  }
  const groups = new Map<string, { keys: string[]; rows: Record<string, unknown>[] }>();
  for (const row of source) {
    const keys = Object.keys(row).filter((k) => row[k] !== undefined).sort();
    const signature = keys.join(",");
    const group = groups.get(signature) ?? { keys, rows: [] };
    group.rows.push(row);
    groups.set(signature, group);
  }
  const out: Record<string, any>[] = [];
  for (const group of groups.values()) {
    const columns = group.keys.map((k) => `"${k}"`).join(", ");
    const text = `insert into ${table} (${columns}) select ${columns} from json_populate_recordset(null::${table}, $1::json) ${onConflict} ${returning}`;
    out.push(...((await client.query(text, [JSON.stringify(group.rows)])).rows as Record<string, any>[]));
  }
  return out;
}

const chunk = <T>(xs: T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** Channel state as stored columns. */
const channelRow = (c: ChannelState): Record<string, unknown> => ({
  channel_id: c.channelId,
  kind: c.kind,
  payer: c.payer,
  provider: c.provider,
  escrow_planck: c.escrowPlanck,
  opened_height: c.openedHeight,
  opened_at: c.openedAt,
  opened_ext_index: c.openedExtIndex,
  open_method: c.openMethod,
  measured_root: c.measuredRoot,
  model_hash: c.modelHash,
  precision: c.precision,
  agent_key: c.agentKey,
  enclave_key: c.enclaveKey,
  max_turns: c.maxTurns,
  max_duration_blocks: c.maxDurationBlocks,
  reattest_every: c.reattestEvery,
  settlement_class: c.settlementClass,
  fee_profile: c.feeProfile,
  assurance_class: c.assuranceClass,
  offer_key: c.offerKey,
  offer_nonce: c.offerNonce,
  offer_expiry_block: c.offerExpiryBlock,
  calibration: c.calibration,
  forward: c.forward,
  ack_deadline_block: c.ackDeadlineBlock,
  status: c.status,
  status_height: c.statusAt?.[0] ?? null,
  status_event_index: c.statusAt?.[1] ?? null,
  refund_reason: c.refundReason,
  closed_height: c.closedHeight,
  closed_at: c.closedAt,
  settlement_kind: c.settlementKind,
  final_root: c.finalRoot,
  settlement_posted_height: c.settlementPostedHeight,
  challenge_end_block: c.challengeEndBlock,
  aggregate_gn: c.aggregateGn,
  cooperative: c.cooperative,
  cert_commitment: c.certCommitment,
  turns_committed: c.turnsCommitted,
});

const CHANNEL_COLUMNS = "channel_id, kind, payer, provider, escrow_planck, opened_height, opened_at, opened_ext_index, open_method, measured_root, model_hash, precision, agent_key, enclave_key, max_turns, max_duration_blocks, reattest_every, settlement_class, fee_profile, assurance_class, offer_key, offer_nonce, offer_expiry_block, calibration, forward, ack_deadline_block, status, status_height, status_event_index, refund_reason, closed_height, closed_at, settlement_kind, final_root, settlement_posted_height, challenge_end_block, aggregate_gn, cooperative, cert_commitment, turns_committed";

const rowToChannel = (r: Record<string, any>): ChannelState =>
  ({
    channelId: r.channel_id, kind: r.kind, payer: r.payer, provider: r.provider, escrowPlanck: planck(r.escrow_planck) ?? r.escrow_planck,
    escrowAt: null, openedHeight: r.opened_height === null ? null : Number(r.opened_height), openedAt: r.opened_at, openedExtIndex: r.opened_ext_index,
    openMethod: r.open_method, measuredRoot: r.measured_root, modelHash: r.model_hash, precision: r.precision, agentKey: r.agent_key,
    enclaveKey: r.enclave_key, maxTurns: r.max_turns, maxDurationBlocks: r.max_duration_blocks, reattestEvery: r.reattest_every,
    settlementClass: r.settlement_class, feeProfile: r.fee_profile, assuranceClass: r.assurance_class, offerKey: r.offer_key,
    offerNonce: r.offer_nonce, offerExpiryBlock: r.offer_expiry_block === null ? null : Number(r.offer_expiry_block), calibration: r.calibration,
    forward: r.forward, ackDeadlineBlock: r.ack_deadline_block === null ? null : Number(r.ack_deadline_block), status: r.status,
    statusAt: r.status_height === null ? null : [Number(r.status_height), r.status_event_index ?? 0], refundReason: r.refund_reason,
    closedHeight: r.closed_height === null ? null : Number(r.closed_height), closedAt: r.closed_at, settlementKind: r.settlement_kind,
    finalRoot: r.final_root, settlementPostedHeight: r.settlement_posted_height === null ? null : Number(r.settlement_posted_height),
    challengeEndBlock: r.challenge_end_block === null ? null : Number(r.challenge_end_block), aggregateGn: planck(r.aggregate_gn) ?? r.aggregate_gn,
    cooperative: r.cooperative, certCommitment: r.cert_commitment, turnsCommitted: r.turns_committed,
  }) as ChannelState;

export type PersistResult = { newComputeEvents: number; newChannels: number; newSettlements: number; newOffers: number };

/** A compute-events row as returned by the insert (database column names). */
type InsertedRow = { height: string | number; event_index: number; time: Date | null; section: string; method: string; channel_id: string | null };

/** Column names → the event shape the fold functions take. */
const toFoldEvent = (r: InsertedRow): FoldEvent => ({
  height: Number(r.height), eventIndex: r.event_index, time: r.time, section: r.section, method: r.method,
  data: (r as unknown as { data: Record<string, unknown> }).data,
});

export async function persistBlock(ctx: Ctx, p: ParsedBlock): Promise<PersistResult> {
  const x = await extractCompute(p, { genesis: ctx.genesis, campaignInstruments: ctx.campaignInstruments() });
  const client = await ctx.pool.connect();
  try {
    await client.query("begin");
    const iso = (d: Date | null) => (d ? d.toISOString() : null);

    // — raw rolling window —
    const summary = blockSummary(p);
    await upsert(
      client, "blocks",
      [{
        height: p.height, hash: p.hash, parent_hash: p.parentHash, state_root: p.stateRoot, extrinsics_root: p.extrinsicsRoot,
        timestamp_ms: p.timestampMs, time: iso(p.time), spec_version: p.specVersion, extrinsic_count: p.extrinsics.length,
        event_count: p.events.length, fees_planck: summary.feesPlanck, tips_planck: summary.tipsPlanck, transfers: summary.transfers, signers: summary.signers,
      }],
    );
    // The hour's aggregates are recomputed from the kept tables once this block is in.
    if (p.time) await client.query(`insert into dirty_hours (hour) values (date_trunc('hour', $1::timestamptz)) on conflict (hour) do nothing`, [p.time]);
    for (const rows of chunk(p.extrinsics, 500)) {
      await upsert(client, "extrinsics", rows.map((e) => ({
        height: p.height, ext_index: e.extIndex, block_hash: p.hash, section: e.section, method: e.method, is_signed: e.isSigned,
        signer: e.signer, signer_pubkey: e.signerPubkey, tip: e.tip, args: e.args, nested: e.nested, success: e.success, error: e.error,
      })));
    }
    for (const rows of chunk(p.events, 1000)) {
      await upsert(client, "events", rows.map((e) => ({
        height: p.height, event_index: e.eventIndex, block_hash: p.hash, section: e.section, method: e.method, phase: e.phase,
        ext_index: e.extIndex, data: e.data,
      })));
    }
    await upsert(client, "transfers", x.transfers.map((t) => ({ height: t.height, event_index: t.eventIndex, time: iso(t.time), from_address: t.fromAddress, to_address: t.toAddress, amount_planck: t.amountPlanck })));

    // — compute history: evidence log first; the returned rows are the only input to counters —
    const insertedRows = await upsert(
      client, "compute_events",
      x.computeEvents.map((e) => ({
        height: e.height, event_index: e.eventIndex, block_hash: e.blockHash, time: iso(e.time), section: e.section, method: e.method,
        channel_id: e.channelId, provider: e.provider, payer: e.payer, ext_index: e.extIndex, ext_signer: e.extSigner, data: e.data,
      })),
      "on conflict do nothing",
      "returning height, event_index, time, section, method, channel_id, provider, payer, data",
    ) as unknown as InsertedRow[];
    const inserted: FoldEvent[] = insertedRows.map(toFoldEvent);

    const newSettlements = await upsert(
      client, "settlements",
      x.settlements.map((s) => ({
        channel_id: s.channelId, kind: s.kind, field: s.field, amount_planck: s.amountPlanck, counterparty: s.counterparty,
        height: s.height, event_index: s.eventIndex, time: iso(s.time), section: s.section, method: s.method, ext_index: s.extIndex,
      })),
      "on conflict do nothing",
      "returning id",
    );

    // — channels: merge under row locks, then write the merged rows —
    let newChannels = 0;
    if (x.channels.size) {
      const ids = [...x.channels.keys()];
      const stored = new Map<string, Record<string, any>>();
      for (const group of chunk(ids, 500)) {
        const res = await client.query(`select ${CHANNEL_COLUMNS} from compute_channels where channel_id = any($1::text[]) order by channel_id for update`, [group]);
        for (const row of res.rows) stored.set(row.channel_id, row);
      }
      const merged = [...x.channels.values()].map((incoming) => mergeChannel(stored.has(incoming.channelId) ? rowToChannel(stored.get(incoming.channelId)!) : null, incoming));
      for (const rows of chunk(merged, 500)) {
        const written = await upsert(
          client, "compute_channels", rows.map(channelRow),
          `on conflict (channel_id) do update set ${CHANNEL_COLUMNS.split(", ").filter((c) => c !== "channel_id").map((c) => `${c} = excluded.${c}`).join(", ")}, updated_at = now()`,
          "returning (xmax = 0) as inserted",
        );
        newChannels += written.filter((r) => r.inserted).length;
      }
      // Evidence registrations are counted from the rows inserted above, never from the block's view.
      const evidence = new Map<string, number>();
      for (const ev of insertedRows) if (ev.method === "SessionEvidenceRegistered" && ev.channel_id) evidence.set(ev.channel_id, (evidence.get(ev.channel_id) ?? 0) + 1);
      for (const [channelId, n] of evidence) await client.query(`update compute_channels set evidence_count = evidence_count + $2 where channel_id = $1`, [channelId, n]);
    }

    // — offers read on chain, and every on-chain use of an offer —
    const newOffers = await upsert(
      client, "compute_offers",
      x.offers.map((o) => ({
        offer_key: o.offerKey, kind: o.kind, provider: o.provider, model_hash: o.modelHash, precision_index: o.precisionIndex, precision: o.precision,
        enclave_key: o.enclaveKey, min_escrow_planck: o.minEscrowPlanck, max_turns: o.maxTurns, max_duration_blocks: o.maxDurationBlocks,
        reattest_every: o.reattestEvery, capacity_hint: o.capacityHint, expiry_block: o.expiryBlock, nonce: o.nonce, fee_profile: o.feeProfile,
        forward: o.forward, payload: o.payload, signature_hex: o.signatureHex, signature_valid: o.signatureValid,
        signature_method: o.signatureMethod, acceptance_valid: o.acceptanceValid, source: o.source, first_source: o.source,
        first_seen_height: o.firstSeenHeight, last_seen_height: o.lastSeenHeight,
      })),
      `on conflict (offer_key) do update set
         last_seen_height = greatest(compute_offers.last_seen_height, excluded.last_seen_height),
         first_seen_height = least(coalesce(compute_offers.first_seen_height, excluded.first_seen_height), excluded.first_seen_height),
         last_seen_at = now(),
         signature_valid = coalesce(compute_offers.signature_valid, excluded.signature_valid),
         signature_method = coalesce(compute_offers.signature_method, excluded.signature_method),
         signature_hex = coalesce(compute_offers.signature_hex, excluded.signature_hex),
         acceptance_valid = coalesce(excluded.acceptance_valid, compute_offers.acceptance_valid),
         source = case when compute_offers.source = excluded.source then compute_offers.source else 'both' end`,
      "returning (xmax = 0) as inserted",
      (r) => String(r.offer_key),
    );
    await upsert(
      client, "offer_uses",
      x.offerUses.map((u) => ({ offer_key: u.offerKey, channel_id: u.channelId, height: u.height, ext_index: u.extIndex, time: iso(u.time), outcome: u.outcome, error: u.error })),
    );

    // — participants —
    await upsert(
      client, "providers",
      [...x.accounts.entries()].map(([address, a]) => ({ address, first_seen_height: a.firstHeight, last_seen_height: p.height })),
      `on conflict (address) do update set
         first_seen_height = least(coalesce(providers.first_seen_height, excluded.first_seen_height), excluded.first_seen_height),
         last_seen_height = greatest(coalesce(providers.last_seen_height, excluded.last_seen_height), excluded.last_seen_height)`,
      "",
      (r) => String(r.address),
    );
    await upsert(
      client, "provider_models",
      x.providerModels.map((m) => ({ provider: m.provider, model_hash: m.modelHash, gpu_model: m.gpuModel, vram_gb: m.vramGb, tee_type: m.teeType, status: m.status, registered_height: m.registeredHeight, updated_height: m.updatedHeight })),
      `on conflict (provider, model_hash) do update set
         gpu_model = coalesce(excluded.gpu_model, provider_models.gpu_model),
         vram_gb = coalesce(excluded.vram_gb, provider_models.vram_gb),
         tee_type = coalesce(excluded.tee_type, provider_models.tee_type),
         status = coalesce(excluded.status, provider_models.status),
         registered_height = coalesce(provider_models.registered_height, excluded.registered_height),
         updated_height = greatest(provider_models.updated_height, excluded.updated_height)`,
      "",
      (r) => `${r.provider}:${r.model_hash}`,
    );
    await upsert(
      client, "models",
      x.modelEvents.map((m) => ({ model_hash: m.modelHash, registry_name: m.registryName, registry_version: m.version, publisher: m.publisher, registered_height: m.registeredHeight, verified_height: m.verifiedHeight, deprecated_height: m.deprecatedHeight, revoked_height: m.revokedHeight })),
      `on conflict (model_hash) do update set
         registry_name = coalesce(excluded.registry_name, models.registry_name),
         registry_version = coalesce(excluded.registry_version, models.registry_version),
         publisher = coalesce(excluded.publisher, models.publisher),
         registered_height = coalesce(models.registered_height, excluded.registered_height),
         verified_height = coalesce(models.verified_height, excluded.verified_height),
         deprecated_height = coalesce(models.deprecated_height, excluded.deprecated_height),
         revoked_height = coalesce(models.revoked_height, excluded.revoked_height)`,
      "",
      (r) => String(r.model_hash),
    );
    await upsert(
      client, "agent_sessions",
      [...foldAgentSessions(inserted).values()].map((s) => ({
        owner: s.owner, delegate: s.delegate, created_height: s.createdHeight, created_at: iso(s.createdAt), spending_cap_planck: s.spendingCapPlanck,
        per_tx_limit_planck: s.perTxLimitPlanck, daily_cap_planck: s.dailyCapPlanck, expires_at_block: s.expiresAtBlock, calls_executed: s.calls,
        spent_planck: s.spentPlanck, status: s.status, status_height: s.statusAt?.[0] ?? null, last_height: s.lastHeight,
      })),
      `on conflict (owner, delegate) do update set
         created_height = coalesce(agent_sessions.created_height, excluded.created_height),
         created_at = coalesce(agent_sessions.created_at, excluded.created_at),
         spending_cap_planck = coalesce(agent_sessions.spending_cap_planck, excluded.spending_cap_planck),
         per_tx_limit_planck = coalesce(agent_sessions.per_tx_limit_planck, excluded.per_tx_limit_planck),
         daily_cap_planck = coalesce(agent_sessions.daily_cap_planck, excluded.daily_cap_planck),
         expires_at_block = coalesce(agent_sessions.expires_at_block, excluded.expires_at_block),
         calls_executed = agent_sessions.calls_executed + excluded.calls_executed,
         spent_planck = agent_sessions.spent_planck + excluded.spent_planck,
         status = case when excluded.status is null then agent_sessions.status
                       when agent_sessions.status is null or excluded.status_height >= agent_sessions.status_height then excluded.status
                       else agent_sessions.status end,
         status_height = greatest(coalesce(agent_sessions.status_height, 0), coalesce(excluded.status_height, 0)),
         last_height = greatest(agent_sessions.last_height, excluded.last_height)`,
      "",
      (r) => `${r.owner}:${r.delegate}`,
    );
    await upsert(
      client, "agent_identities",
      [...foldAgentIdentities(inserted).values()].map((a) => ({
        agent_id: a.agentId, owner: a.owner, name: a.name, did: a.did, agent_type: a.agentType, status: a.status, verified_by: a.verifiedBy,
        verified_height: a.verifiedHeight, reputation_score: a.reputationScore, tasks_completed: a.tasksCompleted, task_failures: a.taskFailures,
        task_volume_planck: a.taskVolumePlanck, registered_height: a.registeredHeight, updated_height: a.updatedHeight,
      })),
      `on conflict (agent_id) do update set
         owner = coalesce(excluded.owner, agent_identities.owner),
         name = coalesce(excluded.name, agent_identities.name),
         did = coalesce(excluded.did, agent_identities.did),
         agent_type = coalesce(excluded.agent_type, agent_identities.agent_type),
         status = coalesce(excluded.status, agent_identities.status),
         verified_by = coalesce(excluded.verified_by, agent_identities.verified_by),
         verified_height = coalesce(excluded.verified_height, agent_identities.verified_height),
         reputation_score = coalesce(excluded.reputation_score, agent_identities.reputation_score),
         tasks_completed = agent_identities.tasks_completed + excluded.tasks_completed,
         task_failures = agent_identities.task_failures + excluded.task_failures,
         task_volume_planck = agent_identities.task_volume_planck + excluded.task_volume_planck,
         registered_height = coalesce(agent_identities.registered_height, excluded.registered_height),
         updated_height = greatest(agent_identities.updated_height, excluded.updated_height)`,
      "",
      (r) => String(r.agent_id),
    );

    // — money that is not inference revenue, and disputes —
    await upsert(client, "reward_records", x.rewards.map((r) => ({ kind: r.kind, recipient: r.recipient, amount_planck: r.amountPlanck, gn_contribution: r.gnContribution, height: r.height, event_index: r.eventIndex, time: iso(r.time), detail: r.detail })));
    await upsert(client, "slashing_records", x.slashing.map((r) => ({ scope: r.scope, subject: r.subject, channel_id: r.channelId, reason: r.reason, amount_planck: r.amountPlanck, blacklisted: r.blacklisted, height: r.height, event_index: r.eventIndex, time: iso(r.time), method: r.method })));
    await upsert(client, "voucher_records", x.vouchers.map((v) => ({ instrument: v.instrument, beneficiary: v.beneficiary, amount_planck: v.amountPlanck, height: v.height, event_index: v.eventIndex, time: iso(v.time) })));
    await upsert(client, "disputes", x.disputeOpens.map((d) => ({ channel_id: d.channelId, opened_height: d.openedHeight, opened_at: iso(d.openedAt), challenger: d.challenger, contested_turn: d.contestedTurn, bisections: 0, status: "open", status_height: d.openedHeight })));
    for (const u of x.disputeUpdates) {
      if (u.status === null && !u.bisection) continue;
      const open = await client.query(`select channel_id, opened_height, status, status_height from disputes where channel_id = $1 order by opened_height desc limit 1 for update`, [u.channelId]);
      const row = open.rows[0];
      if (!row) {
        // Fraud can be upheld without a formal dispute having been opened.
        if (u.status) {
          await upsert(client, "disputes", [{ channel_id: u.channelId, opened_height: u.height, opened_at: iso(u.time), challenger: null, contested_turn: null, bisections: 0, status: u.status, status_height: u.height, resolved_height: u.height }]);
        }
        continue;
      }
      if (u.height < Number(row.status_height)) continue; // an older block cannot override a newer resolution
      await client.query(
        `update disputes set bisections = bisections + $4, status = coalesce($3, status), status_height = $5,
           resolved_height = case when $3::text is null then resolved_height else $5::bigint end
         where channel_id = $1 and opened_height = $2`,
        [u.channelId, row.opened_height, u.status, u.bisection ? 1 : 0, u.height],
      );
    }

    // A block that landed covers any gap it fell inside.
    await client.query(`delete from ingestion_gaps where from_height <= $1 and to_height >= $1`, [p.height]);
    await client.query("commit");
    return { newComputeEvents: inserted.length, newChannels, newSettlements: newSettlements.length, newOffers: newOffers.filter((r) => r.inserted).length };
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
