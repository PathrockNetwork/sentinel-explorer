import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { bad, HASH, limitOf, memo, missing, query, SS58 } from "./common";

const windows = [24, 168, 720];
const hour = 3_600_000;
const retention = () => Number(process.env.EVENT_RETAIN_HOURS ?? 48);

// Parse FLOP as an exact decimal. A planck is 10^-18 FLOP.
function planck(value: string) {
  const match = /^(\d{1,39})(?:\.(\d{1,18}))?$/.exec(value);
  return match ? BigInt(match[1] + (match[2] ?? "").padEnd(18, "0")).toString() : null;
}

async function summary(pool: pg.Pool, hours: number) {
  const end = Date.now(), period = hours * hour;
  const rawHours = retention();
  const floor = rawHours > 0 ? end - rawHours * hour : 0;
  const start = new Date(end - period), previous = new Date(end - 2 * period);
  const bounds = [new Date(Math.max(+previous, floor)), new Date(end)];
  const client = await pool.connect();
  try {
    await client.query("begin isolation level repeatable read read only");
    const { rows } = await client.query<{ slot: number; n: number; volume: string }>(`
      select least(47,floor(extract(epoch from (time - $3::timestamptz)) / $4)::int) as slot,
        count(*)::float8 as n, sum(amount_planck)::text as volume from transfers
      where time between $1 and $2 group by 1`, [...bounds, previous, period / 24_000]);
    // Hash each address independently. COUNT(DISTINCT ...) sorts millions of SS58 strings.
    const distinct = async (column: "from_address" | "to_address") => (await client.query<{ n: number }>(`
      select count(*)::float8 as n from (select distinct ${column} collate "C" from transfers
      where time between $1 and $2) addresses`, [new Date(Math.max(+start, floor)), bounds[1]])).rows[0]!.n;
    const senders = await distinct("from_address"), receivers = await distinct("to_address");
    const { rows: [first] } = await client.query<{ time: Date | null }>("select time from blocks where time is not null order by time limit 1");
    await client.query("commit");
    const trend = Array<number>(24).fill(0);
    let volume = 0n, priorVolume = 0n, priorCount = 0;
    for (const bucket of rows) {
      if (bucket.slot < 24) { priorCount += bucket.n; priorVolume += BigInt(bucket.volume); }
      else { trend[bucket.slot - 24] = bucket.n; volume += BigInt(bucket.volume); }
    }
    const covered = first?.time && Math.max(+first.time, floor) <= +previous;
    return { total: trend.reduce((a, b) => a + b, 0), volume_planck: volume.toString(), senders, receivers, trend,
      previous_total: covered ? priorCount : null, previous_volume_planck: covered ? priorVolume.toString() : null,
      retention_hours: rawHours };
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally { client.release(); }
}

export function registerTransferBrowse(app: FastifyInstance, pool: pg.Pool) {
  const summaries = new Map(windows.map(h => [h, memo(90_000, () => summary(pool, h))]));
  app.get("/api/v1/transfers/summary", async (req, reply) => {
    const load = summaries.get(Number(query(req).hours ?? "24"));
    return load ? load() : bad(reply, "Use a 24, 168 or 720 hour window.");
  });

  app.get("/api/v1/transfers/:ref", async (req, reply) => {
    const ref = /^(\d{1,15}):(\d{1,9})$/.exec((req.params as { ref: string }).ref);
    if (!ref) return bad(reply, "Use a block height and event index.");
    const { rows } = await pool.query(`
      select e.ext_index, e.phase, x.section, x.method, x.args, x.success from transfers t
      left join events e using (height,event_index)
      left join extrinsics x on (x.height,x.ext_index)=(t.height,e.ext_index)
      where t.height=$1 and t.event_index=$2`, ref.slice(1));
    return rows[0] ?? missing(reply, "This transfer");
  });

  app.get("/api/v1/transfers/browse", async (req, reply) => {
    const input = query(req);
    if (Object.values(input).some(v => typeof v !== "string")) return bad(reply, "Supply each filter once.");
    const { hours = "24", limit, page = "1", anchor, address, direction = "all", asset = "all",
      min, max, q = "", sort = "newest" } = input;
    if (!windows.includes(Number(hours)) || !/^[1-9]\d{0,8}$/.test(page)) return bad(reply, "Invalid window or page.");
    const at = anchor === undefined ? Date.now() : Number(anchor);
    if (anchor !== undefined && (!/^\d{1,13}$/.test(anchor) || at > Date.now())) return bad(reply, "Invalid page anchor.");
    if (!["all", "FLOP"].includes(asset)) return bad(reply, "The indexed balance asset is FLOP.");
    if (!["newest", "amount-desc", "amount-asc"].includes(sort)) return bad(reply, "Unknown transfer order.");
    const term = q.trim();
    const account = address || (SS58.test(term) ? term : undefined);
    if ((account && !SS58.test(account)) || !["all", "in", "out"].includes(direction) || (direction !== "all" && !account))
      return bad(reply, "Incoming and outgoing transfers require an SS58 address.");
    if (address && SS58.test(term) && term !== address) return bad(reply, "Use a single account address.");
    const lower = min === undefined ? undefined : planck(min), upper = max === undefined ? undefined : planck(max);
    if (lower === null || upper === null || (lower && upper && BigInt(lower) > BigInt(upper))) return bad(reply, "Use a valid FLOP amount range with up to 18 decimal places.");
    const rawHours = retention();
    const span = rawHours > 0 ? Math.min(Number(hours), rawHours) : Number(hours);
    const start = at - span * hour;
    const params: unknown[] = [new Date(start), new Date(at)];
    const bind = (value: string) => { params.push(value); return "$" + params.length; };
    const conditions = ["t.time between $1 and $2", "b.ingested_at <= $2"];
    if (account) {
      const arg = bind(account);
      conditions.push(direction === "in" ? "t.to_address=" + arg : direction === "out" ? "t.from_address=" + arg : `(t.from_address=${arg} or t.to_address=${arg})`);
    }
    if (lower) conditions.push("t.amount_planck >= " + bind(lower));
    if (upper) conditions.push("t.amount_planck <= " + bind(upper));
    if (term && !SS58.test(term)) {
      if (HASH.test(term)) conditions.push("b.hash = " + bind(term.toLowerCase()));
      else {
        const exact = planck(term.replace(/\s+FLOP$/i, ""));
        if (exact === null) return bad(reply, "Enter a full SS58 address, block hash or FLOP amount.");
        conditions.push("t.amount_planck = " + bind(exact));
      }
    }
    const matching = "from transfers t join blocks b using(height) where " + conditions.join(" and ");
    const size = limitOf({ limit }, 10);
    const client = await pool.connect();
    try {
      await client.query("begin isolation level repeatable read read only");
      const total = (await client.query<{ n: number }>("select count(*)::float8 as n " + matching, params)).rows[0]!.n;
      const current = Math.min(Number(page), Math.max(1, Math.ceil(total / size)));
      const offset = (current - 1) * size, take = Math.min(size, total - offset);
      const tail = total - offset - take, reverse = tail < offset;
      const blockOrder = reverse ? "asc" : "desc";
      const amountOrder = (sort === "amount-asc") !== reverse ? "asc" : "desc";
      const order = (sort === "newest" ? "" : `t.amount_planck ${amountOrder},`) + `t.height ${blockOrder}, t.event_index ${blockOrder}`;
      const { rows } = take ? await client.query(`
        with keys as materialized (select t.height,t.event_index,t.amount_planck ${matching} order by ${order}
          limit $${params.length + 1} offset $${params.length + 2})
        select t.height::float8 as height,t.event_index,t.time,t.from_address,t.to_address,t.amount_planck::text
          from keys join transfers t using (height,event_index) order by ${order}`, [...params, take, Math.min(offset, tail)]) : { rows: [] };
      await client.query("commit");
      return { transfers: reverse ? rows.reverse() : rows, total, page: current, anchor: at };
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally { client.release(); }
  });
}
