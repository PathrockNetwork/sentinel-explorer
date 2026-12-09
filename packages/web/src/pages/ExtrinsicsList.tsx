import { Fragment, useEffect, useState } from "react";
import { getExtrinsicPage, getExtrinsicSummary, type ExtrinsicSummary } from "../api";
import { LedgerMetric, LedgerPagination, ledgerSizes, ledgerWindows } from "../components/ChainLedger";
import { ExplorerIcon } from "../components/ExplorerBrand";
import { ResponsiveTable } from "../components/ResponsiveTable";
import { Addr, Json, When } from "../components/pieces";
import { int } from "../format";
import { useLive } from "../useLive";
import { href, useRoute } from "../useRoute";
import "./extrinsics-list.css";

function share(count: number, total: number) {
  return total ? (100 * count / total).toFixed(2) + "%" : "—";
}

function Metrics({ data, range }: { data: ExtrinsicSummary | null; range: string }) {
  const family = data?.families[0];
  const bins = data?.top_family_hourly ?? [];
  const endHour = data ? Math.floor(Date.parse(data.at) / 3_600_000) : 0;
  const peak = Math.max(1, ...bins);
  return <div className="block-metrics">
    <LedgerMetric icon="layers" label="Decoded extrinsics" value={int(data?.total)} note={"Retained finalized calls · " + range}/>
    <LedgerMetric icon="successCircle" label="Success rate" value={data ? share(data.successful, data.total) : "—"}
      note={data ? int(data.successful) + " successful" + (data.unknown ? " · " + int(data.unknown) + " unknown" : "") : undefined}/>
    <LedgerMetric icon="failCircle" label="Failed calls" value={int(data?.failed)} note={data?.total ? share(data.failed, data.total) + " of total" : undefined}/>
    <LedgerMetric icon="transactions" label="Most active call family" value={family?.section ?? "—"}
      note={family && data ? int(family.calls) + " calls (" + share(family.calls, data.total) + ")" : undefined}>
      {family && <div className="block-spark" role="img" aria-label={family.section + " calls per hour over the latest 24 hourly buckets"}>
        {bins.map((n, i) => <i key={i} style={{ height: Math.max(2, 100 * n / peak) + "%", opacity: n ? 1 : .22 }}
          title={new Date((endHour - 23 + i) * 3_600_000).toLocaleString() + " · " + int(n) + " calls"}/>)}
      </div>}
    </LedgerMetric>
  </div>;
}

export function ExtrinsicsList({ live }: { live: boolean }) {
  const { query } = useRoute();
  const selectedWindow = ledgerWindows.find(w => String(w.hours) === query.get("hours")) ?? ledgerWindows[1];
  const limit = ledgerSizes.find(n => String(n) === query.get("limit")) ?? 10;
  const rawPage = query.get("page") ?? "1";
  const page = /^[1-9]\d{0,8}$/.test(rawPage) ? Number(rawPage) : 1;
  const anchor = page > 1 ? query.get("anchor") ?? undefined : undefined;
  const section = query.get("section") || undefined, method = query.get("method") || undefined;
  const signer = query.get("signer") || undefined, result = query.get("result") || undefined;
  const [draftSigner, setDraftSigner] = useState(signer ?? "");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [openRow, setOpenRow] = useState<string | null>(null);
  useEffect(() => { setDraftSigner(signer ?? ""); }, [signer]);
  const summary = useLive(() => getExtrinsicSummary(selectedWindow.hours), [selectedWindow.hours], live, 60_000, "extrinsics:summary:" + selectedWindow.hours);
  const feed = useLive(() => getExtrinsicPage({ hours: selectedWindow.hours, limit, page, anchor, section, method, signer, result }),
    [selectedWindow.hours, limit, page, anchor, section, method, signer, result], live && page === 1, 12_000,
    JSON.stringify(["extrinsics:browse", selectedWindow.hours, limit, page, anchor, section, method, signer, result]));
  const rows = feed.data?.extrinsics ?? [];
  const range = selectedWindow.hours ? selectedWindow.label : "all retained";
  const families = summary.data?.families.map(f => f.section) ?? [];
  const options = section && !families.includes(section) ? [section, ...families] : families;

  function change(values: Record<string, string | number | undefined>, nextPage = 1) {
    const next = new URLSearchParams(query);
    next.delete("page"); next.delete("anchor");
    for (const [k, v] of Object.entries(values)) {
      if (v === undefined || v === "") next.delete(k); else next.set(k, String(v));
    }
    if (nextPage > 1) {
      next.set("page", String(nextPage));
      if (feed.data) next.set("anchor", feed.data.anchor);
    }
    setOpenRow(null); setExpanded(null);
    location.hash = href("extrinsics") + (next.size ? "?" + next : "");
  }

  return <div className="extrinsics-list chain-ledger">
    <Metrics data={summary.data} range={range}/>
    {summary.error && <p className="ext-notice" role="alert">Could not refresh activity metrics. <button onClick={summary.refresh}>Retry metrics</button></p>}
    <section className="block-ledger" aria-labelledby="ext-ledger-title">
      <header className="block-ledger-heading"><h2 id="ext-ledger-title">Extrinsics</h2><small>Newest first · decoded against runtime metadata</small></header>
      <div className="ext-filters">
        <div className="ext-windows" role="group" aria-label="Time range">
          {ledgerWindows.map(w => <button key={w.hours} aria-pressed={w.hours === selectedWindow.hours}
            onClick={() => change({ hours: w.hours === 24 ? undefined : w.hours })}>{w.label}</button>)}
        </div>
        <label className="ext-select"><ExplorerIcon name="transactions"/><span>Call family</span>
          <select aria-label="Call family" value={section ?? ""} onChange={e => change({ section: e.target.value, method: undefined })}>
            <option value="">All call families</option>{options.map(s => <option key={s}>{s}</option>)}
          </select>
        </label>
        <form className="ext-search" onSubmit={e => { e.preventDefault(); change({ signer: draftSigner.trim() }); }}>
          <button type="submit" aria-label="Search signer" title="Search signer"><ExplorerIcon name="user"/></button>
          <input type="search" aria-label="Signer address or prefix" placeholder="Search signer (address or prefix)…" pattern="[1-9A-HJ-NP-Za-km-z]{1,48}"
            title="Enter a Base58 signer address or prefix and press Enter" maxLength={48} value={draftSigner}
            onChange={e => { setDraftSigner(e.target.value); if (!e.target.value && signer) change({ signer: undefined }); }}/>
        </form>
        <label className="ext-select"><ExplorerIcon name="successCircle"/><span>Result</span>
          <select aria-label="Result" value={result ?? ""} onChange={e => change({ result: e.target.value })}>
            <option value="">All results</option><option value="success">Success</option><option value="failed">Failed</option><option value="unknown">Unknown</option>
          </select>
        </label>
        <button className="ext-clear" onClick={() => {setOpenRow(null); setExpanded(null); setDraftSigner(""); location.hash = href("extrinsics");}}><ExplorerIcon name="refresh"/>Clear</button>
      </div>
      {method && <p className="ext-method">Call filter <button title="Remove method filter" onClick={() => change({ method: undefined })}>{section}.{method} ×</button></p>}
      <ResponsiveTable aria-label="Decoded extrinsics" className="block-ledger-table ext-table">
        <thead><tr>{["Block","Idx","Call","Signer","Result","Arguments","Time","Actions"].map(h => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map(e => {
          const ref = e.height + ":" + e.ext_index, url = href("extrinsics", e.height, e.ext_index);
          const outcome = e.success === true ? "success" : e.success === false ? "failed" : "unknown";
          const count = e.args == null ? 0 : Object.keys(e.args).length;
          return <Fragment key={ref}><tr>
            <td><a className="block-height" href={href("blocks", e.height)}><ExplorerIcon name="block"/>{int(e.height)}</a></td>
            <td><a className="ext-index" href={url} aria-label={"Extrinsic " + ref}>{e.ext_index}</a></td>
            <td><div className="ext-call"><ExplorerIcon name="block"/><div><a href={url} title={e.section + "." + e.method}>{e.section}.{e.method}</a>
              <small>{e.section}{e.nested?.length ? " · batch of " + int(e.nested.length) : ""}</small></div></div></td>
            <td>{e.is_signed ? <Addr address={e.signer} head={7} tail={5}/> : <span className="ext-unsigned">Unsigned</span>}</td>
            <td><span className={"ext-outcome " + outcome} title={e.error ?? undefined}>{outcome}</span></td>
            <td>{e.args == null ? "—" : <button className="ext-args" aria-expanded={expanded === ref}
              aria-label={"Show arguments for " + ref} onClick={() => setExpanded(expanded === ref ? null : ref)}>
              <span aria-hidden="true">{expanded === ref ? "▾" : "▸"}</span> {count} {count === 1 ? "arg" : "args"}
            </button>}</td>
            <td><When iso={e.time}/></td>
            <td><div className="block-actions" onBlur={ev => { if (!ev.currentTarget.contains(ev.relatedTarget)) setOpenRow(null); }}
              onKeyDown={ev => { if (ev.key === "Escape") { setOpenRow(null); ev.currentTarget.querySelector("button")?.focus(); } }}>
              <button type="button" aria-label={"Actions for extrinsic " + ref} aria-expanded={openRow === ref} onClick={() => setOpenRow(openRow === ref ? null : ref)}>···</button>
              {openRow === ref && <div><a href={url}>View extrinsic</a><a href={href("blocks", e.height)}>View block</a>
                <a href={"/api/v1/extrinsics/" + ref} target="_blank" rel="noreferrer">View JSON ↗</a></div>}
            </div></td>
          </tr>{expanded === ref && <tr className="ext-expanded"><td colSpan={8}>
            <Json value={e.args} label={"Decoded arguments for " + ref} open/>
          </td></tr>}</Fragment>;
        })}</tbody>
      </ResponsiveTable>
      {feed.error ? <p className="block-message" role="alert">Could not load extrinsics. {feed.error} <button onClick={feed.refresh}>Retry</button></p>
        : !rows.length && <p className="block-message" role="status">{feed.data ? "No retained extrinsics match these filters." : "Loading extrinsics…"}</p>}
      <LedgerPagination total={feed.data?.total} current={feed.data?.page ?? page} limit={limit} noun="extrinsics" label="Extrinsic pagination" rangeLabel={range}
        onSize={n => change({ limit: n === 10 ? undefined : n })} onPage={p => change({}, p)}/>
    </section>
  </div>;
}
