/**
 * Finalized blocks: newest-first list and a detail view whose raw extrinsics
 * and events are shown while they are inside the rolling window. The block
 * summary itself is kept forever, and the page says when the raw rows are gone.
 */
import { ResponsiveTable } from "../components/ResponsiveTable";
import { EmptyState, Section, TX, mono, sans } from "../components/ui";
import { Addr, Call, DetailHeader, EventKind, Flop, Hash, Height, Json, Note, Status, th, thNum, td, tdMono, tdNum, When, Dash } from "../components/pieces";
import { getBlock, getBlocks, type Block, type BlockDetail } from "../api";
import { useLive } from "../useLive";
import { useLoad } from "../useLoad";
import { href, useRoute } from "../useRoute";
import { int } from "../format";

export function Blocks({ live }: { live: boolean }) {
  // The list and the detail are separate components: neither returns before its own hooks.
  const id = useRoute().segments[1];
  return id !== undefined ? <BlockDetail id={id} /> : <BlocksList live={live} />;
}

function BlocksList({ live }: { live: boolean }) {
  const page = useLive(() => getBlocks(25), [], live, 4_000, "blocks");
  const rows = page.data?.blocks ?? [];
  return (
    <Section title="Finalized blocks" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>newest first · finalized only</span>}>
      {page.data && rows.length === 0 ? (
        <EmptyState title="No blocks indexed yet" text="The indexer is starting; the finalized window appears here within moments." />
      ) : (
        <ResponsiveTable primaryColumn={0}>
          <thead><tr><th style={th}>Height</th><th style={th}>Hash</th><th style={th}>Time</th><th style={thNum}>Extrinsics</th><th style={thNum}>Events</th><th style={thNum}>Fees</th><th style={thNum}>Signers</th></tr></thead>
          <tbody>
            {rows.map((b: Block) => (
              <tr key={b.height}>
                <td style={tdMono}><Height height={b.height} /></td>
                <td style={td}><Hash value={b.hash} head={10} tail={8} /></td>
                <td style={td}><When iso={b.time} /></td>
                <td style={tdNum}>{int(b.extrinsic_count)}</td>
                <td style={tdNum}>{int(b.event_count)}</td>
                <td style={tdNum}><Flop planck={b.fees_planck} maxFraction={3} /></td>
                <td style={tdNum}>{int(b.signers)}</td>
              </tr>
            ))}
          </tbody>
        </ResponsiveTable>
      )}
    </Section>
  );
}

export function BlockDetail({ id }: { id: string }) {
  const q = useLoad(() => getBlock(id), id);
  const d: BlockDetail | null = q.data;
  if (q.notFound || (d && d.block === undefined)) return <Section><EmptyState title="Outside the indexed range" text="This block is not in what the explorer has indexed. Older history may exist on chain; it is simply not here." /></Section>;
  if (q.error && !d) return <Section><EmptyState title="Could not load this block" text={q.error} /></Section>;
  if (!d) return <Section><EmptyState title="Loading block…" text="" /></Section>;
  const b = d.block;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <DetailHeader back={{ to: href("blocks"), label: "Back to blocks" }} title={`Block ${int(b.height)}`} id={b.hash} />
      <Section title="Header">
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "10px 24px", padding: 16 }}>
          {[
            ["Hash", b.hash], ["Parent", b.parent_hash], ["State root", b.state_root], ["Extrinsics root", b.extrinsics_root],
          ].map(([k, v]) => (
            <div key={k} style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
              <span style={{ font: `600 11px/1 sans-serif`, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--tx3)" }}>{k}</span>
              <Hash value={v as string} head={14} tail={12} />
            </div>
          ))}
          {[
            ["Time", <When iso={b.time} />], ["Runtime", `spec v${b.spec_version}`],
            ["Network fees", <Flop planck={b.fees_planck} />], ["Tips", <Flop planck={b.tips_planck} />],
          ].map(([k, v]) => (
            <div key={k as string} style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
              <span style={{ font: `600 11px/1 sans-serif`, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--tx3)" }}>{k}</span>
              <span style={{ font: `500 13.5px/1.45 ${mono}`, color: TX }}>{v}</span>
            </div>
          ))}
        </div>
        {!d.raw_retained && <Note tone="warn" label="Raw rows swept:">{d.note}</Note>}
        {d.events_truncated && <Note label="Events capped:">This block has more events than are shown; the kind counts below cover the whole block.</Note>}
      </Section>

      <Section title={`Extrinsics (${int(b.extrinsic_count)})`}>
        {d.extrinsics.length === 0 ? (
          <EmptyState title={d.raw_retained ? "No extrinsics in this block" : "Raw extrinsics are no longer stored"} text="" />
        ) : (
          <ResponsiveTable primaryColumn={1}>
            <thead><tr><th style={th}>Idx</th><th style={th}>Call</th><th style={th}>Signer</th><th style={th}>Result</th><th style={th}>Arguments</th></tr></thead>
            <tbody>
              {d.extrinsics.map((e) => (
                <tr key={e.ext_index}>
                  <td style={tdMono}>{e.ext_index}</td>
                  <td style={td}><a href={href("extrinsics", e.height, e.ext_index)} style={{ textDecoration: "none" }}><Call section={e.section} method={e.method} /></a>{e.nested && e.nested.length > 0 && <span style={{ color: "var(--tx3)", font: `400 12px/1.45 ${sans}` }}> · batch of {e.nested.length}</span>}</td>
                  <td style={td}>{e.is_signed ? <Addr address={e.signer} /> : <span style={{ color: "var(--tx3)" }}>inherent</span>}</td>
                  <td style={td}>{e.success === null ? <span style={{ color: "var(--tx3)" }}>unknown</span> : e.success ? <Status s="success" label="success" /> : <Status s="failed" label="failed" title={e.error ?? undefined} />}{!e.success && e.error && <div style={{ font: `400 12px/1.4 ${mono}`, color: "var(--bad)", marginTop: 2 }}>{e.error}</div>}</td>
                  <td style={{ ...td, minWidth: 160 }}><Json value={e.args} label={`${Object.keys(e.args ?? {}).length} arguments`} /></td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        )}
      </Section>

      <Section title={`Events (${int(b.event_count)})`} aside={d.event_kinds.length > 0 && <span style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end", maxWidth: 560 }}>{d.event_kinds.slice(0, 8).map((k) => <span key={`${k.section}.${k.method}`} title={`${k.section}.${k.method}`} style={{ font: `500 11px/1 ${mono}`, color: "var(--tx3)", padding: "3px 6px", borderRadius: 6, background: "var(--panel2)" }}>{k.section}.{k.method} ×{int(k.n)}</span>)}</span>}>
        {d.events.length === 0 ? (
          <EmptyState title={d.raw_retained ? "No events in this block" : "Raw events are no longer stored"} text="" />
        ) : (
          <ResponsiveTable primaryColumn={1}>
            <thead><tr><th style={th}>#</th><th style={th}>Event</th><th style={th}>Phase</th><th style={th}>Extrinsic</th><th style={th}>Fields</th></tr></thead>
            <tbody>
              {d.events.map((e) => (
                <tr key={e.event_index}>
                  <td style={tdMono}>{e.event_index}</td>
                  <td style={td}><EventKind section={e.section} method={e.method} /></td>
                  <td style={td}>{e.phase ?? "—"}</td>
                  <td style={tdMono}>{e.ext_index === null ? <Dash /> : <a href={href("extrinsics", e.height, e.ext_index)} style={{ color: "var(--tx)", textDecoration: "none" }}>{e.ext_index}</a>}</td>
                  <td style={{ ...td, minWidth: 160 }}><Json value={e.data} label={`${Object.keys(e.data ?? {}).length} fields`} /></td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        )}
      </Section>
    </div>
  );
}
