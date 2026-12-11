/**
 * Protocol routes beyond the channel lifecycle: metrics and their meanings,
 * disputes, rewards and subsidies, voucher issuance records, slashing,
 * validators, the agent identity registry and delegated spending keys.
 *
 * Each area keeps to what the chain records. Voucher issuance is an observed
 * event, not an eligibility determination; rewards are protocol emissions, not
 * inference revenue; an agent identity is a registry entry, not proof of
 * autonomy.
 */
import type { FastifyInstance, FastifyReply } from "fastify";
import type pg from "pg";
import { METRICS, SETTLEMENT_KINDS } from "@sentinel-explorer/core";
import { HASH, SS58, amount, bad, flag, hoursOf, limitOf, missing, num, query } from "./common";

type Row = Record<string, any>;

export function registerProtocolRoutes(app: FastifyInstance, deps: { pool: pg.Pool }): void {
  const { pool } = deps;
  const q = <T extends pg.QueryResultRow = Row>(text: string, params: unknown[] = []) => pool.query<T>(text, params);
  const range = async (hours: number) => (await q(`select min(height) - 1 as lo, max(height) as hi from blocks where time >= now() - make_interval(hours => $1)`, [hours])).rows[0];

  /** What every published number means. */
  app.get("/api/v1/metrics", async () => ({
    metrics: METRICS,
    settlement_kinds: SETTLEMENT_KINDS,
    note: "A metric is a sum over the settlement kinds it lists, over the indexed range of a stated window. Versioned: a change of meaning is a new version.",
  }));

  app.get("/api/v1/disputes", async (req) => {
    const params = query(req);
    const values: unknown[] = [];
    const conds: string[] = [];
    if (params.status) { values.push(params.status); conds.push(`d.status = $${values.length}`); }
    const limit = limitOf(params, 25);
    values.push(limit);
    const { rows } = await q(
      `select d.channel_id, d.opened_height, d.opened_at, d.challenger, d.contested_turn, d.bisections, d.status, d.status_height, d.resolved_height,
              c.provider, c.payer, c.model_hash, c.status as channel_status
       from disputes d left join compute_channels c on c.channel_id = d.channel_id
       where ${conds.join(" and ") || "true"} order by d.opened_height desc limit $${values.length}`,
      values,
    );
    const counts = (await q(`select status, count(*)::int as n from disputes group by 1`)).rows;
    return {
      disputes: rows.map((d: Row) => ({ ...d, opened_height: Number(d.opened_height), status_height: Number(d.status_height), resolved_height: num(d.resolved_height) })),
      counts: Object.fromEntries(counts.map((c: Row) => [c.status, Number(c.n)])),
      note: "A dispute is a bonded challenge over a channel's work; fraud_upheld means the runtime upheld it. Only what the chain records is shown.",
    };
  });

  app.get("/api/v1/disputes/:channelId", async (req, reply) => {
    const id = String((req.params as any).channelId).toLowerCase();
    if (!HASH.test(id)) return bad(reply, "channel id must be a 0x hash");
    const { rows } = await q(`select channel_id, opened_height, opened_at, challenger, contested_turn, bisections, status, status_height, resolved_height from disputes where channel_id = $1 order by opened_height`, [id]);
    if (!rows.length) return missing(reply, "a dispute for this channel");
    const events = await q(
      `select height, event_index, time, method, ext_index, ext_signer, data from compute_events
       where channel_id = $1 and method in ('DisputeOpened', 'BisectionOpened', 'BisectionResponded', 'BisectionChallenged', 'DisputeDismissed', 'FraudUpheld',
         'ToplocFraudUpheld', 'ToplocEscalationRequested', 'ToplocEscalationOpened', 'ToplocEscalationCleared', 'ToplocEscalationTimedOut', 'AuditDataForfeited')
       order by height, event_index`,
      [id],
    );
    return {
      disputes: rows.map((d: Row) => ({ ...d, opened_height: Number(d.opened_height), status_height: Number(d.status_height), resolved_height: num(d.resolved_height) })),
      events: events.rows.map((e: Row) => ({ ...e, height: Number(e.height), ext_index: num(e.ext_index), evidence: `block:${e.height}:event:${e.event_index}` })),
    };
  });

  app.get("/api/v1/rewards", async (req, reply) => {
    const params = query(req);
    if (params.kind && !["distribution", "miner", "agent_pool", "staker_pool", "miner_staking", "subsidy", "consensus"].includes(params.kind)) {
      return bad(reply, "unknown reward kind");
    }
    const h = hoursOf(params, 24, 720);
    const values: unknown[] = [];
    const conds: string[] = [];
    if (params.kind) { values.push(params.kind); conds.push(`kind = $${values.length}`); }
    const m = (params.before ?? "").match(/^(\d+):(\d+)$/);
    if (m) {
      values.push(Number(m[1]), Number(m[2]));
      conds.push(`(height, event_index) < ($${values.length - 1}, $${values.length})`);
    }
    values.push(limitOf(params, 25));
    const { rows } = await q(`select id, kind, recipient, amount_planck, gn_contribution, height, event_index, time, detail from reward_records where ${conds.join(" and ") || "true"} order by height desc, event_index desc limit $${values.length}`, values);
    const r = await range(h);
    const summary = r && r.hi !== null
      ? (await q(`select kind, count(*)::int as n, sum(amount_planck)::numeric as planck, count(distinct recipient)::int as recipients from reward_records where height > $1 and height <= $2 group by 1`, [r.lo, r.hi])).rows
      : [];
    return {
      rewards: rows.map((x: Row) => ({ ...x, height: Number(x.height), amount_planck: amount(x.amount_planck), gn_contribution: amount(x.gn_contribution) })),
      summary: Object.fromEntries(summary.map((s: Row) => [s.kind, { planck: amount(s.planck), records: Number(s.n), recipients: Number(s.recipients) }])),
      window_hours: h,
      note: "Block-reward and staking distributions and per-block subsidies as recorded on chain. Protocol emissions, kept apart from inference revenue; subsidy rows are paid by Labs and the Foundation, not by buyers.",
    };
  });

  app.get("/api/v1/vouchers", async (req) => {
    const params = query(req);
    const values: unknown[] = [];
    const m = (params.before ?? "").match(/^(\d+):(\d+)$/);
    // Cursor "height:eventIndex", then the page limit.
    const cursor = m ? `(height, event_index) < ($1, $2) and` : "";
    values.push(limitOf(params, 25));
    const { rows } = await q(
      `select instrument, beneficiary, amount_planck, height, event_index, time from voucher_records where ${cursor} true order by height desc, event_index desc limit $${values.length}`,
      values,
    );
    const [summary, first, campaign] = await Promise.all([
      q(`select instrument, count(*)::int as n, count(distinct beneficiary)::int as beneficiaries, sum(amount_planck)::numeric as planck from voucher_records group by 1`),
      q(`select min(height) as first, max(height) as last, count(*)::int as n from voucher_records`),
      q(`select observed_at, height, data->'campaign' as campaign from chain_snapshots where data ? 'campaign' order by id desc limit 1`),
    ]);
    const c = campaign.rows[0];
    return {
      records: rows.map((v: Row) => ({ ...v, height: Number(v.height), amount_planck: amount(v.amount_planck) })),
      indexed_range: first.rows[0]?.n ? { first_height: Number(first.rows[0].first), last_height: Number(first.rows[0].last), records: Number(first.rows[0].n) } : null,
      by_instrument: summary.rows.map((s: Row) => ({ instrument: s.instrument, records: Number(s.n), beneficiaries: Number(s.beneficiaries), amount_planck: amount(s.planck) })),
      campaign: c?.campaign ?? null,
      campaign_observed: c ? { at: c.observed_at, height: Number(c.height) } : null,
      note: "Issuance events of the voucher campaign's instruments (assets.Issued for an instrument named in on-chain campaign storage). An observed record: this explorer does not determine who was eligible, what a voucher will be worth, or whether any distribution will follow.",
    };
  });

  app.get("/api/v1/slashing", async (req, reply) => {
    const params = query(req);
    const values: unknown[] = [];
    const conds: string[] = [];
    if (params.scope) { values.push(params.scope); conds.push(`scope = $${values.length}`); }
    if (params.address) {
      if (!SS58.test(params.address)) return bad(reply, "address must be an SS58 address");
      values.push(params.address);
      conds.push(`subject = $${values.length}`);
    }
    values.push(limitOf(params, 25));
    const { rows } = await q(`select scope, subject, channel_id, reason, amount_planck, blacklisted, height, event_index, time, method from slashing_records where ${conds.join(" and ") || "true"} order by height desc, event_index desc limit $${values.length}`, values);
    const summary = (await q(`select scope, count(*)::int as n, sum(amount_planck)::numeric as planck, count(distinct subject)::int as subjects from slashing_records group by 1`)).rows;
    return {
      records: rows.map((r: Row) => ({ ...r, height: Number(r.height), amount_planck: amount(r.amount_planck), blacklisted: flag(r.blacklisted) })),
      summary: Object.fromEntries(summary.map((s: Row) => [s.scope, { records: Number(s.n), subjects: Number(s.subjects), planck: amount(s.planck) }])),
      note: "Channel slashes are also settlement rows of kind 'slash'; stake, validator and storage-provider slashes are recorded here only.",
    };
  });

  // Keep the registry totals and the selected page in the same database snapshot.
  // An explicit offset retains the original Agents API's empty-page behavior.
  async function registryPage(table: "validators" | "agent_identities", columns: string, summary: string,
    order: string, where: string, values: unknown[], limit: number, page: number, offset?: number) {
    const size = `$${values.length + 1}::int`;
    const position = `$${values.length + 2}::int`;
    const start = offset === undefined
      ? `least(${position} - 1, greatest(0, (matched - 1) / ${size}))::bigint * ${size}`
      : position;
    const { rows } = await q(
      `with counts as (
         select ${summary}, count(*) filter (where ${where})::int as matched from ${table}
       ), bounds as (select counts.*, ${start} as start_at from counts)
       select b.*, r.* from bounds b left join lateral (
         select ${columns} from ${table} where ${where}
         order by ${order} limit ${size} offset b.start_at
       ) r on true order by ${order}`,
      [...values, limit, offset ?? page],
    );
    return { rows, totals: rows[0], page: Math.floor(Number(rows[0].start_at) / limit) + 1 };
  }

  app.get("/api/v1/validators", async (req, reply) => {
    const params = query(req);
    if (Object.values(params).some(v => typeof v !== "string")) return bad(reply, "Supply each filter once.");
    if (params.page !== undefined && !/^[1-9]\d{0,8}$/.test(params.page)) return bad(reply, "page must be a positive number");
    const conditions: string[] = [];
    const values: string[] = [];
    if (params.q) {
      values.push(params.q);
      conditions.push("strpos(address, $1) > 0");
    }
    const sets: Record<string, string> = { active: "active", consensus: "consensus", outside: "not consensus", blacklisted: "blacklisted" };
    if (params.set) {
      if (!Object.hasOwn(sets, params.set)) return bad(reply, "Unknown validator set");
      conditions.push(sets[params.set]!);
    }
    const { rows, totals, page } = await registryPage("validators",
      "address, total_stake_planck, self_stake_planck, delegated_stake_planck, performance_score, epoch_joined, commission_rate_ppb, blacklisted, active, consensus, snapshot_at",
      "count(*)::int as registered, count(*) filter (where active)::int as active_count, count(*) filter (where consensus)::int as consensus_count",
      "consensus desc, active desc, total_stake_planck desc nulls last, address", conditions.join(" and ") || "true", values,
      params.limit === undefined ? 500 : limitOf(params), Number(params.page ?? 1));
    const min = (await q(`select data->'totals'->>'validators.minimumValidatorStake' as v from chain_snapshots where data ? 'totals' order by id desc limit 1`)).rows[0]?.v;
    return {
      validators: rows.filter(v => v.address !== null).map((v: Row) => ({
        address: v.address, total_stake_planck: amount(v.total_stake_planck), self_stake_planck: amount(v.self_stake_planck), delegated_stake_planck: amount(v.delegated_stake_planck),
        performance_score: v.performance_score, epoch_joined: num(v.epoch_joined), commission_rate_ppm: v.commission_rate_ppb === null ? null : v.commission_rate_ppb / 1000,
        blacklisted: v.blacklisted, active: v.active, consensus: v.consensus, snapshot_at: v.snapshot_at,
      })),
      page, total_matching: totals.matched,
      summary: {
        registered: totals.registered, active: totals.active_count, consensus: totals.consensus_count,
        minimum_stake_planck: min ? (String(min).startsWith("0x") ? BigInt(min).toString() : String(min)) : null,
      },
      note: "From the staking registry and the session set as read from chain storage at the snapshot time. Consensus members are the set authoring and finalizing blocks.",
    };
  });

  app.get("/api/v1/agents", async (req, reply) => {
    const params = query(req);
    if (Object.values(params).some(v => typeof v !== "string")) return bad(reply, "Supply each filter once.");
    if (params.page !== undefined && (!/^[1-9]\d{0,8}$/.test(params.page) || params.offset !== undefined)) return bad(reply, "Use a positive page number or an offset.");
    const offset = params.offset === undefined ? undefined : Math.min(100_000, Math.max(0, Math.trunc(Number(params.offset)) || 0));
    const values: string[] = [];
    const conds: string[] = [];
    if (params.owner) {
      if (!SS58.test(params.owner)) return bad(reply, "owner must be an SS58 address");
      values.push(params.owner);
      conds.push(`owner = $${values.length}`);
    }
    if (params.q) {
      values.push(params.q);
      const term = `lower($${values.length})`;
      conds.push(`(strpos(lower(name), ${term}) > 0 or strpos(lower(agent_id), ${term}) > 0 or strpos(lower(owner), ${term}) > 0)`);
    }
    if (params.type) {
      values.push(params.type);
      conds.push(`agent_type = $${values.length}`);
    }
    const { rows, totals, page } = await registryPage("agent_identities",
      "agent_id, owner, name, agent_type, status, verified_by, reputation_score, tasks_completed, task_failures, task_volume_planck, registered_height, updated_height",
      `count(*)::int as registered, count(*) filter (where verified_by is not null)::int as verified, count(distinct owner)::int as owners,
       array_agg(distinct agent_type order by agent_type) filter (where agent_type is not null) as types`,
      "registered_height desc nulls last, agent_id", conds.join(" and ") || "true", values, limitOf(params, 25), Number(params.page ?? 1), offset);
    const sweep = (await q(`select meta from collector_checkpoints where name = 'chain:agents'`)).rows[0]?.meta;
    return {
      agents: rows.filter(a => a.agent_id !== null).map((a: Row) => ({
        agent_id: a.agent_id, owner: a.owner, name: a.name, agent_type: a.agent_type, status: a.status, verified_by: a.verified_by,
        reputation_score: a.reputation_score, tasks_completed: a.tasks_completed, task_failures: a.task_failures,
        task_volume_planck: amount(a.task_volume_planck), registered_height: num(a.registered_height), updated_height: num(a.updated_height),
      })),
      total_matching: totals.matched, page, types: totals.types ?? [],
      summary: { registered: totals.registered, verified: totals.verified, owners: totals.owners },
      coverage: sweep?.finishedAt ? "complete pass" : sweep?.after ? "first pass in progress: registry rows appear as they are read" : "not started",
      note: "Entries of the on-chain agent identity registry: declared identities with an owner, verified by whoever the registry records. A registry entry is not proof that a key is an autonomous agent, and most paying keys have no entry.",
    };
  });

  app.get("/api/v1/delegations", async (req, reply) => {
    const address = query(req).address;
    if (!address || !SS58.test(address)) return bad(reply, "address must be an SS58 address");
    const { rows } = await q(
      `select owner, delegate, created_height, created_at, spending_cap_planck, per_tx_limit_planck, daily_cap_planck, expires_at_block, calls_executed, spent_planck, status, last_height
       from agent_sessions where owner = $1 or delegate = $1 order by created_height desc limit 100`,
      [address],
    );
    const total = (await q(`select count(*)::int as n from agent_sessions`)).rows[0];
    return {
      sessions: rows.map((s: Row) => ({
        ...s, role: s.owner === address ? "owner" : "delegate", created_height: Number(s.created_height), spending_cap_planck: amount(s.spending_cap_planck),
        per_tx_limit_planck: amount(s.per_tx_limit_planck), daily_cap_planck: amount(s.daily_cap_planck), spent_planck: amount(s.spent_planck), expires_at_block: num(s.expires_at_block), last_height: Number(s.last_height),
      })),
      indexed_total: Number(total?.n ?? 0),
      note: "Delegated spending keys: an owner lets a delegate key spend within caps. A channel's paying key may be one of these, which is one reason a paying key is not an agent.",
    };
  });
}
