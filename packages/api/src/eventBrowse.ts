import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { bad, limitOf, query, SS58 } from "./common";

const binSize = 256;
const intervals = ["24", "168", "720"];
type Range = { lo: number; hi: number; spec: number };
type Bucket = Range & { n: number };
type Kind = Range & { section: string; method: string; fields: string[] };
type EventId = { height: number; event_index: number; section: string; method: string };
type Count = { bin: number; n: number };

// Per-runtime event field names come from metadata and are identical for the same
// section/method. Seek one representative per kind instead of scanning raw JSON.
const kindSql = `with recursive kinds as (
  (select section, method from events order by section, method limit 1)
  union all select next.* from kinds k cross join lateral (
    select section, method from events where (section,method) > (k.section,k.method)
    order by section, method limit 1
  ) next
)
select r.*, k.section, k.method, array(select jsonb_object_keys(sample.data)) as fields
from jsonb_to_recordset($1) as r(lo float8, hi float8, spec int) cross join kinds k
cross join lateral (select e.data from events e where e.section=k.section and e.method=k.method
  and e.height between r.lo::bigint and r.hi::bigint order by e.height limit 1) sample`;

async function loadWindow(pool: pg.Pool, hours: number, anchor: number) {
  const retentionHours = Number(process.env.EVENT_RETAIN_HOURS ?? 48);
  const end = new Date(anchor);
  const duration = hours * 3_600_000;
  const start = new Date(anchor - duration);
  const retainedFrom = new Date(Math.max(start.getTime(), retentionHours > 0 ? Date.now() - retentionHours * 3_600_000 : 0));
  const { rows: buckets } = await pool.query<Bucket>(`
    with available as (select height, spec_version, event_count,
      height - row_number() over (partition by spec_version order by height) as island
      from blocks where time between $1 and $2 and ingested_at <= $2
      and height >= (select min(height) from events))
    select min(height)::float8 as lo, max(height)::float8 as hi, spec_version as spec, sum(event_count)::float8 as n
    from available group by spec_version, island, height / ${binSize} order by min(height)`, [retainedFrom, end]);
  const ranges: Range[] = [];
  for (const { lo, hi, spec } of buckets) {
    const prev = ranges[ranges.length - 1];
    if (prev && prev.spec === spec && prev.hi + 1 === lo) prev.hi = hi;
    else ranges.push({ lo, hi, spec });
  }
  const { rows: kinds } = ranges.length ? await pool.query<Kind>(kindSql, [JSON.stringify(ranges)]) : { rows: [] as Kind[] };
  const { rows: bins } = await pool.query<{ slot: number; events: number }>(`
    select least(47, floor(extract(epoch from (time - $1::timestamptz)) / $3)::int) as slot,
      sum(event_count)::float8 as events from blocks
    where time between $1 and $2 and ingested_at <= $2 group by 1`, [new Date(anchor - 2 * duration), end, duration / 24_000]);
  const trend = Array<number>(24).fill(0);
  let previous = 0;
  for (const { slot, events } of bins) {
    if (slot < 24) previous += events;
    else trend[slot - 24] = events;
  }
  const { rows: [average] } = await pool.query<{ avg: number | null; n: number }>(`
    select avg(event_count)::float8 as avg, count(*)::int as n from
    (select event_count from blocks where ingested_at <= $1 order by height desc limit 1000) recent`, [end]);
  const { rows: [latest] } = ranges.length ? await pool.query<EventId>(`
    select height::float8 as height,event_index,section,method from events e
    where height between $1 and $2 and exists (select from blocks b where b.height=e.height and b.time between $3 and $4 and b.ingested_at <= $4)
    order by e.height desc,e.event_index desc limit 1`, [ranges[0]!.lo, ranges[ranges.length - 1]!.hi, retainedFrom, end]) : { rows: [] };
  const summary = { total: trend.reduce((a, b) => a + b, 0), previous, trend, average: average!.avg, blocks_sampled: average!.n,
    unique_methods: new Set(kinds.map(k => k.section + "." + k.method)).size, sections: [...new Set(kinds.map(k => k.section))].sort(), latest: latest ?? null };
  return { anchor, buckets, kinds, ranges, summary, tallies: new Map<string, Promise<Count[]>>() };
}

type Snapshot = Awaited<ReturnType<typeof loadWindow>>;
type Search = { section?: string; method?: string; group?: string; signer?: string; text: string };
const scopeTable = "jsonb_to_recordset($1) as s(lo bigint, hi bigint, section text, method text)";
const inScope = "e.height between s.lo and s.hi and e.section=s.section and e.method=s.method";

async function eventPage(pool: pg.Pool, snapshot: Snapshot, search: Search, requested: number, size: number, oldest: boolean) {
  const { section, method, group, signer, text } = search;
  const filtered = Boolean(section || method || group || text);
  const scopes = snapshot.kinds.filter(k => (!section || k.section === section) && (!method || k.method === method)
    && (!group || k.section.toLowerCase().startsWith("compute"))
    && (!text || (k.section + "." + k.method).toLowerCase().includes(text) || k.fields.some(f => f.toLowerCase().includes(text))));
  const params: unknown[] = [];
  let from = "from events e", where = "true";
  if (filtered || signer) {
    params.push(JSON.stringify(scopes.map(({ lo, hi, section, method }) => ({ lo, hi, section, method }))));
    if (signer) {
      params.push(signer);
      from += " join extrinsics x on (x.height,x.ext_index)=(e.height,e.ext_index)";
      where = `x.signer = $2 and exists (select from ${scopeTable} where ${inScope})`;
    } else {
      from = `from ${scopeTable} cross join lateral
        (select height,event_index from events e where ${inScope} offset 0) e`;
    }
  }

  let counts: Count[];
  if (filtered || signer) {
    // Count using the (section, method, height) index. Histogram bins let even
    // middle and last pages skip directly to a small span of block heights.
    const key = JSON.stringify([section, method, group, signer, text]);
    let tally = snapshot.tallies.get(key);
    if (!tally) {
      tally = scopes.length ? pool.query<Count>(`select (e.height / ${binSize})::int as bin, count(*)::float8 as n
        ${from} where ${where} group by 1 order by 1`, params).then(r => r.rows) : Promise.resolve([]);
      if (snapshot.tallies.size >= 24) snapshot.tallies.delete(snapshot.tallies.keys().next().value!);
      snapshot.tallies.set(key, tally);
      tally.catch(() => snapshot.tallies.delete(key));
    }
    counts = [...await tally];
  } else {
    const bins = new Map<number, number>();
    for (const b of snapshot.buckets) {
      const bin = Math.floor(b.lo / binSize);
      bins.set(bin, (bins.get(bin) ?? 0) + b.n);
    }
    counts = [...bins].map(([bin, n]) => ({ bin, n }));
    params.push(JSON.stringify(snapshot.ranges));
    where = "exists (select from jsonb_to_recordset($1) as s(lo bigint,hi bigint) where e.height between s.lo and s.hi)";
  }
  if (!oldest) counts.reverse();
  const total = counts.reduce((sum, b) => sum + b.n, 0);
  const page = Math.min(requested, Math.max(1, Math.ceil(total / size)));
  let skip = (page - 1) * size, available = 0;
  const selected: number[] = [];
  for (const { bin, n } of counts) {
    if (skip >= n && !selected.length) { skip -= n; continue; }
    selected.push(bin);
    available += n;
    if (available >= skip + size) break;
  }
  if (!selected.length) return { total, page, anchor: snapshot.anchor, events: [] };

  // Apply the bin bounds inside each kind's index scan, before reading JSON.
  const lo = "$" + (params.length + 1), hi = "$" + (params.length + 2);
  const bound = `e.height between ${lo} and ${hi}`;
  if (filtered && !signer) from = `from ${scopeTable} cross join lateral
    (select height,event_index from events e where ${inScope} and ${bound} offset 0) e`;
  else where += " and " + bound;
  params.push(Math.min(...selected) * binSize, (Math.max(...selected) + 1) * binSize - 1, size, skip);
  const order = oldest ? "asc" : "desc";
  const { rows } = await pool.query(`
    with keys as materialized (select e.height,e.event_index ${from} where ${where}
      order by e.height ${order},e.event_index ${order} limit $${params.length - 1} offset $${params.length})
    select e.height::float8 as height,e.event_index,e.block_hash,e.section,e.method,e.phase,e.ext_index,e.data
    from keys join events e using (height,event_index) order by keys.height ${order},keys.event_index ${order}`, params);
  return { total, page, anchor: snapshot.anchor, events: rows };
}

export function registerEventBrowse(app: FastifyInstance, pool: pg.Pool) {
  const windows = new Map<string, { expires: number; value: Promise<Snapshot> }>();
  function snapshot(hours: number, at: number) {
    const key = hours + ":" + at;
    const cached = windows.get(key);
    if (cached && cached.expires > Date.now()) return cached.value;
    if (windows.size >= 24) windows.delete(windows.keys().next().value!);
    const loading = loadWindow(pool, hours, at).catch(err => { windows.delete(key); throw err; });
    windows.set(key, { expires: Date.now() + 120_000, value: loading });
    return loading;
  }
  const now = () => Math.floor(Date.now() / 15_000) * 15_000;
  app.get("/api/v1/events/summary", async (req, reply) => {
    const { hours = "24" } = query(req);
    if (!intervals.includes(hours)) return bad(reply, "Use a 24, 168 or 720 hour window.");
    return (await snapshot(Number(hours), now())).summary;
  });
  app.get("/api/v1/events/browse", async (req, reply) => {
    const { hours = "24", page = "1", limit, section, method, group, signer, q = "", anchor, order = "newest" } = query(req);
    if (!intervals.includes(hours) || !/^[1-9]\d{0,8}$/.test(page)) return bad(reply, "Invalid window or page.");
    if (order !== "oldest" && order !== "newest") return bad(reply, "Unknown block order.");
    if ((group && (group !== "compute" || section)) || (method && !section)) return bad(reply, "Invalid event section or method.");
    if (signer && !SS58.test(signer)) return bad(reply, "Use a full SS58 signer address.");
    if (q.length > 128) return bad(reply, "Search text is too long.");
    const at = anchor === undefined ? now() : Number(anchor);
    if ((anchor !== undefined && !/^\d{1,13}$/.test(anchor)) || at > Date.now()) return bad(reply, "Invalid page anchor.");
    const address = SS58.test(q.trim()) ? q.trim() : undefined;
    if (address && signer && address !== signer) return { total: 0, page: 1, anchor: at, events: [] };
    return eventPage(pool, await snapshot(Number(hours), at), { section, method, group, signer: signer || address,
      text: address ? "" : q.trim().toLowerCase() }, Number(page), limitOf({ limit }, 10), order === "oldest");
  });
}
