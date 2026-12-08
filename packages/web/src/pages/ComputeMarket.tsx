/**
 * Compute market: measured coverage of signed offers. Counts are what this
 * explorer observed — a lower bound on the market, not the network's size.
 * A signed offer proves its signer committed to those terms; nothing more.
 */
import { usePolling } from "../usePolling";
import { EmptyState, Section, Chip } from "../components/ui";
import { ResponsiveTable } from "../components/ResponsiveTable";
import { Timestamp } from "../components/Timestamp";
import { fmt, middle } from "../lib";
import { getMarket, type MarketCoverage } from "../api";

export function ComputeMarket({ live }: { live: boolean }) {
  const page = usePolling(getMarket, live, 6_000, "market");
  const coverage: MarketCoverage | null = page.data?.coverage ?? null;
  const offers = page.data?.offers ?? [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {coverage && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }}>
          {[
            ["Offers collected", coverage.offers_seen, "distinct signed offers ever seen"],
            ["Live offers", coverage.offers_live, "not expired as of now"],
            ["Providers advertising", coverage.providers_advertising, "seen with ≥ 1 offer"],
            ["Models advertised", coverage.models_advertised, "distinct model hashes in offers"],
            ["Providers seen", coverage.providers_seen, "any provider record"],
            ["Providers settling", coverage.providers_settling, "≥ 1 recorded settlement"],
            ["Channels opened", coverage.channels_opened, "on-chain channel records"],
          ].map(([label, value, hint]) => (
            <Section key={label as string} style={{ padding: 0 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: "14px 16px" }}>
                <span style={{ font: "600 11px/1 sans-serif", letterSpacing: ".06em", textTransform: "uppercase", color: "var(--tx3)" }}>{label as string}</span>
                <span style={{ font: "600 22px/1 ui-monospace, monospace", color: "var(--tx)" }}>{fmt(value as number)}</span>
                <span style={{ font: "400 12px/1.4 sans-serif", color: "var(--tx3)" }}>{hint as string}</span>
              </div>
            </Section>
          ))}
        </div>
      )}

      <Section
        title="Signed offers"
        aside={
          <span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>
            {coverage?.last_offer_observed_at ? `last observed ${new Date(coverage.last_offer_observed_at).toLocaleString()}` : "no offers observed yet"}
          </span>
        }
      >
        {offers.length === 0 ? (
          <EmptyState
            title="No offers collected yet"
            text="Signed compute offers are an off-chain source collected by Sentinel. Once the collector runs, observed offers — with their raw payloads and signature-validation state — appear here. Nothing here ever claims the full market."
            dashed
          />
        ) : (
          <ResponsiveTable primaryColumn={0}>
            <thead>
              <tr><th>Provider</th><th>Model</th><th>Signature</th><th>Expires</th><th>Source</th><th>Last seen</th></tr>
            </thead>
            <tbody>
              {offers.map((o) => (
                <tr key={o.id}>
                  <td>
                    <a href={`#/providers/${o.provider}`} title={o.provider} style={{ color: "var(--brand)", textDecoration: "none", font: "500 13px/1 ui-monospace, monospace" }}>
                      {middle(o.provider, 8, 6)}
                    </a>
                  </td>
                  <td title={o.model_hash ?? ""} style={{ font: "400 12px/1 ui-monospace, monospace", color: "var(--tx2)" }}>
                    {o.model_hash ? middle(o.model_hash, 8, 6) : "—"}
                  </td>
                  <td>
                    {o.signature_valid == null ? (
                      <span style={{ color: "var(--tx3)" }}>unverified</span>
                    ) : (
                      <Chip tone={o.signature_valid ? "ok" : "bad"}>{o.signature_valid ? "valid" : "invalid"}</Chip>
                    )}
                  </td>
                  <td>{o.expires_at ? <Timestamp value={o.expires_at} /> : <span style={{ color: "var(--tx3)" }}>no expiry</span>}</td>
                  <td>{o.source}</td>
                  <td><Timestamp value={o.last_observed_at} /></td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        )}
      </Section>

      <span style={{ font: "400 12px/1.5 sans-serif", color: "var(--tx3)" }}>
        A signed offer proves that its signer committed to the offer's contents. It does not prove the stated hardware is present, that the model is served now, or that a future request will succeed. Coverage counts are observations by this explorer, never the network's size.
      </span>
    </div>
  );
}