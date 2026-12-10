/**
 * Models: the on-chain registry record, the gateway's catalog entry, and the
 * demand this explorer indexed. Registry and gateway numbers are reported by
 * their sources; `indexed` is what was observed here.
 */
import { useEffect, useState } from "react";
import { LedgerMetric } from "../components/ChainLedger";
import { ExplorerIcon } from "../components/ExplorerBrand";
import { flop, formatUnits } from "../lib";
import "../components/compute-ledger.css";
import "./models-list.css";
import { ResponsiveTable } from "../components/ResponsiveTable";
import { EmptyState, Section, TimeSeriesChart } from "../components/ui";
import { Addr, DetailHeader, Flop, Hash, Json, Kv, Note, Status, Tabs, Tile, WINDOW_OPTIONS, th, thNum, td, tdNum, tileGrid, type WindowHours, When } from "../components/pieces";
import { getModel, getModels, type Model, type ModelDetail as ModelDetailType } from "../api";
import { useLive } from "../useLive";
import { useLoad } from "../useLoad";
import { href, useRoute } from "../useRoute";
import { int, planckToFlop, windowLabel } from "../format";

const HASH = /^0x[0-9a-fA-F]{64}$/;

export function Models({ live }: { live: boolean }) {
  // The list and the detail are separate components: neither returns before its own hooks.
  const hash = useRoute().segments[1];
  return hash !== undefined && HASH.test(hash) ? <ModelDetail modelHash={hash.toLowerCase()} /> : <ModelsList live={live} />;
}

function ModelsList({ live }: { live: boolean }) {
  const { query } = useRoute();
  const window = WINDOW_OPTIONS.find(option => option.id === query.get("hours")) ?? WINDOW_OPTIONS[1];
  const ascending = query.get("order") === "asc";
  const search = query.get("q") ?? "";
  const [input, setInput] = useState(search);
  useEffect(() => { setInput(search); }, [search]);

  const feed = useLive(() => getModels(Number(window.id)), [window.id], live, 10_000, `models:${window.id}`);
  const models = feed.data?.models;
  const listed = models?.filter(model => model.gateway_listed).length;
  const verified = models?.filter(model => model.registry_status === "Verified").length;
  const sessions = models?.reduce((sum, model) => sum + model.indexed.channels_opened, 0);
  const paid = models && models.every(model => model.indexed.payment_planck !== null)
    ? models.reduce((sum, model) => sum + BigInt(model.indexed.payment_planck!), 0n).toString()
    : null;

  const term = input.trim().toLowerCase();
  const rows = (models ?? []).filter(model =>
    [model.name, model.model_hash, model.gateway_id, model.publisher].some(value => value?.toLowerCase().includes(term))
  ).sort((a, b) => {
    const difference = a.indexed.channels_opened - b.indexed.channels_opened;
    return (ascending ? difference : -difference) || a.name.localeCompare(b.name) || a.model_hash.localeCompare(b.model_hash);
  });

  function change(key: string, value: string, replace = false) {
    const next = new URLSearchParams(location.hash.split("?")[1]);
    if (value) next.set(key, value);
    else next.delete(key);
    const target = href("models") + (next.size ? "?" + next : "");
    if (replace) location.replace(target);
    else location.hash = target;
  }
  function searchModels(value: string) {
    setInput(value);
    change("q", value, true);
  }
  function toggleSort() { change("order", ascending ? "" : "asc"); }
  const direction = ascending ? "ascending" : "descending";
  const sortButton = <button type="button" aria-label={`Sessions, sorted ${direction}. Reverse order`} onClick={toggleSort}>
    Sessions <span className="md-arrow" aria-hidden="true">{ascending ? "↑" : "↓"}</span>
  </button>;

  return <div className="models-list compute-ledger chain-ledger">
    <div className="block-metrics">
      <div title="Models currently listed in the gateway catalog"><LedgerMetric icon="block" label="Total listed models" value={int(listed)}/></div>
      <div title="Models with Verified status in the on-chain registry"><LedgerMetric icon="shield" label="Verified models" value={int(verified)}/></div>
      <div title={`Sessions opened across all indexed models in the last ${window.label}`}><LedgerMetric icon="layers" label="Total sessions" value={int(sessions)}/></div>
      <div title={`Settlement payments across all indexed models in the last ${window.label}: ${flop(paid, 18)}`}>
        <LedgerMetric icon="database" label="Total FLOP paid" value={<>{formatUnits(paid, 18, 4)}{paid !== null && <span className="compute-unit"> FLOP</span>}</>}/>
      </div>
    </div>
    <section className="block-ledger" aria-labelledby="md-title">
      <header className="block-ledger-heading">
        <h2 id="md-title">Models</h2>
        <label className="compute-search">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/></svg>
          <input type="search" aria-label="Search models by name or address" placeholder="Search models by name or address…" maxLength={128}
            spellCheck={false} value={input} onChange={event => searchModels(event.target.value)}/>
        </label>
        <div className="compute-windows" role="group" aria-label="Time window">
          {WINDOW_OPTIONS.map(option => <button key={option.id} aria-pressed={option.id === window.id}
            onClick={() => change("hours", option.id === "24" ? "" : option.id)}>{option.label}</button>)}
        </div>
        <div className="md-mobile-sort">{sortButton}</div>
      </header>
      <ResponsiveTable aria-label="Model catalog" className="block-ledger-table md-table">
        <thead><tr><th>Model</th><th>Registry</th><th>Gateway</th><th aria-sort={direction}>{sortButton}</th><th>Settled</th><th>Paid</th><th>Live offers</th></tr></thead>
        <tbody>{rows.map(model => modelRow(model, window.id))}</tbody>
      </ResponsiveTable>
      {feed.error ? <p className="block-message" role="alert">Could not load models. {feed.error} <button onClick={feed.refresh}>Retry</button></p>
        : !rows.length && <p className="block-message" role="status">{!models ? "Loading models…" : !models.length ? "No models observed yet." : "No models match your search."}</p>}
    </section>
  </div>;
}

function modelRow(model: Model, hours: WindowHours) {
  const link = href("models", model.model_hash) + (hours === "24" ? "" : "?hours=" + hours);
  const verified = model.registry_status === "Verified";
  const offers = model.live_offers;
  return <tr key={model.model_hash}>
    <td>{model.name !== model.model_hash && <a className="md-name" href={link}>{model.name}</a>}
      <Hash value={model.model_hash} head={8} tail={6} to={model.name === model.model_hash ? link : undefined}/></td>
    <td>{verified ? <span className="md-verified"><ExplorerIcon name="check"/>Verified</span>
      : model.registry_status ? <Status s={model.registry_status}/> : <span className="md-muted">Not registered</span>}</td>
    <td>{model.gateway_listed ? <span className="md-listed">listed</span> : <span className="md-muted">Unlisted</span>}</td>
    <td>{int(model.indexed.channels_opened)}</td><td>{int(model.indexed.channels_settled)}</td>
    <td title={flop(model.indexed.payment_planck, 18)}>{formatUnits(model.indexed.payment_planck, 18, 4)}{model.indexed.payment_planck !== null && <span className="compute-unit"> FLOP</span>}</td>
    <td><a className="md-offers" href={href("offers") + "?model=" + encodeURIComponent(model.model_hash) + "&state=live"}
      aria-label={`Live offers for ${model.name}: ${int(offers.offers)} offers from ${int(offers.providers)} miners`}>
      <ExplorerIcon name="layers"/><span>{int(offers.offers)} {offers.offers === 1 ? "offer" : "offers"}</span>
      <span aria-hidden="true">·</span><span>{int(offers.providers)} {offers.providers === 1 ? "miner" : "miners"}</span>
    </a></td>
  </tr>;
}

function ModelDetail({ modelHash }: { modelHash: string }) {
  const route = useRoute();
  const hours = (route.query.get("hours") ?? "24") as WindowHours;
  const q = useLoad(() => getModel(modelHash, Number(hours)), `${modelHash}:${hours}`);
  const d: ModelDetailType | null = q.data;
  if (q.notFound) return <Section><EmptyState title="Model not observed" text="No registry record, gateway entry, offer or session names this model hash." /></Section>;
  if (q.error && !d) return <Section><EmptyState title="Could not load this model" text={q.error} /></Section>;
  if (!d) return <Section><EmptyState title="Loading…" text="" /></Section>;
  const m = d.model;
  const x = d.indexed;
  const series = d.series;
  const values = series.map((p) => planckToFlop(p.payment_planck) ?? 0);
  const times = series.map((p) => new Date(p.hour).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }));
  const root = (m.supported_precisions ?? null) as Record<string, unknown> | string[] | null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <DetailHeader back={{ to: href("models"), label: "Back to models" }} title={m.registry_name ?? d.gateway?.id ?? "Model"} id={m.model_hash}>
        {m.registry_status ? <Status s={m.registry_status} /> : <span className="chip chip-muted">not in registry</span>}
        {d.gateway && <span className="chip chip-brand">gateway</span>}
      </DetailHeader>
      <div style={{ display: "flex", justifyContent: "flex-end" }}><Tabs value={hours} onChange={(v) => { window.location.hash = href("models", m.model_hash) + (v === "24" ? "" : `?hours=${v}`); }} options={WINDOW_OPTIONS.map((o) => ({ ...o }))} /></div>
      <div style={tileGrid}>
        <Tile label="Sessions" value={int(x.channels_opened as number)} definition="channels_opened@1" hint={`with ${int(x.payers as number)} paying keys · ${int(x.miners as number)} miners (hourly sums)`} />
        <Tile label="Settled" value={int(x.channels_settled as number)} definition="channels_settled@1" hint={`${int(x.channels_refunded as number)} refunded`} />
        <Tile label="Paid" value={<><Flop planck={x.payment_planck as string} /></>} definition="compute_revenue@1" hint={`settlements in the last ${windowLabel(Number(hours))}`} />
        <Tile label="Escrow locked at open" value={<Flop planck={x.escrow_locked_planck as string} />} definition="escrow_locked@1" hint="locked, not spent" />
        <Tile label="Live offers" value={int(d.live_offers.length)} definition="offers_live@1" hint="signature-verified, shown below" />
      </div>
      <Section title="Payments per hour" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>compute_revenue@1 · last {windowLabel(Number(hours))}</span>}>
        <div style={{ padding: 14 }}>
          {series.length > 1 ? (
            <TimeSeriesChart values={values} times={times} min={0} max={Math.max(1, ...values)} stroke="var(--brand)" fillColor="var(--brandSoft)" height={170} formatValue={(v) => `${v.toLocaleString("en-US", { maximumFractionDigits: 6 })} FLOP`} formatTime={(t) => t} />
          ) : (
            <EmptyState title="Not enough history yet" text="The chart fills in as the indexer covers more hours." dashed />
          )}
        </div>
      </Section>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 16 }}>
        <Section title="Registry record" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>as recorded on chain</span>}>
          <Kv items={[
            { k: "Version", v: m.registry_version ?? "—" },
            { k: "Publisher", v: <Addr address={m.publisher} /> },
            { k: "Architecture", v: m.architecture ?? "—" },
            { k: "Parameters", v: m.params_billion === null ? "—" : `${int(m.params_billion)} B` },
            { k: "Precisions", v: Array.isArray(root) ? root.join(", ") : root ? Object.keys(root).join(", ") : "—" },
            { k: "Measured roots", v: m.measured_roots ? <span>{Object.entries(m.measured_roots as Record<string, string>).map(([p, r]) => <span key={p} style={{ display: "flex", gap: 8, alignItems: "center" }}>{p} <Hash value={r} head={8} tail={6} /></span>)}</span> : "—" },
            { k: "Registered", v: m.registered_height !== null ? `block ${int(m.registered_height)}` : "—" },
            { k: "Verified", v: m.verified_height !== null ? `block ${int(m.verified_height)}` : "—" },
            ...(m.deprecated_height !== null ? [{ k: "Deprecated", v: `block ${int(m.deprecated_height)}` }] : []),
            ...(m.revoked_height !== null ? [{ k: "Revoked", v: `block ${int(m.revoked_height)}` }] : []),
          ]} />
          <div style={{ padding: "0 16px 12px" }}><Json value={m.registry} label="Full registry record" /></div>
          {m.market && <div style={{ padding: "0 16px 12px" }}><Json value={m.market} label="Registry market state (reported)" /></div>}
        </Section>
        <Section title="Gateway catalog" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>what the gateway advertises</span>}>
          {d.gateway ? (
            <>
              <Kv items={[
                { k: "Gateway id", v: d.gateway.id ?? "—" },
                { k: "First seen", v: <When iso={d.gateway.first_seen_at} /> },
                { k: "Last seen", v: <When iso={d.gateway.last_seen_at} /> },
              ]} />
              <div style={{ padding: "0 16px 12px" }}><Json value={d.gateway.entry} label="Catalog entry" /></div>
            </>
          ) : (
            <EmptyState title="Not in the gateway catalog" text="The gateway does not advertise this model. That is not evidence that it is unserved: the catalog is not the whole network." dashed />
          )}
        </Section>
      </div>
      <Section title="Live offers" aside={<a href={href("offers") + `?model=${encodeURIComponent(m.model_hash)}`} style={{ color: "var(--brand)", font: "600 13px/1 sans-serif", textDecoration: "none" }}>All offers for this model →</a>}>
        {d.live_offers.length === 0 ? (
          <EmptyState title="No live offers observed" text="" dashed />
        ) : (
          <ResponsiveTable primaryColumn={0}>
            <thead><tr><th style={th}>Miner</th><th style={th}>Min escrow</th><th style={thNum}>Turns</th><th style={thNum}>Duration</th><th style={th}>Source</th></tr></thead>
            <tbody>
              {d.live_offers.map((o) => (
                <tr key={o.offer_key}>
                  <td style={td}><Addr address={o.provider} to={href("miners", o.provider)} /></td>
                  <td style={tdNum}><Flop planck={o.terms.min_escrow_planck} /></td>
                  <td style={tdNum}>{int(o.terms.max_turns)}</td>
                  <td style={tdNum}>{int(o.terms.max_duration_blocks)} blk</td>
                  <td style={td}>{o.source}</td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        )}
      </Section>
      <Section title="Miners serving this model" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>sessions opened in the last {windowLabel(Number(hours))}</span>}>
        {d.miners.length === 0 ? (
          <EmptyState title="No sessions indexed" text="" dashed />
        ) : (
          <ResponsiveTable primaryColumn={0}>
            <thead><tr><th style={th}>Miner</th><th style={thNum}>Sessions</th><th style={thNum}>Settled</th><th style={thNum}>Escrow</th></tr></thead>
            <tbody>{d.miners.map((x2) => <tr key={x2.provider}><td style={td}><Addr address={x2.provider} to={href("miners", x2.provider)} /></td><td style={tdNum}>{int(x2.channels)}</td><td style={tdNum}>{int(x2.settled)}</td><td style={tdNum}><Flop planck={x2.escrow_planck} /></td></tr>)}</tbody>
          </ResponsiveTable>
        )}
      </Section>
      <Note>{d.note}</Note>
    </div>
  );
}
