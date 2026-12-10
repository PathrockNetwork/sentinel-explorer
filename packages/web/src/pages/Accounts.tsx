/**
 * Accounts directory: signing keys observed in the raw window, busiest first.
 * A key may be a delegated session key or a one-off key — this directory is
 * not a count of agents or users.
 */
import { useEffect, useState } from "react";
import { ResponsiveTable } from "../components/ResponsiveTable";
import { EmptyState, Section } from "../components/ui";
import { Addr, Note, Status, th, thNum, td, tdMono, tdNum } from "../components/pieces";
import "./accounts.css";
import { getAccountsList } from "../api";
import { useLive } from "../useLive";
import { href, useRoute } from "../useRoute";
import { int } from "../format";

const PREFIX = /^5[1-9A-HJ-NP-Za-km-z]{1,47}$/;

export function Accounts({ live }: { live: boolean }) {
  const route = useRoute();
  const [draft, setDraft] = useState(route.query.get("q") ?? "");
  const q = route.query.get("q") ?? undefined;
  useEffect(() => setDraft(q ?? ""), [q]);
  const setQuery = (value: string) => {
    const v = value.trim();
    window.location.hash = href("accounts") + (PREFIX.test(v) ? `?q=${encodeURIComponent(v)}` : "");
  };
  const page = useLive(() => getAccountsList({ limit: 25, q }), [q], live, 60_000, `accounts:${q ?? ""}`);
  const d = page.data;
  const rows = d?.accounts ?? [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <form className="account-search" onSubmit={event => { event.preventDefault(); setQuery(draft); }}>
          <input type="search" pattern="5[1-9A-HJ-NP-Za-km-z]{1,47}" title="Enter at least two characters of a FLOP SS58 address, starting with 5."
            aria-label="Search by SS58 address prefix" placeholder="Search by SS58 address prefix…" value={draft} spellCheck={false}
            onChange={(e) => { setDraft(e.target.value); if (q && !e.target.value) setQuery(""); }}
            style={{ height: 34, padding: "0 10px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--panel)", color: "var(--tx)", font: "400 13px/1 ui-monospace, monospace", minWidth: 0 }}
          />
          <button type="submit">Search</button>
        </form>
        {q && (
          <span style={{ display: "flex", alignItems: "center", gap: 8, font: "400 13px/1 sans-serif", color: "var(--tx2)" }}>
            prefix <span title={q} style={{ font: "500 13px/1 ui-monospace, monospace", color: "var(--brand)" }}>{q.length > 18 ? q.slice(0, 10) + "…" + q.slice(-6) : q + "…"}</span>
            <a href={href("accounts")} style={{ color: "var(--tx3)", textDecoration: "none" }}>clear</a>
          </span>
        )}
        <span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)", marginLeft: "auto" }}>
          {d ? `${int(d.total)} signing keys in the raw window` : ""}
        </span>
      </div>
      <Section title="Accounts" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>busiest first · raw window</span>}>
        {page.error ? (
          <div className="account-notice" role="alert">Accounts unavailable. {page.error} <button onClick={page.refresh}>Retry</button></div>
        ) : !d ? (
          <p className="account-notice" role="status">Loading signing accounts…</p>
        ) : d && rows.length === 0 ? (
          <EmptyState title="No accounts match" text={q ? "No signing key with this prefix was observed in the raw window." : "The indexer is starting."} />
        ) : (
          <ResponsiveTable primaryColumn={0}>
            <thead><tr><th style={th}>Address</th><th style={thNum}>Extrinsics</th><th style={th}>First seen</th><th style={th}>Last seen</th><th style={th}>Miner</th></tr></thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.address}>
                  <td style={td}><Addr address={a.address} to={href("account", a.address)} head={10} tail={8} /></td>
                  <td style={tdNum}>{int(a.extrinsics)}</td>
                  <td style={tdMono}>{a.first_height === null ? "—" : int(a.first_height)}</td>
                  <td style={tdMono}>{a.last_height === null ? "—" : int(a.last_height)}</td>
                  <td style={td}><Status s={a.miner ? "active" : "muted"} label={a.miner ? "miner" : "—"} /></td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        )}
      </Section>
      <Note>{d?.note}</Note>
    </div>
  );
}
