/**
 * Hourly rollups, recomputed whole from the tables that are kept forever.
 *
 * Every persisted block marks its hour in `dirty_hours`; this loop takes the
 * oldest dirty hours, recomputes both rollups for each hour from the kept
 * tables (blocks, channels, settlements, compute events, offer uses) and
 * replaces the stored row. Because an hour is always recomputed from scratch:
 *  - blocks can arrive in any order (follow, backfill, re-run) and the result
 *    is the same;
 *  - the rolling raw window (extrinsics, events, transfers) plays no part, so
 *    history is complete however short that window is.
 */
import { sleep, type Ctx } from "./context";

const HOURS_PER_TICK = 24;
const IDLE_MS = 15_000;

export async function markHour(pool: { query: (text: string, params?: unknown[]) => Promise<unknown> }, time: Date | null): Promise<void> {
  if (!time) return;
  await pool.query(`insert into dirty_hours (hour) values (date_trunc('hour', $1::timestamptz)) on conflict (hour) do nothing`, [time]);
}

/** Height bounds of the blocks inside one hour; null when the hour has no blocks. */
async function bounds(ctx: Ctx, hour: Date): Promise<{ lo: number; hi: number } | null> {
  const { rows } = await ctx.pool.query<{ lo: string | null; hi: string | null }>(
    `select min(height) - 1 as lo, max(height) as hi from blocks where time >= $1 and time < $1 + interval '1 hour'`,
    [hour],
  );
  return rows[0]?.hi === null || rows[0] === undefined ? null : { lo: Number(rows[0].lo), hi: Number(rows[0].hi) };
}

/** Recompute both rollups for one hour and clear its dirty mark. */
export async function rollupHour(ctx: Ctx, hour: Date): Promise<boolean> {
  const range = await bounds(ctx, hour);
  const client = await ctx.pool.connect();
  try {
    await client.query("begin");
    if (!range) {
      // An hour marked dirty whose blocks were later swept or never landed carries nothing.
      await client.query(`delete from dirty_hours where hour = $1`, [hour]);
      await client.query("commit");
      return false;
    }
    const { lo, hi } = range;
    const inRange = (column: string) => `${column} > $2 and ${column} <= $3`;
    const settledIn = "status in ('settled', 'certificate_settled', 'forward_settled')";

    await client.query(
      `insert into chain_hourly (hour, blocks, extrinsics, events, transfers, fees_planck, tips_planck, signers)
       select $1, count(*), coalesce(sum(extrinsic_count), 0)::int, coalesce(sum(event_count), 0)::int, coalesce(sum(transfers), 0)::int,
              coalesce(sum(fees_planck), 0)::numeric, coalesce(sum(tips_planck), 0)::numeric, coalesce(sum(signers), 0)::int
       from blocks where time >= $1 and time < $1 + interval '1 hour'
       on conflict (hour) do update set blocks = excluded.blocks, extrinsics = excluded.extrinsics, events = excluded.events,
         transfers = excluded.transfers, fees_planck = excluded.fees_planck, tips_planck = excluded.tips_planck, signers = excluded.signers`,
      [hour],
    );

    await client.query(
      `insert into compute_hourly (hour, channels_opened, channels_settled, channels_refunded, channels_voided, payment_planck, burn_planck,
         refund_planck, slash_planck, escrow_locked_planck, evidence_registered, offers_accepted, offers_failed, payers, miners)
       with opened as (select count(*)::int as opened, coalesce(sum(escrow_planck), 0)::numeric as escrow,
                              count(distinct payer)::int as payers, count(distinct provider)::int as miners
                       from compute_channels where ${inRange("opened_height")}),
            closed as (select count(*) filter (where ${settledIn})::int as settled, count(*) filter (where status = 'refunded')::int as refunded,
                              count(*) filter (where status = 'voided')::int as voided
                       from compute_channels where ${inRange("closed_height")}),
            money as (select coalesce(sum(amount_planck) filter (where kind = 'payment'), 0)::numeric as payment,
                             coalesce(sum(amount_planck) filter (where kind = 'burn'), 0)::numeric as burn,
                             coalesce(sum(amount_planck) filter (where kind = 'refund'), 0)::numeric as refund,
                             coalesce(sum(amount_planck) filter (where kind = 'slash'), 0)::numeric as slash
                      from settlements where ${inRange("height")} and kind in ('payment', 'burn', 'refund', 'slash')),
            evidence as (select count(*)::int as evidence from compute_events where ${inRange("height")} and method = 'SessionEvidenceRegistered'),
            uses as (select count(*) filter (where outcome = 'accepted')::int as accepted, count(*) filter (where outcome = 'failed')::int as failed
                     from offer_uses where ${inRange("height")})
       select $1, o.opened, c.settled, c.refunded, c.voided, m.payment, m.burn, m.refund, m.slash, o.escrow, e.evidence, u.accepted, u.failed, o.payers, o.miners
       from opened o cross join closed c cross join money m cross join evidence e cross join uses u
       on conflict (hour) do update set channels_opened = excluded.channels_opened, channels_settled = excluded.channels_settled,
         channels_refunded = excluded.channels_refunded, channels_voided = excluded.channels_voided, payment_planck = excluded.payment_planck,
         burn_planck = excluded.burn_planck, refund_planck = excluded.refund_planck, slash_planck = excluded.slash_planck,
         escrow_locked_planck = excluded.escrow_locked_planck, evidence_registered = excluded.evidence_registered,
         offers_accepted = excluded.offers_accepted, offers_failed = excluded.offers_failed, payers = excluded.payers, miners = excluded.miners`,
      [hour, lo, hi],
    );

    // Per-provider and per-model hours are replaced whole: every provider and
    // model with any activity in the hour, joined across the kept tables.
    await client.query(
      `with
         opened as (select provider, count(*)::int as opened, count(distinct payer) as payers, count(distinct coalesce(model_hash, '')) as models,
                          count(*) filter (where open_method = 'offer')::int as offers_accepted
                     from compute_channels where ${inRange("opened_height")} and provider is not null group by 1),
         closed as (select provider, count(*) filter (where ${settledIn})::int as settled, count(*) filter (where status = 'refunded')::int as refunded,
                           count(*) filter (where status = 'voided')::int as voided,
                           coalesce(sum(aggregate_gn) filter (where ${settledIn}), 0)::numeric as work_gn
                     from compute_channels where ${inRange("closed_height")} and provider is not null group by 1),
         money as (select c.provider, coalesce(sum(s.amount_planck) filter (where s.kind = 'payment'), 0)::numeric as payment,
                          coalesce(sum(s.amount_planck) filter (where s.kind = 'refund'), 0)::numeric as refund,
                          coalesce(sum(s.amount_planck) filter (where s.kind = 'slash'), 0)::numeric as slash
                     from settlements s join compute_channels c using (channel_id)
                     where ${inRange("s.height")} and s.kind in ('payment', 'refund', 'slash') and c.provider is not null group by 1),
         evidence as (select provider, count(*)::int as evidence from compute_events
                      where ${inRange("height")} and method = 'SessionEvidenceRegistered' and provider is not null group by 1),
         disputes as (select c.provider, count(*) filter (where e.method = 'DisputeOpened')::int as disputes,
                             count(*) filter (where e.method in ('FraudUpheld', 'ToplocFraudUpheld'))::int as fraud
                      from compute_events e join compute_channels c using (channel_id)
                      where ${inRange("e.height")} and e.section = 'computeChannel' and e.method in ('DisputeOpened', 'FraudUpheld', 'ToplocFraudUpheld') group by 1),
         acks as (select provider, coalesce(sum((data->>'failedAcks')::numeric), 0)::int as failed_acks, 0::int as offer_failed
                  from compute_events where ${inRange("height")} and method = 'ForceOpenExpired' group by 1),
         offer_failed as (select provider, 0::int as failed_acks, count(*)::int as offer_failed
                          from compute_events where ${inRange("height")} and method = 'OfferOpenFailed' group by 1),
         ghost as (select provider, count(*) filter (where method = 'GhostTaskCompleted')::int as ghost_completed,
                          count(*) filter (where method = 'GhostTaskExpired')::int as ghost_expired,
                          count(*) filter (where method = 'GhostTaskIncorrect')::int as ghost_incorrect
                   from compute_events where ${inRange("height")} and section = 'syntheticTasks' and provider is not null group by 1),
         rewards as (select recipient as provider, sum(amount_planck)::numeric as rewards from reward_records
                     where ${inRange("height")} and kind in ('miner', 'miner_staking') and recipient is not null group by 1),
         slashed as (select subject as provider, sum(amount_planck)::numeric as slashed from slashing_records
                     where ${inRange("height")} and scope in ('stake', 'channel') and subject is not null group by 1),
         parties as (select provider from opened union select provider from closed union select provider from money union select provider from evidence
                     union select provider from disputes union select provider from acks union select provider from offer_failed
                     union select provider from ghost union select provider from rewards union select provider from slashed)
       insert into provider_hourly (provider, hour, payers, models, channels_opened, channels_settled, channels_refunded, channels_voided,
         payment_planck, refund_planck, slash_planck, work_gn, evidence_registered, disputes_opened, fraud_upheld, failed_acks,
         offer_opens_failed, offers_accepted, ghost_completed, ghost_expired, ghost_incorrect, rewards_planck, slashed_planck)
       select p.provider, $1, coalesce(o.payers, 0), coalesce(o.models, 0), coalesce(o.opened, 0), coalesce(c.settled, 0), coalesce(c.refunded, 0),
         coalesce(c.voided, 0), coalesce(m.payment, 0), coalesce(m.refund, 0), coalesce(m.slash, 0), coalesce(c.work_gn, 0), coalesce(e.evidence, 0),
         coalesce(d.disputes, 0), coalesce(d.fraud, 0), coalesce(a.failed_acks, 0),
         coalesce(f.offer_failed, 0), coalesce(o.offers_accepted, 0), coalesce(g.ghost_completed, 0), coalesce(g.ghost_expired, 0),
         coalesce(g.ghost_incorrect, 0), coalesce(r.rewards, 0), coalesce(sl.slashed, 0)
       from parties p
         left join opened o using (provider) left join closed c using (provider) left join money m using (provider)
         left join evidence e using (provider) left join disputes d using (provider) left join acks a using (provider)
         left join offer_failed f using (provider) left join ghost g using (provider) left join rewards r using (provider)
         left join slashed sl using (provider)
       on conflict (provider, hour) do update set payers = excluded.payers, models = excluded.models,
         channels_opened = excluded.channels_opened, channels_settled = excluded.channels_settled, channels_refunded = excluded.channels_refunded,
         channels_voided = excluded.channels_voided, payment_planck = excluded.payment_planck, refund_planck = excluded.refund_planck,
         slash_planck = excluded.slash_planck, work_gn = excluded.work_gn, evidence_registered = excluded.evidence_registered,
         disputes_opened = excluded.disputes_opened, fraud_upheld = excluded.fraud_upheld, failed_acks = excluded.failed_acks,
         offer_opens_failed = excluded.offer_opens_failed, offers_accepted = excluded.offers_accepted, ghost_completed = excluded.ghost_completed,
         ghost_expired = excluded.ghost_expired, ghost_incorrect = excluded.ghost_incorrect, rewards_planck = excluded.rewards_planck,
         slashed_planck = excluded.slashed_planck`,
      [hour, lo, hi],
    );
    await client.query(
      `insert into model_hourly (model_hash, hour, payers, miners, channels_opened, channels_settled, channels_refunded, payment_planck, refund_planck, escrow_locked_planck, work_gn)
       with opened as (select model_hash, count(distinct payer) as payers, count(distinct provider) as miners, count(*)::int as opened, coalesce(sum(escrow_planck), 0)::numeric as escrow
                       from compute_channels where ${inRange("opened_height")} and model_hash is not null group by 1),
            closed as (select model_hash, count(*) filter (where ${settledIn})::int as settled, count(*) filter (where status = 'refunded')::int as refunded,
                              coalesce(sum(aggregate_gn) filter (where ${settledIn}), 0)::numeric as work_gn
                       from compute_channels where ${inRange("closed_height")} and model_hash is not null group by 1),
            money as (select c.model_hash, coalesce(sum(s.amount_planck) filter (where s.kind = 'payment'), 0)::numeric as payment,
                             coalesce(sum(s.amount_planck) filter (where s.kind = 'refund'), 0)::numeric as refund
                      from settlements s join compute_channels c using (channel_id)
                      where ${inRange("s.height")} and s.kind in ('payment', 'refund') and c.model_hash is not null group by 1),
            keys as (select model_hash from opened union select model_hash from closed union select model_hash from money)
       select k.model_hash, $1, coalesce(o.payers, 0), coalesce(o.miners, 0), coalesce(o.opened, 0), coalesce(c.settled, 0), coalesce(c.refunded, 0),
         coalesce(m.payment, 0), coalesce(m.refund, 0), coalesce(o.escrow, 0), coalesce(c.work_gn, 0)
       from keys k left join opened o using (model_hash) left join closed c using (model_hash) left join money m using (model_hash)
       on conflict (model_hash, hour) do update set payers = excluded.payers, miners = excluded.miners, channels_opened = excluded.channels_opened,
         channels_settled = excluded.channels_settled, channels_refunded = excluded.channels_refunded, payment_planck = excluded.payment_planck,
         refund_planck = excluded.refund_planck, escrow_locked_planck = excluded.escrow_locked_planck, work_gn = excluded.work_gn`,
      [hour, lo, hi],
    );
    await client.query(`delete from dirty_hours where hour = $1`, [hour]);
    await client.query("commit");
    return true;
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function rollupLoop(ctx: Ctx): Promise<void> {
  while (!ctx.stopping()) {
    let worked = 0;
    try {
      const { rows } = await ctx.pool.query<{ hour: Date }>(`select hour from dirty_hours order by hour limit $1`, [HOURS_PER_TICK]);
      for (const { hour } of rows) {
        if (ctx.stopping()) break;
        if (await rollupHour(ctx, hour)) worked++;
      }
    } catch (err) {
      ctx.log("rollup error", { err: (err as Error).message });
      await sleep(10_000, ctx.stopping);
      continue;
    }
    await sleep(worked >= HOURS_PER_TICK ? 50 : IDLE_MS, ctx.stopping);
  }
}
