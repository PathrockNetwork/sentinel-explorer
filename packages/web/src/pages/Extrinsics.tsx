/**
 * Decoded extrinsics: newest first, filterable by call and signer, with a
 * detail view showing one extrinsic and the events it emitted. Arguments are
 * shown as decoded — what was submitted, never a claim about off-chain work.
 */
import { ResponsiveTable } from "../components/ResponsiveTable";
import { EmptyState, Section } from "../components/ui";
import { Addr, Call, Dash, DetailHeader, EventKind, Json, Status, th, td, tdMono } from "../components/pieces";
import { getExtrinsic, getExtrinsics, type Extrinsic } from "../api";
import { useLive } from "../useLive";
import { useLoad } from "../useLoad";
import { href, useRoute } from "../useRoute";
import { int } from "../format";

const SUBMITTER = /^5[1-9A-HJ-NP-Za-km-z]{47}$/;

export function Extrinsics({ live }: { live: boolean }) {
  const route = useRoute();
  const [h, i] = route.segments.slice(1);
  if (h !== undefined && i !== undefined) return <ExtrinsicDetail height={h} index={i} />;
  const section = route.query.get("section") ?? undefined;
  const method = route.query.get("method") ?? undefined;
  const signer = route.query.get("signer") ?? undefined;
  const page = useLive(() => getExtrinsics({ limit: 25, section, method, signer: signer && SUBMITTER.test(signer) ? signer : undefined }), [section, method, signer], live, 4_000, `extrinsics:${section}:${method}:${signer}`);
  const rows = page.data?.extrinsics ?? [];
  const filtered = !!(section || method || signer);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {filtered && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", font: `400 13px/1 sans-serif`, color: "var(--tx2)" }}>
          <span>Filter:</span>
          {signer && <span>signer <Addr address={signer} link={false} /></span>}
          {(section || method) && <span>call <span style={{ font: `500 13px/1 ui-monospace, monospace`, color: "var(--brand)" }}>{[section, method].filter(Boolean).join(".") || "any"}</span></span>}
          <a href={href("extrinsics")} style={{ color: "var(--tx3)", textDecoration: "none" }}>clear</a>
        </div>
      )}
      <Section title="Extrinsics" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>newest first · decoded against runtime metadata</span>}>
        {page.error ? (
          <EmptyState title="Could not load extrinsics" text={page.error} />
        ) : page.data && rows.length === 0 ? (
          <EmptyState title="No extrinsics match" text={filtered ? "Nothing indexed matches this filter." : "The indexer is starting; decoded finalized extrinsics appear here."} />
        ) : (
          <ResponsiveTable primaryColumn={1}>
            <thead><tr><th style={th}>Block</th><th style={th}>Idx</th><th style={th}>Call</th><th style={th}>Signer</th><th style={th}>Result</th><th style={th}>Arguments</th></tr></thead>
            <tbody>
              {rows.map((e: Extrinsic) => (
                <tr key={`${e.height}:${e.ext_index}`}>
                  <td style={tdMono}><a href={href("blocks", e.height)} style={{ color: "var(--tx)", textDecoration: "none" }}>{int(e.height)}</a></td>
                  <td style={tdMono}>{e.ext_index}</td>
                  <td style={td}><a href={href("extrinsics", e.height, e.ext_index)} style={{ textDecoration: "none" }}><Call section={e.section} method={e.method} /></a>{(e.nested?.length ?? 0) > 0 && <span style={{ color: "var(--tx3)" }}> · batch of {e.nested!.length}</span>}</td>
                  <td style={td}>{e.is_signed ? <Addr address={e.signer} /> : <span style={{ color: "var(--tx3)" }}>inherent</span>}</td>
                  <td style={td}>{e.success === null ? <Dash /> : e.success ? <Status s="success" label="success" /> : <Status s="failed" label="failed" title={e.error ?? undefined} />}</td>
                  <td style={{ ...td, minWidth: 150 }}><Json value={e.args} label={`${Object.keys(e.args ?? {}).length} args`} /></td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        )}
      </Section>
    </div>
  );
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
