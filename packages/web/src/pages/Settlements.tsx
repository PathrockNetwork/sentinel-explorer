import { ComputeAmount, ComputeMetric, setComputeFilter } from "../components/ComputeLedger";
import { ExplorerIcon, type ExplorerIconName } from "../components/ExplorerBrand";
import { ResponsiveTable } from "../components/ResponsiveTable";
import { Addr, Hash, WINDOW_OPTIONS } from "../components/pieces";
import { getSettlements } from "../api";
import { int, windowLabel } from "../format";
import { useLive } from "../useLive";
import { href, useRoute } from "../useRoute";
import "./session-activity.css";

const headlineKinds = [
  ["payment", "Payment to miner", "database", "compute_revenue"],
  ["refund", "Refund to payer", "back", "refunded"],
  ["burn", "Burned", "bolt", "burned"],
  ["slash", "Slashed", "shield", "slashed"],
] as const satisfies readonly (readonly [string, string, ExplorerIconName, string])[];

function recordCount(count: number) {
  return int(count) + (count === 1 ? " record" : " records");
}

export function Settlements({ live }: { live: boolean }) {
  const { query } = useRoute();
  const kind = query.get("kind") || "all";
  const rawHours = Number(query.get("hours") ?? 24);
  const hours = Number.isInteger(rawHours) && rawHours >= 1 && rawHours <= 720 ? rawHours : 24;
  const feed = useLive(() => getSettlements({ limit: 25, kind: kind === "all" ? undefined : kind, hours }), [kind, hours],
    live, 30_000, `settlements:${kind}:${hours}`);
  const data = feed.data;
  const range = windowLabel(data?.sums_window_hours ?? hours);
  const extra = Object.entries(data?.sums ?? {}).filter(([key]) => !headlineKinds.some(([headline]) => headline === key));
  return <div className="settlements-list compute-ledger chain-ledger">
    <section className="movement-summary" aria-labelledby="movement-summary-title">
      <header><h2 id="movement-summary-title">Movement totals</h2>
        <div className="compute-windows" role="group" aria-label="Summary window">
          {WINDOW_OPTIONS.map(option => <button key={option.id} aria-pressed={Number(option.id) === hours}
            onClick={() => setComputeFilter("settlements", "hours", option.id === "24" ? "" : option.id)}>{option.label}</button>)}
          {!WINDOW_OPTIONS.some(option => Number(option.id) === hours) && <button aria-pressed="true" onClick={() => setComputeFilter("settlements", "hours", "")}>{range} ×</button>}
        </div>
      </header>
      <div className="block-metrics">
        {headlineKinds.map(([key,label,icon,definition]) => {
          const sum = data?.sums[key];
          return <ComputeMetric key={key} icon={icon} label={data?.kinds[key]?.label ?? label} definition={data?.definitions[definition]}
            value={<ComputeAmount planck={data ? sum?.planck ?? "0" : null}/>}
            note={data ? `${recordCount(sum?.records ?? 0)} · ${range}` : undefined}/>;
        })}
      </div>
      {extra.length > 0 && <dl className="other-movements">{extra.map(([key,sum]) => <div key={key} title={data?.kinds[key]?.note}>
        <dt>{sum.label}</dt><dd><ComputeAmount planck={sum.planck}/><small>{recordCount(sum.records)} · {range}</small></dd>
      </div>)}</dl>}
    </section>
    <section className="block-ledger" aria-labelledby="movements-title">
      <header className="block-ledger-heading"><h2 id="movements-title">Latest value movements</h2>
        <label className="compute-filter">Kind <select value={kind} onChange={event => setComputeFilter("settlements","kind",event.target.value === "all" ? "" : event.target.value)}>
          <option value="all">All kinds</option>
          {kind !== "all" && !data?.kinds[kind] && <option value={kind}>{kind.replaceAll("_"," ")}</option>}
          {Object.entries(data?.kinds ?? {}).map(([key,info]) => <option key={key} value={key}>{info.label}</option>)}
        </select></label>
      </header>
      <ResponsiveTable aria-label="Latest value movements" className="activity-table block-ledger-table">
        <thead><tr><th>Kind</th><th>Session</th><th>Miner / counterparty</th><th>Event field</th><th>Block / event</th><th>Amount</th></tr></thead>
        <tbody>{data?.settlements.map(row => <tr key={row.id}>
          <td><span className={`chip ${data.kinds[row.kind]?.revenue ? "chip-ok" : row.kind === "slash" ? "chip-bad" : row.kind === "refund" ? "chip-brand" : "chip-muted"}`}>{data.kinds[row.kind]?.label ?? row.kind}</span></td>
          <td>{row.channel_id ? <Hash value={row.channel_id} to={href("sessions",row.channel_id)} head={8} tail={6}/> : "No channel"}</td>
          <td>{row.provider && <Addr address={row.provider} to={href("miners",row.provider)} head={7} tail={5}/>}
            {row.counterparty && <div><small className="activity-sub">Counterparty</small><Addr address={row.counterparty} head={7} tail={5}/></div>}{!row.provider && !row.counterparty && "—"}</td>
          <td>{row.method}<small className="activity-sub">{row.field}</small></td>
          <td><a className="block-height" href={href("blocks",row.height)} title={row.time ?? undefined}><ExplorerIcon name="block"/>{int(row.height)}</a><small className="activity-sub">Event #{row.event_index}</small></td>
          <td><ComputeAmount planck={row.amount_planck}/></td>
        </tr>)}</tbody>
      </ResponsiveTable>
      {feed.error ? <p className="block-message" role="alert">Could not load settlements. {feed.error} <button onClick={feed.refresh}>Retry</button></p>
        : !data?.settlements.length && <p className="block-message" role="status">{data ? "No indexed movements match this kind." : "Loading value movements…"}</p>}
      <p className="activity-note">Latest 25 matching movements across the indexed history. Compute revenue counts payments to miners.</p>
      {data && <details className="movement-kinds"><summary>What every kind means</summary><dl>
        {Object.entries(data.kinds).map(([key,info]) => <div key={key}><dt>{info.label}{info.revenue && " (revenue)"}</dt><dd>{info.note}</dd></div>)}
      </dl></details>}
    </section>
  </div>;
}
