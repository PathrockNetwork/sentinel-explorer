/**
 * Decoded events: newest first, filterable by section/method. Data is the
 * metadata-derived decode of what was recorded on chain.
 */
import { useEffect, useMemo, useState } from "react";
import { usePolling } from "../usePolling";
import { EmptyState, Section } from "../components/ui";
import { ResponsiveTable } from "../components/ResponsiveTable";
import { Timestamp } from "../components/Timestamp";
import { fmt } from "../lib";
import { getEvents, type ChainEvent } from "../api";

const params = () => new URLSearchParams(window.location.hash.split("?")[1] ?? "");

export function Events({ live }: { live: boolean }) {
  const [section, setSection] = useState<string | null>(() => params().get("section"));
  const [method, setMethod] = useState<string | null>(() => params().get("method"));
  useEffect(() => {
    const onHash = () => {
      setSection(params().get("section"));
      setMethod(params().get("method"));
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const load = useMemo(
    () => () => getEvents(25, { section: section ?? undefined, method: method ?? undefined }),
    [section, method],
  );
  const page = usePolling(load, live, 4_000, `events:${section ?? ""}:${method ?? ""}`);
  const rows: ChainEvent[] = page.data?.events ?? [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {(section || method) && (
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ color: "var(--tx2)", font: "500 13px/1 sans-serif" }}>Filter:</span>
          <span style={{ font: "500 13px/1 ui-monospace, monospace", color: "var(--brand)" }}>{[section, method].filter(Boolean).join(".")}</span>
          <a href="#/events" style={{ color: "var(--tx3)", font: "500 13px/1 sans-serif", textDecoration: "none" }} onClick={() => { setSection(null); setMethod(null); }}>
            clear
          </a>
        </div>
      )}
      <Section title="Events" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>newest first · decoded against runtime metadata</span>}>
        {rows.length === 0 ? (
          <EmptyState
            title="No events match"
            text={section || method ? "Nothing indexed matches this filter." : "The indexer is starting; decoded finalized events appear here."}
          />
        ) : (
          <ResponsiveTable primaryColumn={0}>
            <thead>
              <tr><th>Block</th><th>#</th><th>Event</th><th>Phase</th><th>Extrinsic</th><th>Time</th></tr>
            </thead>
            <tbody>
              {rows.map((ev) => (
                <tr key={`${ev.height}:${ev.event_index}`}>
                  <td><a href={`#/blocks/${ev.height}`} style={{ color: "var(--tx)", textDecoration: "none" }}>{fmt(ev.height)}</a></td>
                  <td>{ev.event_index}</td>
                  <td>
                    <a href={`#/events?section=${ev.section}&method=${ev.method}`} style={{ color: "var(--brand)", textDecoration: "none", font: "500 13px/1 ui-monospace, monospace" }}>
                      {ev.section}.{ev.method}
                    </a>
                  </td>
                  <td>{ev.phase ?? "—"}</td>
                  <td>{ev.ext_index ?? "—"}</td>
                  <td>{ev.time ? <Timestamp value={ev.time} /> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        )}
      </Section>
    </div>
  );
}