import { Fragment, useEffect, useRef, useState } from "react";
import { getEventPage, getEventSummary, type ChainEvent, type EventSummary } from "../api";
import { LedgerMetric, LedgerPagination, ledgerSizes, ledgerWindows } from "../components/ChainLedger";
import { ExplorerIcon } from "../components/ExplorerBrand";
import { ResponsiveTable } from "../components/ResponsiveTable";
import { int } from "../format";
import { useLive } from "../useLive";
import { href, useRoute } from "../useRoute";
import "./events-list.css";

const windows = ledgerWindows.filter(w => w.hours > 0);
const quickSections = ["System", "Balances", "Compute", "Ledger", "Assets"];
const eventId = (e: ChainEvent) => e.height + ":" + e.event_index;

function Metrics({ data, range }: { data: EventSummary | null; range: string }) {
  const peak = Math.max(1, ...(data?.trend ?? []));
  const change = data?.previous ? 100 * (data.total - data.previous) / data.previous : null;
  const delta = change === null ? "No prior events indexed" : (change > 0 ? "+" : "") + change.toFixed(1) + "% vs prior indexed " + range;
  const last = data?.latest;
  return <div className="block-metrics">
    <LedgerMetric icon="bolt" label={`Total events (${range})`} value={int(data?.total)} note={data ? delta : undefined}>
      {data && <div className="block-spark" role="img" aria-label={"Indexed events over " + range}>
        {data.trend.map((n, i) => <i key={i} style={{ height: Math.max(2, n * 100 / peak) + "%", opacity: n ? 1 : .22 }} title={int(n) + " events"}/>)}
      </div>}
    </LedgerMetric>
    <LedgerMetric icon="layers" label={`Unique methods (${range})`} value={int(data?.unique_methods)} note={data ? "Across " + int(data.sections.length) + " retained sections" : undefined}/>
    <LedgerMetric icon="block" label="Avg. events / block" value={data?.average == null ? "—" : data.average.toFixed(1)} note={data ? "Last " + int(data.blocks_sampled) + " indexed blocks" : undefined}/>
    <LedgerMetric icon="clock" label="Latest event" value={last ? int(last.height) + " #" + last.event_index : "—"} note={last ? last.section + "." + last.method : undefined}/>
  </div>;
}

// Highlight JSON tokens as text nodes so decoded runtime values stay inert.
function DecodedJson({ text }: { text: string }) {
  const tokens = text.split(/("(?:\\.|[^"\\])*"\s*:|"(?:\\.|[^"\\])*"|\b(?:true|false|null)\b|-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)/g);
  return <pre><code>{tokens.map((t, i) => i % 2
    ? <span key={i} className={t.endsWith(":") ? "ev-key" : t.startsWith('"') ? "ev-string" : "ev-atom"}>{t}</span> : t)}</code></pre>;
}

function Inspector({ event, onInspect }: { event: ChainEvent; onInspect: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [full, setFull] = useState(false);
  const [copyLabel, setCopyLabel] = useState("Copy JSON");
  const text = JSON.stringify(event.data ?? null, null, 2);
  async function copy() {
    onInspect();
    try { await navigator.clipboard.writeText(text); setCopyLabel("Copied"); }
    catch { setCopyLabel("Copy unavailable"); }
  }
  const preview = text.length > 10_000 ? text.slice(0, 10_000) + "\n…" : text;
  const title = "Decoded event " + eventId(event);
  return <div className="ev-inspector">
    <section><h3><ExplorerIcon name="info"/>Event details</h3>
      <dl><dt>Block</dt><dd><a href={href("blocks", event.height)}>{int(event.height)}</a></dd>
        <dt>Index</dt><dd>#{event.event_index}</dd><dt>Section</dt><dd>{event.section}</dd><dt>Method</dt><dd>{event.method}</dd></dl>
    </section>
    <section><header><h3><ExplorerIcon name="code"/>Decoded event</h3>
      <button aria-label={copyLabel} title={copyLabel} onClick={copy}><ExplorerIcon name={copyLabel === "Copied" ? "check" : "transactions"}/></button>
      <button aria-label="Expand decoded event" title="Expand decoded event" onClick={() => { onInspect(); setFull(true); dialog.current?.showModal(); }}><ExplorerIcon name="expand"/></button>
    </header><DecodedJson text={preview}/></section>
    <dialog ref={dialog} aria-label={title} onClose={() => setFull(false)} onClick={e => { if (e.target === e.currentTarget) dialog.current?.close(); }}>
      <div><header><h3>{title}</h3><button onClick={copy}>{copyLabel}</button><button onClick={() => dialog.current?.close()}>Close</button></header>
        {full && <DecodedJson text={text}/>}</div>
    </dialog>
  </div>;
}

export function Events({ live }: { live: boolean }) {
  const { query } = useRoute();
  const activeWindow = windows.find(w => String(w.hours) === query.get("hours")) ?? windows[0]!;
  const limit = ledgerSizes.find(n => String(n) === query.get("limit")) ?? 10;
  const rawPage = query.get("page") ?? "1", page = /^[1-9]\d{0,8}$/.test(rawPage) ? Number(rawPage) : 1;
  const anchor = page > 1 && query.has("anchor") ? Number(query.get("anchor")) : undefined;
  const section = query.get("section") || undefined, method = query.get("method") || undefined;
  const signer = query.get("signer") || undefined, group = query.get("group") || undefined;
  const q = query.get("q") || undefined, oldest = query.get("order") === "oldest";
  const [draft, setDraft] = useState(q ?? "");
  const [expanded, setExpanded] = useState<string | null | undefined>(undefined);
  useEffect(() => { setDraft(q ?? ""); }, [q]);
  const summary = useLive(() => getEventSummary(activeWindow.hours), [activeWindow.hours], live, 30_000, "events:summary:" + activeWindow.hours);
  const params = { hours: activeWindow.hours, limit, page, anchor, section, method, signer, group, q, order: oldest ? "oldest" : "newest" };
  const key = "events:browse:" + JSON.stringify(params);
  const feed = useLive(() => getEventPage(params), [key], live && page === 1 && !expanded, 15_000, key);
  const rows = feed.data?.events ?? [];
  const open = expanded === undefined && rows[0] ? eventId(rows[0]) : expanded;
  const sections = summary.data?.sections ?? [];
  const isQuick = (name: string) => name === "Compute" ? group === "compute" : section === name.toLowerCase();
  function change(values: Record<string, string | number | undefined>, nextPage = 1) {
    const next = new URLSearchParams(query);
    next.delete("page"); next.delete("anchor");
    for (const [k, v] of Object.entries(values)) {
      if (v === undefined || v === "") next.delete(k); else next.set(k, String(v));
    }
    if (nextPage > 1 && feed.data) { next.set("page", String(nextPage)); next.set("anchor", String(feed.data.anchor)); }
    setExpanded(undefined);
    location.hash = href("events") + (next.size ? "?" + next : "");
  }
  const reverseOrder = () => change({ order: oldest ? undefined : "oldest" });
  function toggle(id: string) { setExpanded(id === open ? null : id); }

  return <div className="events-list chain-ledger">
    <Metrics data={summary.data} range={activeWindow.label}/>
    {summary.error && <p className="ev-notice" role="alert">Could not refresh event metrics. <button onClick={summary.refresh}>Retry metrics</button></p>}
    <section className="block-ledger" aria-labelledby="events-ledger-title">
      <header className="block-ledger-heading"><ExplorerIcon name="code"/><h2 id="events-ledger-title">Events</h2>
        {feed.data && <small>{int(feed.data.total)} retained events ({activeWindow.label})</small>}</header>
      <div className="ev-filters">
        <div className="ev-chips" role="group" aria-label="Section">
          <button aria-pressed={!section && !group} onClick={() => change({ section: undefined, group: undefined, method: undefined })}>All</button>
          {quickSections.map(name => <button key={name} aria-pressed={isQuick(name)} onClick={() => change({
            section: name === "Compute" ? undefined : name.toLowerCase(), group: name === "Compute" ? "compute" : undefined, method: undefined,
          })}>{name}</button>)}
          <select aria-label="Choose section" value={section ?? ""} onChange={e => change({ section: e.target.value, group: undefined, method: undefined })}>
            <option value="">+ Section</option>{(section && !sections.includes(section) ? [section, ...sections] : sections).map(s => <option key={s}>{s}</option>)}
          </select>
        </div>
        <div className="ev-window" role="group" aria-label="Time range"><span>Time range</span>
          {windows.map(w => <button key={w.hours} aria-pressed={w.hours === activeWindow.hours} onClick={() => change({ hours: w.hours === 24 ? undefined : w.hours })}>{w.label}</button>)}
        </div>
        <button className="ev-mobile-order" onClick={reverseOrder} aria-label="Change block order">{oldest ? "Oldest first ↑" : "Newest first ↓"}</button>
        <form className="ev-search" onSubmit={e => { e.preventDefault(); change({ q: draft.trim() }); }}>
          <button type="submit" aria-label="Search events" title="Search events"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/></svg></button>
          <input type="search" aria-label="Method, signer address or field name" value={draft} maxLength={128}
            placeholder="Method, signer or field name…" onChange={e => { setDraft(e.target.value); if (!e.target.value && q) change({ q: undefined }); }}/>
        </form>
      </div>
      {(method || signer || q) && <div className="ev-active">{[["method", method], ["signer", signer], ["q", q]].map(([k, v]) =>
        v && <button key={k} aria-label={"Remove filter " + v} onClick={() => change({ [k!]: undefined })}>{v} ×</button>)}</div>}
      <ResponsiveTable aria-label="Decoded events" className="block-ledger-table ev-table">
        <thead><tr><th aria-label="Block" aria-sort={oldest ? "ascending" : "descending"}><button aria-label="Reverse block order" onClick={reverseOrder}>Block {oldest ? "↑" : "↓"}</button></th>
          {["#","Event","Section","Extrinsic","Fields","Details"].map(h => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map(e => {
          const id = eventId(e), selected = open === id, n = Object.keys(e.data ?? {}).length;
          return <Fragment key={id}><tr key={id} className={selected ? "ev-row selected" : "ev-row"}>
            <td><a className="block-height" href={href("blocks", e.height)}><ExplorerIcon name="block"/>{int(e.height)}</a></td><td>{e.event_index}</td>
            <td><button className="ev-name" aria-expanded={selected} title={e.section + "." + e.method} onClick={() => toggle(id)}>{e.section}.{e.method}</button></td>
            <td><button className="ev-section" title={"Filter by " + e.section} onClick={() => change({ section: e.section, method: undefined, group: undefined })}>{e.section}</button></td>
            <td>{e.ext_index === null ? e.phase ?? "—" : <a className="ev-extrinsic" href={href("extrinsics", e.height, e.ext_index)}>{e.ext_index}</a>}</td>
            <td><button className="ev-fields" aria-expanded={selected} onClick={() => toggle(id)}>{selected ? "▾" : "▸"} {n} {n === 1 ? "field" : "fields"}</button></td>
            <td><button className="ev-toggle" aria-label={"Event details " + id} aria-expanded={selected} onClick={() => toggle(id)}><ExplorerIcon name="chevron"/></button></td>
          </tr>{selected && <tr key={id + "-details"} className="ev-expanded"><td colSpan={7}><Inspector event={e} onInspect={() => setExpanded(id)}/></td></tr>}</Fragment>;
        })}</tbody>
      </ResponsiveTable>
      {feed.error ? <p className="block-message" role="alert">Could not load events. {feed.error} <button onClick={feed.refresh}>Retry</button></p>
        : !rows.length && <p className="block-message" role="status">{feed.data ? "No retained events match these filters." : "Loading events…"}</p>}
      <LedgerPagination total={feed.data?.total} current={feed.data?.page ?? page} limit={limit} noun="events" label="Event pagination" rangeLabel={activeWindow.label}
        onSize={n => change({ limit: n === 10 ? undefined : n })} onPage={p => change({}, p)}/>
    </section>
  </div>;
}
