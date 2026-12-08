/**
 * Miners (compute providers): registered identity, declarations, calibration
 * records, observed offer activity and settlement history. Statuses
 * distinguish populations — seen / advertising / settling — they are not
 * ranks, and declared hardware is a claim, not verified utilization.
 */
import { useEffect, useState } from "react";
import { usePolling } from "../usePolling";
import { EmptyState, Section, Chip } from "../components/ui";
import { ResponsiveTable } from "../components/ResponsiveTable";
import { fmt, middle } from "../lib";
import { getProvider, getProviders, type Channel, type Offer, type Provider, type ProviderView, type Settlement } from "../api";

const STATUS_TONES: Record<string, "ok" | "warn" | "brand" | "muted"> = {
  settling: "ok",
  advertising: "brand",
  registered: "warn",
  seen: "muted",
};

export function Providers({ live }: { live: boolean }) {
  const page = usePolling(getProviders, live, 10_000, "providers");
  const [open, setOpen] = useState<string | null>(() => addressFromHash());
  useEffect(() => {
    const onHash = () => setOpen(addressFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  if (open) return <ProviderDetail address={open} onBack={() => { window.location.hash = "#/providers"; setOpen(null); }} />;
  const rows: Provider[] = page.data?.providers ?? [];
  return (
    <Section title="Miners" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>ordered by observed settlements · different populations, not ranks</span>}>
      {rows.length === 0 ? (
        <EmptyState title="No providers indexed yet" text="Provider records appear as registration and settlement activity is indexed." dashed />
      ) : (
        <ResponsiveTable primaryColumn={0}>
          <thead>
            <tr><th>Miner</th><th>Status</th><th>Declared GPUs</th><th>Declared VRAM</th><th>Live offers</th><th>Settlements</th><th>First seen</th></tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.address}>
                <td>
                  <a href={`#/providers/${p.address}`} title={p.address} style={{ color: "var(--brand)", textDecoration: "none", font: "500 13px/1 ui-monospace, monospace" }}>
                    {middle(p.address, 8, 6)}
                  </a>
                </td>
                <td><Chip tone={STATUS_TONES[p.status] ?? "muted"}>{p.status}</Chip></td>
                <td>{p.declared_gpus ?? "—"}</td>
                <td>{p.declared_vram_gb != null ? `${p.declared_vram_gb} GB` : "—"}</td>
                <td>{p.live_offers ?? "—"}</td>
                <td>{fmt(p.settlement_count)}</td>
                <td>{p.first_seen_height != null ? `block ${fmt(p.first_seen_height)}` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </ResponsiveTable>
      )}
    </Section>
  );
}

function addressFromHash(): string | null {
  const m = window.location.hash.match(/^#\/providers\/(5[1-9A-HJ-NP-Za-km-z]{47})$/);
  return (m ? m[1] : null);
}

export function ProviderDetail({ address, onBack }: { address: string; onBack: () => void }) {
  const [data, setData] = useState<ProviderView | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    setData(null);
    setMissing(false);
    getProvider(address).then(setData).catch(() => setMissing(true));
  }, [address]);
  if (missing)
    return (
      <Section title="Miner">
        <EmptyState title="Not observed" text="This account has no indexed provider record." />
        <div style={{ padding: "0 16px 16px" }}><button type="button" onClick={onBack} style={{ cursor: "pointer" }}>← Back to miners</button></div>
      </Section>
    );
  if (!data) return <Section title="Miner"><EmptyState title="Loading…" text="" /></Section>;
  const p = data.provider;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <button type="button" onClick={onBack} style={{ cursor: "pointer" }}>← Back</button>
        <h2 style={{ margin: 0, font: "600 18px/1 ui-monospace, monospace" }}>{middle(address, 12, 8)}</h2>
        {p.status && <Chip tone={STATUS_TONES[p.status] ?? "muted"}>{p.status}</Chip>}
      </div>
      <Section title="Identity and declarations">
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "10px 24px", padding: 16 }}>
          {[
            ["First seen", p.first_seen_height != null ? `block ${fmt(p.first_seen_height)}` : "—"],
            ["Registered", p.registered_height != null ? `block ${fmt(p.registered_height)}` : "—"],
            ["Declared GPUs", p.declared_gpus != null ? String(p.declared_gpus) : "—"],
            ["Declared VRAM", p.declared_vram_gb != null ? `${p.declared_vram_gb} GB` : "—"],
            ["Calibration", p.calibration_height != null ? `block ${fmt(p.calibration_height)}` : "—"],
            ["Settlements", fmt(p.settlement_count)],
          ].map(([k, v]) => (
            <div key={k} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <span style={{ font: "600 11px/1 sans-serif", letterSpacing: ".06em", textTransform: "uppercase", color: "var(--tx3)" }}>{k}</span>
              <span style={{ font: "500 14px/1 ui-monospace, monospace", color: "var(--tx)" }}>{v}</span>
            </div>
          ))}
        </div>
        <div style={{ padding: "0 16px 14px", font: "400 12px/1.5 sans-serif", color: "var(--tx3)" }}>
          Hardware declarations and benchmark capacity are claims, not verified utilization and not live GPU usage.
        </div>
      </Section>
      <Section title={`Offers (${data.offers.length})`}>
        {data.offers.length === 0 ? (
          <EmptyState title="No offers observed" text="No signed offers collected for this miner." dashed />
        ) : (
          <ResponsiveTable primaryColumn={0}>
            <thead>
              <tr><th>Model</th><th>Signature</th><th>Expires</th><th>Source</th><th>Last seen</th></tr>
            </thead>
            <tbody>
              {data.offers.map((o: Offer) => (
                <tr key={o.id}>
                  <td title={o.model_hash ?? ""} style={{ font: "400 12px/1 ui-monospace, monospace", color: "var(--tx2)" }}>{o.model_hash ? middle(o.model_hash, 8, 6) : "—"}</td>
                  <td>
                    {o.signature_valid == null ? <span style={{ color: "var(--tx3)" }}>unverified</span> : <Chip tone={o.signature_valid ? "ok" : "bad"}>{o.signature_valid ? "valid" : "invalid"}</Chip>}
                  </td>
                  <td>{o.expires_at ? new Date(o.expires_at).toLocaleString() : "no expiry"}</td>
                  <td>{o.source}</td>
                  <td>{new Date(o.last_observed_at).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        )}
      </Section>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 12 }}>
        <Section title={`Channels (${data.channels.length})`}>
          {data.channels.length === 0 ? (
            <EmptyState title="No channels" text="No on-channel records for this miner." dashed />
          ) : (
            <ResponsiveTable primaryColumn={0}>
              <thead><tr><th>Channel</th><th>Payer</th><th>Escrow</th><th>Status</th></tr></thead>
              <tbody>
                {data.channels.map((c: Channel) => (
                  <tr key={c.channel_id}>
                    <td><a href={`#/channels/${c.channel_id}`} style={{ color: "var(--brand)", textDecoration: "none", font: "500 12px/1 ui-monospace, monospace" }}>{middle(c.channel_id, 6, 4)}</a></td>
                    <td style={{ font: "400 12px/1 ui-monospace, monospace", color: "var(--tx2)" }}>{c.payer ? middle(c.payer, 6, 4) : "—"}</td>
                    <td>{c.escrow_planck ?? "—"}</td>
                    <td>{c.status ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </ResponsiveTable>
          )}
        </Section>
        <Section title={`Settlements (${data.settlements.length})`}>
          {data.settlements.length === 0 ? (
            <EmptyState title="No settlements" text="No payments or refunds recorded for this miner." dashed />
          ) : (
            <ResponsiveTable primaryColumn={0}>
              <thead><tr><th>Kind</th><th>Amount (planck)</th><th>Block</th></tr></thead>
              <tbody>
                {data.settlements.map((s: Settlement) => (
                  <tr key={s.id ?? `${s.channel_id}:${s.height}`}>
                    <td>{s.kind}</td>
                    <td>{s.amount_planck}</td>
                    <td>{fmt(s.height)}</td>
                  </tr>
                ))}
              </tbody>
            </ResponsiveTable>
          )}
        </Section>
      </div>
    </div>
  );
}