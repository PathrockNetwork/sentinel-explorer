/**
 * Network overview: finalized activity, indexer freshness, coverage and the
 * measured compute-market conditions. Every metric states its window and
 * source; gaps are listed, never hidden.
 */
import { usePolling } from "../usePolling";
import type { Dashboard } from "../useDashboard";
import { EmptyState, Label, Section, StatusPill, TimeSeriesChart } from "../components/ui";
import { agoFrom, fmt } from "../lib";
import { getMarket, type MarketCoverage } from "../api";
import { Timestamp } from "../components/Timestamp";

const Tile = ({ label, value, hint }: { label: string; value: string; hint?: string }) => (
  <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: "14px 16px" }}>
    <Label>{label}</Label>
    <span style={{ font: "600 22px/1 var(--monoStack, ui-monospace, monospace)", color: "var(--tx)" }}>{value}</span>
    {hint && <span style={{ font: "400 12px/1.4 sans-serif", color: "var(--tx3)" }}>{hint}</span>}
  </div>
);

export function Overview({ d, live }: { d: Dashboard; live: boolean }) {
  const market = usePolling(getMarket, live, 15_000);
  const net = d.net;
  const coverage: MarketCoverage | null = market.data?.coverage ?? null;
  const minutes = net?.recent_minutes ?? [];
  const chart = minutes.length
    ? {
        values: minutes.map((m) => m.blocks),
        times: minutes.map((m) => new Date(m.t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })),
      }
    : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
        <Tile
          label="Finalized head"
          value={fmt(net?.chain_finalized ?? null)}
          hint={net?.latest_block_time ? `${agoFrom(net.latest_block_time)} old` : undefined}
        />
        <Tile label="Indexed head" value={fmt(net?.indexed_head ?? null)} hint={net ? `lag ${net.lag_blocks ?? 0} blocks` : undefined} />
        <Tile
          label="Avg block time"
          value={net?.avg_block_time_ms ? `${(net.avg_block_time_ms / 1000).toFixed(2)}s` : "—"}
          hint="last 500 indexed blocks"
        />
        <Tile label="Blocks / 24h" value={fmt(net?.blocks_24h ?? null)} />
        <Tile label="Extrinsics / 24h" value={fmt(net?.exts_24h ?? null)} />
        <Tile label="Events / 24h" value={fmt(net?.events_24h ?? null)} />
        <Tile
          label="Paying accounts / 24h"
          value={fmt(net?.signers_24h ?? null)}
          hint="distinct signed-extrinsic signers — not unique agents"
        />
        <Tile
          label="Indexed coverage"
          value={net?.earliest_indexed != null ? `from ${fmt(net.earliest_indexed)}` : "—"}
          hint={net?.backfill_target != null ? `backfill target ${fmt(net.backfill_target)}` : undefined}
        />
      </div>

      {d.state === "empty" && (
        <Section title="Indexer status">
          <EmptyState
            title="No blocks indexed yet"
            text="The indexer follows the finalized head and backfills the configured window. Data appears here as soon as the first blocks land."
          />
        </Section>
      )}
      {d.state === "stopped" && (
        <Section title="Indexer status">
          <EmptyState title="Indexer appears stopped" text="The last indexer update is more than a minute old. The chain keeps moving; the index does not." />
        </Section>
      )}
      {d.state === "dberror" && (
        <Section title="Data unavailable">
          <EmptyState title="Cannot reach the API" text={d.error ?? "The explorer API is not answering."} />
        </Section>
      )}

      {chart && (
        <Section
          title="Finalized blocks per minute"
          aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>last 30 minutes · indexed window</span>}
        >
          <div style={{ padding: 14 }}>
            <TimeSeriesChart
              values={chart.values}
              times={chart.times}
              min={Math.min(0, ...chart.values)}
              max={Math.max(1, ...chart.values)}
              stroke="var(--brand)"
              fillColor="var(--brandSoft)"
              height={120}
              formatValue={(v) => `${v} blocks`}
              formatTime={(t) => t}
              compact
            />
          </div>
        </Section>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12 }}>
        <Section title="Compute market — observed coverage">
          {coverage ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: "14px 16px" }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "var(--tx2)" }}>Signed offers collected</span>
                <b>{fmt(coverage.offers_seen)}</b>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "var(--tx2)" }}>Providers advertising</span>
                <b>{fmt(coverage.providers_advertising)}</b>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "var(--tx2)" }}>Models advertised</span>
                <b>{fmt(coverage.models_advertised)}</b>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "var(--tx2)" }}>Channels opened</span>
                <b>{fmt(coverage.channels_opened)}</b>
              </div>
              <span style={{ font: "400 12px/1.5 sans-serif", color: "var(--tx3)" }}>
                Coverage counts are what this explorer has observed — a lower bound on the market, not the network's size.
              </span>
            </div>
          ) : (
            <EmptyState title="No offer coverage yet" text="Signed offers are collected off-chain; once the collector runs, measured coverage appears here." dashed />
          )}
        </Section>

        <Section
          title="Index health"
          aside={net ? <StatusPill status={d.state === "normal" ? "active" : d.state === "backfill" ? "degraded" : "inactive"} /> : undefined}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: "14px 16px" }}>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "var(--tx2)" }}>Indexer update</span>
              <Timestamp value={net?.indexer_updated_at ?? null} />
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "var(--tx2)" }}>Backfill remaining</span>
              <b>{net?.backfill_remaining != null ? fmt(net.backfill_remaining) : "—"}</b>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "var(--tx2)" }}>Active RPC</span>
              <b>{net?.active_rpc ?? "—"}</b>
            </div>
            {(net?.gaps.length ?? 0) > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span style={{ color: "var(--warn)", font: "600 12px/1 sans-serif" }}>
                  {net!.gaps.length} unindexed range{net!.gaps.length === 1 ? "" : "s"} (reported, not hidden)
                </span>
                {net!.gaps.slice(0, 5).map((g) => (
                  <span key={g.from_height} style={{ font: "400 12px/1.4 var(--monoStack2, monospace)", color: "var(--tx3)" }}>
                    {g.from_height === g.to_height ? `${fmt(g.from_height)}` : `${fmt(g.from_height)}–${fmt(g.to_height)}`} · {g.reason}
                  </span>
                ))}
              </div>
            )}
          </div>
        </Section>
      </div>
    </div>
  );
}