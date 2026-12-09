/**
 * Intelligence reports. Deterministic signals are derived by this explorer
 * from recorded observations; analyses are written by the Sentinel agent or a
 * person. Every report lists the evidence it rests on, and each evidence row
 * says whether it was verified here or merely reported by a source.
 */
import { ResponsiveTable } from "../components/ResponsiveTable";
import { EmptyState, Section } from "../components/ui";
import { DetailHeader, Hash, Json, Note, Prose, Status, th, td, tdMono } from "../components/pieces";
import { getReport, getReports, type Evidence, type Report } from "../api";
import { useLive } from "../useLive";
import { useLoad } from "../useLoad";
import { href, useRoute } from "../useRoute";

const KIND_LABEL: Record<string, string> = { chain_event: "Chain event", extrinsic: "Extrinsic", storage: "Chain storage", offer: "Signed offer", source_snapshot: "Source snapshot", health: "Health probe" };

export function Reports({ live }: { live: boolean }) {
  // The list and the detail are separate components: neither returns before its own hooks.
  const id = useRoute().segments[1];
  return id !== undefined && /^\d+$/.test(id) ? <ReportDetail reportId={Number(id)} /> : <ReportsList live={live} />;
}

function ReportsList({ live }: { live: boolean }) {
  const page = useLive(() => getReports(), [], live, 30_000, "reports");
  const reports = page.data?.reports ?? [];
  return (
    <Section title="Intelligence reports" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>evidence-linked · deterministic signals and analysis kept distinct</span>}>
      {page.error ? (
        <EmptyState title="Reports unavailable" text={page.error} />
      ) : page.data && reports.length === 0 ? (
        <EmptyState title="No reports yet" text="Deterministic signals appear here once the observations they need have been recorded; analyses are published by the Sentinel agent or a person." dashed />
      ) : (
        <div style={{ display: "flex", flexDirection: "column" }}>
          {reports.map((r: Report) => (
            <a key={r.id} href={href("reports", r.id)} style={{ display: "flex", flexDirection: "column", gap: 6, padding: "16px", borderBottom: "1px solid var(--line)", textDecoration: "none" }}>
              <span style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <span className={`chip ${r.kind === "deterministic" ? "chip-brand" : "chip-muted"}`}>{r.kind}</span>
                <Status s={r.status} />
                {r.severity && r.severity !== "info" && <span className={`chip chip-${r.severity === "warning" || r.severity === "degraded" ? "warn" : r.severity === "critical" || r.severity === "error" ? "bad" : "muted"}`}>{r.severity}</span>}
              </span>
              <span style={{ font: "600 16px/1.35 sans-serif", color: "var(--tx)" }}>{r.title}</span>
              <span style={{ font: "400 12.5px/1.5 sans-serif", color: "var(--tx3)" }}>{int(r.evidence_count)} evidence · last observed <ReportTime iso={r.last_observed_at ?? r.published_at} /></span>
            </a>
          ))}
        </div>
      )}
      <div style={{ padding: "12px 16px 16px" }}><Note>{page.data?.note}</Note></div>
    </Section>
  );
}

const int = (n: number | undefined) => (n === undefined ? "—" : n.toLocaleString("en-US"));
const ReportTime = ({ iso }: { iso: string | undefined }) => (iso ? <span style={{ font: `400 12.5px/1.5 ui-monospace, monospace`, color: "var(--tx2)" }}>{new Date(iso).toLocaleString("en-US")}</span> : null);

function ReportDetail({ reportId }: { reportId: number }) {
  const q = useLoad(() => getReport(reportId), String(reportId));
  const d = q.data;
  if (q.notFound) return <Section><EmptyState title="Report not found" text="No report with this identifier." /></Section>;
  if (q.error && !d) return <Section><EmptyState title="Could not load this report" text={q.error} /></Section>;
  if (!d) return <Section><EmptyState title="Loading…" text="" /></Section>;
  const r = d.report;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <DetailHeader back={{ to: href("reports"), label: "Back to reports" }} title={r.title} id={null}>
        <span className={`chip ${r.kind === "deterministic" ? "chip-brand" : "chip-muted"}`}>{r.kind}</span>
        <Status s={r.status} />
      </DetailHeader>
      <Section title={r.kind === "deterministic" ? "What was observed" : "Analysis"}>
        <Prose text={r.body ?? ""} />
        {(r.first_observed_at || r.last_observed_at) && (
          <div style={{ padding: "0 16px 14px", font: `400 12.5px/1.6 sans-serif`, color: "var(--tx3)" }}>
            First observed <ReportTime iso={r.first_observed_at} /> · last observed <ReportTime iso={r.last_observed_at} />
          </div>
        )}
      </Section>
      <Section title={`Evidence (${d.evidence.length})`} aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>what each claim rests on</span>}>
        {d.evidence.length === 0 ? (
          <EmptyState title="No evidence linked" text="This report records no evidence rows. Treat its claims accordingly." dashed />
        ) : (
          <ResponsiveTable primaryColumn={2}>
            <thead><tr><th style={th}>#</th><th style={th}>Kind</th><th style={th}>Where to find it</th><th style={th}>Validated</th><th style={th}>Observed</th><th style={th}>Effective</th><th style={th}>Record</th></tr></thead>
            <tbody>
              {d.evidence.map((e: Evidence) => (
                <tr key={e.id}>
                  <td style={tdMono}>{e.id}</td>
                  <td style={td}>{KIND_LABEL[e.kind] ?? e.kind}</td>
                  <td style={{ ...td, overflowWrap: "anywhere" }}>
                    {e.block_height !== null ? <><a href={href("blocks", e.block_height)} style={{ color: "var(--brand)", textDecoration: "none" }}>block {int(e.block_height)}</a>{e.event_index !== null ? ` · event ${e.event_index}` : ""}<div style={{ marginTop: 2 }}>{e.locator}</div></> : e.locator}
                    {e.note && <div style={{ font: "400 12px/1.5 sans-serif", color: "var(--tx3)", marginTop: 4 }}>{e.note}</div>}
                  </td>
                  <td style={td}><span className={`chip ${e.validation_status === "verified" ? "chip-ok" : "chip-muted"}`} title={e.validation_status === "verified" ? "Checked by this explorer" : "Stated by the source; not independently verified here"}>{e.validation_status}</span></td>
                  <td style={td}><ReportTime iso={e.observed_at} /></td>
                  <td style={td}><ReportTime iso={e.effective_at ?? undefined} /></td>
                  <td style={{ ...td, minWidth: 180 }}>{e.payload !== null ? <Json value={e.payload} label="record" /> : e.block_hash ? <Hash value={e.block_hash} head={8} tail={6} /> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        )}
      </Section>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 16 }}>
        <Section title="Affected entities">
          {(r.entities?.length ?? 0) === 0 ? (
            <EmptyState title="None recorded" text="" dashed />
          ) : (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, padding: 16 }}>
              {(r.entities ?? []).map((x, n) => <span key={n} className="chip chip-muted">{String((x as Record<string, unknown>).type ?? "entity")}: {String((x as Record<string, unknown>).label ?? (x as Record<string, unknown>).id ?? "")}</span>)}
            </div>
          )}
        </Section>
        <Section title="Method and confidence">
          <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: 16, font: `400 13.5px/1.6 sans-serif`, color: "var(--tx2)" }}>
            <span><b style={{ color: "var(--tx)" }}>Confidence: </b>{r.confidence ?? "not stated"}</span>
            <span><b style={{ color: "var(--tx)" }}>Method: </b>{r.methodology ?? "not stated"}</span>
          </div>
        </Section>
      </div>
    </div>
  );
}
