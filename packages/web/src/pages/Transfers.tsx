/**
 * Balance transfers inside the raw window — across the chain, or filtered to
 * one account via ?address=. Escrow and settlements are not transfers.
 */
import { useMemo, useState } from "react";
import { ResponsiveTable } from "../components/ResponsiveTable";
import { EmptyState, Section } from "../components/ui";
import { Addr, Note, th, thNum, td, tdMono, tdNum } from "../components/pieces";
import { getTransfers, type Transfer } from "../api";
import { useLive } from "../useLive";
import { href, useRoute } from "../useRoute";
import { compactFlop } from "../format";

const SS58 = /^5[1-9A-HJ-NP-Za-km-z]{47}$/;

export function Transfers({ live }: { live: boolean }) {
  const route = useRoute();
  const [draft, setDraft] = useState(route.query.get("address") ?? "");
  const address = route.query.get("address") ?? undefined;
  const setQuery = (value: string) => {
    window.location.hash = href("transfers") + (SS58.test(value.trim()) ? `?address=${encodeURIComponent(value.trim())}` : "");
  };
  const load = useMemo(
    () => () => getTransfers({ address: address && SS58.test(address) ? address : undefined, limit: 25 }),
    [address],
  );
  const page = useLive(load, [address], live, 5_000, `transfers:${address ?? ""}`);
  const rows = page.data?.transfers ?? [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <input
          aria-label="Filter by address" placeholder="Filter by SS58 address…" value={draft} spellCheck={false}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") setQuery(draft); }}
          style={{ height: 34, padding: "0 10px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--panel)", color: "var(--tx)", font: "400 13px/1 ui-monospace, monospace", minWidth: 260 }}
        />
        {address && (
          <span style={{ display: "flex", alignItems: "center", gap: 8, font: "400 13px/1 sans-serif", color: "var(--tx2)" }}>
            <Addr address={address} link={false} />
            <a href={href("transfers")} style={{ color: "var(--tx3)", textDecoration: "none" }}>clear</a>
          </span>
        )}
      </div>
      <Section title="Transfers" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>newest first · raw window</span>}>
        {page.error ? (
          <EmptyState title="Transfers unavailable" text={page.error} />
        ) : page.data && rows.length === 0 ? (
          <EmptyState title="No transfers match" text={address ? "No transfer to or from this account in the raw window." : "No transfers indexed yet."} />
        ) : (
          <ResponsiveTable primaryColumn={1}>
            <thead><tr><th style={th}>Block</th><th style={th}>From</th><th style={th}>To</th><th style={thNum}>Amount</th></tr></thead>
            <tbody>
              {rows.map((t: Transfer) => (
                <tr key={`${t.height}:${t.event_index}`}>
                  <td style={tdMono}><a href={href("blocks", t.height)} style={{ color: "var(--tx)", textDecoration: "none" }}>{int(t.height)}</a></td>
                  <td style={td}><Addr address={t.from_address} /></td>
                  <td style={td}><Addr address={t.to_address} /></td>
                  <td style={tdNum}>{compactFlop(t.amount_planck)}</td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        )}
      </Section>
      <Note>{page.data?.note}</Note>
    </div>
  );
}

const int = (n: number | string | null | undefined) => (n === null || n === undefined ? "—" : Number(n).toLocaleString("en-US"));
