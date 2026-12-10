import { Fragment, useEffect, useRef, useState } from "react";
import { getTransferCall, getTransferPage, getTransferSummary, type Transfer, type TransferSummary } from "../api";
import { LedgerMetric, LedgerPagination, ledgerSizes, ledgerWindows } from "../components/ChainLedger";
import { ExplorerIcon } from "../components/ExplorerBrand";
import { Addr } from "../components/pieces";
import { ResponsiveTable } from "../components/ResponsiveTable";
import { compactFlop, int } from "../format";
import { flop } from "../lib";
import { useLive } from "../useLive";
import { href, useRoute } from "../useRoute";
import "./transfers-list.css";

const windows = ledgerWindows.filter(w => w.hours > 0);
const addressPattern = /^5[1-9A-HJ-NP-Za-km-z]{47}$/;
const decimal = /^(\d{1,39})(\.\d{1,18})?$/;
const transferId = (row: Transfer) => row.height + ":" + row.event_index;

function comparison(current: number | string, previous: number | string | null, range: string) {
  if (previous === null) return "Prior window incomplete";
  const prior = BigInt(previous);
  if (!prior) return "No prior activity";
  const tenths = Number((BigInt(current) - prior) * 1000n / prior) / 10;
  return (tenths > 0 ? "+" : "") + tenths.toFixed(1) + "% vs prior " + range;
}

function Metrics({ data, range }: { data: TransferSummary | null; range: string }) {
  const peak = Math.max(1, ...(data?.trend ?? []));
  return <div className="block-metrics">
    <LedgerMetric icon="transfer" label={`Total transfers (${range})`} value={int(data?.total)}
      note={data ? comparison(data.total, data.previous_total, range) : undefined}>
      {data && <div className="block-spark" role="img" aria-label={"Indexed transfers over " + range}>
        {data.trend.map((n,i) => <i key={i} style={{height: Math.max(2, n * 100 / peak) + "%", opacity: n ? 1 : .22}} title={int(n) + " transfers"}/>)}
      </div>}
    </LedgerMetric>
    <LedgerMetric icon="database" label={`Total volume (${range})`} value={compactFlop(data?.volume_planck)}
      note={data ? comparison(data.volume_planck, data.previous_volume_planck, range) : undefined}/>
    <LedgerMetric icon="user" label={`Unique senders (${range})`} value={int(data?.senders)}/>
    <LedgerMetric icon="users" label={`Unique receivers (${range})`} value={int(data?.receivers)}/>
  </div>;
}

function Amount({ row, exact = false }: { row: Transfer; exact?: boolean }) {
  return <span className="tr-amount" title={flop(row.amount_planck, 18)}>{flop(row.amount_planck, exact ? 18 : 6)}</span>;
}

function Party({ address, role }: { address: string; role: string }) {
  return <div className="tr-party"><span className="tr-avatar"><ExplorerIcon name="user"/></span>
    <div><Addr address={address} head={7} tail={6}/><small>{role}</small></div></div>;
}

function Inspector({ row, pin }: { row: Transfer; pin: () => void }) {
  const id = transferId(row);
  const detail = useLive(() => getTransferCall(row.height, row.event_index), [id], false, 0, "transfers:call:" + id);
  const call = detail.data, name = call?.section && call.method ? call.section + "." + call.method : undefined;
  const raw = name && call?.args != null ? name + "(" + JSON.stringify(call.args, null, 2) + ")" : undefined;
  const unavailable = detail.error ? "Could not load the call." : !call ? "Loading call…" :
    call.ext_index === null && call.phase ? "Block " + call.phase + " · no parent extrinsic" : "Call data unavailable";
  const dialog = useRef<HTMLDialogElement>(null);
  const [full, setFull] = useState(false), [copyLabel, setCopyLabel] = useState("Copy raw call");
  const result = call?.success === true ? "Success" : call?.success === false ? "Failed" : "Unknown";
  async function copy() {
    if (!raw) return;
    pin();
    try { await navigator.clipboard.writeText(raw); setCopyLabel("Copied"); }
    catch { setCopyLabel("Copy unavailable"); }
  }
  return <div className="tr-inspector">
    <section><h3><ExplorerIcon name="info"/>Transfer details</h3>
      <div className="tr-parties"><Party address={row.from_address} role="Sender"/><ExplorerIcon name="arrowRight"/><Party address={row.to_address} role="Receiver"/></div>
      <dl><div><dt>Amount</dt><dd><Amount row={row} exact/></dd></div>
        <div><dt>Block</dt><dd><a href={href("blocks",row.height)}>{int(row.height)}</a></dd></div>
        <div><dt>Extrinsic</dt><dd>{call?.ext_index != null ? <a className="tr-kind" href={href("extrinsics",row.height,call.ext_index)}>{name ?? "#" + call.ext_index}</a> : "—"}</dd></div>
        <div><dt>Event index</dt><dd>#{row.event_index}</dd></div>
        <div><dt>Result</dt><dd><span className={"tr-result " + result.toLowerCase()}>{call ? result : "—"}</span></dd></div>
      </dl>
    </section>
    <section className="tr-raw"><header><h3><ExplorerIcon name="code"/>Raw call</h3>
      <button disabled={!raw} aria-label={copyLabel} title={copyLabel} onClick={copy}><ExplorerIcon name={copyLabel === "Copied" ? "check" : "transactions"}/></button>
      <button disabled={!raw} aria-label="Expand raw call" title="Expand raw call" onClick={() => { pin(); setFull(true); dialog.current?.showModal(); }}><ExplorerIcon name="expand"/></button>
    </header>{raw ? <pre><code>{raw.length > 6000 ? raw.slice(0,6000) + "\n…" : raw}</code></pre> :
      <p role="status">{unavailable} {detail.error && <button onClick={detail.refresh}>Retry call</button>}</p>}
    </section>
    <dialog ref={dialog} aria-label={"Raw call for transfer " + id} onClose={() => setFull(false)} onClick={e => { if (e.target === e.currentTarget) dialog.current?.close(); }}>
      <div><header><h3>{name}</h3><button onClick={copy}>{copyLabel}</button><button onClick={() => dialog.current?.close()}>Close</button></header>
        {full && <pre><code>{raw}</code></pre>}</div>
    </dialog>
  </div>;
}

export function Transfers({ live }: { live: boolean }) {
  const { query } = useRoute();
  const range = windows.find(w => String(w.hours) === query.get("hours")) ?? windows[0]!;
  const limit = ledgerSizes.find(n => String(n) === query.get("limit")) ?? 10;
  const page = /^[1-9]\d{0,8}$/.test(query.get("page") ?? "") ? Number(query.get("page")) : 1;
  const get = (k: string) => query.get(k) || undefined;
  const address = get("address"), q = get("q"), min = get("min"), max = get("max"), asset = get("asset");
  const direction = get("direction") ?? "all", sort = get("sort") ?? "newest";
  const needsAddress = direction !== "all" && !address && !addressPattern.test(q ?? "");
  const params = { hours: range.hours, limit, page, anchor: page > 1 ? get("anchor") : undefined, address, q, min, max, asset, direction, sort };
  const key = "transfers:browse:" + JSON.stringify(params);
  const [selection, setSelection] = useState<{ key: string; id: string | null }>();
  const expanded = selection?.key === key ? selection.id : undefined;
  const summary = useLive(() => getTransferSummary(range.hours), [range.hours], live, 90_000, "transfers:summary:" + range.hours);
  const feed = useLive(() => needsAddress ? Promise.resolve({ transfers: [], page: 1, total: 0, anchor: 0 }) : getTransferPage(params),
    [key], live && page === 1 && !expanded && !needsAddress, 15_000, key);
  const data = needsAddress ? null : feed.data, rows = data?.transfers ?? [];
  const open = expanded === undefined && rows[0] ? transferId(rows[0]) : expanded;
  const [search, setSearch] = useState(""), [minimum, setMinimum] = useState(""), [maximum, setMaximum] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState("");
  useEffect(() => { setSearch(address ?? q ?? ""); setMinimum(min ?? ""); setMaximum(max ?? ""); setProblem(""); }, [address, q, min, max]);
  function change(values: Record<string, string | undefined>, nextPage = 1) {
    const next = new URLSearchParams(query);
    next.delete("page"); next.delete("anchor");
    for (const [k,v] of Object.entries(values)) { if (v) next.set(k,v); else next.delete(k); }
    if (nextPage > 1 && data) { next.set("page", String(nextPage)); next.set("anchor", String(data.anchor)); }
    setSelection(undefined); setProblem("");
    location.hash = href("transfers") + (next.size ? "?" + next : "");
  }
  function apply() {
    const term = search.trim(), lo = minimum.trim(), hi = maximum.trim();
    if ((lo && !decimal.test(lo)) || (hi && !decimal.test(hi))) { setProblem("Enter a FLOP amount with up to 18 decimal places."); return; }
    if (direction !== "all" && !addressPattern.test(term)) { setProblem("Enter the full SS58 address for this direction."); input.current?.focus(); return; }
    change({ address: addressPattern.test(term) ? term : undefined, q: addressPattern.test(term) ? undefined : term, min: lo, max: hi });
  }
  function chooseDirection(value: string) {
    const candidate = search.trim(), account = addressPattern.test(candidate) ? candidate : address;
    change({ direction: value === "all" ? undefined : value, address: account, q: account ? undefined : q });
    if (value !== "all" && !account) input.current?.focus();
  }
  function toggle(id: string) { setSelection({ key, id: open === id ? null : id }); }
  const nextSort = sort === "newest" ? "amount-desc" : sort === "amount-desc" ? "amount-asc" : undefined;
  const retention = summary.data?.retention_hours;
  const rangeLabel = retention && retention < range.hours ? range.label + " · " + retention + "h retention" : range.label;
  const active = Boolean(address || q || min || max || direction !== "all" || asset || problem);
  return <div className="transfers-list chain-ledger">
    <Metrics data={summary.data} range={range.label}/>
    {summary.error && <p role="alert">Could not load transfer metrics. <button onClick={summary.refresh}>Retry metrics</button></p>}
    <section className="block-ledger" aria-labelledby="tr-title">
      <header className="block-ledger-heading"><ExplorerIcon name="transfer"/><h2 id="tr-title">Transfers</h2>
        {data && <small>{int(data.total)} transfers ({rangeLabel})</small>}</header>
      <form className="tr-filters" onSubmit={e => { e.preventDefault(); apply(); }}>
        <div className="tr-segment" role="group" aria-label="Transfer direction">{[["all","All"],["in","Incoming"],["out","Outgoing"]].map(([value,label]) =>
          <button type="button" key={value} aria-pressed={direction === value} onClick={() => chooseDirection(value!)}>{value !== "all" && <span aria-hidden="true">{value === "in" ? "↓ " : "↑ "}</span>}{label}</button>)}</div>
        <label className="tr-asset"><ExplorerIcon name="layers"/>Asset <select aria-label="Asset" value={asset ?? "all"} onChange={e => change({ asset: e.target.value === "all" ? undefined : e.target.value })}>
          <option value="all">All</option><option value="FLOP">FLOP</option></select></label>
        <input aria-label="Minimum FLOP amount" title="Minimum FLOP amount · Enter to apply" placeholder="Min amount" maxLength={58} inputMode="decimal" value={minimum} onChange={e => setMinimum(e.target.value)}/>
        <input aria-label="Maximum FLOP amount" title="Maximum FLOP amount · Enter to apply" placeholder="Max amount" maxLength={58} inputMode="decimal" value={maximum} onChange={e => setMaximum(e.target.value)}/>
        <div className="tr-range" role="group" aria-label="Time range"><span>Time range</span><div className="tr-segment">
          {windows.map(w => <button type="button" key={w.hours} aria-pressed={range.hours === w.hours} onClick={() => change({ hours: w.hours === 24 ? undefined : String(w.hours) })}>{w.label}</button>)}</div></div>
        <label className="tr-mobile-sort">Sort <select aria-label="Transfer order" value={sort} onChange={e => change({ sort: e.target.value === "newest" ? undefined : e.target.value })}>
          <option value="newest">Newest first</option><option value="amount-desc">Largest amount</option><option value="amount-asc">Smallest amount</option></select></label>
        <div className="tr-search"><button type="submit" title="Apply filters" aria-label="Apply transfer filters"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/></svg></button>
          <input ref={input} type="search" aria-label="Address, block hash or FLOP amount" placeholder={needsAddress ? "Enter an SS58 address…" : "Address, block hash or amount…"} spellCheck={false} maxLength={80} value={search} onChange={e => setSearch(e.target.value)}/></div>
        {active && <button type="button" onClick={() => { setSearch(""); setMinimum(""); setMaximum(""); change({ address: undefined, q: undefined, direction: undefined, asset: undefined, min: undefined, max: undefined }); }}>Clear</button>}
      </form>
      {problem && <p role="alert" className="block-message">{problem}</p>}
      <ResponsiveTable aria-label="Balance transfers" className="block-ledger-table tr-table">
        <thead><tr>{["Block","Type","From","To"].map(h => <th key={h}>{h}</th>)}<th aria-label="Amount" aria-sort={sort === "newest" ? "none" : sort === "amount-asc" ? "ascending" : "descending"}>
          <button aria-label="Sort by amount" onClick={() => change({sort: nextSort})}>Amount {sort === "newest" ? "↕" : sort === "amount-asc" ? "↑" : "↓"}</button></th><th aria-label="Details"/></tr></thead>
        <tbody>{rows.map(row => {
          const id = transferId(row), selected = id === open;
          return <Fragment key={id}><tr key={id} className={"tr-row" + (selected ? " selected" : "")}>
            <td><a className="block-height" href={href("blocks",row.height)}><ExplorerIcon name="block"/>{int(row.height)}</a></td>
            <td><button className="tr-type" aria-expanded={selected} onClick={() => toggle(id)}><ExplorerIcon name="transfer"/>Transfer</button></td>
            <td><Addr address={row.from_address} head={7} tail={6}/></td><td><Addr address={row.to_address} head={7} tail={6}/></td>
            <td><Amount row={row}/></td><td><button className="tr-toggle" aria-label={"Transfer details " + id} aria-expanded={selected} onClick={() => toggle(id)}><ExplorerIcon name="chevron"/></button></td>
          </tr>{selected && <tr key={id + "-details"} className="tr-expanded"><td colSpan={6}><Inspector key={id} row={row} pin={() => setSelection({key,id})}/></td></tr>}</Fragment>;
        })}</tbody>
      </ResponsiveTable>
      {needsAddress ? <p role="status" className="block-message">Enter an SS58 address to see {direction === "in" ? "incoming" : "outgoing"} transfers.</p>
        : feed.error ? <p role="alert" className="block-message">{feed.error} <button onClick={feed.refresh}>Retry</button></p>
        : !rows.length && <p role="status" className="block-message">{data ? "No retained transfers match these filters." : "Loading transfers…"}</p>}
      {!needsAddress && <LedgerPagination total={data?.total} current={data?.page ?? page} limit={limit} noun="transfers" label="Transfer pagination" rangeLabel={rangeLabel}
        onSize={n => change({ limit: n === 10 ? undefined : String(n) })} onPage={p => change({},p)}/>}
    </section>
  </div>;
}
