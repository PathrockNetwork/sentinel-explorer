import { useState, type ReactNode } from "react";
import type { Dashboard } from "../useDashboard";
import { getBlocks, getComputeOverview, getExtrinsics, type ComputeOverview } from "../api";
import { ExplorerIcon, type ExplorerIconName } from "../components/ExplorerBrand";
import { Tabs, Tile, WINDOW_OPTIONS, type WindowHours } from "../components/pieces";
import { compactFlop, int, windowLabel } from "../format";
import { useLive } from "../useLive";
import { href } from "../useRoute";

function HealthBanner({ d }: { d: Dashboard }) {
  const net = d.net;
  const gaps = net?.gaps ?? [];
  const labels = {
    loading: "Checking indexer", empty: "Waiting for the first indexed block", stopped: "Indexer appears stopped",
    dberror: "Cannot reach the explorer API", backfill: "Indexer is catching up", normal: "Indexer live",
  };
  const error = d.state === "dberror" || d.state === "stopped";
  const tone = error ? "error" : d.state === "backfill" || gaps.length ? "warn" : d.state === "normal" ? "ok" : "pending";
  return <div className={`net-health is-${tone}`} role="status">
    <strong><ExplorerIcon name="info"/> {labels[d.state]}</strong>
    {net && d.state !== "empty" && <>
      <span>Head: {int(net.indexed_head)}</span><span>Finalized: {int(net.chain_finalized)}</span><span>Lag: {int(net.lag_blocks)}</span>
      {gaps.length > 0 && <span title={gaps.map(g => `${int(g.from_height)}–${int(g.to_height)}: ${g.reason}`).join("\n")}>
        Unindexed {gaps.length > 1 ? `ranges: ${int(gaps.length)}` : gaps[0].from_height === gaps[0].to_height
          ? `block: ${int(gaps[0].from_height)}` : `range: ${int(gaps[0].from_height)}–${int(gaps[0].to_height)}`}
      </span>}
    </>}
    {error && <span>{d.error ?? "The last indexer update is over a minute old."}</span>}
    <a href={href("observatory")}>Observatory →</a>
  </div>;
}

function MetricGroup({ title, summary, icon, children }: { title: string; summary: string; icon: ExplorerIconName; children: ReactNode }) {
  return <section className="net-group"><header><ExplorerIcon name={icon} /><div><h2>{title}</h2><p>{summary}</p></div></header>
    <div className="net-tiles">{children}</div></section>;
}

function ActivityPanel({ title, icon, route, headers, children, message }: {
  title: string; icon: ExplorerIconName; route: "blocks" | "extrinsics"; headers: string[]; children: ReactNode; message?: string;
}) {
  return <section className={`net-activity net-${route}`}><header><ExplorerIcon name={icon}/><h2>{title}</h2><a href={href(route)}>All {route} →</a></header>
    <table aria-label={title}><thead><tr>{headers.map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{children}</tbody></table>
    {message && <p className="net-message" role="status">{message}</p>}
  </section>;
}

function Outcomes({ data, hours, error }: { data: ComputeOverview | null; hours: WindowHours; error: string | null }) {
  const states = [
    { label: "Settled", value: data?.metrics.channels_settled?.value },
    { label: "Refunded", value: data?.metrics.channels_refunded?.value },
    { label: "Voided", value: data?.metrics.channels_voided?.value },
  ];
  const available = states.every(state => state.value != null && Number.isFinite(Number(state.value)));
  const total = states.reduce((sum, state) => sum + Number(state.value), 0);
  const inline = states.every(state => Number(state.value) === 0 || Number(state.value) / total >= .22);
  return <div className="net-outcomes">
    <span className="outcome-title"><ExplorerIcon name="bars"/> Session outcomes ({windowLabel(Number(hours))})</span>
    {error || !data || !available || total === 0 ? <span className="outcome-empty" role="status">
      {error || (data && !available) ? "Outcomes unavailable" : data ? "No recorded outcomes in this window" : "Loading outcomes…"}
    </span> : <div className="outcome-summary">
      <div className="outcome-bar" aria-hidden="true">
        {states.map(s => <i key={s.label} className={s.label.toLowerCase()} style={{ flexGrow: Number(s.value) }}/>)}
      </div>
      <div className={inline ? "outcome-legend inline-eligible" : "outcome-legend"}>
        {states.map(s => <span key={s.label} className={Number(s.value) ? s.label.toLowerCase() : "zero"} style={{ flexGrow: Number(s.value) }}>
          {s.label} <b>{int(s.value)}</b>
        </span>)}
      </div>
    </div>}
  </div>;
}

export function Overview({ d, live }: { d: Dashboard; live: boolean }) {
  const [hours, setHours] = useState<WindowHours>("24");
  const compute = useLive(() => getComputeOverview(Number(hours)), [hours], live, 10_000, `overview:compute:${hours}`);
  const blocks = useLive(() => getBlocks(8), [], live, 5_000, "overview:blocks");
  const extrinsics = useLive(() => getExtrinsics({ limit: 8 }), [], live, 5_000, "overview:exts");
  const net = d.net, m = compute.data?.metrics;
  return <div className="net-overview">
    <HealthBanner d={d}/>
    <div className="net-pair">
      <MetricGroup title="Chain health" summary="Block production and indexer status." icon="block">
        <Tile label="Finalized head" value={int(net?.chain_finalized)} hint="Latest finalized block."/>
        <Tile label="Avg block time" value={net?.avg_block_time_ms ? `${(net.avg_block_time_ms / 1000).toFixed(2)}s` : "—"} hint="Up to 500 indexed blocks."/>
        <Tile label="Indexed range" value={net?.earliest_indexed != null ? `${int(net.blocks_indexed)} blocks` : "—"} hint={net?.earliest_indexed != null ? `From block ${int(net.earliest_indexed)}.` : undefined}/>
      </MetricGroup>
      <MetricGroup title="Compute economy" summary="On-chain compute usage and payments." icon="cpu">
        <Tile label="Paying accounts · 24h" value={int(net?.paying_keys_24h)} definition={net?.definitions?.paying_keys} hint="Distinct signing keys."/>
        <Tile label="Compute revenue" value={compactFlop(m?.compute_revenue?.value as string)} definition="compute_revenue@1" hint={`Last ${windowLabel(Number(hours))}, miner payments only.`}/>
        <Tile label="Sessions opened" value={int(m?.channels_opened?.value)} definition="channels_opened@1" hint={`New channels in the last ${windowLabel(Number(hours))}.`}/>
      </MetricGroup>
    </div>
    <div className="net-controls"><div className="net-window"><span>Window</span><Tabs value={hours} onChange={setHours} options={[...WINDOW_OPTIONS]}/></div>
      <Outcomes data={compute.data} hours={hours} error={compute.error}/></div>
    <div className="net-pair">
      <ActivityPanel title="Latest blocks" icon="block" route="blocks" headers={["Height", "Block hash", "Exts", "Time"]}
        message={blocks.error ?? (!blocks.data ? "Loading blocks…" : !blocks.data.blocks.length ? "No indexed blocks yet." : undefined)}>
        {blocks.data?.blocks.map(b => <tr key={b.height}><td><a href={href("blocks", b.height)}>{int(b.height)}</a></td><td title={b.hash}>{b.hash}</td>
          <td>{int(b.extrinsic_count)} exts</td><td>{b.time ? new Date(b.time).toLocaleTimeString("en-US") : "—"}</td></tr>)}
      </ActivityPanel>
      <ActivityPanel title="Latest extrinsics" icon="code" route="extrinsics" headers={["Height", "Call", "Address"]}
        message={extrinsics.error ?? (!extrinsics.data ? "Loading extrinsics…" : !extrinsics.data.extrinsics.length ? "No indexed extrinsics yet." : undefined)}>
        {extrinsics.data?.extrinsics.map(e => <tr key={`${e.height}:${e.ext_index}`}><td><a href={href("extrinsics", e.height, e.ext_index)} aria-label={`Extrinsic ${e.height}:${e.ext_index}`}>{int(e.height)}</a></td>
          <td title={`${e.section}.${e.method}`}>{e.success === false && <span className="failed-call" title="Failed call">× </span>}{e.section}.{e.method}</td>
          <td>{e.signer ? <a href={href("account", e.signer)} title={e.signer}>{e.signer.slice(0, 7)}…</a> : "Unsigned"}</td></tr>)}
      </ActivityPanel>
    </div>
    <aside className="net-footnote"><ExplorerIcon name="info"/><p>Compute revenue counts settlement payments to miners for inference. Sessions opened counts new compute channels. Outcomes count settlements, refunds and voids recorded in the selected window, including channels opened earlier. Figures reflect indexed coverage and may be incomplete while the indexer catches up.</p></aside>
  </div>;
}
