/**
 * Verification: disputes over a channel's work and how the runtime resolved
 * them, and slashing across scopes. Only what the chain records is shown.
 */
import { ResponsiveTable } from "../components/ResponsiveTable";
import { EmptyState, Section } from "../components/ui";
import { Addr, DetailHeader, Evidence, Flop, Json, Note, Status, Tile, th, thNum, td, tdMono, tdNum } from "../components/pieces";
import { getDispute, getDisputes, getSlashing, type Dispute } from "../api";
import { useLive } from "../useLive";
import { useLoad } from "../useLoad";
import { href, useRoute } from "../useRoute";
import { compactFlop, int } from "../format";

const HASH = /^0x[0-9a-fA-F]{64}$/;
const SCOPE_LABEL: Record<string, string> = { channel: "Channel fraud", stake: "Miner stake", validator: "Validator", da: "Storage provider" };

export function Verification({ live }: { live: boolean }) {
  // The overview and a dispute record are separate components: neither returns before its own hooks.
  const channel = useRoute().segments[1];
  return channel !== undefined && HASH.test(channel) ? <DisputeRecord channelId={channel.toLowerCase()} /> : <VerificationOverview live={live} />;
}

function VerificationOverview({ live }: { live: boolean }) {
  const disputes = useLive(() => getDisputes(), [], live, 10_000, "disputes");
  const slashing = useLive(() => getSlashing(), [], live, 15_000, "slashing");
  const d = disputes.data;
  const counts = d?.counts ?? {};
  const slash = slashing.data;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="record-metrics">
        <Tile label="Disputes opened" value={int(d ? Object.values(counts).reduce((sum, n) => sum + n, 0) : null)} hint="bonded challenges, all time indexed" />
        <Tile label="Open" value={int(d ? counts.open ?? 0 : null)} hint="awaiting resolution on chain" />
        <Tile label="Fraud upheld" value={int(d ? counts.fraud_upheld ?? 0 : null)} tone={(counts.fraud_upheld ?? 0) > 0 ? "bad" : undefined} hint="the runtime upheld the challenge" />
        <Tile label="Dismissed" value={int(d ? counts.dismissed ?? 0 : null)} />
      </div>
      <Section title="Disputes">
        {disputes.error ? (
          <EmptyState title="Disputes unavailable" text={disputes.error} />
        ) : d && d.disputes.length === 0 ? (
          <EmptyState title="No disputes indexed" text="No bonded challenge over a session's work has been recorded in the indexed range. That is an observation about this range, not a claim about the network." dashed />
        ) : (
          <ResponsiveTable primaryColumn={0}>
            <thead><tr><th style={th}>Session</th><th style={th}>Challenger</th><th style={th}>Opened</th><th style={th}>Status</th><th style={thNum}>Bisection steps</th></tr></thead>
            <tbody>
              {d?.disputes.map((x: Dispute) => (
                <tr key={`${x.channel_id}:${x.opened_height}`}>
                  <td style={tdMono}><a href={href("verification", x.channel_id)} style={{ color: "var(--brand)", textDecoration: "none", font: `500 13px/1.45 ui-monospace, monospace` }}>{x.channel_id.slice(2, 10)}…{x.channel_id.slice(-6)}</a></td>
                  <td style={td}><Addr address={x.challenger} /></td>
                  <td style={tdMono}><a href={href("blocks", x.opened_height)} style={{ color: "var(--tx)", textDecoration: "none" }}>{int(x.opened_height)}</a>{x.contested_turn !== null ? ` · turn ${x.contested_turn}` : ""}</td>
                  <td style={td}><Status s={x.status} /></td>
                  <td style={tdNum}>{int(x.bisections)}</td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        )}
        <div style={{ padding: "12px 16px 16px" }}><Note>{d?.note}</Note></div>
      </Section>
      <Section title="Slashing" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>across scopes · all time indexed</span>}>
        {slashing.error ? <EmptyState title="Slashing unavailable" text={slashing.error}/> : slash && slash.records.length === 0 ? (
          <EmptyState title="No slashing recorded" text="No slash event has been indexed. An empty table here is an observation about the indexed range." dashed />
        ) : (
          <>
            <div className="record-metrics record-inset">
              {Object.entries(slash?.summary ?? {}).map(([scope, s]) => <Tile key={scope} label={SCOPE_LABEL[scope] ?? scope} value={compactFlop((s as { planck: string }).planck)} hint={`${int((s as { records: number }).records)} records · ${int((s as { subjects: number }).subjects)} subjects`} />)}
            </div>
            <ResponsiveTable primaryColumn={1}>
              <thead><tr><th style={th}>Scope</th><th style={th}>Subject</th><th style={th}>Reason</th><th style={th}>Blacklisted</th><th style={thNum}>Amount</th><th style={th}>Block</th></tr></thead>
              <tbody>{slash?.records.map((r) => <tr key={`${r.height}:${r.event_index}`}><td style={td}>{SCOPE_LABEL[r.scope] ?? r.scope}</td><td style={td}><Addr address={r.subject} /></td><td style={td}>{r.reason ?? "—"}</td><td style={td}>{r.blacklisted === null ? "—" : r.blacklisted ? <Status s="blacklisted" /> : "no"}</td><td style={tdNum}><Flop planck={r.amount_planck} /></td><td style={tdMono}>{int(r.height)}</td></tr>)}</tbody>
            </ResponsiveTable>
          </>
        )}
        <div style={{ padding: "12px 16px 16px" }}><Note>{slash?.note}</Note></div>
      </Section>
    </div>
  );
}

function DisputeRecord({ channelId }: { channelId: string }) {
  const q = useLoad(() => getDispute(channelId), channelId);
  const d = q.data;
  if (q.notFound) return <Section><DetailHeader back={{ to: href("verification"), label: "Back to disputes" }} title="Dispute record" id={channelId} /><EmptyState title="No dispute for this session" text="The chain records no dispute over this session in the indexed range." /></Section>;
  if (q.error && !d) return <Section><EmptyState title="Could not load this dispute record" text={q.error} /></Section>;
  if (!d) return <Section><EmptyState title="Loading…" text="" /></Section>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <DetailHeader back={{ to: href("verification"), label: "Back to disputes" }} title="Dispute record" id={channelId} idTo={href("sessions", channelId)} />
      <Section title="Disputes">
        <ResponsiveTable primaryColumn={1}>
          <thead><tr><th style={th}>Opened</th><th style={th}>Challenger</th><th style={th}>Contested turn</th><th style={th}>Status</th><th style={thNum}>Bisections</th><th style={th}>Resolved</th></tr></thead>
          <tbody>{d.disputes.map((x: Dispute, n: number) => <tr key={n}><td style={tdMono}>{int(x.opened_height)}</td><td style={td}><Addr address={x.challenger} /></td><td style={td}>{x.contested_turn ?? "—"}</td><td style={td}><Status s={x.status} /></td><td style={tdNum}>{int(x.bisections)}</td><td style={tdMono}>{x.resolved_height === null ? "not yet" : int(x.resolved_height)}</td></tr>)}</tbody>
        </ResponsiveTable>
      </Section>
      <Section title="Dispute events on chain" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>oldest first</span>}>
        <ResponsiveTable primaryColumn={1}>
          <thead><tr><th style={th}>Evidence</th><th style={th}>Event</th><th style={th}>Fields</th></tr></thead>
          <tbody>{d.events.map((e) => <tr key={e.evidence}><td style={tdMono}><Evidence locator={e.evidence} /></td><td style={td}><a href={href("events") + `?section=${encodeURIComponent(e.section)}&method=${encodeURIComponent(e.method)}`} style={{ color: "var(--brand)", textDecoration: "none", font: `500 13px/1.45 ui-monospace, monospace` }}>{e.section}.{e.method}</a></td><td style={{ ...td, minWidth: 220 }}><Json value={e.data} label={`${Object.keys(e.data ?? {}).length} fields`} /></td></tr>)}</tbody>
        </ResponsiveTable>
      </Section>
    </div>
  );
}
