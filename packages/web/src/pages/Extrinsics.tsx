/**
 * Decoded extrinsics: newest first, filterable by call and signer, with a
 * detail view showing one extrinsic and the events it emitted. Arguments are
 * shown as decoded — what was submitted, never a claim about off-chain work.
 */
import { ResponsiveTable } from "../components/ResponsiveTable";
import { EmptyState, Section } from "../components/ui";
import { Addr, Call, DetailHeader, EventKind, Json, Status, th, td } from "../components/pieces";
import { getExtrinsic } from "../api";
import { ExtrinsicsList } from "./ExtrinsicsList";
import { useLoad } from "../useLoad";
import { href, useRoute } from "../useRoute";
import { int } from "../format";

export function Extrinsics({ live }: { live: boolean }) {
  const [height, index] = useRoute().segments.slice(1);
  return height !== undefined && index !== undefined
    ? <ExtrinsicDetail height={height} index={index} />
    : <ExtrinsicsList live={live}/>;
}

function ExtrinsicDetail({ height, index }: { height: string; index: string }) {
  const q = useLoad(() => getExtrinsic(`${height}:${index}`), `${height}:${index}`);
  const d = q.data;
  if (q.notFound) return <Section><EmptyState title="Outside the raw window" text="This extrinsic's raw row was swept, or the block was never indexed. The block summary still shows what the block contained." /></Section>;
  if (q.error && !d) return <Section><EmptyState title="Could not load this extrinsic" text={q.error} /></Section>;
  if (!d) return <Section><EmptyState title="Loading…" text="" /></Section>;
  const e = d.extrinsic;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <DetailHeader back={{ to: href("extrinsics"), label: "Back to extrinsics" }} title={`Extrinsic ${int(e.height)}:${e.ext_index}`} id={e.block_hash} idTo={href("blocks", e.height)} >
        {e.success === null ? <span style={{ color: "var(--tx3)" }}>outcome unknown</span> : e.success ? <Status s="success" label="success" /> : <Status s="failed" label="failed" />}
      </DetailHeader>
      <Section title="Call">
        <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: 16 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "10px 24px" }}>
            <Field k="Call"><Call section={e.section} method={e.method} /></Field>
            <Field k="Block"><a href={href("blocks", e.height)} style={{ color: "var(--tx)", textDecoration: "none" }}>{int(e.height)}</a> · index {e.ext_index}</Field>
            <Field k="Signer">{e.is_signed ? <Addr address={e.signer} /> : <span style={{ color: "var(--tx3)" }}>inherent (unsigned)</span>}</Field>
            {e.tip && e.tip !== "0" && <Field k="Tip">{e.tip} planck</Field>}
          </div>
          {!e.success && e.error && <div style={{ font: `500 13px/1.5 ui-monospace, monospace`, color: "var(--bad)" }}>Dispatch error: {e.error}</div>}
          <Json value={e.args} label="Arguments (decoded)" open />
          {e.nested && e.nested.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <span style={{ font: `600 12px/1 sans-serif`, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--tx3)" }}>Calls inside this batch ({e.nested.length})</span>
              {e.nested.map((c, n) => (
                <div key={n} style={{ display: "flex", gap: 12, alignItems: "flex-start", flexWrap: "wrap" }}>
                  <span style={{ font: `500 13px/1.6 ui-monospace, monospace`, color: "var(--tx2)" }}>{n}.</span>
                  <Call section={c.section} method={c.method} />
                  <Json value={c.args} label="arguments" />
                </div>
              ))}
            </div>
          )}
        </div>
      </Section>
      <Section title={`Events emitted (${d.events.length})`}>
        {d.events.length === 0 ? (
          <EmptyState title="No events recorded for this extrinsic" text="" />
        ) : (
          <ResponsiveTable primaryColumn={0}>
            <thead><tr><th style={th}>Event</th><th style={th}>Fields</th></tr></thead>
            <tbody>
              {d.events.map((ev) => (
                <tr key={ev.event_index}>
                  <td style={td}><EventKind section={ev.section} method={ev.method} /></td>
                  <td style={{ ...td, minWidth: 200 }}><Json value={ev.data} label={`${Object.keys(ev.data ?? {}).length} fields`} /></td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        )}
      </Section>
    </div>
  );
}

const Field = ({ k, children }: { k: string; children: React.ReactNode }) => (
  <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
    <span style={{ font: `600 11px/1 sans-serif`, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--tx3)" }}>{k}</span>
    <span style={{ font: `500 13.5px/1.45 ui-monospace, monospace`, color: "var(--tx)" }}>{children}</span>
  </div>
);
