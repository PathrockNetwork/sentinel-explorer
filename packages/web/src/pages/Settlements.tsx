/**
 * Settlements: every value movement with its meaning, kept apart. Only
 * "payment to miner" is compute revenue; refunds return the payer's own
 * funds, burns and slashes destroy value, and fees are accounted, not revenue.
 */
import { ResponsiveTable } from "../components/ResponsiveTable";
import { EmptyState, Section } from "../components/ui";
import { Addr, Flop, Hash, Note, Tabs, Tile, th, thNum, td, tdMono, tdNum, tileGrid } from "../components/pieces";
import { getSettlements, type SettlementList } from "../api";
import { useLive } from "../useLive";
import { href, useRoute } from "../useRoute";
import { compactFlop, int, windowLabel } from "../format";

const ORDER = ["payment", "refund", "burn", "slash", "damages", "bounty", "bond_release", "forward_claim", "audit_fee_paid", "audit_fee_earmarked", "validator_fee_accrued"];

export function Settlements({ live }: { live: boolean }) {
  const route = useRoute();
  const kind = route.query.get("kind") ?? "all";
  const hours = Number(route.query.get("hours") ?? 24);
  const setQuery = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(route.query);
    for (const [k, v] of Object.entries(patch)) if (v === null || v === "" || v === "all") next.delete(k); else next.set(k, v);
    const s = next.toString();
    window.location.hash = `#/settlements${s ? `?${s}` : ""}`;
  };
  const page = useLive(() => getSettlements({ limit: 25, kind: kind === "all" ? undefined : kind, hours }), [kind, hours], live, 5_000, `settlements:${kind}:${hours}`);
  const d: SettlementList | null = page.data;
  const sums = d?.sums ?? {};
  const ordered = ORDER.filter((k) => sums[k]).map((k) => [k, sums[k]!] as const);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={tileGrid}>
        {ordered.map(([k, s]) => (
          <Tile key={k} label={s.label} value={compactFlop(s.planck)} hint={`${int(s.records)} records · ${windowLabel(d!.sums_window_hours)}${s.revenue ? " · the only compute revenue" : ""}`} definition={s.revenue ? "compute_revenue@1" : k === "refund" ? "refunded@1" : k === "burn" ? "burned@1" : k === "slash" ? "slashed@1" : undefined} />
        ))}
      </div>
      <Section title="Value movements" aside={<Tabs value={kind} onChange={(v) => setQuery({ kind: v })} options={[{ id: "all", label: "All kinds" }, ...ordered.map(([k, s]) => ({ id: k, label: s.label }))]} />}>
        {ordered.length === 0 && page.data ? (
          <EmptyState title="No value movements in the window" text="No settlement, refund, burn or slash has been recorded in the window." dashed />
        ) : page.error ? (
          <EmptyState title="Settlements unavailable" text={page.error} />
        ) : d && d.settlements.length === 0 ? (
          <EmptyState title="No movements match" text="No recorded value movement of this kind in the indexed range." />
        ) : (
          <ResponsiveTable primaryColumn={0}>
            <thead><tr><th style={th}>Kind</th><th style={th}>Session</th><th style={th}>Miner</th><th style={thNum}>Amount</th><th style={th}>Block</th></tr></thead>
            <tbody>
              {d?.settlements.map((s) => (
                <tr key={s.id}>
                  <td style={td}><span className={`chip ${s.kind === "payment" ? "chip-ok" : s.kind === "slash" ? "chip-bad" : "chip-muted"}`} title={`${s.method}.${s.field}`}>{d.kinds[s.kind]?.label ?? s.kind}</span></td>
                  <td style={tdMono}>{s.channel_id ? <Hash value={s.channel_id} to={href("sessions", s.channel_id)} head={8} tail={6} /> : <span style={{ color: "var(--tx3)" }}>no channel</span>}</td>
                  <td style={td}><Addr address={s.provider} to={s.provider ? href("miners", s.provider) : undefined} /></td>
                  <td style={tdNum}><Flop planck={s.amount_planck} /></td>
                  <td style={tdMono}><a href={href("blocks", s.height)} style={{ color: "var(--tx)", textDecoration: "none" }}>{int(s.height)}</a></td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        )}
        <div style={{ padding: "12px 16px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
          <Note label="Kept apart on purpose:">compute revenue sums only settlement payments to miners ({compactFlop(sums.payment?.planck ?? "0")} in the last {windowLabel(d?.sums_window_hours ?? 24)}). Escrow is locked value, refunds ({compactFlop(sums.refund?.planck ?? "0")}) return the payer's own funds, and burns, slashes, fees and rewards are reported separately.</Note>
          <details style={{ font: `400 13px/1.5 sans-serif`, color: "var(--tx3)" }}>
            <summary style={{ cursor: "pointer", color: "var(--brand)" }}>What every kind means</summary>
            <dl style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 16px", margin: "10px 0 0" }}>
              {Object.entries(d?.kinds ?? {}).map(([k, v]) => <span key={k} style={{ display: "contents" }}><dt style={{ color: "var(--tx2)", fontWeight: 600 }}>{v.label}{v.revenue ? " (revenue)" : ""}</dt><dd style={{ margin: 0 }}>{v.note}</dd></span>)}
            </dl>
          </details>
        </div>
      </Section>
    </div>
  );
}
