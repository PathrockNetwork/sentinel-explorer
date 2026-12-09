/**
 * Participants beyond miners: the validator set and the on-chain agent
 * identity registry. An agent identity is a registry entry — a declared
 * identity with an owner — not proof that a key is an autonomous agent.
 */
import { ResponsiveTable } from "../components/ResponsiveTable";
import { EmptyState, Section } from "../components/ui";
import { Addr, Hash, Note, Status, Tile, th, thNum, td, tdMono, tdNum, tileGrid, inputStyle } from "../components/pieces";
import { getAgents, getValidators } from "../api";
import { useLive } from "../useLive";
import { href, useRoute } from "../useRoute";
import { compactFlop, int } from "../format";

export function Validators({ live }: { live: boolean }) {
  const page = useLive(() => getValidators(), [], live, 30_000, "validators");
  const d = page.data;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={tileGrid}>
        <Tile label="Registered" value={int(d?.summary.registered)} hint="in the staking registry as read" />
        <Tile label="Active" value={int(d?.summary.active)} hint="in the active validator set" />
        <Tile label="Consensus" value={int(d?.summary.consensus)} hint="authoring and finalizing blocks" />
        <Tile label="Minimum stake" value={compactFlop(d?.summary.minimum_stake_planck)} hint="runtime constant, as read" />
      </div>
      <Section title="Validators" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>consensus set first · from chain storage</span>}>
        {page.error ? (
          <EmptyState title="Validators unavailable" text={page.error} />
        ) : d && d.validators.length === 0 ? (
          <EmptyState title="No validators read yet" text="The staking registry is read in the background; validators appear once the first snapshot lands." dashed />
        ) : (
          <ResponsiveTable primaryColumn={0}>
            <thead><tr><th style={th}>Validator</th><th style={th}>Sets</th><th style={thNum}>Total stake</th><th style={thNum}>Self</th><th style={thNum}>Delegated</th><th style={thNum}>Score</th><th style={thNum}>Commission</th></tr></thead>
            <tbody>
              {d?.validators.map((v) => (
                <tr key={v.address}>
                  <td style={td}><Addr address={v.address} /></td>
                  <td style={td}><span style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>{v.consensus && <span className="chip chip-brand">consensus</span>}{v.active && <span className="chip chip-ok">active</span>}{v.blacklisted && <Status s="blacklisted" />}{!v.consensus && !v.active && <span style={{ color: "var(--tx3)" }}>registered</span>}</span></td>
                  <td style={tdNum}>{compactFlop(v.total_stake_planck)}</td>
                  <td style={tdNum}>{compactFlop(v.self_stake_planck)}</td>
                  <td style={tdNum}>{compactFlop(v.delegated_stake_planck)}</td>
                  <td style={tdNum}>{int(v.performance_score)}</td>
                  <td style={tdNum}>{v.commission_rate_ppm === null ? "—" : `${(v.commission_rate_ppm / 10_000).toFixed(2)}%`}</td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        )}
        <div style={{ padding: "12px 16px 16px" }}><Note>{d?.note}</Note></div>
      </Section>
    </div>
  );
}

export function Agents({ live }: { live: boolean }) {
  const route = useRoute();
  const q = route.query.get("q") ?? undefined;
  const page = useLive(() => getAgents({ limit: 25, q }), [q], live, 20_000, `agents:${q ?? ""}`);
  const d = page.data;
  const setQuery = (value: string) => { window.location.hash = href("agents") + (value ? `?q=${encodeURIComponent(value)}` : ""); };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={tileGrid}>
        <Tile label="Identities read" value={int(d?.summary.registered)} hint={d?.coverage ?? ""} />
        <Tile label="Verified" value={int(d?.summary.verified)} hint="a verifier is recorded in the registry" />
        <Tile label="Owners" value={int(d?.summary.owners)} hint="distinct owning accounts" />
      </div>
      <Section title="Agent identities" aside={<input style={{ ...inputStyle, width: 230 }} placeholder="Search name, id or owner" aria-label="Search agent identities" defaultValue={q ?? ""} onKeyDown={(e) => { if (e.key === "Enter") setQuery((e.target as HTMLInputElement).value.trim()); }} />}>
        {page.error ? (
          <EmptyState title="Agent identities unavailable" text={page.error} />
        ) : d && d.agents.length === 0 ? (
          <EmptyState title="No identities match" text={q ? "No registry entry matches this search." : "Registry entries appear as the agent identity registry is read."} dashed />
        ) : (
          <ResponsiveTable primaryColumn={1}>
            <thead><tr><th style={th}>Identity</th><th style={th}>Name</th><th style={th}>Owner</th><th style={th}>Type</th><th style={th}>Status</th><th style={th}>Verified by</th><th style={thNum}>Reputation</th><th style={thNum}>Tasks</th></tr></thead>
            <tbody>
              {d?.agents.map((a) => (
                <tr key={a.agent_id}>
                  <td style={tdMono}><Hash value={a.agent_id} head={8} tail={6} /></td>
                  <td style={td}>{a.name ?? <span style={{ color: "var(--tx3)" }}>unnamed</span>}</td>
                  <td style={td}><Addr address={a.owner} /></td>
                  <td style={td}>{a.agent_type ?? "—"}</td>
                  <td style={td}>{a.status ? <Status s={a.status} /> : "—"}</td>
                  <td style={td}>{a.verified_by ? <Addr address={a.verified_by} /> : <span style={{ color: "var(--tx3)" }}>not verified</span>}</td>
                  <td style={tdNum}>{int(a.reputation_score)}</td>
                  <td style={tdNum}>{int(a.tasks_completed)}<span style={{ color: "var(--tx3)", fontWeight: 400 }}> · {int(a.task_failures)} failed</span></td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        )}
        <div style={{ padding: "12px 16px 16px" }}><Note>{d?.note}</Note></div>
      </Section>
    </div>
  );
}
