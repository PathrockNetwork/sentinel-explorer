/**
 * Sessions (compute channels): the observable economic lifecycle of an
 * inference session — opening, escrow, public commitments, settlement,
 * refunds and disputes — as a timeline of chain events, each locatable by
 * block and event index. It is not the AI execution trace: prompts, responses
 * and turns run off-chain and are not shown.
 */
import { ResponsiveTable } from "../components/ResponsiveTable";
import { EmptyState, Section } from "../components/ui";
import { Addr, DetailHeader, Evidence, EventKind, Flop, Hash, Json, Kv, ModelRef, Note, Status, Tabs, Tile, When, YesNo, th, thNum, td, tdMono, tdNum, inputStyle, tileGrid } from "../components/pieces";
import { getChannel, getChannels, type Channel, type ChannelDetail, type ChannelList } from "../api";
import { useState } from "react";
import { useLive } from "../useLive";
import { useLoad } from "../useLoad";
import { href, useRoute } from "../useRoute";
import { int } from "../format";

const STATUS_OPTIONS = [
  { id: "all", label: "All" }, { id: "open", label: "Open" }, { id: "pending_ack", label: "Awaiting ack" }, { id: "settled", label: "Settled" },
  { id: "refunded", label: "Refunded" }, { id: "disputed", label: "Disputed" }, { id: "voided", label: "Voided" },
] as const;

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
  const route = useRoute();
  const status = route.query.get("status") ?? "all";
  const provider = route.query.get("provider") ?? undefined;
  const payer = route.query.get("payer") ?? undefined;
  const model = route.query.get("model") ?? undefined;
  const setQuery = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(route.query);
    for (const [k, v] of Object.entries(patch)) if (v === null || v === "") next.delete(k); else next.set(k, v);
    const s = next.toString();
    window.location.hash = `#/sessions${s ? `?${s}` : ""}`;
  };
  const [draft, setDraft] = useState("");
  const page = useLive(() => getChannels({ limit: 25, status: status === "all" ? undefined : status, provider, payer, model }), [status, provider, payer, model], live, 5_000, `sessions:${status}:${provider}:${payer}:${model}`);
  const d: ChannelList | null = page.data;
  const counts = d?.counts_24h ?? {};
  const open = (counts.open ?? 0) + (counts.pending_ack ?? 0) + (counts.disputed ?? 0) + (counts.settlement_posted ?? 0);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={tileGrid}>
        <Tile label="Opened · 24h" value={int(Object.values(counts).reduce((n, v) => n + v, 0))} definition="channels_opened@1" hint="sessions first seen in the window" />
        <Tile label="Still open" value={int(open)} hint="open, awaiting ack, disputed or awaiting finality" />
        <Tile label="Settled · 24h" value={int(counts.settled ?? 0)} definition="channels_settled@1" />
        <Tile label="Refunded · 24h" value={int(counts.refunded ?? 0)} definition="channels_refunded@1" hint="timeout or force-open expiry" />
      </div>
      <Section
        title="Sessions"
        aside={
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end" }}>
            <input style={{ ...inputStyle, width: 230 }} placeholder="Filter by paying key" value={draft} aria-label="Filter by paying key"
              onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") setQuery({ payer: draft.trim() }); }} />
            <Tabs value={status} onChange={(v) => setQuery({ status: v === "all" ? null : v })} options={STATUS_OPTIONS.map((o) => ({ ...o }))} />
          </div>
        }
      >
        {page.error ? (
          <EmptyState title="Sessions unavailable" text={page.error} />
        ) : d && d.channels.length === 0 ? (
          <EmptyState title="No sessions match" text="No indexed channel matches these filters." />
        ) : (
          <ResponsiveTable primaryColumn={0}>
            <thead><tr><th style={th}>Session</th><th style={th}>Paying key</th><th style={th}>Miner</th><th style={th}>Model</th><th style={th}>Opened</th><th style={th}>Status</th><th style={thNum}>Escrow</th></tr></thead>
            <tbody>
              {d?.channels.map((c: Channel) => (
                <tr key={c.channel_id}>
                  <td style={tdMono}><Hash value={c.channel_id} to={href("sessions", c.channel_id)} head={8} tail={6} /></td>
                  <td style={td}><Addr address={c.payer} /></td>
                  <td style={td}><Addr address={c.provider} to={href("miners", c.provider)} /></td>
                  <td style={td}><ModelRef hash={c.model_hash} /></td>
                  <td style={tdMono}><a href={href("blocks", c.opened_height)} style={{ color: "var(--tx)", textDecoration: "none" }}>{int(c.opened_height)}</a></td>
                  <td style={td}><Status s={c.status} />{c.open_method === "force" && <span style={{ color: "var(--tx3)", font: `400 12px/1 sans-serif`, marginLeft: 6 }}>force-open</span>}</td>
                  <td style={tdNum}><Flop planck={c.escrow_planck} /></td>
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
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <DetailHeader back={{ to: href("sessions"), label: "Back to sessions" }} title="Session" id={c.channel_id}><Status s={c.status} /></DetailHeader>
      <div style={tileGrid}>
        <Tile label="Escrow" value={<Flop planck={c.escrow_planck} />} definition="escrow_locked@1" hint={c.status && ["open", "pending_ack", "disputed", "settlement_posted"].includes(c.status) ? "still locked — not spend" : "was locked for this session"} />
        <Tile label="Paid to miner" value={<Flop planck={sums.payment ?? "0"} />} definition="compute_revenue@1" hint="the only figure that is compute revenue" />
        <Tile label="Refunded" value={<Flop planck={sums.refund ?? "0"} />} definition="refunded@1" hint={c.refund_reason ? `reason: ${c.refund_reason.replaceAll("_", " ")}` : undefined} />
        <Tile label="Fees accounted" value={<Flop planck={((BigInt(sums.audit_fee_paid ?? "0") + BigInt(sums.audit_fee_earmarked ?? "0") + BigInt(sums.validator_fee_accrued ?? "0")).toString())} />} hint="audit and validator fees — accrued or paid, not revenue" />
        <Tile label="Verified work" value={`${int(c.aggregate_gn ?? "0")} Gₙ`} definition="work_gn@1" hint="as reported at settlement" />
      </div>
      <Section title="Parties and terms">
        <Kv items={[
          { k: "Paying key", v: <Addr address={c.payer} /> },
          { k: "Miner", v: <Addr address={c.provider} to={href("miners", c.provider)} /> },
          { k: "Model", v: <><ModelRef hash={c.model_hash} name={d.model?.registry_name ?? d.model?.gateway_id} />{c.precision ? <span style={{ color: "var(--tx3)", fontFamily: "inherit" }}> · {c.precision}</span> : null}</> },
          { k: "Opened by", v: c.open_method === "offer" ? "a signed offer (miner consented)" : isForce ? "force-open (awaiting the miner's acknowledgement)" : c.open_method === "forward" ? "a forward contract" : "a direct open" },
          { k: "Opened", v: <><a href={href("blocks", c.opened_height)} style={{ color: "var(--tx)", textDecoration: "none" }}>block {int(c.opened_height)}</a> · <When iso={c.opened_at} /></> },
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

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 16 }}>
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
