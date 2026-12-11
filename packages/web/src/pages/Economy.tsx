/**
 * Economy: protocol emissions (block rewards, staking distributions,
 * subsidies) and observed voucher issuance. None of it is inference revenue,
 * and voucher issuance is a recorded event, not an eligibility decision.
 */
import { ResponsiveTable } from "../components/ResponsiveTable";
import { EmptyState, Section } from "../components/ui";
import { Addr, Note, Tabs, Tile, When, WINDOW_OPTIONS, th, thNum, td, tdMono, tdNum, type WindowHours } from "../components/pieces";
import { getRewards, getVouchers } from "../api";
import { useLive } from "../useLive";
import { href, useRoute } from "../useRoute";
import { compactFlop, int, windowLabel } from "../format";

const KIND_LABEL: Record<string, string> = {
  distribution: "Block reward distribution", miner: "Miner reward", agent_pool: "Agent pool", staker_pool: "Staker pool",
  miner_staking: "Staking distribution to miners", subsidy: "Inference subsidy", consensus: "Consensus reward",
};
const REWARD_KINDS = ["distribution", "miner", "agent_pool", "staker_pool", "miner_staking", "consensus"];

export function Rewards({ live }: { live: boolean }) {
  const route = useRoute();
  const hours = (route.query.get("hours") ?? "24") as WindowHours;
  const page = useLive(() => getRewards({ limit: 25, hours: Number(hours) }), [hours], live, 10_000, `rewards:${hours}`);
  const d = page.data;
  const summary = d?.summary ?? {};
  const kinds = REWARD_KINDS.filter(k => summary[k]);
  const rewardTotal = REWARD_KINDS.reduce((n, k) => n + BigInt(summary[k]?.planck ?? "0"), 0n).toString();
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="record-metrics">
        <Tile label="Rewards distributed" value={compactFlop(d ? rewardTotal : null)} definition="rewards_distributed@1" hint={`block rewards and staking distributions · last ${windowLabel(Number(hours))}`} />
        <Tile label="Inference subsidies" value={compactFlop(d ? summary.subsidy?.planck ?? "0" : null)} definition="subsidies@1" hint={`per-block, paid by Labs and the Foundation · ${int(d ? summary.subsidy?.records ?? 0 : null)} records`} />
      </div>
      {kinds.length > 0 && <details className="record-disclosure">
        <summary>Rewards by kind</summary>
        <dl className="reward-breakdown">{kinds.map(k => {
          const value = summary[k]!;
          return <div key={k}><dt>{KIND_LABEL[k]}</dt><dd>{compactFlop(value.planck)} <small>{int(value.records)} records · {int(value.recipients)} recipients</small></dd></div>;
        })}</dl>
      </details>}
      <Section title="Reward records" aside={<Tabs value={hours} onChange={(v) => { window.location.hash = href("rewards") + (v === "24" ? "" : `?hours=${v}`); }} options={WINDOW_OPTIONS.map((o) => ({ ...o }))} />}>
        {page.error ? (
          <EmptyState title="Rewards unavailable" text={page.error} />
        ) : d && d.rewards.length === 0 ? (
          <EmptyState title="No reward records in the indexed range" text="Distributions are recorded when the runtime emits them; none has been indexed yet." dashed />
        ) : (
          <ResponsiveTable primaryColumn={0}>
            <thead><tr><th style={th}>Kind</th><th style={th}>Recipient</th><th style={thNum}>Amount</th><th style={thNum}>Work (Gₙ)</th><th style={th}>Block</th></tr></thead>
            <tbody>
              {d?.rewards.map((r) => (
                <tr key={r.id}>
                  <td style={td}>{KIND_LABEL[r.kind] ?? r.kind}</td>
                  <td style={td}>{r.recipient ? (r.recipient.startsWith("5") ? <Addr address={r.recipient} /> : r.recipient) : <span style={{ color: "var(--tx3)" }}>split across recipients</span>}</td>
                  <td style={tdNum}>{compactFlop(r.amount_planck)}</td>
                  <td style={tdNum}>{r.gn_contribution ? int(r.gn_contribution) : "—"}</td>
                  <td style={tdMono}><a href={href("blocks", r.height)} style={{ color: "var(--tx)", textDecoration: "none" }}>{int(r.height)}</a></td>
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

export function Vouchers({ live }: { live: boolean }) {
  const page = useLive(() => getVouchers(25), [], live, 15_000, "vouchers");
  const d = page.data;
  const campaign = d?.campaign as { state?: string; activatedAt?: number | null; expiresAt?: number | null; instruments?: string[] } | null;
  const beneficiaries = new Set(d?.records.flatMap(r => r.beneficiary ? [r.beneficiary] : []));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="record-metrics">
        <Tile label="Campaign state" value={campaign?.state ?? "—"} tone={campaign?.state === "Active" ? "brand" : undefined} hint={campaign?.activatedAt ? `activation timestamp ${new Date(campaign.activatedAt).toLocaleString("en-US")}` : "read from chain storage"} />
        <Tile label="Issuance records" value={int(d?.indexed_range?.records)} hint={d?.indexed_range ? `blocks ${int(d.indexed_range.first_height)} – ${int(d.indexed_range.last_height)}` : "none indexed yet"} />
        <Tile label="Beneficiaries on this page" value={int(d ? beneficiaries.size : null)} hint="distinct accounts among the latest 25 records" />
        <Tile label="Instruments" value={int(d?.by_instrument.length)} hint="distinct instruments with indexed issuance" />
      </div>
      {page.error && <p className="account-notice" role="alert">Voucher data unavailable. {page.error} <button onClick={page.refresh}>Retry</button></p>}
      {!d && !page.error && <p role="status">Loading issuance records…</p>}
      {d && d.by_instrument.length > 0 && <Section title="Issuance by instrument" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>observed since coverage began</span>}>
          <ResponsiveTable primaryColumn={0}>
            <thead><tr><th style={th}>Instrument</th><th style={thNum}>Records</th><th style={thNum}>Beneficiaries</th><th style={thNum}>Amount</th></tr></thead>
            <tbody>{d.by_instrument.map((x) => <tr key={x.instrument}><td style={tdMono} title={x.instrument}>0x{x.instrument.slice(2, 10)}…{x.instrument.slice(-6)}</td><td style={tdNum}>{int(x.records)}</td><td style={tdNum}>{int(x.beneficiaries)}</td><td style={tdNum}>{compactFlop(x.amount_planck)}</td></tr>)}</tbody>
          </ResponsiveTable>
      </Section>}
      {d && <Section title="Latest issuance records">
        {d.records.length === 0 ? (
          <EmptyState title="No issuance indexed yet" text="Issuance records appear when observed on chain." dashed />
        ) : (
          <ResponsiveTable primaryColumn={0}>
            <thead><tr><th style={th}>Beneficiary</th><th style={th}>Instrument</th><th style={thNum}>Amount</th><th style={th}>Block</th><th style={th}>Time</th></tr></thead>
            <tbody>{d.records.map((r) => <tr key={`${r.height}:${r.event_index}`}><td style={td}><Addr address={r.beneficiary} /></td><td style={tdMono} title={r.instrument}>0x{r.instrument.slice(2, 10)}…</td><td style={tdNum}>{compactFlop(r.amount_planck)}</td><td style={tdMono}><a href={href("blocks", r.height)} style={{ color: "var(--tx)", textDecoration: "none" }}>{int(r.height)}</a></td><td style={td}><When iso={r.time} /></td></tr>)}</tbody>
          </ResponsiveTable>
        )}
      </Section>}
      {d && <Note tone="warn">{d?.note}{d?.campaign_observed ? ` Campaign state was read at block ${int(d.campaign_observed.height)}.` : ""}</Note>}
    </div>
  );
}
