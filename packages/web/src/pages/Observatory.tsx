/**
 * Observatory: timestamped health observations from Sentinel's own vantage
 * point. A healthy endpoint means the measured method answered in that
 * latency — never that the service is fine end-to-end. Windows and sample
 * sizes are stated; endpoints with no probes in-window report nulls, not 100%.
 */
import { useState } from "react";
import { usePolling } from "../usePolling";
import { EmptyState, Section, StatusPill, Bar } from "../components/ui";
import { ResponsiveTable } from "../components/ResponsiveTable";
import { Timestamp } from "../components/Timestamp";
import { fmt } from "../lib";
import { getObservatory, type ObservatoryEndpoint } from "../api";

const KIND_LABELS: Record<string, string> = {
  rpc: "RPC",
  gateway: "Gateway",
  faucet: "Faucet",
  mailbox: "Offer mailbox",
  "indexer-self": "Explorer",
};

export function Observatory({ live }: { live: boolean }) {
  const [hours, setHours] = useState(24);
  const page = usePolling(() => getObservatory(hours), live, 15_000, `observatory:${hours}`);
  const data = page.data;
  const endpoints: ObservatoryEndpoint[] = data?.endpoints ?? [];
  const incidents = data?.open_incidents ?? [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        {[24, 72, 168].map((h) => (
          <button
            key={h}
            type="button"
            onClick={() => setHours(h)}
            style={{
              padding: "6px 12px",
              borderRadius: 8,
              border: `1px solid ${hours === h ? "var(--brand)" : "var(--line)"}`,
              background: hours === h ? "var(--brandSoft)" : "var(--panel)",
              color: hours === h ? "var(--brand)" : "var(--tx2)",
              font: "600 13px/1 sans-serif",
              cursor: "pointer",
            }}
          >
            {h === 168 ? "7d" : `${h}h`}
          </button>
        ))}
        <span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>observation window</span>
      </div>

      {data && data.indexer.lag != null && data.indexer.lag > 0 && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 14px", borderRadius: 10, border: "1px solid var(--warn)", background: "var(--warnSoft)", font: "500 13px/1 sans-serif", color: "var(--warn)" }}>
          Indexer is {fmt(data.indexer.lag)} blocks behind the finalized head.
        </div>
      )}

      <Section title="Tracked services" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>{data ? `${data.window_hours}h window · ${endpoints.reduce((a, e) => a + e.probes, 0)} probes` : ""}</span>}>
        {endpoints.length === 0 ? (
          <EmptyState
            title="No services tracked yet"
            text="Sentinel probes RPCs, gateways and faucets from its own vantage point at conservative intervals. Once the collectors run, their health history appears here."
            dashed
          />
        ) : (
          <ResponsiveTable primaryColumn={0}>
            <thead>
              <tr><th>Service</th><th>Kind</th><th>Uptime</th><th>Latency avg / max</th><th>Probes</th><th>Last probe</th></tr>
            </thead>
            <tbody>
              {endpoints.map((e) => (
                <tr key={e.id}>
                  <td>{e.label}</td>
                  <td>{KIND_LABELS[e.kind] ?? e.kind}</td>
                  <td style={{ minWidth: 120 }}>
                    {e.uptime_pct != null ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <span style={{ font: "500 13px/1 ui-monospace, monospace" }}>{e.uptime_pct}%</span>
                        <Bar width={`${e.uptime_pct}%`} color={e.uptime_pct >= 99 ? "var(--ok)" : e.uptime_pct >= 90 ? "var(--warn)" : "var(--bad)"} />
                      </div>
                    ) : (
                      <span style={{ color: "var(--tx3)" }}>no probes</span>
                    )}
                  </td>
                  <td style={{ font: "400 12px/1 ui-monospace, monospace" }}>
                    {e.p_avg_latency != null ? `${e.p_avg_latency} / ${e.max_latency ?? "—"} ms` : "—"}
                  </td>
                  <td>
                    {e.probes > 0 ? `${e.ok}/${e.probes}` : <span style={{ color: "var(--tx3)" }}>—</span>}
                  </td>
                  <td>{e.last_probe ? <Timestamp value={e.last_probe} /> : <span style={{ color: "var(--tx3)" }}>never</span>}</td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        )}
      </Section>

      <Section title="Open incidents" aside={incidents.length ? <StatusPill status="degraded" /> : <StatusPill status="active" />}>
        {incidents.length === 0 ? (
          <EmptyState title="No open incidents" text="Outages and notable events recorded from observations or reported sources appear here with their evidence." />
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: 16 }}>
            {incidents.map((i) => (
              <div key={i.id} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span style={{ font: "600 14px/1 sans-serif", color: "var(--tx)" }}>{i.title}</span>
                <span style={{ font: "400 12px/1.4 sans-serif", color: "var(--tx3)" }}>
                  since {new Date(i.started_at).toLocaleString()} · severity {i.severity}
                </span>
              </div>
            ))}
          </div>
        )}
      </Section>

      <span style={{ font: "400 12px/1.5 sans-serif", color: "var(--tx3)" }}>
        Health observations are bounded probes from this deployment's vantage point. A healthy entry means the measured method answered in that latency — it does not establish end-to-end inference availability, and absence of probes means unknown, not healthy.
      </span>
    </div>
  );
}