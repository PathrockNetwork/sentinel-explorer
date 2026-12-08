/**
 * Models: advertised catalog as observed — reconciled from signed offers and
 * the gateway catalog. Not every registered model is served, and this catalog
 * is not the whole network.
 */
import { usePolling } from "../usePolling";
import { EmptyState, Section } from "../components/ui";
import { ResponsiveTable } from "../components/ResponsiveTable";
import { middle } from "../lib";
import { getModels, type Model } from "../api";

export function Models({ live }: { live: boolean }) {
  const page = usePolling(getModels, live, 10_000, "models");
  const rows: Model[] = page.data?.models ?? [];
  return (
    <Section title="Models" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>advertised coverage as observed</span>}>
      {rows.length === 0 ? (
        <EmptyState title="No models observed yet" text="Model records appear as signed offers and catalog snapshots are collected." dashed />
      ) : (
        <ResponsiveTable primaryColumn={0}>
          <thead>
            <tr><th>Model hash</th><th>Name</th><th>Precision</th><th>Providers</th><th>Live offers</th><th>First seen</th></tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.model_hash}>
                <td title={m.model_hash} style={{ font: "500 13px/1 ui-monospace, monospace", color: "var(--tx)" }}>{middle(m.model_hash, 10, 8)}</td>
                <td>{m.name ?? <span style={{ color: "var(--tx3)" }}>unnamed</span>}</td>
                <td>{m.precision ?? "—"}</td>
                <td>{m.providers_advertising ?? 0}</td>
                <td>{m.live_offers ?? 0}</td>
                <td>{new Date(m.first_seen_at).toLocaleDateString()}</td>
              </tr>
            ))}
          </tbody>
        </ResponsiveTable>
      )}
      <div style={{ padding: "12px 16px 14px", font: "400 12px/1.5 sans-serif", color: "var(--tx3)" }}>
        The catalog lists models observed through offers and the gateway — it does not claim every registered model is currently served, or that it covers the network.
      </div>
    </Section>
  );
}