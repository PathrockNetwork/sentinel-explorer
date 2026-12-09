/**
 * Offer liveness: whether a signed offer can still be used is a chain fact.
 * `state` is recomputed against the finalized head — `consumed` when this
 * explorer indexed a channel opened with the offer, `expired` once the head
 * passes its expiry block, otherwise `live`. A live offer is not proof of
 * available capacity, and "not consumed" only means no use was indexed.
 */
import { sleep, type Ctx } from "./context";

const INTERVAL_MS = 60_000;

async function refreshOfferStates(ctx: Ctx): Promise<void> {
  const head = ctx.finalized();
  if (head <= 0) return;
  const res = await ctx.pool.query<{ n: string | null }>(
    `with updated as (
       update compute_offers o set state = case
             when exists (select 1 from offer_uses u where u.offer_key = o.offer_key and u.outcome = 'accepted') then 'consumed'
             when o.expiry_block <= $1 then 'expired'
             else 'live' end,
           state_checked_at = now()
       where o.state = 'live' and (o.expiry_block <= $1 or o.state_checked_at is null or o.state_checked_at < now() - interval '5 minutes')
       returning 1)
     select count(*) as n from updated`,
    [head],
  );
  // Use counters follow the rows the indexer inserted; recompute them for offers touched recently.
  await ctx.pool.query(
    `update compute_offers o set uses_accepted = c.accepted, uses_failed = c.failed
     from (select offer_key, count(*) filter (where outcome = 'accepted')::int as accepted, count(*) filter (where outcome = 'failed')::int as failed
           from offer_uses where height > $1 - 20000 group by offer_key) c
     where o.offer_key = c.offer_key and (o.uses_accepted, o.uses_failed) is distinct from (c.accepted, c.failed)`,
    [head],
  );
  void res;
}

export async function reconcileLoop(ctx: Ctx): Promise<void> {
  while (!ctx.stopping()) {
    try {
      await refreshOfferStates(ctx);
    } catch (err) {
      ctx.log("offer state error", { err: (err as Error).message });
    }
    await sleep(INTERVAL_MS, ctx.stopping);
  }
}
