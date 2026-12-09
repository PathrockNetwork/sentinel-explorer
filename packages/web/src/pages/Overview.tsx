/**
 * Overview: key stats, one indexer-health banner, and the latest finalized
 * blocks and extrinsics. Every figure states its window and meaning.
 */
import { useState } from "react";
import type { Dashboard } from "../useDashboard";
import { getBlocks, getComputeOverview, getExtrinsics, type ComputeOverview } from "../api";
import { useLive } from "../useLive";
import { EmptyState, Section } from "../components/ui";
import { Note, Tile, WINDOW_OPTIONS, tileGrid, pageStack, type WindowHours, Tabs } from "../components/pieces";
import { compactFlop, int, windowLabel } from "../format";
import { href } from "../useRoute";

const TABS = WINDOW_OPTIONS.map((o) => ({ ...o }));

/** One banner for everything about indexer health: liveness, lag, gaps. */
function HealthBanner({ d }: { d: Dashboard }) {
  const net = d.net;
  const gapCount = net?.gaps.length ?? 0;
  const stale = d.state === "stopped";
  const dead = d.state === "dberror";
  const catchingUp = !dead && !stale && (net?.lag_blocks ?? 0) > 10;
  const tone = dead || stale ? "bad" : catchingUp || gapCount > 0 ? "warn" : "ok";
  const color = tone === "bad" ? "var(--bad)" : tone === "warn" ? "var(--warn)" : "var(--ok)";
  const bg = tone === "bad" ? "var(--badSoft)" : tone === "warn" ? "var(--warnSoft)" : "var(--okSoft, var(--panel2))";
  const lead =
    dead ? "Cannot reach the explorer API" :
    d.state === "empty" ? "Waiting for the first indexed block" :
    stale ? "Indexer appears stopped" :
    catchingUp ? "Indexer is catching up" :
    "Indexer live";
  return (
    <div
      role="status"
      style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", padding: "12px 16px", borderRadius: 12, border: `1px solid ${color}`, background: bg, font: "400 13.5px/1.5 sans-serif", color: "var(--tx2)" }}
    >
      <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flex: "none" }}>
        <span style={{ width: 8, height: 8, borderRadius: "50%", background: color, animation: tone === "ok" ? "bp 2.4s ease-in-out infinite" : "none" }} />
        <b style={{ font: "600 14px/1 sans-serif", color }}>{lead}</b>
      </span>
      {net && d.state !== "empty" && (
        <span style={{ display: "flex", gap: 14, flexWrap: "wrap", font: "400 13px/1.4 ui-monospace, monospace" }}>
          <span>head {int(net.indexed_head)}</span>
          <span>finalized {int(net.chain_finalized)}</span>
          <span>lag {net.lag_blocks === null ? "—" : int(net.lag_blocks)}</span>
          <span>{int(net.blocks_indexed)} blocks{net.earliest_indexed !== null ? ` from ${int(net.earliest_indexed)}` : ""}</span>
          <span>updated {net.indexer_updated_at ? new Date(net.indexer_updated_at).toLocaleTimeString("en-US") : "—"}</span>
        </span>
      )}
      {(dead || stale) && <span>{dead ? d.error : "The last indexer update is more than a minute old."}</span>}
      {gapCount > 0 && (
        <a href="#/stats-note" style={{ color, textDecoration: "none", font: "600 13px/1 sans-serif" }} title={net!.gaps.map((g) => `${g.from_height === g.to_height ? `block ${int(g.from_height)}` : `blocks ${int(g.from_height)}–${int(g.to_height)}`}: ${g.reason}`).join("; ")}>
          {gapCount} unindexed range{gapCount === 1 ? "" : "s"} reported
        </a>
      )}
      <a href="#/observatory" style={{ marginLeft: "auto", color, textDecoration: "none", font: "600 13px/1 sans-serif" }}>Observatory →</a>
    </div>
  );
}

export function Overview({ d, live }: { d: Dashboard; live: boolean }) {
  const [hours, setHours] = useState<WindowHours>("24");
  const compute = useLive(() => getComputeOverview(Number(hours)), [hours], live, 10_000, `overview:compute:${hours}`);
  const blocks = useLive(() => getBlocks(8), [], live, 5_000, "overview:blocks");
  const extrinsics = useLive(() => getExtrinsics({ limit: 8 }), [], live, 5_000, "overview:exts");
  const net = d.net;
  const c: ComputeOverview | null = compute.data;
  const m = c?.metrics;
  const banner = <HealthBanner d={d} />;

  return (
    <div style={pageStack}>
      {banner}

      <div style={tileGrid}>
        <Tile label="Finalized head" value={int(net?.chain_finalized)} hint={net?.latest_block_time ? `latest indexed block ${new Date(net.latest_block_time).toLocaleTimeString("en-US")}` : undefined} />
        <Tile label="Avg block time" value={net?.avg_block_time_ms ? `${(net.avg_block_time_ms / 1000).toFixed(2)}s` : "—"} hint="last 500 indexed blocks" />
        <Tile label="Indexed range" value={net?.earliest_indexed != null ? `${int(net.blocks_indexed)} blocks` : "—"} hint={net?.earliest_indexed != null ? `from block ${int(net.earliest_indexed)}` : undefined} />
        <Tile label="Paying accounts · 24h" value={int(net?.paying_keys_24h)} definition={net?.definitions?.paying_keys} hint="distinct signing keys — not a count of agents" />
        <Tile label="Compute revenue" value={compactFlop(m?.compute_revenue?.value as string)} definition="compute_revenue@1" hint={`last ${windowLabel(Number(hours))} · payments to miners only`} />
        <Tile label="Sessions opened" value={int(m?.channels_opened?.value)} definition="channels_opened@1" hint={`${int(m?.channels_settled?.value)} settled · ${int(m?.channels_refunded?.value)} refunded`} />
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span style={{ font: "600 13px/1 sans-serif", color: "var(--tx3)", letterSpacing: ".04em", textTransform: "uppercase" }}>Window</span>
        <Tabs value={hours} onChange={setHours} options={TABS} />
        <span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>for the compute figures below</span>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 16 }}>
        <Section title="Latest blocks" aside={<a href={href("blocks")} style={{ color: "var(--brand)", font: "600 13px/1 sans-serif", textDecoration: "none" }}>All blocks →</a>}>
          {blocks.data && blocks.data.blocks.length === 0 ? (
            <EmptyState title="No blocks indexed yet" text="The indexer is starting." dashed />
          ) : (
            <div style={{ display: "flex", flexDirection: "column" }}>
              {(blocks.data?.blocks ?? []).map((b) => (
                <a key={b.height} href={href("blocks", b.height)} style={{ display: "flex", alignItems: "baseline", gap: 12, padding: "9px 16px", borderBottom: "1px solid var(--line)", textDecoration: "none" }}>
                  <span style={{ font: "600 13px/1 ui-monospace, monospace", color: "var(--brand)", flex: "none" }}>{int(b.height)}</span>
                  <span style={{ font: "400 12.5px/1 ui-monospace, monospace", color: "var(--tx2)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{b.hash}</span>
                  <span style={{ marginLeft: "auto", font: "400 12px/1 sans-serif", color: "var(--tx3)", flex: "none" }}>{b.extrinsic_count} exts{b.time ? ` · ${new Date(b.time).toLocaleTimeString("en-US")}` : ""}</span>
                </a>
              ))}
            </div>
          )}
        </Section>
        <Section title="Latest extrinsics" aside={<a href={href("extrinsics")} style={{ color: "var(--brand)", font: "600 13px/1 sans-serif", textDecoration: "none" }}>All extrinsics →</a>}>
          {extrinsics.data && extrinsics.data.extrinsics.length === 0 ? (
            <EmptyState title="No extrinsics yet" text="The indexer is starting." dashed />
          ) : (
            <div style={{ display: "flex", flexDirection: "column" }}>
              {(extrinsics.data?.extrinsics ?? []).map((e) => (
                <a key={`${e.height}:${e.ext_index}`} href={href("extrinsics", e.height, e.ext_index)} style={{ display: "flex", alignItems: "baseline", gap: 12, padding: "9px 16px", borderBottom: "1px solid var(--line)", textDecoration: "none" }}>
                  <span style={{ font: "600 13px/1 ui-monospace, monospace", color: "var(--brand)", flex: "none" }}>{int(e.height)}</span>
                  <span style={{ font: "500 13px/1 ui-monospace, monospace", color: "var(--tx)" }}>{e.section}.{e.method}</span>
                  <span style={{ marginLeft: "auto", font: "400 12px/1 sans-serif", color: e.success === false ? "var(--bad)" : "var(--tx3)", flex: "none" }}>{e.success === null ? "—" : e.success ? e.signer ? `${e.signer.slice(0, 6)}…` : "inherent" : "failed"}</span>
                </a>
              ))}
            </div>
          )}
        </Section>
      </div>

      <Note>
        Compute revenue counts only settlement payments to miners — escrow is locked value, refunds return the payer's own funds, and rewards and subsidies are protocol emissions kept apart. Coverage counts describe what this explorer observed, never the network's size. A paying account is a distinct signing key — not a count of agents.
      </Note>
    </div>
  );
}
