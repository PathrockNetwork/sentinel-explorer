/**
 * Extrinsics: newest-first decoded calls with section/method and signer
 * filters, plus an account panel when a signer is focused. A signed extrinsic
 * shows what was submitted — arguments are the decoded call, never a claim
 * about off-chain execution.
 */
import { useEffect, useMemo, useState } from "react";
import { usePolling } from "../usePolling";
import { EmptyState, Section, Chip } from "../components/ui";
import { ResponsiveTable } from "../components/ResponsiveTable";
import { Timestamp } from "../components/Timestamp";
import { fmt, middle } from "../lib";
import { getAccount, getExtrinsics, type AccountView, type Extrinsic } from "../api";

const params = () => new URLSearchParams(window.location.hash.split("?")[1] ?? "");

export function Extrinsics({ live }: { live: boolean }) {
  const [signer, setSigner] = useState<string | null>(() => (params().get("signer")));
  const [section, setSection] = useState<string | null>(() => params().get("section"));
  const [method, setMethod] = useState<string | null>(() => params().get("method"));
  useEffect(() => {
    const onHash = () => {
      setSigner(params().get("signer"));
      setSection(params().get("section"));
      setMethod(params().get("method"));
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const load = useMemo(
    () => () => getExtrinsics(25, { signer: signer ?? undefined, section: section ?? undefined, method: method ?? undefined }),
    [signer, section, method],
  );
  const page = usePolling(load, live, 4_000, `extrinsics:${signer ?? ""}:${section ?? ""}:${method ?? ""}`);
  // Poll the account panel only while a signer is focused.
  const loadAccount = useMemo(() => () => getAccount(signer ?? ""), [signer]);
  const account = usePolling(loadAccount, live && signer !== null, 10_000, `account:${signer ?? ""}`);
  const rows: Extrinsic[] = page.data?.extrinsics ?? [];
  const acct: AccountView | null = account.data ?? null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {(section || method || signer) && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span style={{ color: "var(--tx2)", font: "500 13px/1 sans-serif" }}>Filter:</span>
          {signer && <Chip tone="brand" title={signer}>account {middle(signer, 8, 6)}</Chip>}
          {(section || method) && <Chip tone="muted">{[section, method].filter(Boolean).join(".")}</Chip>}
          <a
            href="#/extrinsics"
            style={{ color: "var(--tx3)", font: "500 13px/1 sans-serif", textDecoration: "none" }}
            onClick={() => { setSigner(null); setSection(null); setMethod(null); }}
          >
            clear
          </a>
        </div>
      )}

      {acct && (
        <Section title={`Account ${middle(acct.account.address, 10, 8)}`}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "10px 20px", padding: 16 }}>
            {[
              ["Observed extrinsics", fmt(acct.activity.sent_capped) + (acct.activity.sent_capped >= acct.activity.count_cap ? "+" : "")],
              ["First seen", acct.account.first_seen_height != null ? `block ${fmt(acct.account.first_seen_height)}` : "—"],
              ["Last seen", acct.account.last_seen_height != null ? `block ${fmt(acct.account.last_seen_height)}` : "—"],
              ["Payer channels", fmt(acct.channels.payer_channels)],
              ["Provider channels", fmt(acct.channels.provider_channels)],
              ["Roles", (acct.account.roles ?? []).join(", ") || "inferred from activity"],
            ].map(([k, v]) => (
              <div key={k} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span style={{ font: "600 11px/1 sans-serif", letterSpacing: ".06em", textTransform: "uppercase", color: "var(--tx3)" }}>{k}</span>
                <span style={{ font: "500 14px/1 ui-monospace, monospace", color: "var(--tx)" }}>{v}</span>
              </div>
            ))}
          </div>
        </Section>
      )}

      <Section title="Extrinsics" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>newest first · decoded against runtime metadata</span>}>
        {rows.length === 0 ? (
          <EmptyState
            title="No extrinsics match"
            text={signer || section || method ? "Nothing indexed matches this filter." : "The indexer is starting; decoded finalized extrinsics appear here."}
          />
        ) : (
          <ResponsiveTable primaryColumn={0}>
            <thead>
              <tr><th>Block</th><th>Idx</th><th>Call</th><th>Signer</th><th>Time</th><th>Result</th></tr>
            </thead>
            <tbody>
              {rows.map((e) => (
                <tr key={`${e.height}:${e.ext_index}`}>
                  <td><a href={`#/blocks/${e.height}`} style={{ color: "var(--tx)", textDecoration: "none" }}>{fmt(e.height)}</a></td>
                  <td>{e.ext_index}</td>
                  <td>
                    <a href={`#/extrinsics?section=${e.section}&method=${e.method}`} style={{ color: "var(--brand)", textDecoration: "none", font: "500 13px/1 ui-monospace, monospace" }}>
                      {e.section}.{e.method}
                    </a>
                  </td>
                  <td>
                    {e.is_signed && e.signer ? (
                      <a href={`#/extrinsics?signer=${e.signer}`} title={e.signer} style={{ color: "var(--tx2)", textDecoration: "none", font: "400 12px/1 ui-monospace, monospace" }}>
                        {middle(e.signer, 8, 6)}
                      </a>
                    ) : (
                      <span style={{ color: "var(--tx3)" }}>inherent</span>
                    )}
                  </td>
                  <td>{e.time ? <Timestamp value={e.time} /> : "—"}</td>
                  <td>
                    {e.success == null ? <span style={{ color: "var(--tx3)" }}>unknown</span> : <Chip tone={e.success ? "ok" : "bad"}>{e.success ? "success" : "failed"}</Chip>}
                  </td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        )}
      </Section>
    </div>
  );
}