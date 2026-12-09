/**
 * Network overview: finalized activity, indexer freshness and coverage, the
 * measured state of the compute economy, and what the runtime itself reports.
 * Every figure states its window and what it counts; nothing here is a claim
 * about the whole network beyond what was observed.
 */
import { useState } from "react";
import type { Dashboard } from "../useDashboard";
import { getComputeOverview, getReports, getSeries, type ComputeOverview } from "../api";
import { useLive } from "../useLive";
import { EmptyState, Section, TimeSeriesChart } from "../components/ui";
import { Note, Tabs, Tile, WINDOW_OPTIONS, tileGrid, pageStack, type WindowHours } from "../components/pieces";
import { compactFlop, int, planckToFlop, windowLabel } from "../format";
import { href } from "../useRoute";

const SERIES_OPTIONS = [
  { id: "payments", label: "Payments to miners", title: "Value paid to miners for work (compute revenue)", field: "payment_planck", definition: "compute_revenue@1" },
  { id: "refunds", label: "Refunds", title: "Locked escrow returned to payers", field: "refund_planck", definition: "refunded@1" },
  { id: "channels", label: "Channels opened", title: "Channels whose opening event is in the hour", field: "channels_opened", definition: "channels_opened@1" },
] as const;

export function Overview({ d, live }: { d: Dashboard; live: boolean }) {
  const [hours, setHours] = useState<WindowHours>("24");
  const [seriesId, setSeriesId] = useState<(typeof SERIES_OPTIONS)[number]["id"]>("payments");
  const series = useLive(() => getSeries(Number(hours)), [hours], live, 15_000, `overview:series:${hours}`);
  const compute = useLive(() => getComputeOverview(Number(hours)), [hours], live, 10_000, `overview:compute:${hours}`);
  const reports = useLive(() => getReports(), [], live, 60_000, "overview:reports");

  const net = d.net;
  const c: ComputeOverview | null = compute.data;
  const m = c?.metrics;
  const option = SERIES_OPTIONS.find((o) => o.id === seriesId)!;
  const points = series.data?.points ?? [];
  const isMoney = seriesId !== "channels";
  const values = points.map((p) => (isMoney ? planckToFlop(p[option.field] as string) ?? 0 : (p[option.field] as number) ?? 0));
  const times = points.map((p) => new Date(p.hour).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }));
  const sum = points.reduce((n, p) => n + (isMoney ? planckToFlop(p[option.field] as string) ?? 0 : (p[option.field] as number) ?? 0), 0);
  const latest = reports.data?.reports[0];
  const snapshot = c?.populations.registration_snapshot;

  return (
    <div style={pageStack}>
      <div style={tileGrid}>
        <Tile label="Finalized head" value={int(net?.chain_finalized)} hint={net?.latest_block_time ? `latest indexed block ${new Date(net.latest_block_time).toLocaleTimeString("en-US")}` : "waiting for the first block"} />
        <Tile label="Indexer lag" value={net?.lag_blocks === null || net?.lag_blocks === undefined ? "—" : `${int(net.lag_blocks)} blocks`} tone={net?.lag_blocks !== null && net?.lag_blocks !== undefined && net.lag_blocks > 10 ? "warn" : undefined} hint={`head ${int(net?.indexed_head)} · updated ${net?.indexer_updated_at ? new Date(net.indexer_updated_at).toLocaleTimeString("en-US") : "—"}`} />
        <Tile label="Avg block time" value={net?.avg_block_time_ms ? `${(net.avg_block_time_ms / 1000).toFixed(2)}s` : "—"} hint="last 500 indexed blocks" />
        <Tile label="Indexed range" value={net?.earliest_indexed != null ? `${int(net.blocks_indexed)} blocks` : "—"} hint={net?.earliest_indexed != null ? `from block ${int(net.earliest_indexed)} · raw rows from ${net?.raw_window_from != null ? int(net.raw_window_from) : "—"}` : "nothing indexed yet"} />
        <Tile label="Paying accounts · 24h" value={int(net?.paying_keys_24h)} definition={net?.definitions?.paying_keys} hint="distinct signing keys — not a count of agents" />
      </div>

      {d.state === "empty" && (
        <Section title="Indexer status"><EmptyState title="No blocks indexed yet" text="The indexer follows the finalized head and backfills the configured window. Data appears here as soon as the first blocks land." /></Section>
      )}
      {d.state === "stopped" && (
        <Section title="Indexer status"><EmptyState title="Indexer appears stopped" text="The last indexer update is more than a minute old. The chain keeps moving; the index does not." /></Section>
      )}
      {d.state === "dberror" && (
        <Section title="Data unavailable"><EmptyState title="Cannot reach the API" text={d.error ?? "The explorer API is not answering."} /></Section>
      )}

      <Section
        title={`${option.label} per hour`}
        aside={
          <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end" }}>
            <Tabs value={seriesId} onChange={setSeriesId} options={SERIES_OPTIONS.map((o) => ({ id: o.id, label: o.label, title: o.title }))} />
            <Tabs value={hours} onChange={setHours} options={WINDOW_OPTIONS.map((o) => ({ ...o }))} />
          </div>
        }
      >
        <div style={{ padding: "14px 16px 6px", display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
          <span style={{ font: "600 22px/1 ui-monospace, monospace", color: "var(--tx)" }}>{isMoney ? `${int(Math.round(sum * 1e6) / 1e6)} FLOP` : int(sum)}</span>
          <span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>in the last {windowLabel(Number(hours))} · {option.definition}</span>
        </div>
        <div style={{ padding: 14 }}>
          {points.length > 1 ? (
            <TimeSeriesChart
              values={values} times={times} min={0} max={Math.max(1, ...values)} stroke="var(--brand)" fillColor="var(--brandSoft)" height={190}
              formatValue={(v) => (isMoney ? `${int(Math.round(v * 1e6) / 1e6)} FLOP` : `${int(v)} channels`)}
              formatTime={(t) => t}
            />
          ) : (
            <EmptyState title="Not enough history yet" text="The chart fills in as the indexer covers more hours." dashed />
          )}
        </div>
      </Section>

      <Section title="Compute economy" aside={<Tabs value={hours} onChange={setHours} options={WINDOW_OPTIONS.map((o) => ({ ...o }))} />}>
        {c ? (
          <>
            <div style={{ ...tileGrid, padding: 16, background: "transparent" }}>
              <Tile label="Compute revenue" value={compactFlop(m?.compute_revenue?.value as string)} definition="compute_revenue@1" hint="payments to miners for work only" />
              <Tile label="Escrow locked" value={compactFlop(m?.escrow_locked?.value as string)} definition="escrow_locked@1" hint={`${int(m?.escrow_locked?.channels)} open channels · locked, not spent`} />
              <Tile label="Channels opened" value={int(m?.channels_opened?.value)} definition="channels_opened@1" />
              <Tile label="Channels settled" value={int(m?.channels_settled?.value)} definition="channels_settled@1" />
              <Tile label="Channels refunded" value={int(m?.channels_refunded?.value)} definition="channels_refunded@1" hint="timeout or force-open expiry" />
              <Tile label="Refunded to payers" value={compactFlop(m?.refunded?.value as string)} definition="refunded@1" />
              <Tile label="Miners with settlements" value={int(m?.miners_settling?.value)} definition="miners_settling@1" hint={m?.miners_settling?.exact === false ? "upper bound: sum of hourly counts" : `in the last ${windowLabel(c.window_hours)}`} />
              <Tile label="Live offers" value={int(m?.offers_live?.value)} definition="offers_live@1" hint={`${int(m?.offers_live?.providers_advertising)} miners · ${int(m?.offers_live?.models_advertised)} models`} />
            </div>
            <div style={{ padding: "0 16px 16px" }}>
              <Note>
                <a href={href("settlements")} style={{ color: "var(--brand)" }}>Compute revenue</a> counts only settlement payments to miners. Escrow is locked value, refunds return the payer's own funds, and{" "}
                <a href={href("rewards")} style={{ color: "var(--brand)" }}>rewards and subsidies</a> ({compactFlop(m?.rewards_distributed?.value as string)} and {compactFlop(m?.subsidies?.value as string)}) are protocol emissions kept apart from it.
              </Note>
            </div>
          </>
        ) : (
          <EmptyState title={compute.error ? "Compute overview unavailable" : "Loading compute overview…"} text={compute.error ?? ""} />
        )}
      </Section>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 16 }}>
        <Section title="Miners" aside={<a href={href("miners")} style={{ color: "var(--brand)", font: "600 13px/1 sans-serif", textDecoration: "none" }}>All miners →</a>}>
          <div style={{ padding: "16px 16px 6px", ...tileGrid }}>
            <Tile label="Seen" value={int(c?.populations.providers_seen)} hint="named by any compute event or call" />
            <Tile label="Registered" value={snapshot?.complete ? int(c?.populations.registered) : `${int(c?.populations.registered)}+`} hint={snapshot?.complete ? `of ${int(snapshot.registered_total)} in the staking registry` : `registry pass in progress · ${int(snapshot?.miners_read)} of ${int(snapshot?.registered_total)} read`} />
            <Tile label="Calibrated" value={int(c?.populations.calibrated)} hint="accepted benchmark cap" />
            <Tile label="Advertising" value={int(c?.populations.advertising)} hint="with a live signed offer" />
          </div>
          <div style={{ padding: "6px 16px 16px" }}>
            <Note>{c?.populations.note}</Note>
          </div>
        </Section>

        <Section title="Reported by the runtime" aside={<a href={href("rewards")} style={{ color: "var(--brand)", font: "600 13px/1 sans-serif", textDecoration: "none" }}>History →</a>}>
          <div style={{ padding: "16px 16px 6px", ...tileGrid }}>
            <Tile label="Paid to miners" value={compactFlop(c?.protocol_reported.total_miner_paid_planck)} hint="since genesis" />
            <Tile label="Escrow reserved" value={compactFlop(c?.protocol_reported.total_escrow_reserved_planck)} hint="cumulative" />
            <Tile label="Refunded" value={compactFlop(c?.protocol_reported.total_refunded_planck)} hint="cumulative" />
            <Tile label="Registered miners" value={int(c?.protocol_reported.registered_miners)} hint={`${int(c?.protocol_reported.registered_models)} models`} />
          </div>
          <div style={{ padding: "6px 16px 16px" }}>
            <Note>{c?.protocol_reported.note} Read at block {int(c?.protocol_reported.height)}.</Note>
          </div>
        </Section>
      </div>

      <Section title="Index health" aside={<a href={href("observatory")} style={{ color: "var(--brand)", font: "600 13px/1 sans-serif", textDecoration: "none" }}>Observatory →</a>}>
        <div style={{ padding: "16px 16px 6px", ...tileGrid }}>
          <Tile label="Extrinsics · 24h" value={int(net?.extrinsics_24h)} />
          <Tile label="Events · 24h" value={int(net?.events_24h)} />
          <Tile label="Fees · 24h" value={compactFlop(net?.fees_24h_planck)} definition={net?.definitions?.fees_paid} />
          <Tile label="Unindexed gaps" value={int(net?.gaps.length)} tone={net?.gaps.length ? "warn" : undefined} hint={net?.gaps.length ? `${net.gaps[0]!.from_height === net.gaps[0]!.to_height ? `at ${int(net.gaps[0]!.from_height)}` : `${int(net.gaps[0]!.from_height)}–${int(net.gaps[0]!.to_height)}`}: ${net.gaps[0]!.reason}` : "none recorded"} />
        </div>
        {(net?.gaps.length ?? 0) > 0 && (
          <div style={{ padding: "6px 16px 0" }}>
            <Note tone="warn" label="Missing history:">{net!.gaps.slice(0, 5).map((g) => `${g.from_height === g.to_height ? `block ${int(g.from_height)}` : `blocks ${int(g.from_height)}–${int(g.to_height)}`}`).join(", ")} could not be read from the RPC and are reported here rather than skipped silently.</Note>
          </div>
        )}
        <div style={{ padding: "6px 16px 16px" }}>
          <Note>{net?.note}</Note>
        </div>
      </Section>

      <Section title="Latest report" aside={<a href={href("reports")} style={{ color: "var(--brand)", font: "600 13px/1 sans-serif", textDecoration: "none" }}>All reports →</a>}>
        {latest ? (
          <a href={href("reports", latest.id)} style={{ display: "flex", flexDirection: "column", gap: 6, padding: 16, textDecoration: "none" }}>
            <span style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <span style={{ font: "600 11px/1 sans-serif", letterSpacing: ".06em", textTransform: "uppercase", color: latest.kind === "deterministic" ? "var(--brand)" : "var(--tx3)" }}>{latest.kind}</span>
              <span style={{ font: "600 11px/1 sans-serif", letterSpacing: ".06em", textTransform: "uppercase", color: "var(--tx3)" }}>{latest.status}</span>
            </span>
            <span style={{ font: "600 16px/1.3 sans-serif", color: "var(--tx)" }}>{latest.title}</span>
            <span style={{ font: "400 12.5px/1.5 sans-serif", color: "var(--tx3)" }}>{latest.evidence_count} evidence · {new Date(latest.published_at).toLocaleString("en-US")}</span>
          </a>
        ) : (
          <EmptyState title="No reports yet" text="Deterministic signals and investigations appear here once their evidence has been recorded." dashed />
        )}
      </Section>
    </div>
  );
}
