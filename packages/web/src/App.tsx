/**
 * Shell: sidebar, header, state banner, page routing and footer.
 * Routes live in the hash: the first segment is the page, later segments
 * identify a record (#/sessions/0x…), and a query string carries filters.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useDashboard } from "./useDashboard";
import { Overview } from "./pages/Overview";
import { Offers } from "./pages/Offers";
import { Miners } from "./pages/Miners";
import { Models } from "./pages/Models";
import { Sessions } from "./pages/Sessions";
import { Settlements } from "./pages/Settlements";
import { Blocks } from "./pages/Blocks";
import { Extrinsics } from "./pages/Extrinsics";
import { Events } from "./pages/Events";
import { Transfers } from "./pages/Transfers";
import { Account } from "./pages/Account";
import { Accounts } from "./pages/Accounts";
import { Validators, Agents } from "./pages/Participants";
import { Rewards, Vouchers } from "./pages/Economy";
import { Verification } from "./pages/Verification";
import { Observatory } from "./pages/Observatory";
import { Reports } from "./pages/Reports";
import { ExplorerIcon, FlopWordmark, type ExplorerIconName } from "./components/ExplorerBrand";
import { ApiDocs } from "./pages/ApiDocs";
import { Settings } from "./pages/Settings";
import { DirectRpc } from "./pages/DirectRpc";
import { RpcDirectory } from "./pages/RpcDirectory";
import { search as apiSearch } from "./api";
import { OK, TX, TX2, sans } from "./components/ui";
import { EndpointSwitcher } from "./components/EndpointSwitcher";
import { copyText } from "./lib";
import { useAppearance } from "./appearance";
import { Sidebar, NAV, type PageId } from "./components/Sidebar";
import { href, readRoute } from "./useRoute";

export type Theme = "dark" | "light" | "system";

const TITLES: Record<PageId, string> = {
  overview: "Network overview",
  blocks: "Blocks",
  extrinsics: "Extrinsics",
  events: "Events",
  transfers: "Transfers",
  offers: "Offers",
  miners: "Miners",
  models: "Models",
  sessions: "Sessions",
  settlements: "Settlements",
  accounts: "Accounts",
  validators: "Validators",
  agents: "Agents",
  rewards: "Rewards & subsidies",
  vouchers: "Vouchers",
  observatory: "Observatory",
  verification: "Disputes & slashing",
  reports: "Reports",
  api: "API Reference",
  rpc: "RPC Console",
  endpoints: "Endpoints",
  settings: "Settings",
  account: "Account",
};

const RECORD_PAGES = new Set<PageId>(["accounts", "account", "rewards", "vouchers", "observatory", "verification", "reports"]);

const HEADING_ICONS: Partial<Record<PageId, ExplorerIconName>> = {
  models: "block", sessions: "layers", settlements: "transfer", validators: "shield", agents: "user",
};

const SUBTITLES: Record<PageId, string> = {
  overview: "Key stats, latest finalized blocks and extrinsics, and compute health for the FLOP network — decentralized compute for AI agents.",
  blocks: "Finalized blocks with their decoded extrinsics and events.",
  extrinsics: "Decoded finalized calls, filterable by call and signer.",
  events: "Decoded finalized events, filterable by section and method.",
  transfers: "Balance transfers between accounts inside the raw window.",
  offers: "Signed compute offers with their terms. A signature proves the miner signed these terms — nothing more.",
  miners: "Compute providers: registration, calibration and observed activity. Populations, not ranks.",
  models: "The registry record, the gateway catalog, and the demand this explorer indexed.",
  sessions: "The economic lifecycle of inference sessions on chain. Not the AI execution trace.",
  settlements: "Every value movement with its meaning. Only payments to miners are compute revenue.",
  accounts: "Signing keys observed in the raw window — not a count of agents.",
  validators: "The staking registry and the consensus set, as read from chain storage.",
  agents: "Declared on-chain identities, their owners and recorded activity.",
  rewards: "Block rewards, staking distributions and subsidies as recorded on chain.",
  vouchers: "Observed issuance of the campaign's instruments. A record, not an eligibility decision.",
  observatory: "Service health from our own probes, and what each source said, when.",
  verification: "Disputes over a session's work, and slashing across scopes.",
  reports: "Evidence-linked reports. Deterministic signals and analysis are kept distinct.",
  api: "Read the indexed data: every endpoint, with live responses from this deployment.",
  rpc: "Query FLOP's JSON-RPC: relayed read-only for the explorer's own endpoints, direct from your browser for any other.",
  endpoints: "RPC endpoints and network health.",
  settings: "Configure the explorer and its data display.",
  account: "Balances, observed roles and activity of one account.",
};

const VALID_PAGES = new Set<string>(NAV.map((n) => n.id));

function pageFromLocation(): PageId {
  const first = readRoute().segments[0] ?? "";
  return (VALID_PAGES.has(first) ? first : "overview") as PageId;
}

export default function App() {
  const appearance = useAppearance();
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      const stored = localStorage.getItem("sentinel-explorer-theme");
      return stored === "dark" || stored === "light" || stored === "system" ? stored : "dark";
    } catch {
      return "dark";
    }
  });
  const [systemTheme, setSystemTheme] = useState<"dark" | "light">(() =>
    window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark",
  );
  const [page, setPage] = useState<PageId>(pageFromLocation);
  const [live, setLive] = useState(true);
  const [copied, setCopied] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  /** True when the deployed bundle differs from the one this tab runs. */
  const [stale, setStale] = useState(false);
  const [search, setSearch] = useState("");
  const [searchError, setSearchError] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const closeNavigation = useCallback(() => setMobileNavOpen(false), []);

  // A long-lived tab keeps executing the JS it loaded. Poll the deployed
  // bundle name and offer a reload when they diverge.
  useEffect(() => {
    const mine = document.querySelector('script[src*="assets/index-"]')?.getAttribute("src") ?? "";
    const check = () =>
      fetch("/api/v1/version")
        .then((r) => r.json())
        .then((v: { web: string | null }) => {
          if (v.web && !mine.includes(v.web)) setStale(true);
        })
        .catch(() => {});
    void check();
    const id = setInterval(check, 60_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem("sentinel-explorer-theme", theme);
    } catch {
      /* Theme remains usable without storage. */
    }
  }, [theme]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const sync = () => setSystemTheme(media.matches ? "light" : "dark");
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  const headingIcon = HEADING_ICONS[page];
  const appliedTheme = theme === "system" ? systemTheme : theme;

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [page]);

  useEffect(() => {
    const onHash = () => {
      setPage(pageFromLocation());
      setMobileNavOpen(false);
      setMobileSearchOpen(false);
      // A second segment is a record page: a deep link into a session or block starts at its top too.
      if (readRoute().segments.length > 1) requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "instant" }));
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setMobileNavOpen(false);
        if (window.matchMedia("(max-width: 920px)").matches) setMobileSearchOpen(true);
        requestAnimationFrame(() => searchRef.current?.focus());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Keep the off-canvas navigation modal on touch devices: the document must
  // not continue moving underneath it, and Escape should close it.
  useEffect(() => {
    if (!mobileNavOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const main = mainRef.current;
    if (main) main.inert = true;
    const desktop = window.matchMedia("(min-width: 921px)");
    const onResize = () => {
      if (desktop.matches) closeNavigation();
    };
    desktop.addEventListener("change", onResize);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileNavOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      if (main) main.inert = false;
      desktop.removeEventListener("change", onResize);
      window.removeEventListener("keydown", onKey);
    };
  }, [mobileNavOpen, closeNavigation]);

  useEffect(() => {
    if (!mobileSearchOpen || mobileNavOpen) return;
    const frame = requestAnimationFrame(() => searchRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [mobileSearchOpen, mobileNavOpen]);

  const go = useCallback((id: PageId) => {
    window.location.hash = `/${id}`;
    setPage(id);
  }, []);

  const d = useDashboard({ live });
  const chainName = d.config?.chain.name ?? "FLOP Testnet";

  const onCopy = useCallback((value: string) => {
    void copyText(value);
    setCopied(value);
    setTimeout(() => setCopied((c) => (c === value ? null : c)), 2_600);
  }, []);

  const submitSearch = (text: string) => {
    setSearchError("");
    apiSearch(text)
      .then((r) => {
        const [a, b] = r.id.split(".");
        window.location.hash =
          r.type === "block" ? href("blocks", r.id)
          : r.type === "extrinsic" ? href("extrinsics", ...r.id.split(":"))
          : r.type === "account" ? href("account", r.id)
          : r.type === "channel" ? href("sessions", r.id)
          : r.type === "offer" ? href("offers", r.id)
          : r.type === "model" ? href("models", r.id)
          : r.type === "agent" ? `${href("agents")}?q=${encodeURIComponent(r.id)}`
          : r.type === "event" ? `${href("events")}?section=${encodeURIComponent(a ?? "")}&method=${encodeURIComponent(b ?? "")}`
          : `${href("extrinsics")}?section=${encodeURIComponent(a ?? "")}&method=${encodeURIComponent(b ?? "")}`;
        setSearch("");
        setMobileSearchOpen(false);
      })
      .catch((e: unknown) => setSearchError(e instanceof Error ? e.message : "No match found. Check the block height, hash, address or call."));
  };

  return (
    <div
      className="explorer-app"
      data-theme={appliedTheme}
      data-density={appearance.density}
      data-reduce-motion={appearance.reduceMotion}
      data-code-size={appearance.codeSize}
      style={{ background: "var(--canvas)", color: TX, minHeight: "100vh", fontVariantNumeric: "tabular-nums", paddingBottom: 8 }}
    >
      <div className="shell">
        <Sidebar page={page} go={go} mobileOpen={mobileNavOpen} onNavigate={closeNavigation} />
        {mobileNavOpen && <button className="mobile-nav-scrim" type="button" tabIndex={-1} aria-label="Close navigation" onClick={() => setMobileNavOpen(false)} />}

        <main ref={mainRef} className={RECORD_PAGES.has(page) ? "main-content record-page" : "main-content"} style={{ flex: 1, minWidth: 0, padding: "0 28px 12px", display: "flex", flexDirection: "column" }}>
          <header className="topbar" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 24, padding: "20px 0 18px" }}>
            <div className="mobile-header-brand" aria-label="FLOP Explorer by Pathrock Network">
              <FlopWordmark />
              <div><span>EXPLORER</span><small>by Pathrock Network</small></div>
            </div>
            <form
              className={`global-search${mobileSearchOpen ? " mobile-search-open" : ""}`}
              onSubmit={(e) => {
                e.preventDefault();
                const q = search.trim();
                if (q) submitSearch(q);
              }}
            >
              <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="8.5" cy="8.5" r="5.5" /><path d="m13 13 4 4" /></svg>
              <input ref={searchRef} value={search} onChange={(e) => { setSearch(e.target.value); setSearchError(""); }} placeholder="Search height, hash, address, height:index, section.method…" aria-label="Search the network" aria-invalid={!!searchError} aria-describedby={searchError ? "network-search-error" : undefined} />
              <kbd>⌘ K</kbd>
              {searchError && <p id="network-search-error" className="global-search-error" role="alert">{searchError}</p>}
            </form>
            <div className="global-actions" style={{ display: "flex", alignItems: "center", gap: 8, flex: "none" }}>
              <button className="mobile-search-toggle" type="button" aria-label="Search the network" aria-expanded={mobileSearchOpen} onClick={() => { setMobileSearchOpen((open) => !open); requestAnimationFrame(() => searchRef.current?.focus()); }}>
                <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="8.5" cy="8.5" r="5.5" /><path d="m13 13 4 4" /></svg>
              </button>
              <button className="mobile-nav-toggle" type="button" aria-label="Open navigation" aria-controls="explorer-navigation" aria-expanded={mobileNavOpen} onClick={() => setMobileNavOpen((open) => !open)}>
                <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M3 5h14M3 10h14M3 15h14" /></svg>
              </button>
              <EndpointSwitcher d={d} compact />
              <LiveButton live={live} onToggle={() => setLive((l) => !l)} />
              <a className="ov-rpc-latency" href="#/endpoints" title="Latest server-side RPC probe latency"><ExplorerIcon name="bars" />{rpcLatency(d)}</a>
              <button type="button" onClick={() => setTheme(appliedTheme === "dark" ? "light" : "dark")} aria-label="Toggle theme" style={iconButton}>
                <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                  <path d={appliedTheme === "dark" ? "M14.5 11.5A5.5 5.5 0 018.5 5.5a5.5 5.5 0 00.8 10.9 5.5 5.5 0 005.2-4.9z" : "M10 3.5v1.6M10 14.9v1.6M3.5 10h1.6M14.9 10h1.6M5.6 5.6l1.1 1.1M13.3 13.3l1.1 1.1M14.4 5.6l-1.1 1.1M6.7 13.3l-1.1 1.1M13 10a3 3 0 11-6 0 3 3 0 016 0z"} />
                </svg>
              </button>
              <button className="ov-header-refresh" type="button" aria-label="Refresh data" title="Refresh data" onClick={() => d.refresh()}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M20 7v5h-5M20 12a8 8 0 1 0-2 6M20 7v5" /></svg>
              </button>
              <button type="button" onClick={() => onCopy(window.location.href)} style={pillButton(TX)}>
                <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M7 11l6-3M7 9l6 3M15 5.5a1.8 1.8 0 11-3.6 0 1.8 1.8 0 013.6 0zM8.6 10a1.8 1.8 0 11-3.6 0 1.8 1.8 0 013.6 0zM15 14.5a1.8 1.8 0 11-3.6 0 1.8 1.8 0 013.6 0z" /></svg>
                {copied === window.location.href ? "Copied" : "Share"}
              </button>
              <a className="ov-settings-avatar" href="#/settings" aria-label="Open explorer settings" title="Explorer settings"><ExplorerIcon name="settings" /></a>
            </div>
          </header>

          <div className="page-heading">
            <div>
              {page === "rpc" && <div className="direct-rpc-breadcrumb"><span>Home</span><b>›</b><strong>RPC Console</strong></div>}
              <span className="network-kicker">{chainName}</span>
              {headingIcon && <span className="compute-heading-icon" aria-hidden="true">
                <ExplorerIcon name={headingIcon}/>
              </span>}
              <h1>{TITLES[page]}<span className="heading-cursor" aria-hidden="true">_</span></h1>
              <span className="page-subtitle">{SUBTITLES[page]}</span>
            </div>
            <div className="network-art"><img src="/compute-bowl.svg" alt="" width="128" height="72" /><span>Food<br />for<br />AI agents</span></div>
          </div>

          <div className="mobile-overview-status">
            <button type="button" className={live ? "mobile-live-pill active" : "mobile-live-pill"} onClick={() => setLive((value) => !value)}><i />{live ? "Live" : "Paused"}</button>
            <a className="mobile-chain-link" href="#/endpoints">{chainName} ↗</a>
          </div>

          {page === "overview" && <Overview d={d} live={live} />}
          {page === "blocks" && <Blocks live={live} net={d.net} />}
          {page === "extrinsics" && <Extrinsics live={live} />}
          {page === "events" && <Events live={live} />}
          {page === "transfers" && <Transfers live={live} />}
          {page === "offers" && <Offers live={live} />}
          {page === "miners" && <Miners live={live} />}
          {page === "models" && <Models live={live} />}
          {page === "sessions" && <Sessions live={live} />}
          {page === "settlements" && <Settlements live={live} />}
          {page === "accounts" && <Accounts live={live} />}
          {page === "account" && <Account live={live} />}
          {page === "validators" && <Validators live={live} />}
          {page === "agents" && <Agents live={live} />}
          {page === "rewards" && <Rewards live={live} />}
          {page === "vouchers" && <Vouchers live={live} />}
          {page === "verification" && <Verification live={live} />}
          {page === "observatory" && <Observatory live={live} />}
          {page === "reports" && <Reports live={live} />}
          {page === "endpoints" && <RpcDirectory d={d} />}
          {page === "rpc" && <DirectRpc d={d} />}
          {page === "api" && <ApiDocs d={d} />}
          {page === "settings" && <Settings d={d} theme={theme} onTheme={setTheme} />}
        </main>
      </div>

      <a className="feedback-button" href="mailto:nwrobj@gmail.com?subject=FLOP%20explorer%20feedback&body=(what%20looks%20wrong%2C%20on%20which%20page)%3A%20" title="Report wrong data or suggest something" style={{ position: "fixed", right: 18, bottom: 18, zIndex: 40, ...pillButton(TX2) }}>
        <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M17 6.5v7a2 2 0 01-2 2H8l-4 3v-3H5a2 2 0 01-2-2v-7a2 2 0 012-2h10a2 2 0 012 2z" /><path d="M8 9h4M8 11.5h2.5" /></svg>
        Feedback
      </a>

      {stale && (
        <button type="button" onClick={() => window.location.reload()} style={{ position: "fixed", right: 18, bottom: 62, zIndex: 41, ...pillButton("var(--brand)", true) }}>
          <span style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--brand)" }} />
          Update available — reload
        </button>
      )}
    </div>
  );
}

function LiveButton({ live, onToggle }: { live: boolean; onToggle: () => void }) {
  return (
    <button type="button" onClick={onToggle} aria-pressed={live} style={{ ...pillButton(live ? OK : TX2), background: live ? "var(--okSoft)" : "var(--panel)" }}>
      <span style={{ width: 6, height: 6, borderRadius: "50%", background: "currentColor", animation: live ? "bp 2.4s ease-in-out infinite" : "none" }} />
      {live ? "Live" : "Paused"}
    </button>
  );
}

function rpcLatency(d: ReturnType<typeof useDashboard>): string {
  const endpoint = d.endpoints?.endpoints.find((e) => e.used_by_indexer) ?? d.endpoints?.endpoints[0];
  return endpoint?.latency_ms == null ? "—" : `${endpoint.latency_ms}ms`;
}

const iconButton = { display: "inline-flex", alignItems: "center", justifyContent: "center", width: 32, height: 32, borderRadius: 8, border: "1px solid var(--line)", background: "var(--panel)", color: TX2, cursor: "pointer" } as const;
/** A compact header button. */
function pillButton(color: string, brand = false): React.CSSProperties {
  return {
    display: "inline-flex", alignItems: "center", gap: 7, height: 32, padding: "0 12px", borderRadius: 8,
    border: `1px solid ${brand ? color : "var(--line)"}`, background: brand ? "var(--brandSoft)" : "var(--panel)",
    color, font: `600 13px/1 ${sans}`, cursor: "pointer", textDecoration: "none", whiteSpace: "nowrap",
  };
}
