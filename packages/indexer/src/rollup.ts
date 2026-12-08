/**
 * Activity rollup: fold newly indexed blocks into chain_hourly, a chunk of
 * heights at a time, behind a cursor in collector_checkpoints (name
 * 'chain_hourly'). On first run the cursor starts at the oldest indexed
 * block, so the existing window is folded in too. Blocks the backfill later
 * inserts below the cursor (gap repair) are not re-folded; they are rare and
 * small. `undecoded` counts extrinsics whose args could not be decoded — an
 * honesty metric, surfaced on the observatory rather than dropped.
 */
import { sql } from "drizzle-orm";
import { sleep, type Ctx } from "./context";

const CHUNK_BLOCKS = 5_000;
const IDLE_MS = 30_000;
const CURSOR = "chain_hourly";

export async function rollupLoop(ctx: Ctx): Promise<void> {
  while (!ctx.stopping()) {
    try {
      const { rows } = await ctx.pool.query<{ cursor: string | null; lo: string | null }>(
        `select (select last_value from collector_checkpoints where name = '${CURSOR}') as cursor,
                (select min(height) - 1 from blocks) as lo`,
      );
      const head = ctx.head();
      const from =
        rows[0]?.cursor !== null && rows[0]?.cursor !== undefined
          ? Number(rows[0].cursor)
          : rows[0]?.lo !== null && rows[0]?.lo !== undefined
            ? Number(rows[0].lo)
            : null;
      if (head === null || from === null || from >= head) {
        await sleep(IDLE_MS);
        continue;
      }
      const to = Math.min(head, from + CHUNK_BLOCKS);
      await ctx.db.transaction(async (tx) => {
        await tx.execute(sql`
          insert into chain_hourly (hour, blocks, extrinsics, events, undecoded)
          select date_trunc('hour', s.time), sum(s.blocks)::int, sum(s.exts)::int, sum(s.events)::int, sum(s.undecoded)::int
          from (
            select b.time as time, 1 as blocks, b.extrinsic_count as exts, b.event_count as events, 0 as undecoded
              from blocks b where b.height > ${from} and b.height <= ${to}
            union all
            select e.time, 0, 0, 0, count(*)
              from extrinsics e where e.height > ${from} and e.height <= ${to} and e.args is null
              group by e.time
          ) s
          group by 1
          on conflict (hour) do update set
            blocks = chain_hourly.blocks + excluded.blocks,
            extrinsics = chain_hourly.extrinsics + excluded.extrinsics,
            events = chain_hourly.events + excluded.events,
            undecoded = chain_hourly.undecoded + excluded.undecoded`);
        await tx.execute(sql`
          insert into collector_checkpoints (name, last_value, updated_at) values (${CURSOR}, ${to}, now())
          on conflict (name) do update set last_value = excluded.last_value, updated_at = now()`);
      });
      if (to === head) await sleep(IDLE_MS);
    } catch (err) {
      ctx.log("rollup error", { err: (err as Error).message });
      await sleep(10_000);
    }
  }
}