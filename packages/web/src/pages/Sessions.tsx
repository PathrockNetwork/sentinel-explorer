/**
 * Sessions (compute channels): the observable economic lifecycle of an
 * inference session — opening, escrow, public commitments, settlement,
 * refunds and disputes — as a timeline of chain events, each locatable by
 * block and event index. It is not the AI execution trace: prompts, responses
 * and turns run off-chain and are not shown.
 */
import { ResponsiveTable } from "../components/ResponsiveTable";
import { ComputeAmount, ComputeMetric, setComputeFilter } from "../components/ComputeLedger";
import "./session-activity.css";
import { EmptyState, Section } from "../components/ui";
import { Addr, DetailHeader, Evidence, EventKind, Flop, Hash, Json, Kv, ModelRef, Note, Status, When, YesNo, th, thNum, td, tdMono, tdNum } from "../components/pieces";
import { getChannel, getChannels, type ChannelDetail } from "../api";
import { useEffect, useState } from "react";
import { useLive } from "../useLive";
import { useLoad } from "../useLoad";
import { href, useRoute } from "../useRoute";
import { bigCount, int } from "../format";

const STATUS_OPTIONS = [
  { id: "all", label: "All" }, { id: "open", label: "Open" }, { id: "pending_ack", label: "Awaiting ack" }, { id: "settled", label: "Settled (standard)" },
  { id: "settlement_posted", label: "Settlement posted" }, { id: "certificate_settled", label: "Certificate settled" },
  { id: "forward_settled", label: "Forward settled" }, { id: "fraud_upheld", label: "Fraud upheld" }, { id: "refunded", label: "Refunded" }, { id: "disputed", label: "Disputed" }, { id: "voided", label: "Voided" },
] as const;

const OPEN_METHOD_LABELS: Record<string, string> = { force: "Force-open", offer: "Signed offer", direct: "Direct open", forward: "Forward contract" };

const KIND_LABEL: Record<string, string> = {
  payment: "Payment to miner", burn: "Burned", refund: "Refund to payer", slash: "Slashed", damages: "Buyer damages", bounty: "Backup bounty",
  bond_release: "Bond released", forward_claim: "Forward claim", audit_fee_paid: "Audit fee paid", audit_fee_earmarked: "Audit fee earmarked", validator_fee_accrued: "Validator fee accrued",
};
/** The only kinds that are revenue for work; everything else is reported apart. */
const REVENUE = new Set(["payment"]);

export function Sessions({ live }: { live: boolean }) {
  // The list and the detail are separate components: neither returns before its own hooks.
  const id = useRoute().segments[1];
  return id !== undefined ? <SessionDetail channelId={id.toLowerCase()} /> : <SessionsList live={live} />;
}

function SessionsList({ live }: { live: boolean }) {
  const { query } = useRoute();
  const status = query.get("status") || "all";
  const provider = query.get("provider") || undefined;
  const payer = query.get("payer") || undefined;
  const model = query.get("model") || undefined;
  const [draft, setDraft] = useState(payer ?? "");
  useEffect(() => setDraft(payer ?? ""), [payer]);
  const feed = useLive(() => getChannels({ limit: 25, status: status === "all" ? undefined : status, provider, payer, model }),
    [status, provider, payer, model], live, 10_000, `sessions:${status}:${provider}:${payer}:${model}`);
  const filters = [["payer", "Paying key", payer], ["provider", "Miner", provider], ["model", "Model", model]] as const;
  const data = feed.data;
  const counts = data?.counts_24h;
  const open = counts && (counts.open ?? 0) + (counts.pending_ack ?? 0) + (counts.disputed ?? 0) + (counts.settlement_posted ?? 0);
  const settled = counts && (counts.settled ?? 0) + (counts.certificate_settled ?? 0) + (counts.forward_settled ?? 0);
  return <div className="sessions-list compute-ledger chain-ledger">
    <div className="block-metrics" role="group" aria-label="Current status of matching sessions opened in the past 24 hours">
      <ComputeMetric icon="layers" label="Opened · 24h" value={int(counts && Object.values(counts).reduce((sum, n) => sum + n, 0))} note="Matching sessions opened" definition="channels_opened@1"/>
      <ComputeMetric icon="clock" label="Still open" value={int(open)} note="Of those opened in 24h" title="Includes open, awaiting acknowledgement, disputed and settlement-posted sessions."/>
      <ComputeMetric icon="successCircle" label="Now settled" value={int(settled)} note="Of those opened in 24h" title="Includes standard, certificate and forward settlements."/>
      <ComputeMetric icon="back" label="Now refunded" value={int(counts && (counts.refunded ?? 0))} note="Of those opened in 24h"/>
    </div>
    <section className="block-ledger" aria-labelledby="sessions-title">
      <header className="block-ledger-heading">
        <h2 id="sessions-title">Latest sessions</h2>
        <form className="compute-search" onSubmit={event => { event.preventDefault(); setComputeFilter("sessions", "payer", draft.trim()); }}>
          <input type="search" aria-label="Filter by paying key" placeholder="Filter by paying key…" spellCheck={false} value={draft}
            onChange={event => { setDraft(event.target.value); if (!event.target.value && payer) setComputeFilter("sessions", "payer", ""); }}/>
          <button type="submit" aria-label="Apply paying key filter">Filter</button>
        </form>
        <label className="compute-filter">Status <select value={status} onChange={event => setComputeFilter("sessions", "status", event.target.value === "all" ? "" : event.target.value)}>
          {STATUS_OPTIONS.map(option => <option key={option.id} value={option.id}>{option.id === "all" ? "All statuses" : option.label}</option>)}
          {!STATUS_OPTIONS.some(option => option.id === status) && <option value={status}>{status}</option>}
        </select></label>
      </header>
      {(payer || provider || model) && <div className="compute-context">{filters.map(([key, label, value]) =>
        value && <button key={key} title={value} aria-label={`Remove ${label} filter`} onClick={() => setComputeFilter("sessions", key, "")}>
          {label} {value.slice(0,8)}…{value.slice(-6)} ×
        </button>)}</div>}
      <ResponsiveTable aria-label="Latest sessions" className="activity-table block-ledger-table">
        <thead><tr><th>Session</th><th>Paying key</th><th>Miner</th><th>Model</th><th>Opened</th><th>Status</th><th>Escrow</th></tr></thead>
        <tbody>{data?.channels.map(channel => <tr key={channel.channel_id}>
          <td><Hash value={channel.channel_id} to={href("sessions",channel.channel_id)} head={8} tail={6}/>
            {channel.open_method && <small className="activity-sub">{OPEN_METHOD_LABELS[channel.open_method] ?? channel.open_method}</small>}</td>
          <td><Addr address={channel.payer} head={6} tail={5}/></td>
          <td><Addr address={channel.provider} to={href("miners",channel.provider)} head={6} tail={5}/></td>
          <td>{channel.model_hash ? <Hash value={channel.model_hash} to={href("models",channel.model_hash)} head={6} tail={5}/> : "Unattributed"}
            {channel.precision && <small className="activity-sub">{channel.precision}</small>}</td>
          <td>{channel.opened_height !== null ? <a className="block-height" href={href("blocks",channel.opened_height)} title={channel.opened_at ?? undefined}>{int(channel.opened_height)}</a> : "—"}</td>
          <td><Status s={channel.status}/></td>
          <td><ComputeAmount planck={channel.escrow_planck}/></td>
        </tr>)}</tbody>
      </ResponsiveTable>
      {feed.error ? <p className="block-message" role="alert">Could not load sessions. {feed.error} <button onClick={feed.refresh}>Retry</button></p>
        : !data?.channels.length && <p className="block-message" role="status">{data ? "No indexed sessions match these filters." : "Loading sessions…"}</p>}
      <p className="activity-note">Latest 25 matching sessions by opening block. Escrow is the amount locked at opening.</p>
    </section>
  </div>;
}

function SessionDetail({ channelId }: { channelId: string }) {
  const q = useLoad(() => getChannel(channelId), channelId);
  const d: ChannelDetail | null = q.data;
  if (q.notFound) return <Section><EmptyState title="Session not observed" text="No channel with this identifier is in the indexed range." /></Section>;
  if (q.error && !d) return <Section><EmptyState title="Could not load this session" text={q.error} /></Section>;
  if (!d) return <Section><EmptyState title="Loading…" text="" /></Section>;
  const c = d.channel;
  const sums = d.settlement_sums_planck;
  const isForce = c.open_method === "force";
  return (
    <div className="session-detail chain-ledger compute-ledger">
      <DetailHeader back={{ to: href("sessions"), label: "Back to sessions" }} title="Session" id={c.channel_id}><Status s={c.status} /></DetailHeader>
      <div className="block-metrics">
        <ComputeMetric icon="database" label="Escrow" value={<ComputeAmount planck={c.escrow_planck}/>} definition="escrow_locked@1"
          note={c.status && ["open", "pending_ack", "disputed", "settlement_posted"].includes(c.status) ? "Still locked" : "Locked at opening"}/>
        <ComputeMetric icon="transfer" label="Paid to miner" value={<ComputeAmount planck={sums.payment ?? "0"}/>} definition="compute_revenue@1" note="Compute revenue"/>
        <ComputeMetric icon="back" label="Refunded" value={<ComputeAmount planck={sums.refund ?? "0"}/>} definition="refunded@1" note={c.refund_reason?.replaceAll("_", " ") ?? "Returned to payer"}/>
        <ComputeMetric icon="file" label="Fees accounted" value={<ComputeAmount planck={(BigInt(sums.audit_fee_paid ?? "0") + BigInt(sums.audit_fee_earmarked ?? "0") + BigInt(sums.validator_fee_accrued ?? "0")).toString()}/>} note="Audit and validator fees"/>
        <ComputeMetric icon="cpu" label="Verified work" value={c.aggregate_gn === null ? "—" : `${bigCount(c.aggregate_gn)} Gₙ`} definition="work_gn@1" note="Reported at settlement"/>
      </div>
      <Section title="Parties and terms">
        <Kv items={[
          { k: "Paying key", v: <Addr address={c.payer} /> },
          { k: "Miner", v: <Addr address={c.provider} to={href("miners", c.provider)} /> },
          { k: "Model", v: <><ModelRef hash={c.model_hash} name={d.model?.registry_name ?? d.model?.gateway_id} />{c.precision ? <span style={{ color: "var(--tx3)", fontFamily: "inherit" }}> · {c.precision}</span> : null}</> },
          { k: "Opened by", v: c.open_method === "offer" ? "a signed offer (miner consented)" : isForce ? "force-open (awaiting the miner's acknowledgement)" : c.open_method === "forward" ? "a forward contract" : "a direct open" },
          { k: "Opened", v: c.opened_height === null ? "—" : <><a href={href("blocks", c.opened_height)} style={{ color: "var(--tx)", textDecoration: "none" }}>block {int(c.opened_height)}</a> · <When iso={c.opened_at} /></> },
          { k: "Closed", v: c.closed_height !== null ? <><a href={href("blocks", c.closed_height)} style={{ color: "var(--tx)", textDecoration: "none" }}>block {int(c.closed_height)}</a> · {c.settlement_kind?.replaceAll("_", " ")}</> : "not yet" },
          { k: "Max turns", v: int(c.max_turns) },
          { k: "Max duration", v: c.max_duration_blocks === null ? "—" : `${int(c.max_duration_blocks)} blocks` },
          { k: "Settlement class", v: c.settlement_class ?? "—" },
          ...(c.turns_committed !== null ? [{ k: "Turns committed", v: int(c.turns_committed), title: "Evidence submitted for this many turns" }] : []),
          ...(c.cooperative !== null ? [{ k: "Cooperative close", v: <YesNo v={c.cooperative} /> }] : []),
          ...(isForce && c.ack_deadline_block !== null ? [{ k: "Ack deadline", v: `block ${int(c.ack_deadline_block)}` }] : []),
        ]} />
      </Section>

      <Section title="Lifecycle on chain" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>{d.timeline.length} events · oldest first · each locatable by block and event index</span>}>
        {d.timeline.length === 0 ? (
          <EmptyState title="No lifecycle events indexed" text="" dashed />
        ) : (
          <ResponsiveTable primaryColumn={1}>
            <thead><tr><th style={th}>Evidence</th><th style={th}>Event</th><th style={th}>Extrinsic</th><th style={th}>Fields</th></tr></thead>
            <tbody>
              {d.timeline.map((e) => {
                const stateChange = ["ChannelOpened", "ForceOpenRequested", "Settled", "CertificateSettled", "ForwardSettled", "TimedOutRefunded", "ForceOpenExpired", "DisputeOpened", "DisputeDismissed", "FraudUpheld", "SettlementPosted"].includes(e.method);
                return (
                  <tr key={`${e.height}:${e.event_index}`} style={{ background: stateChange ? "var(--brandSoft)" : undefined }}>
                    <td style={tdMono}><Evidence locator={e.evidence} /></td>
                    <td style={td}><EventKind section={e.section} method={e.method} />{stateChange && <span className="chip chip-brand" style={{ marginLeft: 8 }}>state</span>}</td>
                    <td style={tdMono}>{e.ext_index === null ? <span style={{ color: "var(--tx3)" }}>—</span> : <a href={href("extrinsics", e.height, e.ext_index)} style={{ color: "var(--tx)", textDecoration: "none" }}>{e.ext_index}</a>}{e.ext_signer ? <div style={{ marginTop: 2 }}><Addr address={e.ext_signer} /></div> : null}</td>
                    <td style={{ ...td, minWidth: 200 }}><Json value={e.data} label={`${Object.keys(e.data ?? {}).length} fields`} /></td>
                  </tr>
                );
              })}
            </tbody>
          </ResponsiveTable>
        )}
        <div style={{ padding: "12px 16px 16px" }}><Note label="How to read this:">{d.evidence_note}</Note></div>
      </Section>

      <div className="session-detail-columns">
        <Section title="Value movements">
          {d.settlements.length === 0 ? (
            <EmptyState title="No value movement recorded" text="Escrow was locked at opening; no settlement, refund or fee has been recorded yet." dashed />
          ) : (
            <ResponsiveTable primaryColumn={0}>
              <thead><tr><th style={th}>Kind</th><th style={th}>Event field</th><th style={th}>Block</th><th style={thNum}>Amount</th></tr></thead>
              <tbody>
                {d.settlements.map((s, n) => (
                  <tr key={n}>
                    <td style={td}><span className={`chip ${REVENUE.has(s.kind) ? "chip-ok" : s.kind === "slash" ? "chip-bad" : "chip-muted"}`}>{KIND_LABEL[s.kind] ?? s.kind}</span></td>
                    <td style={tdMono}>{s.method}.{s.field}</td>
                    <td style={tdMono}><a href={href("blocks", s.height)} style={{ color: "var(--tx)", textDecoration: "none" }}>{int(s.height)}</a></td>
                    <td style={tdNum}><Flop planck={s.amount_planck} /></td>
                  </tr>
                ))}
              </tbody>
            </ResponsiveTable>
          )}
        </Section>

        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {d.offer && (
            <Section title="Offer used" aside={<a href={href("offers", d.offer.offer_key)} style={{ color: "var(--brand)", font: "600 13px/1 sans-serif", textDecoration: "none" }}>Offer →</a>}>
              <Kv items={[
                { k: "Offer", v: <Hash value={d.offer.offer_key} head={8} tail={6} /> },
                { k: "Miner signature", v: <YesNo v={d.offer.signature_valid} yes="verified" no="invalid" /> },
                { k: "Min escrow signed", v: <Flop planck={d.offer.terms.min_escrow_planck} /> },
                { k: "Offer state", v: <Status s={d.offer.state} /> },
              ]} />
            </Section>
          )}
          {d.disputes.length > 0 && (
            <Section title="Disputes">
              <Kv items={d.disputes.map((x, n) => ({ k: `Dispute ${n + 1}`, v: <><Status s={x.status} /> · opened block {int(x.opened_height)}{x.bisections ? ` · ${x.bisections} bisection steps` : ""}</> }))} />
            </Section>
          )}
          <Section title="Public commitments">
            <Kv items={[
              ...(c.final_root ? [{ k: "Final root", v: <Hash value={c.final_root} head={10} tail={8} />, title: "SettlementPosted.finalRoot" }] : []),
              ...(c.cert_commitment ? [{ k: "Certificate commitment", v: <Hash value={c.cert_commitment} head={10} tail={8} /> }] : []),
              ...(c.challenge_end_block !== null ? [{ k: "Challenge window ends", v: `block ${int(c.challenge_end_block)}` }] : []),
              ...(c.measured_root ? [{ k: "Measured root", v: <Hash value={c.measured_root} head={10} tail={8} />, title: "Identifies the model revision as pinned" }] : []),
              ...(c.enclave_key ? [{ k: "Enclave key", v: <Hash value={c.enclave_key} head={10} tail={8} /> }] : []),
              { k: "Evidence registered", v: int(c.evidence_count), title: "SessionEvidenceRegistered events for this channel" },
              ...(c.calibration ? [{ k: "Calibration at open", v: `${int((c.calibration as Record<string, unknown>).capGflopsPerSec as number ?? 0)} GFLOP/s cap · ${(c.calibration as Record<string, unknown>).assuranceTier ?? "?"} tier`, title: JSON.stringify(c.calibration) }] : []),
            ]} />
          </Section>
        </div>
      </div>

      {d.opening_extrinsic && (
        <Section title="Opening extrinsic" aside={<a href={href("extrinsics", d.opening_extrinsic.height, d.opening_extrinsic.ext_index)} style={{ color: "var(--brand)", font: "600 13px/1 sans-serif", textDecoration: "none" }}>Extrinsic {int(d.opening_extrinsic.height)}:{d.opening_extrinsic.ext_index} →</a>}>
          <div style={{ padding: 16 }}>
            <Json value={d.opening_extrinsic.args} label={`Arguments of ${d.opening_extrinsic.section}.${d.opening_extrinsic.method}`} />
          </div>
        </Section>
      )}
      <Note tone="warn" label="What this is not:">{d.note}</Note>
    </div>
  );
}
