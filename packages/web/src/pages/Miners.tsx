/**
 * Miners (compute providers). Registered, calibrated, advertising and
 * settling are different populations, shown as flags rather than ranks.
 * Declared hardware and benchmark caps are records, never live utilization.
 */
import { useEffect, useState } from "react";
import { LedgerMetric } from "../components/ChainLedger";
import { ExplorerIcon } from "../components/ExplorerBrand";
import { useMetricDefs } from "../metricDefs";
import { flop } from "../lib";
import "./miners-list.css";
import { ResponsiveTable } from "../components/ResponsiveTable";
import { EmptyState, Section } from "../components/ui";
import { Addr, DetailHeader, Flop, Hash, Kv, ModelRef, Note, Status, Tabs, Tile, When, WINDOW_OPTIONS, YesNo, th, thNum, td, tdMono, tdNum, tileGrid, type WindowHours, Json } from "../components/pieces";
import { getProvider, getProviders, type Provider, type ProviderDetail, type ProviderList } from "../api";
import { useLive } from "../useLive";
import { useLoad } from "../useLoad";
import { href, useRoute } from "../useRoute";
import { compactFlop, int, windowLabel } from "../format";

const SORTS = [{ id: "paid", label: "Paid" }, { id: "settlements", label: "Settlements" }, { id: "opened", label: "Opened" }, { id: "work", label: "Work" }, { id: "registered", label: "Registered" }] as const;

export function Miners({ live }: { live: boolean }) {
  // The list and the profile are separate components: neither returns before its own hooks.
  const address = useRoute().segments[1];
  return address !== undefined ? <MinerProfile address={address} /> : <MinersList live={live} />;
}

const pageSize = 10;

function MinerMetrics({ data, range }: { data: ProviderList | null; range: string }) {
  const snapshot = data?.registration_snapshot;
  const defs = useMetricDefs();
  const definition = defs[data?.definitions.compute_revenue ?? "compute_revenue@1"];
  return <div className="block-metrics">
    <LedgerMetric icon="users" label="Active in window" value={int(data?.total_active_in_window)} note={"Miners with indexed activity · " + range}/>
    <LedgerMetric icon="bolt" label="Advertising" value={data ? int(data.providers.filter(p => p.populations.advertising).length) : "—"} note="On this page with a live signed offer"/>
    <LedgerMetric icon="target" label="Reachability" value="Not observed" note="No signed miner endpoint ads observed"/>
    <LedgerMetric icon="database" label="Top miner paid" value={compactFlop(data?.top_payment_planck)} note={"In the last " + range}>
      <details className="mn-definition"><summary aria-label="How top miner paid is defined" title="How top miner paid is defined"><ExplorerIcon name="info"/></summary>
        <p>{definition?.description ?? "Settlement payments to a miner for inference work."} This card shows the highest total for one miner in the selected window.</p></details>
    </LedgerMetric>
    <div className={"mn-registry" + (snapshot?.complete ? " complete" : "")}
      title="A miner’s registration is unknown until its registry entry is read or the full registry pass completes.">
      <LedgerMetric icon="block" label="Registry snapshot" value={snapshot?.status ?? "—"}
        note={snapshot ? int(snapshot.miners_read) + " miners read" + (snapshot.registered_total === null ? "" : " of " + int(snapshot.registered_total) + " registered") : undefined}/>
    </div>
  </div>;
}

function MinersList({ live }: { live: boolean }) {
  const { query } = useRoute();
  const window = WINDOW_OPTIONS.find(w => w.id === query.get("hours")) ?? WINDOW_OPTIONS[1]!;
  const sort = SORTS.find(s => s.id === query.get("sort"))?.id ?? "paid";
  const registered = query.get("registered") || undefined, q = query.get("q") || undefined;
  const page = /^[1-9]\d{0,8}$/.test(query.get("page") ?? "") ? Number(query.get("page")) : 1;
  const [draft,setDraft] = useState(q ?? "");
  useEffect(() => { setDraft(q ?? ""); }, [q]);
  const params = { hours: Number(window.id), limit: pageSize, sort, registered, q, page };
  const key = "miners:browse:" + JSON.stringify(params);
  const feed = useLive(() => getProviders(params), [key], live && page === 1, 15_000, key);
  const data = feed.data, rows = data?.providers ?? [];
  const current = data?.page ?? page, total = data?.total_matching ?? 0;
  const first = total ? (current - 1) * pageSize + 1 : 0;
  function change(patch: Record<string,string | undefined>, nextPage = 1) {
    const next = new URLSearchParams(query);
    next.delete("page");
    for (const [k,v] of Object.entries(patch)) { if (v) next.set(k,v); else next.delete(k); }
    if (nextPage > 1) next.set("page", String(nextPage));
    location.hash = href("miners") + (next.size ? "?" + next : "");
  }
  return <div className="miners-list chain-ledger">
    <MinerMetrics data={data} range={window.label}/>
    <section className="block-ledger" aria-labelledby="mn-title">
      <header className="block-ledger-heading"><ExplorerIcon name="block"/><h2 id="mn-title">Miners</h2>
        <form className="mn-search" onSubmit={e => { e.preventDefault(); change({q:draft.trim()}); }}>
          <button type="submit" title="Apply search" aria-label="Apply miner search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/></svg></button>
          <input type="search" aria-label="Search miners" placeholder="Address or GPU model…" value={draft} maxLength={128} spellCheck={false}
            onChange={e => { setDraft(e.target.value); if (!e.target.value && q) change({q:undefined}); }}/>
          {q && <button type="button" aria-label="Clear miner search" title="Clear search" onClick={() => {setDraft(""); change({q:undefined});}}>×</button>}
        </form></header>
      <div className="mn-tools">
        <div role="group" aria-label="Sort miners">{SORTS.map(s => <button key={s.id} aria-pressed={sort === s.id} onClick={() => change({sort:s.id === "paid" ? undefined : s.id})}>{s.label}</button>)}</div>
        <div role="group" aria-label="Registration filter" className="mn-registration">
          <button aria-pressed={!registered} onClick={() => change({registered:undefined})}>All</button>
          <button aria-pressed={registered === "true"} onClick={() => change({registered:"true"})}>Registered</button>
          {registered === "false" && <button aria-pressed="true" onClick={() => change({registered:undefined})}>No registry row ×</button>}
        </div>
        <div role="group" aria-label="Time window">{WINDOW_OPTIONS.map(w => <button key={w.id} aria-pressed={window.id === w.id} onClick={() => change({hours:w.id === "24" ? undefined : w.id})}>{w.label}</button>)}</div>
      </div>
      <ResponsiveTable aria-label="Miner activity" className="block-ledger-table mn-table">
        <thead><tr>{["Miner","Populations","Opened","Settled","Refunded","Paid","Failed acks"].map(h => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map(p => <tr key={p.address}>
          <td><Addr address={p.address} to={href("miners",p.address) + (window.id === "24" ? "" : "?hours=" + window.id)} head={10} tail={8}/>{p.blacklisted && <Status s="blacklisted"/>}</td>
          <td><Populations populations={p.populations} listedEndpoint={p.listed_endpoint}/></td>
          <td>{int(p.channels_opened)}</td><td>{int(p.channels_settled)}</td><td>{int(p.channels_refunded)}</td>
          <td title={flop(p.payment_planck,18)}>{flop(p.payment_planck,4)}</td><td>{int(p.failed_acks)}</td>
        </tr>)}</tbody>
      </ResponsiveTable>
      {feed.error ? <p className="block-message" role="alert">Could not load miners. {feed.error} <button onClick={feed.refresh}>Retry</button></p>
        : !rows.length && <p className="block-message" role="status">{data ? "No miners match this window and filters." : "Loading miners…"}</p>}
      {data && <footer className="mn-footer"><span>{total ? "Showing " + int(first) + "–" + int(first + rows.length - 1) + " of " : ""}{int(total)} miners ({window.label})</span>
        {total > pageSize && <nav aria-label="Miner pagination">
          <button aria-label="Previous page" disabled={current <= 1} onClick={() => change({},current - 1)}>‹</button>
          <button aria-label="Next page" disabled={current * pageSize >= total} onClick={() => change({},current + 1)}>›</button>
        </nav>}</footer>}
    </section>
  </div>;
}

function Populations({ populations: p, listedEndpoint = false }: { populations: Provider["populations"]; listedEndpoint?: boolean }) {
  const flag = (on: boolean | null, label: string, title: string) =>
    on === null ? <span key={label} className="chip chip-muted" title={`${label}: not known yet (registry pass in progress)`}>{label}?</span>
    : on ? <span key={label} className={`chip ${label === "settling" ? "chip-ok" : "chip-brand"}`} title={title}>{label}</span> : null;
  return (
    <span style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
      {flag(p.registered, "registered", "Listed in the staking registry")}
      {flag(p.calibrated, "calibrated", "Has an accepted benchmark cap")}
      {flag(p.advertising, "advertising", "Has a live signed offer")}
      {flag(p.settling, "settling", "Settled at least one channel in the window")}
      {listedEndpoint && <span className="chip chip-muted" title="The offer listing attaches an endpoint URL to this miner's offers: reported, not verified">endpoint listed</span>}
      {!p.calibrated && !p.advertising && !p.settling && p.registered !== true && <span style={{ color: "var(--tx3)", font: "400 12px/1 sans-serif" }}>seen only</span>}
    </span>
  );
}

function MinerProfile({ address }: { address: string }) {
  const route = useRoute();
  const hours = (route.query.get("hours") ?? "24") as WindowHours;
  const q = useLoad(() => getProvider(address, Number(hours)), `${address}:${hours}`);
  const d: ProviderDetail | null = q.data;
  if (q.notFound) return <Section><EmptyState title="Not observed as a miner" text="No compute event or call names this account as a miner in the indexed range." /></Section>;
  if (q.error && !d) return <Section><EmptyState title="Could not load this miner" text={q.error} /></Section>;
  if (!d) return <Section><EmptyState title="Loading…" text="" /></Section>;
  const p = d.provider;
  const pop = d.populations;
  const w = d.window;
  const t = d.indexed_total;
  const cap = (p.hardware.benchmark_cap ?? null) as Record<string, unknown> | null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <DetailHeader back={{ to: href("miners"), label: "Back to miners" }} title="Miner" id={address}>
        <Populations populations={pop} />
        {p.blacklisted && <Status s="blacklisted" />}
      </DetailHeader>
      <div style={{ display: "flex", justifyContent: "flex-end" }}><Tabs value={hours} onChange={(v) => { window.location.hash = href("miners", address) + (v === "24" ? "" : `?hours=${v}`); }} options={WINDOW_OPTIONS.map((o) => ({ ...o }))} /></div>
      <div style={tileGrid}>
        <Tile label="Paid" value={compactFlop(w.payment_planck as string)} definition="compute_revenue@1" hint={`settlement payments · last ${windowLabel(Number(hours))}`} />
        <Tile label="Sessions settled" value={int(w.channels_settled as number)} definition="channels_settled@1" hint={`of ${int(w.channels_opened as number)} opened`} />
        <Tile label="Refunded to payers" value={compactFlop(w.refund_planck as string)} definition="refunded@1" hint={`${int(w.channels_refunded as number)} refunded channels`} />
        <Tile label="Verified work" value={`${int(w.work_gn as string)} Gₙ`} definition="work_gn@1" hint="as reported at settlement" />
        <Tile label="Failed acks" value={int(w.failed_acks as number)} hint="force-opens that expired without acknowledgement" />
        <Tile label="Rewards" value={compactFlop(w.rewards_planck as string)} definition="rewards_distributed@1" hint="block-reward and staking distributions" />
      </div>
      <Section title="Registration and calibration" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>read from chain storage</span>}>
        <Kv items={[
          { k: "Registered", v: p.registered_height !== null ? <a href={href("blocks", p.registered_height)} style={{ color: "var(--tx)", textDecoration: "none" }}>block {int(p.registered_height)}</a> : pop.registered === false ? <span style={{ color: "var(--tx3)" }}>not in the staking registry</span> : <span style={{ color: "var(--tx3)" }}>unknown (registry pass in progress)</span> },
          { k: "Active", v: <YesNo v={p.is_active} /> },
          { k: "Self stake", v: <Flop planck={p.self_stake_planck} /> },
          { k: "Delegated stake", v: <Flop planck={p.delegated_stake_planck} /> },
          { k: "Commission", v: p.commission_rate_ppm === null ? "—" : `${(p.commission_rate_ppm / 10_000).toFixed(2)}%` },
          { k: "Rewards earned", v: <Flop planck={p.total_rewards_earned_planck} /> },
          { k: "Benchmark cap", v: p.hardware.cap_gflops_per_sec ? `${int(p.hardware.cap_gflops_per_sec)} GFLOP/s` : "none accepted", title: cap ? JSON.stringify(cap) : undefined },
          { k: "Assurance tier", v: p.hardware.assurance_tier ?? "—" },
          { k: "Calibration version", v: p.hardware.calibration_version === null ? "—" : `v${p.hardware.calibration_version}` },
          { k: "Attested GPU inventory", v: p.hardware.attested_inventory ? `${JSON.stringify(p.hardware.attested_inventory)}` : <span style={{ color: "var(--tx3)" }}>none on record</span> },
          { k: "Endpoint listed by the offer listing", v: d.listed_endpoints.length ? <span style={{ display: "flex", flexDirection: "column", gap: 4 }}>{d.listed_endpoints.map((url) => <span key={url} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><span style={{ color: "var(--tx2)" }}>{url}</span><span className="chip chip-muted">reported · unverified · not probed</span></span>)}</span> : <span style={{ color: "var(--tx3)" }}>none listed</span>, title: "The listing's own assertion next to this miner's offers. It is not the miner's signed endpoint ad, and this explorer does not contact it." },
        ]} />
        <div style={{ padding: "0 16px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
          <Note>{p.hardware.note}</Note>
          <Note>{d.notes[1]}</Note>
          {!d.registration_snapshot.complete && <Note tone="warn" label="Registry pass in progress:">registration is only known for miners whose registry row has been read.</Note>}
        </div>
      </Section>

      <Section title="Since coverage began" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>{d.notes[0]}</span>}>
        <Kv items={[
          { k: "Sessions opened", v: int(t.channels_opened as number) },
          { k: "Sessions settled", v: int(t.channels_settled as number) },
          { k: "Paid", v: <Flop planck={t.payment_planck as string} /> },
          { k: "Refunded", v: <Flop planck={t.refund_planck as string} /> },
          { k: "Slashed", v: <Flop planck={t.slashed_planck as string} /> },
          { k: "Offers accepted", v: int(t.offers_accepted as number) },
          { k: "Ghost tasks", v: `${int(t.ghost_completed as number)} completed · ${int(t.ghost_expired as number)} expired · ${int(t.ghost_incorrect as number)} incorrect`, title: "Synthetic tasks issued by the protocol to keep miners calibrated" },
          { k: "Disputes", v: `${int(t.disputes_opened as number)} opened · ${int(t.fraud_upheld as number)} fraud upheld` },
        ]} />
      </Section>

      {d.models.length > 0 && (
        <Section title="Model registrations" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>declared per model in the registry</span>}>
          <ResponsiveTable primaryColumn={0}>
            <thead><tr><th style={th}>Model</th><th style={th}>Declared GPU</th><th style={thNum}>VRAM</th><th style={th}>TEE</th><th style={th}>Status</th></tr></thead>
            <tbody>
              {d.models.map((m) => (
                <tr key={m.model_hash}>
                  <td style={td}><ModelRef hash={m.model_hash} name={m.registry_name ?? m.gateway_id} /></td>
                  <td style={td}>{m.gpu_model ?? "—"}</td>
                  <td style={tdNum}>{m.vram_gb === null ? "—" : `${m.vram_gb} GB`}</td>
                  <td style={td}>{m.tee_type ?? "—"}</td>
                  <td style={td}>{m.status ? <Status s={m.status} /> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        </Section>
      )}

      <Section title="Recent sessions" aside={<a href={href("sessions") + `?provider=${encodeURIComponent(address)}`} style={{ color: "var(--brand)", font: "600 13px/1 sans-serif", textDecoration: "none" }}>All sessions →</a>}>
        {d.recent_channels.length === 0 ? (
          <EmptyState title="No sessions indexed" text="" dashed />
        ) : (
          <ResponsiveTable primaryColumn={0}>
            <thead><tr><th style={th}>Session</th><th style={th}>Paying key</th><th style={th}>Opened</th><th style={th}>Status</th><th style={thNum}>Escrow</th></tr></thead>
            <tbody>
              {d.recent_channels.map((c) => (
                <tr key={c.channel_id}>
                  <td style={tdMono}><Hash value={c.channel_id} to={href("sessions", c.channel_id)} head={8} tail={6} /></td>
                  <td style={td}><Addr address={c.payer} /></td>
                  <td style={tdMono}><When iso={c.opened_at} /></td>
                  <td style={td}><Status s={c.status} /></td>
                  <td style={tdNum}><Flop planck={c.escrow_planck} /></td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        )}
      </Section>

      {d.slashing.length > 0 && (
        <Section title="Slashing">
          <ResponsiveTable primaryColumn={1}>
            <thead><tr><th style={th}>Scope</th><th style={th}>Reason</th><th style={th}>Block</th><th style={thNum}>Amount</th></tr></thead>
            <tbody>{d.slashing.map((s, n) => <tr key={n}><td style={td}>{s.scope}</td><td style={td}>{s.reason ?? "—"}</td><td style={tdMono}>{int(s.height)}</td><td style={tdNum}><Flop planck={s.amount_planck} /></td></tr>)}</tbody>
          </ResponsiveTable>
        </Section>
      )}

      {d.listed_facts && (
        <Section title="What the listing reports">
          <div style={{ padding: 16 }}><Json value={d.listed_facts} label="Reported facts (unverified)" open /></div>
          <div style={{ padding: "0 16px 16px" }}><Note>{d.notes[2]}</Note></div>
        </Section>
      )}
    </div>
  );
}
