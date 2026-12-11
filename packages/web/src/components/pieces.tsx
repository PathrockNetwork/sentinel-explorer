/**
 * Building blocks shared by every page, so the explorer presents evidence the
 * same way wherever it appears:
 *  - `Tile` shows a number next to the definition it was computed under;
 *  - `Note` shows what the API says about how a figure must (not) be read;
 *  - `Hash` / `Addr` truncate long identifiers but always link and copy whole;
 *  - `Status` colours a state by meaning (settled ≠ refunded ≠ voided);
 *  - `Json` shows decoded chain data as it is, never re-interpreted.
 */
import { useCallback, useState, type CSSProperties, type ReactNode } from "react";
import { Chip, CopyButton, TX, TX2, TX3, mono, sans } from "./ui";
import { copyText, flop, middle } from "../lib";
import { useMetricDefs } from "../metricDefs";
import { href } from "../useRoute";

/** Link to an account page unless the caller passes its own. */
export const accountHref = (address: string | null | undefined) => (address ? href("account", address) : undefined);

export function useCopy(): { copied: string | null; copy: (value: string) => void } {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = useCallback((value: string) => {
    void copyText(value);
    setCopied(value);
    setTimeout(() => setCopied((c) => (c === value ? null : c)), 2_000);
  }, []);
  return { copied, copy };
}

// ── table cells ─────────────────────────────────────────────────────────────

export const th: CSSProperties = {
  position: "sticky", top: 0, zIndex: 1, textAlign: "left", padding: "var(--record-cell-padding, 10px 12px)", whiteSpace: "nowrap",
  font: `600 11px/1.2 ${sans}`, letterSpacing: ".05em", textTransform: "uppercase", color: TX3,
  background: "var(--panel2)", borderBottom: "1px solid var(--line)",
};
export const thNum: CSSProperties = { ...th, textAlign: "right" };
export const td: CSSProperties = { padding: "var(--record-cell-padding, 10px 12px)", borderBottom: "1px solid var(--line)", font: `400 13px/1.45 ${sans}`, color: TX, verticalAlign: "top" };
export const tdMono: CSSProperties = { ...td, font: `400 12.5px/1.45 ${mono}` };
export const tdNum: CSSProperties = { ...td, font: `500 13px/1.45 ${mono}`, textAlign: "right", whiteSpace: "nowrap" };
export const dim: CSSProperties = { color: TX3 };

export const inputStyle: CSSProperties = {
  height: 34, padding: "0 10px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--panel)", color: TX,
  font: `400 13px ${sans}`, minWidth: 0,
};
export const selectStyle: CSSProperties = { ...inputStyle, paddingLeft: 8, cursor: "pointer" };
export const buttonStyle: CSSProperties = {
  height: 34, padding: "0 12px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--panel)", color: TX2,
  font: `600 13px/1 ${sans}`, cursor: "pointer", whiteSpace: "nowrap",
};

/** A tab-style filter whose selection lives in the hash query. */
export function Tabs<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { id: T; label: string; title?: string }[] }) {
  return (
    <div role="tablist" style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
      {options.map((o) => {
        const active = o.id === value;
        return (
          <button
            key={o.id} type="button" role="tab" aria-selected={active} title={o.title} onClick={() => onChange(o.id)}
            style={{
              ...buttonStyle, borderColor: active ? "var(--brand)" : "var(--line)", background: active ? "var(--brandSoft)" : "var(--panel)",
              color: active ? "var(--brand)" : TX2,
            }}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export const WINDOW_OPTIONS = [
  { id: "1", label: "1h" }, { id: "24", label: "24h" }, { id: "168", label: "7d" }, { id: "720", label: "30d" },
] as const;
export type WindowHours = (typeof WINDOW_OPTIONS)[number]["id"];

// ── figures ─────────────────────────────────────────────────────────────────

/** A number with the meaning it was computed under. */
export function Tile({ label, value, hint, definition, tone, title }: {
  label: string; value: ReactNode; hint?: ReactNode; definition?: string | null; tone?: "warn" | "bad" | "brand"; title?: string;
}) {
  const defs = useMetricDefs();
  const def = definition ? defs[definition] : undefined;
  // A sentence does not belong in a 24px figure: longer text gets the smaller size.
  const long = typeof value === "string" && value.length > 14;
  const tooltip = def
    ? `${def.label} (${definition})\n${def.description}${def.excludes ? `\nNot included: ${def.excludes}` : ""}`
    : title;
  return (
    <div
      title={tooltip}
      style={{
        padding: "var(--record-tile-padding, 14px 16px)", background: "var(--panel)", border: "1px solid var(--line)", borderRadius: 12, boxShadow: "var(--shadow)",
        display: "flex", flexDirection: "column", gap: "var(--record-tile-gap, 6px)", minWidth: 0,
      }}
    >
      <span style={{ display: "flex", alignItems: "baseline", gap: 6, flexWrap: "wrap", font: `600 12px/1.3 ${sans}`, letterSpacing: ".06em", textTransform: "uppercase", color: TX3 }}>
        {label}
        {definition && (
          <span
            aria-label={`How ${label.toLowerCase()} is defined`}
            style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 14, height: 14, borderRadius: "50%", border: "1px solid var(--brand)", color: "var(--brand)", font: `700 9px/1 ${sans}`, textTransform: "none", letterSpacing: 0, cursor: "help", flex: "none" }}
          >
            i
          </span>
        )}
      </span>
      <span style={{ font: `600 var(--record-value-size, ${long ? 17 : 24}px)/1.15 ${mono}`, color: tone === "warn" ? "var(--warn)" : tone === "bad" ? "var(--bad)" : tone === "brand" ? "var(--brand)" : TX, overflowWrap: "anywhere" }}>
        {value}
      </span>
      {hint && <span style={{ font: `400 12px/1.45 ${sans}`, color: TX3 }}>{hint}</span>}
    </div>
  );
}

export const tileGrid: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 12 };
export const pageStack: CSSProperties = { display: "flex", flexDirection: "column", gap: 16 };

/** Planck (an exact decimal string) rendered as FLOP; "—" when unknown. */
export const Flop = ({ planck, maxFraction = 4 }: { planck: string | null | undefined; maxFraction?: number }) => (
  <span style={{ font: `500 13px/1.45 ${mono}`, whiteSpace: "nowrap" }}>{flop(planck, maxFraction)}</span>
);

/** A label/value list for detail headers. */
export function Kv({ items }: { items: { k: string; v: ReactNode; title?: string }[] }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(var(--record-fact-width,230px),100%), 1fr))", gap: "var(--record-fact-gap, 12px 24px)", padding: "var(--record-fact-padding, 16px)" }}>
      {items.map((it) => (
        <div key={it.k} style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
          <span style={{ font: `600 11px/1.3 ${sans}`, letterSpacing: ".06em", textTransform: "uppercase", color: TX3 }}>{it.k}</span>
          <span style={{ font: `500 13.5px/1.45 ${mono}`, color: TX, overflowWrap: "anywhere" }} title={it.title}>{it.v}</span>
        </div>
      ))}
    </div>
  );
}

/** What the API says about how a figure must be read. Never hidden: it is part of the figure. */
export function Note({ children, tone = "info", label }: { children: ReactNode; tone?: "info" | "warn" | "bad"; label?: string }) {
  if (!children) return null;
  const color = tone === "warn" ? "var(--warn)" : tone === "bad" ? "var(--bad)" : "var(--brand)";
  return (
    <div
      role="note"
      style={{
        display: "flex", gap: 10, padding: "11px 14px", borderRadius: 10, fontSize: 13, lineHeight: 1.55,
        border: `1px solid ${tone === "info" ? "var(--line)" : color}`, background: tone === "warn" ? "var(--warnSoft)" : tone === "bad" ? "var(--badSoft)" : "var(--panel2)",
        color: TX2, font: `400 13px/1.55 ${sans}`,
      }}
    >
      <span aria-hidden="true" style={{ color, font: `700 14px/1.55 ${sans}` }}>{tone === "info" ? "i" : "!"}</span>
      <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
        {label && <b style={{ color, fontWeight: 600 }}>{label} </b>}
        {children}
      </span>
    </div>
  );
}

// ── identifiers ─────────────────────────────────────────────────────────────

/** A long identifier, truncated for reading but whole when linked or copied. */
export function Hash({ value, to, head = 10, tail = 8, monoFont = true, title }: {
  value: string | null | undefined; to?: string; head?: number; tail?: number; monoFont?: boolean; title?: string;
}) {
  const { copied, copy } = useCopy();
  if (!value) return <span style={dim}>—</span>;
  const short = middle(value, head, tail);
  const text = short === value ? value : <>
    <span className="hash-short">{short}</span>
    <span className="hash-fluid"><span>{value.slice(0, -tail)}</span><span>{value.slice(-tail)}</span></span>
  </>;
  const style: CSSProperties = { font: monoFont ? `500 13px/1.45 ${mono}` : `500 13px/1.45 ${sans}`, textDecoration: "none", overflowWrap: "anywhere" };
  return (
    <span className="hash-value" style={{ display: "inline-flex", alignItems: "center", gap: 2, maxWidth: "100%", verticalAlign: "middle" }}>
      {to ? <a href={to} title={title ?? value} style={{ ...style, color: "var(--brand)" }}>{text}</a> : <span title={title ?? value} style={{ ...style, color: TX2 }}>{text}</span>}
      <CopyButton value={value} copied={copied === value} onCopy={copy} size={18} />
    </span>
  );
}

/** An SS58 account: links to its page unless `link` is false. */
export const Addr = ({ address, link = true, to, head = 8, tail = 6 }: { address: string | null | undefined; link?: boolean; to?: string; head?: number; tail?: number }) => (
  <Hash value={address} to={to ?? (link ? accountHref(address) : undefined)} head={head} tail={tail} />
);

/** An explicit "not applicable / unknown" marker. */
export const Dash = ({ title }: { title?: string }) => <span style={dim} title={title}>—</span>;

const STATUS_TONES: Record<string, "ok" | "warn" | "bad" | "brand" | "muted"> = {
  settled: "ok", certificate_settled: "ok", forward_settled: "ok", live: "ok", up: "ok", active: "ok", verified: "ok", accepted: "ok", complete: "ok",
  open: "brand", settlement_posted: "brand", advertising: "brand", success: "brand",
  pending_ack: "warn", disputed: "warn", degraded: "warn", in_progress: "warn",
  refunded: "muted", consumed: "muted", expired: "muted", unobserved: "muted", dismissed: "muted", resolved: "muted", unregistered: "muted",
  voided: "bad", fraud_upheld: "bad", down: "bad", revoked: "bad", failed: "bad", blacklisted: "bad", invalid: "bad",
};

/** A state, coloured by meaning. */
export function Status({ s, label, title }: { s: string | null | undefined; label?: string; title?: string }) {
  if (!s) return <span style={dim}>—</span>;
  return <span title={title}><Chip tone={STATUS_TONES[s] ?? "muted"}>{label ?? s.replaceAll("_", " ")}</Chip></span>;
}

/** `true` / `false` / unknown, since a null is not a "no". */
export const YesNo = ({ v, yes = "yes", no = "no", title }: { v: boolean | null | undefined; yes?: string; no?: string; title?: string }) =>
  v === null || v === undefined ? (
    <span style={dim} title={title ?? "not known yet"}>unknown</span>
  ) : (
    <span style={{ color: v ? "var(--ok)" : TX3, font: `500 13px/1.45 ${sans}` }} title={title}>{v ? yes : no}</span>
  );

// ── decoded chain data ──────────────────────────────────────────────────────

const LIMIT = 6_000;

/** Decoded call arguments or event fields, as stored. Large integers appear as canonical hex. */
export function Json({ value, label = "decoded data", open = false }: { value: unknown; label?: string; open?: boolean }) {
  if (value === null || value === undefined) return <span style={dim}>—</span>;
  let text: string;
  try {
    text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  } catch {
    text = String(value);
  }
  const truncated = text.length > LIMIT;
  const { copied, copy } = useCopy();
  return (
    <details open={open} style={{ margin: 0 }}>
      <summary style={{ cursor: "pointer", font: `600 13px/1.4 ${sans}`, color: "var(--brand)", userSelect: "none" }}>{label}</summary>
      <div style={{ position: "relative", marginTop: 8 }}>
        <pre style={{ margin: 0, padding: 12, maxHeight: 420, overflow: "auto", borderRadius: 8, background: "var(--panel2)", border: "1px solid var(--line)", font: `400 12px/1.55 ${mono}`, color: TX2, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
          {truncated ? text.slice(0, LIMIT) : text}
          {truncated && "\n… truncated for display"}
        </pre>
        <span style={{ position: "absolute", top: 6, right: 6 }}>
          <CopyButton value={text} copied={copied === text} onCopy={copy} size={22} />
        </span>
      </div>
    </details>
  );
}

/** `section.method` as a filter link. */
export const Call = ({ section, method }: { section: string; method: string }) => (
  <a href={href("extrinsics") + `?section=${encodeURIComponent(section)}&method=${encodeURIComponent(method)}`} style={{ color: "var(--brand)", textDecoration: "none", font: `500 13px/1.45 ${mono}` }}>
    {section}.{method}
  </a>
);

/** An event of the compute pallets, linking to the matching event feed. */
export const EventKind = ({ section, method }: { section: string; method: string }) => (
  <a href={href("events") + `?section=${encodeURIComponent(section)}&method=${encodeURIComponent(method)}`} style={{ color: "var(--brand)", textDecoration: "none", font: `500 13px/1.45 ${mono}` }}>
    {section}.{method}
  </a>
);

/** A model hash with its registry or gateway name when known. */
export const ModelRef = ({ hash, name }: { hash: string | null | undefined; name?: string | null }) =>
  hash ? (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      {name ? <a href={href("models", hash)} style={{ color: "var(--brand)", textDecoration: "none", font: `500 13px/1.45 ${sans}` }}>{name}</a> : <Hash value={hash} to={href("models", hash)} />}
    </span>
  ) : (
    <span style={dim} title="The opening block that names the model is outside the indexed range">not attributed</span>
  );

/** A block height that links into the block page. */
export const Height = ({ height }: { height: number | null | undefined }) =>
  height === null || height === undefined ? <span style={dim}>—</span> : (
    <a href={href("blocks", height)} style={{ color: "var(--tx)", textDecoration: "none", font: `500 13px/1.45 ${mono}` }}>{height.toLocaleString("en-US")}</a>
  );

/** An evidence locator: `block:<height>:event:<index>` becomes a link to the block. */
export const Evidence = ({ locator }: { locator: string }) => {
  const m = locator.match(/^block:(\d+):event:(\d+)$/);
  return m ? (
    <a href={href("blocks", m[1])} title={`Block ${m[1]}, event ${m[2]}: open the block to see the event in context`} style={{ color: TX2, textDecoration: "none", font: `400 12px/1.45 ${mono}` }}>
      block {Number(m[1]).toLocaleString("en-US")} · event {m[2]}
    </a>
  ) : (
    <span style={{ font: `400 12px/1.45 ${mono}`, color: TX2, overflowWrap: "anywhere" }}>{locator}</span>
  );
};

/** Local date and time, with the ISO instant on hover. */
export const When = ({ iso }: { iso: string | null | undefined }) => {
  if (!iso) return <span style={dim}>—</span>;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return <span style={dim}>—</span>;
  return <span title={d.toISOString()} style={{ whiteSpace: "nowrap", font: `400 12.5px/1.45 ${mono}`, color: TX2 }}>{d.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "medium" })}</span>;
};

export const none = <span style={dim}>—</span>;

// ── detail-page scaffolding ─────────────────────────────────────────────────

/** "← Back to …" for a detail view above a list. */
export const BackLink = ({ to, label }: { to: string; label: string }) => (
  <a href={to} style={{ display: "inline-flex", alignItems: "center", gap: 6, color: TX2, textDecoration: "none", font: `600 13px/1 ${sans}` }}>← {label}</a>
);

/** A detail view's heading: back link, title, whole identifier, status chips. */
export function DetailHeader({ back, title, id, idTo, children }: { back: { to: string; label: string }; title: string; id: string | null | undefined; idTo?: string; children?: ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <BackLink to={back.to} label={back.label} />
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <h2 style={{ margin: 0, font: `600 20px/1.2 ${sans}`, color: TX }}>{title}</h2>
        {children}
      </div>
      {id && <Hash value={id} to={idTo} head={id.startsWith("0x") ? 18 : 14} tail={id.startsWith("0x") ? 14 : 10} />}
    </div>
  );
}

/** A block of raw text (a report body) that keeps its line breaks. */
export const Prose = ({ text }: { text: string }) => (
  <div style={{ padding: 16, font: `400 14px/1.65 ${sans}`, color: TX, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{text}</div>
);
