/**
 * Compute channels — the observable economic lifecycle of an inference
 * session: opening, escrow, settlement, closure. Explicitly NOT the AI
 * execution trace: prompts and responses execute off-chain and are not here.
 * Escrow is locked value, not spend.
 */
import { useEffect, useState } from "react";
import { usePolling } from "../usePolling";
import { EmptyState, Section, Chip } from "../components/ui";
import { ResponsiveTable } from "../components/ResponsiveTable";
import { fmt, middle, flop } from "../lib";
import { getChannel, getChannels, type Channel, type Settlement } from "../api";

const STATUS_TONES: Record<string, "ok" | "warn" | "bad" | "muted"> = {
  open: "warn",
  settled: "ok",
  refunded: "muted",
  expired: "bad",
};

export function Channels({ live }: { live: boolean }) {
  const page = usePolling(getChannels, live, 6_000, "channels");
  const [open, setOpen] = useState<string | null>(() => idFromHash());
  useEffect(() => {
    const onHash = () => setOpen(idFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  if (open) return <ChannelDetail id={open} onBack={() => { window.location.hash = "#/channels"; setOpen(null); }} />;
  const rows: Channel[] = page.data?.channels ?? [];
  return (
    <Section title="Channels" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>newest opened first · on-chain records only</span>}>
      {rows.length === 0 ? (
        <EmptyState title="No channels indexed yet" text="Channel records appear as compute-channel events are indexed." dashed />
      ) : (
        <ResponsiveTable primaryColumn={0}>
          <thead>
            <tr><th>Channel</th><th>Payer</th><th>Provider</th><th>Model</th><th>Escrow</th><th>Opened</th><th>Status</th></tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.channel_id}>
                <td>
                  <a href={`#/channels/${c.channel_id}`} title={c.channel_id} style={{ color: "var(--brand)", textDecoration: "none", font: "500 13px/1 ui-monospace, monospace" }}>
                    {middle(c.channel_id, 8, 6)}
                  </a>
                </td>
                <td title={c.payer ?? ""} style={{ font: "400 12px/1 ui-monospace, monospace", color: "var(--tx2)" }}>{c.payer ? middle(c.payer, 8, 6) : "—"}</td>
                <td title={c.provider ?? ""} style={{ font: "400 12px/1 ui-monospace, monospace", color: "var(--tx2)" }}>{c.provider ? middle(c.provider, 8, 6) : "—"}</td>
                <td title={c.model_hash ?? ""} style={{ font: "400 12px/1 ui-monospace, monospace", color: "var(--tx2)" }}>{c.model_hash ? middle(c.model_hash, 8, 6) : "—"}</td>
                <td>{c.escrow_planck != null ? flop(c.escrow_planck) : "—"}</td>
                <td>{c.opened_height != null ? fmt(c.opened_height) : "—"}</td>
                <td>{c.status ? <Chip tone={STATUS_TONES[c.status] ?? "muted"}>{c.status}</Chip> : "—"}</td>
              </tr>
            ))}
          </tbody>
        </ResponsiveTable>
      )}
    </Section>
  );
}

function idFromHash(): string | null {
  const m = window.location.hash.match(/^#\/channels\/(0x[0-9a-fA-F]{64})$/);
  return (m ? m[1].toLowerCase() : null);
}

export function ChannelDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const [data, setData] = useState<{ channel: Channel; settlements: Settlement[] } | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    setData(null);
    setMissing(false);
    getChannel(id)
      .then((r) => setData({ channel: r.channel, settlements: r.settlements }))
      .catch(() => setMissing(true));
  }, [id]);
  if (missing)
    return (
      <Section title="Channel">
        <EmptyState title="Not observed" text="This channel has no indexed record." />
        <div style={{ padding: "0 16px 16px" }}><button type="button" onClick={onBack} style={{ cursor: "pointer" }}>← Back to channels</button></div>
      </Section>
    );
  if (!data) return <Section title="Channel"><EmptyState title="Loading…" text="" /></Section>;
  const c = data.channel;
  const paid = data.settlements.filter((s) => s.kind === "payment").reduce((a, s) => a + BigInt(s.amount_planck), 0n);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <button type="button" onClick={onBack} style={{ cursor: "pointer" }}>← Back</button>
        <h2 style={{ margin: 0, font: "600 18px/1 sans-serif", fontFamily: "ui-monospace, monospace" }}>Channel {middle(c.channel_id, 10, 8)}</h2>
      </div>
      <Section title="Economic lifecycle">
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "10px 24px", padding: 16 }}>
          {[
            ["Payer", c.payer ? middle(c.payer, 10, 8) : "—"],
            ["Provider", c.provider ? middle(c.provider, 10, 8) : "—"],
            ["Model", c.model_hash ? middle(c.model_hash, 10, 8) : "—"],
            ["Escrow (locked)", c.escrow_planck != null ? flop(c.escrow_planck) : "—"],
            ["Settled payments", data.settlements.length ? flop(paid.toString()) : "—"],
            ["Opened", c.opened_height != null ? `block ${fmt(c.opened_height)}` : "—"],
            ["Closed", c.closed_height != null ? `block ${fmt(c.closed_height)}` : "—"],
            ["Status", c.status ?? "—"],
          ].map(([k, v]) => (
            <div key={k} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <span style={{ font: "600 11px/1 sans-serif", letterSpacing: ".06em", textTransform: "uppercase", color: "var(--tx3)" }}>{k}</span>
              <span style={{ font: "500 14px/1 ui-monospace, monospace", color: "var(--tx)" }}>{v}</span>
            </div>
          ))}
        </div>
        <div style={{ padding: "0 16px 14px", font: "400 12px/1.5 sans-serif", color: "var(--tx3)" }}>
          Escrow is locked value, not spend — payments appear below. Inference turns execute off-chain; this is the on-chain economic record, not the AI trace.
        </div>
      </Section>
      <Section title={`Settlements (${data.settlements.length})`}>
        {data.settlements.length === 0 ? (
          <EmptyState title="No settlements recorded" text="No payments or refunds have been indexed for this channel." dashed />
        ) : (
          <ResponsiveTable primaryColumn={0}>
            <thead>
              <tr><th>Kind</th><th>Amount</th><th>Block</th><th>Recording event</th></tr>
            </thead>
            <tbody>
              {data.settlements.map((s) => (
                <tr key={s.id ?? `${s.channel_id}:${s.height}:${s.kind}`}>
                  <td><Chip tone={s.kind === "payment" ? "ok" : s.kind === "refund" ? "muted" : "brand"}>{s.kind}</Chip></td>
                  <td>{flop(s.amount_planck)}</td>
                  <td>{fmt(s.height)}</td>
                  <td style={{ font: "400 12px/1 ui-monospace, monospace", color: "var(--tx2)" }}>{[s.section, s.method].filter(Boolean).join(".") || "—"}</td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        )}
      </Section>
    </div>
  );
}