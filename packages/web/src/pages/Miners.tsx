/**
 * Miners (compute providers). Registered, calibrated, advertising and
 * settling are different populations, shown as flags rather than ranks.
 * Declared hardware and benchmark caps are records, never live utilization.
 */
import { ResponsiveTable } from "../components/ResponsiveTable";
import { EmptyState, Section } from "../components/ui";
import { Addr, DetailHeader, Flop, Hash, Kv, ModelRef, Note, Status, Tabs, Tile, When, WINDOW_OPTIONS, YesNo, th, thNum, td, tdMono, tdNum, inputStyle, tileGrid, type WindowHours, Json } from "../components/pieces";
import { getProvider, getProviders, type Provider, type ProviderDetail, type ProviderList } from "../api";
import { useLive } from "../useLive";
import { useLoad } from "../useLoad";
import { href, useRoute } from "../useRoute";
import { compactFlop, int, windowLabel } from "../format";

const SORTS = [{ id: "paid", label: "Paid" }, { id: "settlements", label: "Settlements" }, { id: "opened", label: "Opened" }, { id: "work", label: "Work" }, { id: "registered", label: "Registered" }] as const;

export function Miners({ live }: { live: boolean }) {
  // The list and the profile are separate components: neither returns before its own hooks.
  const address = useRoute().segments[1];
  return address !== undefined ? <MinerProfile address={address} /> : <MinersList live={live} />;
}

function MinersList({ live }: { live: boolean }) {
  const route = useRoute();
  const hours = (route.query.get("hours") ?? "24") as WindowHours;
  const sort = route.query.get("sort") ?? "paid";
  const registered = route.query.get("registered") ?? undefined;
  const q = route.query.get("q") ?? undefined;
  const setQuery = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(route.query);
    for (const [k, v] of Object.entries(patch)) if (v === null || v === "") next.delete(k); else next.set(k, v);
    const s = next.toString();
    window.location.hash = `#/miners${s ? `?${s}` : ""}`;
  };
  const page = useLive(() => getProviders({ hours: Number(hours), limit: 25, sort, registered, q }), [hours, sort, registered, q], live, 10_000, `miners:${hours}:${sort}:${registered}:${q}`);
  const d: ProviderList | null = page.data;
  const snap = d?.registration_snapshot;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={tileGrid}>
        <Tile label="Active in window" value={int(d?.total_active_in_window)} hint={`miners with any indexed activity · ${windowLabel(Number(hours))}`} />
        <Tile label="Advertising" value={int(d?.providers.filter((p) => p.populations.advertising).length)} hint="on this page: with a live signed offer" />
        <Tile label="Reachability" value="not observed" hint="no observed source provides a miner's signed endpoint ad, so no miner endpoint is probed" />
        <Tile label="Top miner paid" value={compactFlop(d?.providers[0]?.payment_planck)} definition="compute_revenue@1" hint={`in the last ${windowLabel(Number(hours))}`} />
        <Tile label="Registry snapshot" value={snap?.status === "complete" ? "complete" : snap?.status ?? "—"} tone={snap?.status === "in progress" ? "warn" : undefined} hint={snap ? `${int(snap.miners_read)} miners read${snap.registered_total !== null ? ` of ${int(snap.registered_total)} registered` : ""}` : undefined} />
      </div>
      <Section
        title="Miners"
        aside={
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end" }}>
            <input style={{ ...inputStyle, width: 190 }} placeholder="Address or GPU model" aria-label="Search miners" defaultValue={q ?? ""}
              onKeyDown={(e) => { if (e.key === "Enter") setQuery({ q: (e.target as HTMLInputElement).value.trim() }); }} />
            <Tabs value={sort} onChange={(v) => setQuery({ sort: v === "paid" ? null : v })} options={SORTS.map((o) => ({ ...o }))} />
            <Tabs value={registered ?? "all"} onChange={(v) => setQuery({ registered: v === "all" ? null : v })} options={[{ id: "all", label: "All" }, { id: "true", label: "Registered" }]} />
            <Tabs value={hours} onChange={(v) => setQuery({ hours: v === "24" ? null : v })} options={WINDOW_OPTIONS.map((o) => ({ ...o }))} />
          </div>
        }
      >
        {page.error ? (
          <EmptyState title="Miners unavailable" text={page.error} />
        ) : d && d.providers.length === 0 ? (
          <EmptyState title="No miners match" text="No miner with activity in this window matches the filters." />
        ) : (
          <ResponsiveTable primaryColumn={0}>
            <thead><tr><th style={th}>Miner</th><th style={th}>Populations</th><th style={thNum}>Opened</th><th style={thNum}>Settled</th><th style={thNum}>Refunded</th><th style={thNum}>Paid</th><th style={thNum}>Failed acks</th></tr></thead>
            <tbody>
              {d?.providers.map((p: Provider) => (
                <tr key={p.address}>
                  <td style={td}><Addr address={p.address} to={href("miners", p.address)} head={10} tail={8} />{p.blacklisted && <div style={{ marginTop: 4 }}><Status s="blacklisted" /></div>}</td>
                  <td style={td}><Populations populations={p.populations} listedEndpoint={p.listed_endpoint} /></td>
                  <td style={tdNum}>{int(p.channels_opened)}</td>
                  <td style={tdNum}>{int(p.channels_settled)}</td>
                  <td style={tdNum}>{int(p.channels_refunded)}</td>
                  <td style={tdNum}><Flop planck={p.payment_planck} /></td>
                  <td style={tdNum}>{int(p.failed_acks)}</td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        )}
        <div style={{ padding: "12px 16px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
          {snap && !snap.complete && <Note tone="warn" label="Staking registry still being read:">"registered" is unknown (shown as such) until the first full pass finishes; {int(snap.miners_read)} of {int(snap.registered_total)} miners read so far.</Note>}
          <Note>{d?.note}</Note>
        </div>
      </Section>
    </div>
  );
}

function Populations({ populations: p, listedEndpoint = false }: { populations: Provider["populations"]; listedEndpoint?: boolean }) {
  const flag = (on: boolean | null, label: string, title: string) =>
    on === null ? <span key={label} className="chip chip-muted" title={`${label}: not known yet (registry pass in progress)`}>{label}?</span>
    : on ? <span key={label} className={`chip ${label === "settling" ? "chip-ok" : "chip-brand"}`} title={title}>{label}</span> : null;
  return (
    <span style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
      {flag(p.registered, "registered", "Listed in the staking registry")}
      {flag(p.calibrated, "calibrated", "Has an accepted benchmark cap")}
      {flag(p.advertising, "advertising", "Has a live signed offer")}
      {flag(p.settling, "settling", "Settled at least one channel in the window")}
      {listedEndpoint && <span className="chip chip-muted" title="The offer listing attaches an endpoint URL to this miner's offers: reported, not verified">endpoint listed</span>}
      {!p.calibrated && !p.advertising && !p.settling && p.registered !== true && <span style={{ color: "var(--tx3)", font: "400 12px/1 sans-serif" }}>seen only</span>}
    </span>
  );
}

function MinerProfile({ address }: { address: string }) {
  const route = useRoute();
  const hours = (route.query.get("hours") ?? "24") as WindowHours;
  const q = useLoad(() => getProvider(address, Number(hours)), `${address}:${hours}`);
  const d: ProviderDetail | null = q.data;
  if (q.notFound) return <Section><EmptyState title="Not observed as a miner" text="No compute event or call names this account as a miner in the indexed range." /></Section>;
  if (q.error && !d) return <Section><EmptyState title="Could not load this miner" text={q.error} /></Section>;
  if (!d) return <Section><EmptyState title="Loading…" text="" /></Section>;
  const p = d.provider;
  const pop = d.populations;
  const w = d.window;
  const t = d.indexed_total;
  const cap = (p.hardware.benchmark_cap ?? null) as Record<string, unknown> | null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <DetailHeader back={{ to: href("miners"), label: "Back to miners" }} title="Miner" id={address}>
        <Populations populations={pop} />
        {p.blacklisted && <Status s="blacklisted" />}
      </DetailHeader>
      <div style={{ display: "flex", justifyContent: "flex-end" }}><Tabs value={hours} onChange={(v) => { window.location.hash = href("miners", address) + (v === "24" ? "" : `?hours=${v}`); }} options={WINDOW_OPTIONS.map((o) => ({ ...o }))} /></div>
      <div style={tileGrid}>
        <Tile label="Paid" value={compactFlop(w.payment_planck as string)} definition="compute_revenue@1" hint={`settlement payments · last ${windowLabel(Number(hours))}`} />
        <Tile label="Sessions settled" value={int(w.channels_settled as number)} definition="channels_settled@1" hint={`of ${int(w.channels_opened as number)} opened`} />
        <Tile label="Refunded to payers" value={compactFlop(w.refund_planck as string)} definition="refunded@1" hint={`${int(w.channels_refunded as number)} refunded channels`} />
        <Tile label="Verified work" value={`${int(w.work_gn as string)} Gₙ`} definition="work_gn@1" hint="as reported at settlement" />
        <Tile label="Failed acks" value={int(w.failed_acks as number)} hint="force-opens that expired without acknowledgement" />
        <Tile label="Rewards" value={compactFlop(w.rewards_planck as string)} definition="rewards_distributed@1" hint="block-reward and staking distributions" />
      </div>
      <Section title="Registration and calibration" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>read from chain storage</span>}>
        <Kv items={[
          { k: "Registered", v: p.registered_height !== null ? <a href={href("blocks", p.registered_height)} style={{ color: "var(--tx)", textDecoration: "none" }}>block {int(p.registered_height)}</a> : pop.registered === false ? <span style={{ color: "var(--tx3)" }}>not in the staking registry</span> : <span style={{ color: "var(--tx3)" }}>unknown (registry pass in progress)</span> },
          { k: "Active", v: <YesNo v={p.is_active} /> },
          { k: "Self stake", v: <Flop planck={p.self_stake_planck} /> },
          { k: "Delegated stake", v: <Flop planck={p.delegated_stake_planck} /> },
          { k: "Commission", v: p.commission_rate_ppm === null ? "—" : `${(p.commission_rate_ppm / 10_000).toFixed(2)}%` },
          { k: "Rewards earned", v: <Flop planck={p.total_rewards_earned_planck} /> },
          { k: "Benchmark cap", v: p.hardware.cap_gflops_per_sec ? `${int(p.hardware.cap_gflops_per_sec)} GFLOP/s` : "none accepted", title: cap ? JSON.stringify(cap) : undefined },
          { k: "Assurance tier", v: p.hardware.assurance_tier ?? "—" },
          { k: "Calibration version", v: p.hardware.calibration_version === null ? "—" : `v${p.hardware.calibration_version}` },
          { k: "Attested GPU inventory", v: p.hardware.attested_inventory ? `${JSON.stringify(p.hardware.attested_inventory)}` : <span style={{ color: "var(--tx3)" }}>none on record</span> },
          { k: "Endpoint listed by the offer listing", v: d.listed_endpoints.length ? <span style={{ display: "flex", flexDirection: "column", gap: 4 }}>{d.listed_endpoints.map((url) => <span key={url} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><span style={{ color: "var(--tx2)" }}>{url}</span><span className="chip chip-muted">reported · unverified · not probed</span></span>)}</span> : <span style={{ color: "var(--tx3)" }}>none listed</span>, title: "The listing's own assertion next to this miner's offers. It is not the miner's signed endpoint ad, and this explorer does not contact it." },
        ]} />
        <div style={{ padding: "0 16px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
          <Note>{p.hardware.note}</Note>
          <Note>{d.notes[1]}</Note>
          {!d.registration_snapshot.complete && <Note tone="warn" label="Registry pass in progress:">registration is only known for miners whose registry row has been read.</Note>}
        </div>
      </Section>

      <Section title="Since coverage began" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>{d.notes[0]}</span>}>
        <Kv items={[
          { k: "Sessions opened", v: int(t.channels_opened as number) },
          { k: "Sessions settled", v: int(t.channels_settled as number) },
          { k: "Paid", v: <Flop planck={t.payment_planck as string} /> },
          { k: "Refunded", v: <Flop planck={t.refund_planck as string} /> },
          { k: "Slashed", v: <Flop planck={t.slashed_planck as string} /> },
          { k: "Offers accepted", v: int(t.offers_accepted as number) },
          { k: "Ghost tasks", v: `${int(t.ghost_completed as number)} completed · ${int(t.ghost_expired as number)} expired · ${int(t.ghost_incorrect as number)} incorrect`, title: "Synthetic tasks issued by the protocol to keep miners calibrated" },
          { k: "Disputes", v: `${int(t.disputes_opened as number)} opened · ${int(t.fraud_upheld as number)} fraud upheld` },
        ]} />
      </Section>

      {d.models.length > 0 && (
        <Section title="Model registrations" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>declared per model in the registry</span>}>
          <ResponsiveTable primaryColumn={0}>
            <thead><tr><th style={th}>Model</th><th style={th}>Declared GPU</th><th style={thNum}>VRAM</th><th style={th}>TEE</th><th style={th}>Status</th></tr></thead>
            <tbody>
              {d.models.map((m) => (
                <tr key={m.model_hash}>
                  <td style={td}><ModelRef hash={m.model_hash} name={m.registry_name ?? m.gateway_id} /></td>
                  <td style={td}>{m.gpu_model ?? "—"}</td>
                  <td style={tdNum}>{m.vram_gb === null ? "—" : `${m.vram_gb} GB`}</td>
                  <td style={td}>{m.tee_type ?? "—"}</td>
                  <td style={td}>{m.status ? <Status s={m.status} /> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        </Section>
      )}

      <Section title="Recent sessions" aside={<a href={href("sessions") + `?provider=${encodeURIComponent(address)}`} style={{ color: "var(--brand)", font: "600 13px/1 sans-serif", textDecoration: "none" }}>All sessions →</a>}>
        {d.recent_channels.length === 0 ? (
          <EmptyState title="No sessions indexed" text="" dashed />
        ) : (
          <ResponsiveTable primaryColumn={0}>
            <thead><tr><th style={th}>Session</th><th style={th}>Paying key</th><th style={th}>Opened</th><th style={th}>Status</th><th style={thNum}>Escrow</th></tr></thead>
            <tbody>
              {d.recent_channels.map((c) => (
                <tr key={c.channel_id}>
                  <td style={tdMono}><Hash value={c.channel_id} to={href("sessions", c.channel_id)} head={8} tail={6} /></td>
                  <td style={td}><Addr address={c.payer} /></td>
                  <td style={tdMono}><When iso={c.opened_at} /></td>
                  <td style={td}><Status s={c.status} /></td>
                  <td style={tdNum}><Flop planck={c.escrow_planck} /></td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        )}
      </Section>

      {d.slashing.length > 0 && (
        <Section title="Slashing">
          <ResponsiveTable primaryColumn={1}>
            <thead><tr><th style={th}>Scope</th><th style={th}>Reason</th><th style={th}>Block</th><th style={thNum}>Amount</th></tr></thead>
            <tbody>{d.slashing.map((s, n) => <tr key={n}><td style={td}>{s.scope}</td><td style={td}>{s.reason ?? "—"}</td><td style={tdMono}>{int(s.height)}</td><td style={tdNum}><Flop planck={s.amount_planck} /></td></tr>)}</tbody>
          </ResponsiveTable>
        </Section>
      )}

      {d.listed_facts && (
        <Section title="What the listing reports">
          <div style={{ padding: 16 }}><Json value={d.listed_facts} label="Reported facts (unverified)" open /></div>
          <div style={{ padding: "0 16px 16px" }}><Note>{d.notes[2]}</Note></div>
        </Section>
      )}
    </div>
  );
}
