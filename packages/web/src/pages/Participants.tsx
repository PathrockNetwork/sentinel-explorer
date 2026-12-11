import { Fragment, useEffect, useState, type ReactNode } from "react";
import { getAgents, getValidators } from "../api";
import { LedgerPagination, ledgerSizes } from "../components/ChainLedger";
import { ComputeAmount, ComputeMetric } from "../components/ComputeLedger";
import { ExplorerIcon } from "../components/ExplorerBrand";
import { Addr, Hash, Height, Status, When } from "../components/pieces";
import { ResponsiveTable } from "../components/ResponsiveTable";
import { compactFlop, int } from "../format";
import { flop } from "../lib";
import { useLive } from "../useLive";
import { href, readRoute, useRoute } from "../useRoute";
import "./participants.css";

function useDirectory(section: "validators" | "agents") {
  const { query } = useRoute();
  const limit = ledgerSizes.includes(Number(query.get("limit"))) ? Number(query.get("limit")) : ledgerSizes[0]!;
  const page = /^[1-9]\d{0,8}$/.test(query.get("page") ?? "") ? Number(query.get("page")) : 1;
  function change(key: string, value: string) {
    const next = readRoute().query;
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    location.hash = href(section) + (next.size ? "?" + next : "");
  }
  return { query, q: query.get("q") ?? "", limit, page, change };
}

function Search({ value, label, apply }: { value: string; label: string; apply: (q: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return <form className="compute-search" role="search" onSubmit={e => { e.preventDefault(); apply(draft.trim()); }}>
    <input type="search" aria-label={label} placeholder={label} value={draft} maxLength={256} spellCheck={false}
      onChange={e => { setDraft(e.target.value); if (!e.target.value && value) apply(""); }}/>
    <button type="submit">Search</button>
  </form>;
}

function DirectoryFooter({ directory, page, total, noun, error, retry }: {
  directory: ReturnType<typeof useDirectory>; page?: number; total?: number; noun: string; error: string | null; retry: () => void;
}) {
  return <>
    {error ? <p role="alert" className="block-message">Could not load {noun}. {error} <button onClick={retry}>Retry</button></p>
      : total === undefined ? <p role="status" className="block-message">Loading {noun}…</p>
      : total === 0 && <p role="status" className="block-message">No matching {noun} in the indexed registry.</p>}
    <LedgerPagination label={noun + " pages"} noun={noun} total={total} limit={directory.limit} current={page ?? 1}
      onSize={n => directory.change("limit", String(n))} onPage={n => directory.change("page", n === 1 ? "" : String(n))}/>
  </>;
}

function Toggle({ name, open, onClick, id }: { name: string; open: boolean; onClick: () => void; id: string }) {
  return <button type="button" className="registry-toggle" aria-label={"Details for " + name} title="Registry details"
    aria-expanded={open} aria-controls={open ? id : undefined} onClick={onClick}><ExplorerIcon name="chevron"/></button>;
}

function detailRow(id: string, columns: number, fields: [string, ReactNode][]) {
  return <tr key={id} className="registry-detail"><td colSpan={columns}>
    <dl id={id}>{fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
  </td></tr>;
}

const validatorSets: Record<string, string> = { active: "Active", consensus: "Consensus", outside: "Outside consensus", blacklisted: "Blacklisted" };

export function Validators({ live }: { live: boolean }) {
  const dir = useDirectory("validators");
  const { q, page, limit } = dir;
  const rawSet = dir.query.get("set") ?? "";
  const set = Object.hasOwn(validatorSets, rawSet) ? rawSet : "";
  const feed = useLive(() => getValidators({ q, set, page, limit }), [q, set, page, limit], live, 30_000, "validators:" + JSON.stringify([q, set, page, limit]));
  const data = feed.data;
  const [expanded, setExpanded] = useState<string | null>(null);
  return <div className="registry compute-ledger chain-ledger">
    <div className="block-metrics">
      <ComputeMetric icon="shield" label="Registered" value={int(data?.summary.registered)}/>
      <ComputeMetric icon="successCircle" label="Active" value={int(data?.summary.active)}/>
      <ComputeMetric icon="consensus" label="Consensus" title="Validators authoring and finalizing blocks" value={int(data?.summary.consensus)}/>
      <ComputeMetric icon="database" label="Minimum stake" title={flop(data?.summary.minimum_stake_planck, 18)} value={compactFlop(data?.summary.minimum_stake_planck)}/>
    </div>
    <section className="block-ledger" aria-labelledby="validator-list">
      <header className="block-ledger-heading"><h2 id="validator-list">Staking registry</h2>
        <Search value={q} label="Search validator address" apply={v => dir.change("q", v)}/>
        <label className="compute-filter">Set <select value={set} onChange={e => dir.change("set", e.target.value)}>
          <option value="">All validators</option>{Object.entries(validatorSets).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </select></label>
      </header>
      <ResponsiveTable aria-label="Staking registry" className="block-ledger-table activity-table validator-table">
        <thead><tr><th>Validator</th><th>Membership</th><th>Total stake</th><th>Score</th><th>Commission</th></tr></thead>
        <tbody>{data?.validators.map(v => {
          const open = expanded === v.address;
          const id = "stake-" + v.address;
          return <Fragment key={v.address}><tr key={v.address}>
            <td><div className="registry-id"><Toggle name={v.address} id={id} open={open} onClick={() => setExpanded(open ? null : v.address)}/><Addr address={v.address}/></div></td>
            <td><div className="registry-badges">{v.consensus && <span className="chip chip-brand">Consensus</span>}
              {v.active && <span className="chip chip-ok">Active</span>}{v.blacklisted && <Status s="blacklisted"/>}
              {!v.active && !v.consensus && !v.blacklisted && <span>Registered</span>}</div></td>
            <td><ComputeAmount planck={v.total_stake_planck}/></td><td>{int(v.performance_score)}</td>
            <td>{v.commission_rate_ppm == null ? "—" : (v.commission_rate_ppm / 10_000).toLocaleString("en-US", { maximumFractionDigits: 7 }) + "%"}</td>
          </tr>{open && detailRow(id, 5, [
            ["Self stake", <ComputeAmount planck={v.self_stake_planck}/>], ["Delegated stake", <ComputeAmount planck={v.delegated_stake_planck}/>],
            ["Epoch joined", int(v.epoch_joined)], ["Snapshot", <When iso={v.snapshot_at}/>],
          ])}</Fragment>;
        })}</tbody>
      </ResponsiveTable>
      <DirectoryFooter directory={dir} page={data?.page} total={data?.total_matching} noun="validators" error={feed.error} retry={feed.refresh}/>
    </section>
  </div>;
}

const typeLabel = (value: string) => value.replace(/([a-z])([A-Z])/g, "$1 $2");

export function Agents({ live }: { live: boolean }) {
  const dir = useDirectory("agents");
  const { q, page, limit } = dir;
  const type = dir.query.get("type") ?? "";
  const feed = useLive(() => getAgents({ q, type, page, limit }), [q, type, page, limit], live, 20_000, "agents:" + JSON.stringify([q, type, page, limit]));
  const data = feed.data;
  const types = data?.types ?? [];
  const [expanded, setExpanded] = useState<string | null>(null);
  return <div className="registry agent-registry compute-ledger chain-ledger">
    <div className="block-metrics">
      <ComputeMetric icon="user" label="Identities read" value={int(data?.summary.registered)} note={data && data.coverage !== "complete pass" ? data.coverage : undefined}/>
      <ComputeMetric icon="users" label="Owners" title="Distinct owning accounts" value={int(data?.summary.owners)}/>
      <ComputeMetric icon="shield" label="Verified" title="An on-chain verifier is recorded" value={int(data?.summary.verified)}/>
    </div>
    <section className="block-ledger" aria-labelledby="agent-list">
      <header className="block-ledger-heading"><h2 id="agent-list">Agent identities</h2>
        <Search value={q} label="Search name, ID or owner" apply={v => dir.change("q", v)}/>
        <label className="compute-filter">Type <select value={type} onChange={e => dir.change("type", e.target.value)}>
          <option value="">All types</option>{(type && !types.includes(type) ? [...types, type] : types).map(t => <option key={t} value={t}>{typeLabel(t)}</option>)}
        </select></label>
      </header>
      <ResponsiveTable aria-label="Agent identities" className="block-ledger-table activity-table agent-table">
        <thead><tr><th>Identity</th><th>Type</th><th>Owner</th><th>Registered block</th><th>Tasks completed</th></tr></thead>
        <tbody>{data?.agents.map(a => {
          const open = expanded === a.agent_id;
          const id = "identity-" + a.agent_id;
          return <Fragment key={a.agent_id}><tr key={a.agent_id}>
            <td><div className="registry-id"><Toggle name={a.name || a.agent_id} id={id} open={open} onClick={() => setExpanded(open ? null : a.agent_id)}/>
              <div><strong>{a.name || "Unnamed identity"}</strong><Hash value={a.agent_id} head={8} tail={6}/></div></div></td>
            <td>{a.agent_type ? typeLabel(a.agent_type) : "—"}</td><td><Addr address={a.owner}/></td><td><Height height={a.registered_height}/></td>
            <td>{int(a.tasks_completed)}{a.task_failures > 0 && <small className="activity-sub">{int(a.task_failures)} failed</small>}</td>
          </tr>{open && detailRow(id, 5, [
            ["Verified by", a.verified_by ? <Addr address={a.verified_by}/> : "No verifier recorded"], ["Status", <Status s={a.status?.toLowerCase()} label={a.status ?? undefined}/>],
            ["Reputation", int(a.reputation_score)], ["Tasks failed", int(a.task_failures)], ["Task volume", <ComputeAmount planck={a.task_volume_planck}/>],
            ["Last updated block", <Height height={a.updated_height}/>],
          ])}</Fragment>;
        })}</tbody>
      </ResponsiveTable>
      <DirectoryFooter directory={dir} page={data?.page} total={data?.total_matching} noun="identities" error={feed.error} retry={feed.refresh}/>
    </section>
  </div>;
}
