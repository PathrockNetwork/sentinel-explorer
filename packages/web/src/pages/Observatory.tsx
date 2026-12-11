import { useState } from "react";
/**
 * Observatory: bounded health probes made by this explorer's own indexer from
 * its own host, the state of every collector, and the latest capture of each
 * off-chain source. "Up" means the measured method answered as expected —
 * never that a service works end to end; no probes means unobserved, not
 * healthy.
 */
import { ResponsiveTable } from "../components/ResponsiveTable";
import { EmptyState, Section, TimeSeriesChart } from "../components/ui";
import { Note, Status, Tabs, Tile, When, th, thNum, td, tdMono, tdNum } from "../components/pieces";
import { getObservatory, getObservatoryHistory, type Observatory as ObservatoryData } from "../api";
import { useLive } from "../useLive";
import { useLoad } from "../useLoad";
import { href, useRoute } from "../useRoute";
import { int, windowLabel } from "../format";

const WINDOWS = [{ id: "1", label: "1h" }, { id: "24", label: "24h" }, { id: "168", label: "7d" }] as const;
const SOURCE_LABEL: Record<string, string> = { faucet_limits: "Faucet limits", gateway_catalog: "Gateway catalog", mailbox_listing: "Offer listing", docs_status: "Status documentation" };

export function Observatory({ live }: { live: boolean }) {
  const route = useRoute();
  const hours = route.query.get("hours") ?? "24";
  const [selected, setSelected] = useState<number | null>(null);
  const page = useLive(() => getObservatory(Number(hours)), [hours], live, 15_000, `observatory:${hours}`);
  const d: ObservatoryData | null = page.data;
  const ix = d?.indexer;
  const down = d?.endpoints.filter((e) => e.status === "down") ?? [];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="record-metrics">
        <Tile label="Services up" value={int(d?.endpoints.filter((e) => e.status === "up").length)} hint={`of ${int(d?.endpoints.length)} tracked · ${down.length} down`} tone={down.length ? "bad" : undefined} />
        <Tile label="Open incidents" value={int(d?.open_incidents.length)} tone={(d?.open_incidents.length ?? 0) > 0 ? "warn" : undefined} />
        <Tile label="Indexer lag" value={ix?.lag === null || ix?.lag === undefined ? "—" : `${int(ix.lag)} blocks`} tone={(ix?.lag ?? 0) > 10 ? "warn" : undefined} hint={`head ${int(ix?.head)} · finalized ${int(ix?.chain_finalized)}`} />
        <Tile label="Unindexed gaps" value={int(ix?.unindexed_gaps)} tone={(ix?.unindexed_gaps ?? 0) > 0 ? "warn" : undefined} hint="heights the RPC refused, reported rather than skipped" />
        <Tile label="Collectors failing" value={int(d?.collectors.filter((c) => c.error).length)} tone={d?.collectors.some((c) => c.error) ? "warn" : undefined} hint="off-chain sources and chain snapshots" />
      </div>

      {d && d.open_incidents.length > 0 && (
        <Section title="Open incidents">
          <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: 16 }}>
            {d.open_incidents.map((i) => (
              <div key={i.id} style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                <span style={{ font: "600 14px/1.4 sans-serif", color: "var(--tx)" }}>{i.title}</span>
                <span style={{ font: "400 12.5px/1.5 sans-serif", color: "var(--tx3)" }}>since <When iso={i.started_at} />{i.failed_probes !== null ? ` · ${int(i.failed_probes)} consecutive failed probes when opened` : ""}</span>
              </div>
            ))}
          </div>
        </Section>
      )}

      <Section
        title="Tracked services"
        aside={<Tabs value={hours} onChange={(v) => { window.location.hash = href("observatory") + (v === "24" ? "" : `?hours=${v}`); }} options={WINDOWS.map((o) => ({ ...o }))} />}
      >
        {page.error ? (
          <EmptyState title="Observatory unavailable" text={page.error} />
        ) : d && d.endpoints.length === 0 ? (
          <EmptyState title="No services tracked yet" text="" dashed />
        ) : (
          <ResponsiveTable primaryColumn={0}>
            <thead><tr><th style={th}>Service</th><th style={th}>What is measured</th><th style={th}>Status</th><th style={thNum}>Probes</th><th style={thNum}>Uptime</th><th style={thNum}>Latency avg / p95</th><th style={th}>Last probe</th></tr></thead>
            <tbody>
              {d?.endpoints.map((e) => (
                <tr key={e.id}>
                  <td style={td}><a href={href("endpoints")} style={{ color: "var(--tx)", textDecoration: "none", fontWeight: 600 }}>{e.label}</a><div style={{ font: "400 12px/1.4 sans-serif", color: "var(--tx3)" }}>{e.kind_label}</div></td>
                  <td style={{ ...td, font: `400 12.5px/1.45 ui-monospace, monospace`, color: "var(--tx2)" }}>{e.method}</td>
                  <td style={td}><Status s={e.status} /></td>
                  <td style={tdNum}>{e.probes > 0 ? `${int(e.ok)} / ${int(e.probes)}` : "—"}</td>
                  <td style={tdNum}>{e.uptime_pct === null ? <span style={{ color: "var(--tx3)" }}>no probes</span> : `${e.uptime_pct}%`}</td>
                  <td style={tdNum}>{e.avg_latency_ms === null ? "—" : `${int(e.avg_latency_ms)} / ${e.p95_latency_ms === null ? "—" : int(e.p95_latency_ms)} ms`}</td>
                  <td style={td}><button type="button" className="probe-history-button" aria-label={"Probe history for " + e.label} aria-expanded={selected === e.id} onClick={() => setSelected(selected === e.id ? null : e.id)}><When iso={e.last_probe}/> ▾</button></td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        )}
        {selected !== null && <ProbeHistory endpoint={selected} hours={Number(hours)} />}
        <div style={{ padding: "12px 16px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
          {down.length > 0 && <Note tone="bad" label="Down:">{down.map((e) => `${e.label} (${e.last_detail && typeof e.last_detail === "object" && "error" in e.last_detail ? String((e.last_detail as { error: unknown }).error) : "probe failed"})`).join("; ")}</Note>}
          <Note>{d?.vantage} {d?.note}</Note>
        </div>
      </Section>

      <div className="record-columns">
        <Section title="Collectors" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>what keeps the data fresh</span>}>
          {d && d.collectors.length === 0 ? (
            <EmptyState title="No collector has run yet" text="" dashed />
          ) : (
            <ResponsiveTable primaryColumn={0}>
              <thead><tr><th style={th}>Collector</th><th style={th}>Last run</th><th style={th}>State</th></tr></thead>
              <tbody>
                {d?.collectors.map((c) => (
                  <tr key={c.name}>
                    <td style={tdMono}>{c.name}</td>
                    <td style={td}>{c.last_run_seconds_ago === null ? <span style={{ color: "var(--tx3)" }}>never</span> : c.last_run_seconds_ago < 90 ? `${int(c.last_run_seconds_ago)}s ago` : <When iso={c.last_run_at} />}</td>
                    <td style={{ ...td, color: c.error ? "var(--bad)" : "var(--ok)", font: `400 12.5px/1.45 ui-monospace, monospace` }}>{c.error ? c.error : "ok"}</td>
                  </tr>
                ))}
              </tbody>
            </ResponsiveTable>
          )}
        </Section>
        <Section title="Latest source captures" aside={<a href={href("reports")} style={{ color: "var(--brand)", font: "600 13px/1 sans-serif", textDecoration: "none" }}>Reports →</a>}>
          {d && d.sources.length === 0 ? (
            <EmptyState title="No source captured yet" text="" dashed />
          ) : (
            <ResponsiveTable primaryColumn={0}>
              <thead><tr><th style={th}>Source</th><th style={th}>Captured</th><th style={th}>State</th></tr></thead>
              <tbody>
                {d?.sources.map((s) => (
                  <tr key={s.source}>
                    <td style={td}>{SOURCE_LABEL[s.source] ?? s.source}</td>
                    <td style={td}><When iso={s.observed_at} /></td>
                    <td style={td}><Status s={s.ok ? "up" : "down"} label={s.ok ? "captured" : "failed"} />{s.http_status !== null ? <span style={{ color: "var(--tx3)", marginLeft: 6, font: `400 12px/1 ui-monospace, monospace` }}>HTTP {s.http_status}</span> : null}</td>
                  </tr>
                ))}
              </tbody>
            </ResponsiveTable>
          )}
          <div style={{ padding: "12px 16px 16px" }}>
            <Note>Each capture is timestamped and hashed. What a source said is data the source stated, not a finding of this explorer.</Note>
          </div>
        </Section>
      </div>
    </div>
  );
}

function ProbeHistory({ endpoint, hours }: { endpoint: number; hours: number }) {
  const q = useLoad(() => getObservatoryHistory(endpoint, hours), `${endpoint}:${hours}`);
  const h = q.data;
  const buckets = h?.buckets ?? [];
  const values = buckets.map((b) => b.avg_latency ?? 0);
  const times = buckets.map((b) => new Date(b.t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }));
  return (
    <div style={{ borderTop: "1px solid var(--line)", padding: 16 }}>
      {q.error ? (
        <EmptyState title="Could not load probe history" text={q.error} />
      ) : !h ? (
        <EmptyState title="Loading history…" text="" />
      ) : buckets.length === 0 ? (
        <EmptyState title="No probes in this window" text="An endpoint with no probes is unobserved — not healthy." dashed />
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <span style={{ font: "600 13px/1 sans-serif", color: "var(--tx2)" }}>Probe history · {windowLabel(hours)} · ten-minute buckets · {int(h.observations.length)} most recent observations shown</span>
          <TimeSeriesChart values={values} times={times} min={0} max={Math.max(1, ...values)} stroke="var(--brand)" fillColor="var(--brandSoft)" height={150} formatValue={(v) => `${int(v)} ms average`} formatTime={(t) => `${t} · ${buckets[times.indexOf(t)]?.probes ?? 0} probes, ${buckets[times.indexOf(t)]?.ok ?? 0} ok`} />
          <ResponsiveTable primaryColumn={0}>
            <thead><tr><th style={th}>Observed</th><th style={th}>Result</th><th style={thNum}>Latency</th></tr></thead>
            <tbody>{h.observations.slice(0, 12).map((o) => <tr key={o.observed_at}><td style={td}><When iso={o.observed_at} /></td><td style={td}><Status s={o.ok ? "up" : "down"} label={o.ok ? "ok" : "failed"} /></td><td style={tdNum}>{o.latency_ms === null ? "—" : `${int(o.latency_ms)} ms`}</td></tr>)}</tbody>
          </ResponsiveTable>
        </div>
      )}
    </div>
  );
}
