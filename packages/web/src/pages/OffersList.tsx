import { useEffect, useRef, useState } from "react";
import { getOfferMarket, getOfferPage, getOfferSummary, type OfferBucket, type OfferSummary } from "../api";
import { LedgerMetric, LedgerPagination } from "../components/ChainLedger";
import { ExplorerIcon } from "../components/ExplorerBrand";
import { Addr, Hash, ModelRef } from "../components/pieces";
import { ResponsiveTable } from "../components/ResponsiveTable";
import { int } from "../format";
import { agoFrom, flop, formatUnits, middle } from "../lib";
import { useLive } from "../useLive";
import { href, useRoute } from "../useRoute";
import "./offers-list.css";

const sizes = [12,25,50];
const sorts = [
  ["newest","Newest","desc"], ["min_escrow","Lowest escrow","asc"], ["max_turns","Most turns","desc"],
  ["duration","Longest duration","desc"], ["expiry","Latest expiry","desc"],
  ["key","Offer key","asc"], ["miner","Miner","asc"], ["model","Model","asc"],
] as const;
const states = [["all","All"],["live","Live"],["expired","Expired"],["consumed","Consumed"]] as const;
const sources = [["","All"],["on-chain","On-chain"],["off-chain","Off-chain"]] as const;
const sourceLabel = (s: string) => ({chain:"Chain",mailbox:"Off-chain",both:"Both"}[s] ?? s);
const address = /^5[1-9A-HJ-NP-Za-km-z]{47}$/;

function median(twice: string | null) {
  // A half planck has 19 decimal places in FLOP. Keep the integer arithmetic exact.
  return twice === null ? "—" : formatUnits((BigInt(twice) * 5n).toString(),19,6) + " FLOP";
}

function Spark({ summary, metric, label }: { summary: OfferSummary; metric: keyof OfferBucket; label: string }) {
  const values = summary.series.map(b => b[metric] == null ? 0 : Number(b[metric]));
  const peak = Math.max(...values,1);
  return <div className="block-spark" role="img" aria-label={label + " in two-hour first-seen cohorts over the past day"}>
    {values.map((n,i) => {
      const t = new Date(summary.at - (12 - i) * 7_200_000).toISOString().slice(11,16);
      const value = metric === "median_twice_planck" ? median(summary.series[i]!.median_twice_planck) : int(summary.series[i]![metric]);
      return <i key={i} style={{height: n ? Math.max(3,100 * n / peak) + "%" : 0}} title={t + " UTC · " + label + " " + value}/>;
    })}
  </div>;
}

function Metrics({ data }: { data: OfferSummary | null }) {
  const range = (lo?: number | null, hi?: number | null, unit = "") => lo == null || hi == null ? "—" : int(lo) + " – " + int(hi) + unit;
  const chart = (m: keyof OfferBucket, label: string) => data && <Spark summary={data} metric={m} label={label}/>;
  const pct = data && data.offers ? (100 * data.live / data.offers).toLocaleString("en-US",{maximumFractionDigits:2}) : "0";
  return <div className="block-metrics">
    <LedgerMetric icon="layers" label="Offers in view" value={int(data?.offers)} note={data ? int(data.miners) + " miners in view" : undefined}>{chart("offers","Offers")}</LedgerMetric>
    <LedgerMetric icon="database" label="Median min escrow" value={data ? median(data.median_twice_planck) : "—"}
      note={data?.min_escrow_planck != null ? flop(data.min_escrow_planck,4) + " to " + flop(data.max_escrow_planck,4) : undefined}>{chart("median_twice_planck","Median min escrow")}</LedgerMetric>
    <LedgerMetric icon="transfer" label="Turns offered" value={range(data?.min_turns,data?.max_turns)} note="Maximum turns per session">{chart("turns","Maximum turns")}</LedgerMetric>
    <LedgerMetric icon="block" label="Duration offered" value={range(data?.min_duration,data?.max_duration," blk")} note="Maximum signed session length">{chart("duration","Maximum duration in blocks")}</LedgerMetric>
    <LedgerMetric icon="users" label="Live offers" value={int(data?.live)} note={data ? pct + "% of " + int(data.offers) : undefined}/>
  </div>;
}

function MarketByModel({ live }: { live: boolean }) {
  const market = useLive(getOfferMarket, [], live, 30_000, "offers:market");
  if (market.error) return <p className="block-message" role="alert">Could not load live offers by model. <button onClick={market.refresh}>Retry models</button></p>;
  if (!market.data?.market.length) return <p className="block-message" role="status">{market.data ? "No live offers observed." : "Loading models…"}</p>;
  return <><ResponsiveTable aria-label="Live offers by model" className="block-ledger-table">
    <thead><tr>{["Model","Live offers","Miners","Median min escrow","Max turns"].map(h => <th key={h}>{h}</th>)}</tr></thead>
    <tbody>{market.data.market.map(m => <tr key={m.model_hash}><td><ModelRef hash={m.model_hash} name={m.name}/></td>
      <td>{int(m.offers)}</td><td>{int(m.providers)}</td><td>{flop(m.median_escrow_planck)}</td><td>{int(m.max_turns)}</td></tr>)}</tbody>
  </ResponsiveTable><p className="of-notice">{market.data.note}</p></>;
}

export function OffersList({ live }: { live: boolean }) {
  const { query } = useRoute();
  const provider = query.get("provider") || undefined, model = query.get("model") || undefined;
  const source = query.get("source") || undefined, state = query.get("state") ?? "all";
  const sort = sorts.find(([id]) => id === query.get("sort")) ?? sorts[0];
  const dir = query.get("dir") === "asc" ? "asc" : query.get("dir") === "desc" ? "desc" : sort[2];
  const limit = sizes.find(n => String(n) === query.get("limit")) ?? 12;
  const page = /^[1-9]\d{0,8}$/.test(query.get("page") ?? "") ? Number(query.get("page")) : 1;
  const anchor = page > 1 ? query.get("anchor") || undefined : undefined;
  const filters = { provider, model, state, source, anchor };
  const filterKey = JSON.stringify(filters);
  const summary = useLive(() => getOfferSummary(filters), [filterKey], live && page === 1, 45_000, "offers:metrics:" + filterKey);
  const params = { ...filters, sort: sort[0], dir, limit, page };
  const pageKey = JSON.stringify(params);
  const feed = useLive(() => getOfferPage(params), [pageKey], live && page === 1, 15_000, "offers:browse:" + pageKey);
  const rows = feed.data?.offers ?? [], current = feed.data?.page ?? page;
  const [draft,setDraft] = useState(provider ?? ""), [error,setError] = useState(""), [marketOpen,setMarketOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { setDraft(provider ?? ""); setError(""); },[provider]);
  function change(patch: Record<string,string | undefined>, nextPage = 1) {
    const next = new URLSearchParams(query);
    next.delete("page"); next.delete("anchor");
    for (const [k,v] of Object.entries(patch)) { if (v) next.set(k,v); else next.delete(k); }
    if (nextPage > 1 && feed.data) { next.set("page", String(nextPage)); next.set("anchor", String(feed.data.anchor)); }
    location.hash = href("offers") + (next.size ? "?" + next : "");
  }
  function applyMiner() {
    const term = draft.trim();
    if (term && !address.test(term)) { setError("Enter a full SS58 miner address."); input.current?.focus(); return; }
    setError(""); change({provider:term});
  }
  function setOrder(id: string, direction?: string) {
    change({ sort: id === "newest" ? undefined : id, dir: direction });
  }
  function heading(label: string, id: string) {
    const def = sorts.find(s => s[0] === id)!;
    const active = sort[0] === id;
    return <th aria-sort={active ? dir === "asc" ? "ascending" : "descending" : undefined}>
      <button aria-label={"Sort by " + label.toLowerCase()} onClick={() => setOrder(id,active ? dir === "asc" ? "desc" : "asc" : def[2])}>{label} <span aria-hidden="true">{active ? dir === "asc" ? "↑" : "↓" : "↕"}</span></button></th>;
  }
  const floor = summary.data?.lowest_live_escrow_planck;
  const lowest = floor == null ? undefined : rows.find(o => o.state === "live" && o.terms.min_escrow_planck === floor)?.offer_key;
  return <div className="offers-list chain-ledger">
    <Metrics data={summary.data}/>
    {summary.error && <p className="of-notice" role="alert">Could not load offer metrics. <button onClick={summary.refresh}>Retry metrics</button></p>}
    <section className="block-ledger" aria-labelledby="of-heading">
      <header className="block-ledger-heading"><h2 id="of-heading">Signed offers</h2>
        {feed.data && <span className="of-count"><ExplorerIcon name="layers"/>{int(feed.data.total)} offers</span>}
        <form className="of-search" onSubmit={e => { e.preventDefault(); applyMiner(); }}>
          <button type="submit" aria-label="Filter offers by miner" title="Apply miner filter"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/></svg></button>
          <input ref={input} type="search" aria-label="Filter by miner address" placeholder="Filter by miner address…" spellCheck={false} value={draft} maxLength={70} onChange={e => { setDraft(e.target.value); setError(""); if (!e.target.value && provider) change({provider:undefined}); }}/>
        </form></header>
      <div className="of-tools">
        <div role="group" aria-label="Sort presets"><span>Sort</span>{sorts.slice(0,5).map(([id,label,order]) =>
          <button key={id} aria-pressed={id === sort[0] && dir === order} onClick={() => setOrder(id)}>{label}</button>)}</div>
        <div role="group" aria-label="Offer state"><span>State</span>{states.map(([id,label]) =>
          <button key={id} aria-pressed={id === state} onClick={() => change({state:id === "all" ? undefined : id})}>{id !== "all" && <i className={"of-dot " + id}/>} {label}</button>)}</div>
        <div role="group" aria-label="Offer source"><span>Source</span>{sources.map(([id,label]) =>
          <button key={id} aria-pressed={id === (source ?? "")} onClick={() => change({source:id})}>{id && <ExplorerIcon name={id === "on-chain" ? "network" : "bolt"}/>} {label}</button>)}</div>
        <label className="of-mobile-sort">Order <select aria-label="Table order" value={sort[0] + ":" + dir} onChange={e => { const [id,d] = e.target.value.split(":"); setOrder(id!,d); }}>
          {sorts.map(([id,label]) => <optgroup key={id} label={label}>{["asc","desc"].map(d => <option key={d} value={id + ":" + d}>{label} {d === "asc" ? "↑" : "↓"}</option>)}</optgroup>)}</select></label>
      </div>
      {(provider || model || (source && !sources.some(([id]) => id === source))) && <div className="of-active">
        {[[provider,"provider","Miner"],[model,"model","Model"],[source && !sources.some(([id]) => id === source) ? source : undefined,"source","Source"]].map(([value,k,label]) => value && <button key={k} title={value} aria-label={"Remove " + label?.toLowerCase() + " filter"} onClick={() => change({[k!]:undefined})}>{label} {middle(value,8,6)} ×</button>)}
      </div>}
      {error && <p className="of-notice" role="alert">{error}</p>}
      <ResponsiveTable aria-label="Signed offers" primaryColumn={1} className="block-ledger-table of-table">
        <thead><tr><th>#</th>{heading("Offer","key")}{heading("Miner","miner")}{heading("Model","model")}<th>State</th>{heading("Min escrow","min_escrow")}
          {heading("Turns","max_turns")}{heading("Duration","duration")}<th>Source</th><th>Signature</th>{heading("Updated","newest")}</tr></thead>
        <tbody>{rows.map((o,i) => <tr key={o.offer_key} className={o.offer_key === lowest ? "of-low" : undefined}>
          <td>{int((current-1)*limit+i+1)}</td><td><Hash value={o.offer_key} to={href("offers",o.offer_key)} head={7} tail={5}/></td>
          <td><Addr address={o.provider} to={href("miners",o.provider)} head={6} tail={5}/></td>
          <td><a className="of-model" href={href("models",o.model_hash)} title={o.registry_name ?? o.gateway_id ?? o.model_hash}><ExplorerIcon name="block"/><span>{o.registry_name ?? o.gateway_id ?? middle(o.model_hash,7,5)}</span></a></td>
          <td><span className={"of-state " + o.state}><i className={"of-dot " + o.state}/>{o.state}</span></td>
          <td title={"Signed minimum escrow · " + flop(o.terms.min_escrow_planck,18)}>{flop(o.terms.min_escrow_planck,4)}</td><td>{int(o.terms.max_turns)}</td>
          <td><span className="of-duration">{int(o.terms.max_duration_blocks)} blk</span></td>
          <td>{sourceLabel(o.source)}</td><td><span className={"of-signature" + (o.signature_valid ? " verified" : "")} title={o.signature_method ?? "Signature verification"}><ExplorerIcon name="shield"/>{o.signature_valid === true ? "Verified" : o.signature_valid === false ? "Invalid" : "Unchecked"}</span></td>
          <td><time dateTime={o.last_seen_at} title={o.last_seen_at}>{agoFrom(o.last_seen_at)} ago</time>
            {o.offer_key === lowest && <small className="of-low-label" title="Lowest minimum escrow among live offers matching these filters. Ties share the same floor.">Lowest live escrow</small>}</td>
        </tr>)}</tbody>
      </ResponsiveTable>
      {feed.error ? <p className="block-message" role="alert">Could not load signed offers. {feed.error} <button onClick={feed.refresh}>Retry</button></p>
        : !rows.length && <p className="block-message" role="status">{feed.data ? "No verified offers match these filters." : "Loading signed offers…"}</p>}
      <LedgerPagination label="Offer pagination" noun="offers" current={current} total={feed.data?.total} limit={limit} sizes={sizes}
        onSize={n => change({limit:n === 12 ? undefined : String(n)})} onPage={p => change({},p)}/>
    </section>
    <details className="of-market block-ledger" onToggle={e => setMarketOpen(e.currentTarget.open)}>
      <summary>Where capacity is advertised <small>Live offers by model</small></summary>{marketOpen && <MarketByModel live={live}/>}
    </details>
  </div>;
}
