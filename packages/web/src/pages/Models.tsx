/**
 * Models: the on-chain registry record, the gateway's catalog entry, and the
 * demand this explorer indexed. Registry and gateway numbers are reported by
 * their sources; `indexed` is what was observed here.
 */
import { ResponsiveTable } from "../components/ResponsiveTable";
import { EmptyState, Section, TimeSeriesChart } from "../components/ui";
import { Addr, DetailHeader, Flop, Hash, Json, Kv, ModelRef, Note, Status, Tabs, Tile, YesNo, WINDOW_OPTIONS, th, thNum, td, tdNum, tileGrid, type WindowHours, When } from "../components/pieces";
import { getModel, getModels, type Model, type ModelDetail as ModelDetailType, type ModelList } from "../api";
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
  const route = useRoute();
  const hours = (route.query.get("hours") ?? "24") as WindowHours;
  const page = useLive(() => getModels(Number(hours)), [hours], live, 10_000, `models:${hours}`);
  const d: ModelList | null = page.data;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Section title="Models" aside={<Tabs value={hours} onChange={(v) => { window.location.hash = href("models") + (v === "24" ? "" : `?hours=${v}`); }} options={WINDOW_OPTIONS.map((o) => ({ ...o }))} />}>
        {page.error ? (
          <EmptyState title="Models unavailable" text={page.error} />
        ) : d && d.models.length === 0 ? (
          <EmptyState title="No models observed yet" text="Models appear as the registry is read and as signed offers and sessions name them." dashed />
        ) : (
          <ResponsiveTable primaryColumn={0}>
            <thead><tr><th style={th}>Model</th><th style={th}>Registry</th><th style={th}>Gateway</th><th style={thNum}>Sessions</th><th style={thNum}>Settled</th><th style={thNum}>Paid</th><th style={thNum}>Live offers</th></tr></thead>
            <tbody>
              {d?.models.map((m: Model) => (
                <tr key={m.model_hash}>
                  <td style={td}><ModelRef hash={m.model_hash} name={m.name} />{m.name === m.model_hash ? "" : <div style={{ marginTop: 2 }}><Hash value={m.model_hash} head={8} tail={6} /></div>}</td>
                  <td style={td}>{m.registry_status ? <Status s={m.registry_status} /> : <span style={{ color: "var(--tx3)" }}>not registered</span>}</td>
                  <td style={td}><YesNo v={m.gateway_listed} yes="listed" no="—" /></td>
                  <td style={tdNum}>{int(m.indexed.channels_opened)}</td>
                  <td style={tdNum}>{int(m.indexed.channels_settled)}</td>
                  <td style={tdNum}><Flop planck={m.indexed.payment_planck} /></td>
                  <td style={tdNum}>{int(m.live_offers.offers)}<span style={{ color: "var(--tx3)", fontWeight: 400 }}> · {int(m.live_offers.providers)} miners</span></td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        )}
        <div style={{ padding: "12px 16px 16px" }}><Note>{d?.note} Counts cover the last {windowLabel(Number(hours))}.</Note></div>
      </Section>
    </div>
  );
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
