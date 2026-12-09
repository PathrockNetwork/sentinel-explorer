/**
 * Decoded events, newest first, filterable by section and method. Fields are
 * shown exactly as the runtime metadata names them.
 */
import { ResponsiveTable } from "../components/ResponsiveTable";
import { EmptyState, Section } from "../components/ui";
import { Addr, Dash, EventKind, Json, th, td, tdMono } from "../components/pieces";
import { getEvents, type ChainEvent } from "../api";
import { useLive } from "../useLive";
import { href, useRoute } from "../useRoute";
import { int } from "../format";

const SS58 = /^5[1-9A-HJ-NP-Za-km-z]{47}$/;

export function Events({ live }: { live: boolean }) {
  const route = useRoute();
  const section = route.query.get("section") ?? undefined;
  const method = route.query.get("method") ?? undefined;
  const signer = route.query.get("signer") ?? undefined;
  const page = useLive(() => getEvents({ limit: 25, section, method, signer: signer && SS58.test(signer) ? signer : undefined }), [section, method, signer], live, 4_000, `events:${section}:${method}:${signer}`);
  const rows = page.data?.events ?? [];
  const filtered = !!(section || method || signer);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {filtered && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", font: `400 13px/1 sans-serif`, color: "var(--tx2)" }}>
          <span>Filter:</span>
          {signer && <span>signer <Addr address={signer} link={false} /></span>}
          {(section || method) && <span style={{ font: `500 13px/1 ui-monospace, monospace`, color: "var(--brand)" }}>{[section, method].filter(Boolean).join(".") || "any"}</span>}
          <a href={href("events")} style={{ color: "var(--tx3)", textDecoration: "none" }}>clear</a>
        </div>
      )}
      <Section title="Events" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>newest first · decoded against runtime metadata</span>}>
        {page.error ? (
          <EmptyState title="Could not load events" text={page.error} />
        ) : page.data && rows.length === 0 ? (
          <EmptyState title="No events match" text={filtered ? "Nothing indexed matches this filter." : "The indexer is starting; decoded finalized events appear here."} />
        ) : (
          <ResponsiveTable primaryColumn={2}>
            <thead><tr><th style={th}>Block</th><th style={th}>#</th><th style={th}>Event</th><th style={th}>Extrinsic</th><th style={th}>Fields</th></tr></thead>
            <tbody>
              {rows.map((e: ChainEvent) => (
                <tr key={`${e.height}:${e.event_index}`}>
                  <td style={tdMono}><a href={href("blocks", e.height)} style={{ color: "var(--tx)", textDecoration: "none" }}>{int(e.height)}</a></td>
                  <td style={tdMono}>{e.event_index}</td>
                  <td style={td}><EventKind section={e.section} method={e.method} /></td>
                  <td style={tdMono}>{e.ext_index === null ? <span style={{ color: "var(--tx3)" }}>{e.phase ?? "—"}</span> : <a href={href("extrinsics", e.height, e.ext_index)} style={{ color: "var(--tx)", textDecoration: "none" }}>{e.ext_index}</a>}</td>
                  <td style={{ ...td, minWidth: 220 }}><Json value={e.data} label={`${Object.keys(e.data ?? {}).length} fields`} /></td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        )}
      </Section>
      <Dash />
    </div>
  );
}
