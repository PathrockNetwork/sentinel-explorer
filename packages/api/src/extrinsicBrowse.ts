import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { amount, bad, limitOf, memo, query } from "./common";

const windows = [0, 24, 168, 720] as const;
const windowHours = (hours: string | undefined) => windows.find(h => String(h) === (hours ?? "24"));
const blockWindow = (hours: number, anchor: string) => hours
  ? `and b.time between ${anchor}::timestamptz - interval '${hours} hours' and ${anchor}::timestamptz` : "";

async function summary(pool: pg.Pool, hours: number) {
  const at = new Date();
  const { rows } = await pool.query<{ section: string; hour: Date | null; total: number; successful: number; failed: number }>(
    `select e.section, date_trunc('hour', b.time) as hour, count(*)::float8 as total,
       count(*) filter (where e.success)::float8 as successful, count(*) filter (where not e.success)::float8 as failed
     from extrinsics e join blocks b using (height)
     where b.ingested_at <= $1::timestamptz ${blockWindow(hours, "$1")}
     group by 1, 2`, [at]);
  let total = 0, successful = 0, failed = 0;
  const counts = new Map<string, number>();
  for (const row of rows) {
    total += row.total; successful += row.successful; failed += row.failed;
    counts.set(row.section, (counts.get(row.section) ?? 0) + row.total);
  }
  const families = [...counts].sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
    .map(([section, calls]) => ({ section, calls }));
  const top = families[0];
  const hourMs = 3_600_000;
  const end = Math.floor(at.getTime() / hourMs) * hourMs;
  const hourly = Array<number>(24).fill(0);
  for (const row of rows) {
    if (row.section !== top?.section || !row.hour) continue;
    const slot = 23 - (end - row.hour.getTime()) / hourMs;
    if (slot >= 0 && slot < 24) hourly[slot] = row.total;
  }
  return { at, total, successful, failed, unknown: total - successful - failed, families, top_family_hourly: hourly };
}

export function registerExtrinsicBrowse(app: FastifyInstance, pool: pg.Pool) {
  const summaries = new Map(windows.map(hours => [hours, memo(60_000, () => summary(pool, hours))]));
  app.get("/api/v1/extrinsics/summary", async (req, reply) => {
    const hours = windowHours(query(req).hours);
    if (hours === undefined) return bad(reply, "Use 0, 24, 168 or 720 hours.");
    return summaries.get(hours)!();
  });

  app.get("/api/v1/extrinsics/browse", async (req, reply) => {
    const { hours: rawHours, page = "1", limit, section, method, signer, result, anchor } = query(req);
    const hours = windowHours(rawHours);
    if (hours === undefined || !/^[1-9]\d{0,8}$/.test(page)) return bad(reply, "Invalid time window or page.");
    if (method && !section) return bad(reply, "A method filter requires a call family.");
    if (signer && !/^[1-9A-HJ-NP-Za-km-z]{1,48}$/.test(signer)) return bad(reply, "Use a Base58 signer address or prefix.");
    if (result && !["success", "failed", "unknown"].includes(result)) return bad(reply, "Unknown dispatch result.");

    // Pin both the visible head and the clock when following numbered pages.
    const parsed = anchor?.match(/^(\d{1,15})@(\d{1,13})$/);
    if (anchor !== undefined && (!parsed || Number(parsed[2]) > Date.now())) return bad(reply, "Invalid page anchor.");
    const at = new Date(parsed ? Number(parsed[2]) : Date.now());
    const head = parsed ? Number(parsed[1]) : Number((await pool.query("select max(height) as head from blocks")).rows[0].head ?? 0);
    const size = limitOf({ limit }, 10);
    const params: unknown[] = [head, at];
    const bind = (value: string) => { params.push(value); return "$" + params.length; };
    const conditions = ["e.height <= $1", "b.ingested_at <= $2::timestamptz"];
    if (section) conditions.push("e.section = " + bind(section));
    if (method) conditions.push("e.method = " + bind(method));
    if (signer) conditions.push(signer.length === 48 ? "e.signer = " + bind(signer) : "e.signer like " + bind(signer + "%"));
    if (result) conditions.push("e.success is " + ({ success: "true", failed: "false", unknown: "null" }[result]));
    const matching = `from extrinsics e join blocks b using (height) where ${conditions.join(" and ")} ${blockWindow(hours, "$2")}`;

    // Use one database snapshot for the count and rows. Fetch wide JSON fields
    // only for the selected keys, and approach the last page from the oldest end.
    const client = await pool.connect();
    try {
      await client.query("begin isolation level repeatable read read only");
      const total = Number((await client.query("select count(*) as n " + matching, params)).rows[0].n);
      const current = Math.min(Number(page), Math.max(1, Math.ceil(total / size)));
      const offset = (current - 1) * size;
      const take = Math.min(size, total - offset);
      const tail = total - offset - take;
      const direction = tail < offset ? "asc" : "desc";
      const { rows } = take ? await client.query(
        `with keys as materialized (
           select e.height, e.ext_index, b.time ${matching} order by e.height ${direction}, e.ext_index ${direction}
           limit $${params.length + 1} offset $${params.length + 2}
         )
         select e.height, e.ext_index, e.block_hash, e.section, e.method, e.is_signed, e.signer,
           e.tip, e.args, e.nested, e.success, e.error, k.time
         from keys k join extrinsics e using (height, ext_index) order by e.height desc, e.ext_index desc`,
        [...params, take, Math.min(offset, tail)]) : { rows: [] };
      await client.query("commit");
      return { total, page: current, anchor: head + "@" + at.getTime(),
        extrinsics: rows.map(row => ({ ...row, height: Number(row.height), tip: amount(row.tip) })) };
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally { client.release(); }
  });
}
