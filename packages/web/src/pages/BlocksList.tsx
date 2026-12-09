import { useState } from "react";
import { getBlockPage, getSeries, type Network, type SeriesPoint } from "../api";
import { ExplorerIcon } from "../components/ExplorerBrand";
import { ResponsiveTable } from "../components/ResponsiveTable";
import { Hash, When } from "../components/pieces";
import { int } from "../format";
import { flop } from "../lib";
import { useLive } from "../useLive";
import { href, useRoute } from "../useRoute";
import { LedgerMetric, LedgerPagination, ledgerSizes as sizes, ledgerWindows as windows } from "../components/ChainLedger";

function HourlyBlocks({ points, observedAt }: { points: SeriesPoint[]; observedAt: string }) {
  const hourMs = 3_600_000;
  const end = Math.floor(Date.parse(observedAt) / hourMs) * hourMs;
  const byHour = new Map(points.map(p => [Date.parse(p.hour), p.blocks]));
  const hours = Array.from({ length: 24 }, (_, i) => end - (23 - i) * hourMs);
  const max = Math.max(1, ...hours.map(h => byHour.get(h) ?? 0));
  return <div className="block-spark" role="img" aria-label="Indexed blocks per hour for the last 24 hourly buckets">
    {hours.map(h => {
      const count = byHour.get(h) ?? 0;
      return <i key={h} title={new Date(h).toLocaleString() + " · " + int(count) + " indexed blocks"}
        style={{ height: Math.max(2, 100 * count / max) + "%", opacity: count ? 1 : .22 }}/>;
    })}
  </div>;
}

function Volume({ count, max, kind }: { count: number; max: number; kind: string }) {
  return <span className="block-volume" title={int(count) + " " + kind + " · page maximum " + int(max)}>
    {int(count)}<span aria-hidden="true"><i style={{ width: (max ? 100 * count / max : 0) + "%" }}/></span>
  </span>;
}

export function BlocksList({ live, net }: { live: boolean; net: Network | null }) {
  const { query } = useRoute();
  const hours = windows.find(w => String(w.hours) === query.get("hours"))?.hours ?? 24;
  const limit = sizes.find(n => String(n) === query.get("limit")) ?? 10;
  const order = query.get("order") === "oldest" ? "oldest" : "newest";
  const pageParam = query.get("page") ?? "1";
  const requested = /^[1-9]\d{0,8}$/.test(pageParam) ? Number(pageParam) : 1;
  const at = requested > 1 ? query.get("at") ?? undefined : undefined;
  const [openRow, setOpenRow] = useState<number | null>(null);
  const result = useLive(() => getBlockPage({ hours: hours || undefined, page: requested, limit, order, at }),
    [hours, requested, limit, order, at], live && requested === 1, 8_000, ["blocks-list", hours, requested, limit, order, at].join(":"));
  const series = useLive(() => getSeries(24), [], live, 60_000, "blocks:hourly");
  const rows = result.data?.blocks ?? [];
  const current = result.data?.page ?? requested;
  const maxExt = Math.max(0, ...rows.map(b => b.extrinsic_count));
  const maxEvents = Math.max(0, ...rows.map(b => b.event_count));
  const rangeLabel = windows.find(w => w.hours === hours)!.label;
  const typical = net?.blocks_24h ? (net.extrinsics_24h / net.blocks_24h).toLocaleString("en-US", { maximumFractionDigits: 1 }) : "—";

  function change(options: { page?: number; hours?: number; limit?: number; order?: string }) {
    const next = new URLSearchParams();
    const nextPage = options.page ?? 1;
    const nextHours = options.hours ?? hours, nextLimit = options.limit ?? limit, nextOrder = options.order ?? order;
    if (nextHours !== 24) next.set("hours", String(nextHours));
    if (nextLimit !== 10) next.set("limit", String(nextLimit));
    if (nextOrder !== "newest") next.set("order", nextOrder);
    if (nextPage > 1) {
      next.set("page", String(nextPage));
      if (result.data) next.set("at", result.data.at);
    }
    setOpenRow(null);
    window.location.hash = href("blocks") + (next.size ? "?" + next : "");
  }

  return <div className="blocks-list chain-ledger">
    <div className="block-metrics">
      <LedgerMetric icon="block" label="Finalized blocks" value={int(net?.chain_finalized)} note="Latest height on-chain"/>
      <LedgerMetric icon="clock" label="Avg block time" value={net?.avg_block_time_ms != null ? (net.avg_block_time_ms / 1000).toFixed(2) + " s" : "—"} note="Up to 500 indexed blocks"/>
      <LedgerMetric icon="transactions" label="Avg extrinsics / block" value={typical} note={net ? int(net.extrinsics_24h) + " extrinsics in 24h" : undefined}/>
      <LedgerMetric icon="trendUp" label="Blocks (24h)" value={int(net?.blocks_24h)}>
        {series.data && net && <HourlyBlocks points={series.data.points} observedAt={net.observed_at}/>}
      </LedgerMetric>
    </div>

    <section className="block-ledger" aria-labelledby="block-ledger-title">
      <header className="block-ledger-heading"><ExplorerIcon name="block"/><h2 id="block-ledger-title">Finalized blocks</h2>
        {net && <small>{int(net.blocks_indexed)} indexed blocks</small>}
        <select aria-label="Block order" value={order} onChange={e => change({ order: e.target.value })}>
          <option value="newest">Newest first</option><option value="oldest">Oldest first</option>
        </select>
      </header>
      <div className="block-filters"><span className="block-finality"><i/>Finalized</span>
        <span>Time range</span><div role="group" aria-label="Time range">
          {windows.map(w => <button key={w.hours} type="button" aria-pressed={hours === w.hours} onClick={() => change({ hours: w.hours })}>{w.label}</button>)}
        </div>
      </div>
      <ResponsiveTable aria-label="Finalized blocks" className="block-ledger-table">
        <thead><tr>{["Height", "Block hash", "Time", "Extrinsics", "Events", "Fees", "Signers", "Actions"].map(h => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map(b => <tr key={b.height}>
          <td><a className="block-height" href={href("blocks", b.height)}><ExplorerIcon name="block"/>{int(b.height)}</a></td>
          <td><Hash value={b.hash} head={8} tail={6}/></td>
          <td><When iso={b.time}/></td>
          <td><Volume count={b.extrinsic_count} max={maxExt} kind="extrinsics"/></td>
          <td><Volume count={b.event_count} max={maxEvents} kind="events"/></td>
          <td><span className="block-fee" title={b.fees_planck == null ? undefined : b.fees_planck + " planck"}>{flop(b.fees_planck, 3)}</span></td>
          <td>{int(b.signers)}</td>
          <td><div className="block-actions" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpenRow(null); }}
            onKeyDown={e => { if (e.key === "Escape") { setOpenRow(null); e.currentTarget.querySelector("button")?.focus(); } }}>
            <button type="button" aria-expanded={openRow === b.height} aria-label={"Actions for block " + int(b.height)}
              onClick={() => setOpenRow(openRow === b.height ? null : b.height)}>···</button>
            {openRow === b.height && <div><a href={href("blocks", b.height)}>View block</a><a href={"/api/v1/blocks/" + b.height} target="_blank" rel="noreferrer">View JSON ↗</a></div>}
          </div></td>
        </tr>)}</tbody>
      </ResponsiveTable>
      {result.error ? <p role="alert" className="block-message">Could not load blocks. <button onClick={result.refresh}>Retry</button></p>
        : !rows.length && <p role="status" className="block-message">{result.data ? "No indexed blocks in this time range." : "Loading blocks…"}</p>}

      <LedgerPagination total={result.data?.total} current={current} limit={limit} noun="blocks" label="Block pagination"
        rangeLabel={hours ? rangeLabel : "all time"} onSize={n => change({ limit: n })} onPage={p => change({ page: p })}/>
    </section>
  </div>;
}
