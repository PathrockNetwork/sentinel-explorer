/**
 * Finalized blocks: newest-first list, deep-linkable detail (#/blocks/<n>)
 * with the block's decoded extrinsics and events. Only indexed finalized
 * history is shown — anything older says "not indexed", never guesses.
 */
import { useEffect, useState } from "react";
import { usePolling } from "../usePolling";
import { EmptyState, Section, Chip } from "../components/ui";
import { ResponsiveTable } from "../components/ResponsiveTable";
import { Timestamp } from "../components/Timestamp";
import { fmt, middle, agoFrom } from "../lib";

function blockIdFromHash(): number | string | null {
  const m = window.location.hash.match(/^#\/blocks\/(\d+|0x[0-9a-fA-F]{64})$/);
  if (!m) return null;
  return /^\d+$/.test(m[1]) ? Number(m[1]) : (m[1] as string);
}
import { getBlock, getBlocks, type Block, type ChainEvent, type Extrinsic } from "../api";

export function Blocks({ live }: { live: boolean }) {
  const page = usePolling(getBlocks, live, 4_000, "blocks");
  const [open, setOpen] = useState<number | string | null>(() => blockIdFromHash());
  useEffect(() => {
    const onHash = () => setOpen(blockIdFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  if (open !== null) return <BlockDetail id={open} onBack={() => { window.location.hash = "#/blocks"; setOpen(null); }} />;
  const blocks = page.data?.blocks ?? [];
  return (
    <Section title="Finalized blocks" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>newest first · indexed window</span>}>
      {page.data && blocks.length === 0 ? (
        <EmptyState title="No blocks indexed yet" text="The indexer is starting; the finalized window appears here within moments." />
      ) : (
        <ResponsiveTable>
          <thead>
            <tr>
              <th>Height</th>
              <th>Hash</th>
              <th>Time</th>
              <th>Spec</th>
              <th>Extrinsics</th>
              <th>Events</th>
            </tr>
          </thead>
          <tbody>
            {blocks.map((b: Block) => (
              <tr key={b.height}>
                <td>
                  <a href={`#/blocks/${b.height}`} style={{ color: "var(--brand)", textDecoration: "none", font: "600 13px/1 ui-monospace, monospace" }}>
                    {fmt(b.height)}
                  </a>
                </td>
                <td title={b.hash} style={{ font: "400 12px/1 ui-monospace, monospace", color: "var(--tx2)" }}>
                  {middle(b.hash, 10, 8)}
                </td>
                <td>{b.time ? <><Timestamp value={b.time} /> <span style={{ color: "var(--tx3)" }}>{agoFrom(b.time)}</span></> : "—"}</td>
                <td>v{b.spec_version}</td>
                <td>{b.extrinsic_count}</td>
                <td>{b.event_count}</td>
              </tr>
            ))}
          </tbody>
        </ResponsiveTable>
      )}
    </Section>
  );
}

export function BlockDetail({ id, onBack }: { id: number | string; onBack: () => void }) {
  const [data, setData] = useState<{ block: Block; extrinsics: Extrinsic[]; events: ChainEvent[] } | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    setData(null);
    setMissing(false);
    getBlock(id).then((r) => setData({ block: r.block, extrinsics: r.extrinsics, events: r.events })).catch(() => setMissing(true));
  }, [id]);
  if (missing) return <Section title="Block">
    <EmptyState title="Not in the indexed window" text="This block height or hash is outside what the explorer has indexed. Older history may still exist on chain; it is simply not here." />
    <div style={{ padding: "0 16px 16px" }}><button type="button" onClick={onBack} style={{ cursor: "pointer" }}>← Back to blocks</button></div>
  </Section>;
  if (!data) return <Section title="Block"><EmptyState title="Loading block…" text="" /></Section>;
  const b = data.block;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <button type="button" onClick={onBack} style={{ cursor: "pointer" }}>← Back</button>
        <h2 style={{ margin: 0, font: "600 18px/1 sans-serif" }}>Block {fmt(b.height)}</h2>
      </div>
      <Section title="Header">
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "10px 24px", padding: 16 }}>
          {[
            ["Hash", b.hash],
            ["Parent", b.parent_hash],
            ["State root", b.state_root],
            ["Extrinsics root", b.extrinsics_root],
            ["Time", b.time ? `${b.time} (${agoFrom(b.time)})` : "—"],
            ["Runtime spec", `v${b.spec_version}`],
          ].map(([k, v]) => (
            <div key={k} style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
              <span style={{ font: "600 11px/1 sans-serif", letterSpacing: ".06em", textTransform: "uppercase", color: "var(--tx3)" }}>{k}</span>
              <span title={v as string} style={{ font: "400 12px/1.4 ui-monospace, monospace", color: "var(--tx2)", overflow: "hidden", textOverflow: "ellipsis" }}>{v as string}</span>
            </div>
          ))}
        </div>
      </Section>
      <Section title={`Extrinsics (${b.extrinsic_count})`}>
        {data.extrinsics.length === 0 ? (
          <EmptyState title="No extrinsics in this block" text="" />
        ) : (
          <ResponsiveTable primaryColumn={0}>
            <thead>
              <tr><th>Idx</th><th>Call</th><th>Signer</th><th>Tip</th><th>Result</th></tr>
            </thead>
            <tbody>
              {data.extrinsics.map((e) => (
                <tr key={e.ext_index}>
                  <td>{e.ext_index}</td>
                  <td>
                    <a href={`#/extrinsics?section=${e.section}&method=${e.method}`} style={{ color: "var(--brand)", textDecoration: "none", font: "500 13px/1 ui-monospace, monospace" }}>
                      {e.section}.{e.method}
                    </a>
                  </td>
                  <td title={e.signer ?? ""} style={{ font: "400 12px/1 ui-monospace, monospace", color: "var(--tx2)" }}>
                    {e.is_signed ? middle(e.signer, 8, 6) : <span style={{ color: "var(--tx3)" }}>inherent</span>}
                  </td>
                  <td>{e.tip ? e.tip : "—"}</td>
                  <td>
                    {e.success == null ? <span style={{ color: "var(--tx3)" }}>unknown</span> : <Chip tone={e.success ? "ok" : "bad"}>{e.success ? "success" : "failed"}</Chip>}
                  </td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        )}
      </Section>
      <Section title={`Events (${b.event_count})`}>
        {data.events.length === 0 ? (
          <EmptyState title="No decoded events" text="Events could not be decoded for this block (missing storage or metadata)." />
        ) : (
          <ResponsiveTable primaryColumn={0}>
            <thead>
              <tr><th>#</th><th>Event</th><th>Phase</th><th>Extrinsic</th></tr>
            </thead>
            <tbody>
              {data.events.map((ev) => (
                <tr key={ev.event_index}>
                  <td>{ev.event_index}</td>
                  <td style={{ font: "500 13px/1 ui-monospace, monospace" }}>{ev.section}.{ev.method}</td>
                  <td>{ev.phase ?? "—"}</td>
                  <td>{ev.ext_index ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        )}
      </Section>
    </div>
  );
}