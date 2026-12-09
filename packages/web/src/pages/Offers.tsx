/**
 * The compute market: signed offers with their terms. Every offer's miner
 * signature was verified by this explorer; `min_escrow` is a floor the payer
 * must cover, not a price; a live offer is not proof of available capacity.
 */
import { useState } from "react";
import { ResponsiveTable } from "../components/ResponsiveTable";
import { EmptyState, Section } from "../components/ui";
import { Addr, DetailHeader, Flop, Hash, Json, Kv, ModelRef, Note, Status, Tabs, Tile, YesNo, th, thNum, td, tdMono, tdNum, tileGrid, inputStyle, selectStyle, Height } from "../components/pieces";
import { getOffer, getOfferMarket, getOffers, type Offer, type OfferDetail as OfferDetailType, type OfferList } from "../api";
import { useLive } from "../useLive";
import { useLoad } from "../useLoad";
import { href, useRoute } from "../useRoute";
import { int } from "../format";

const SS58 = /^5[1-9A-HJ-NP-Za-km-z]{47}$/;
const HASH = /^0x[0-9a-fA-F]{64}$/;
const STATE_OPTIONS = [
  { id: "live", label: "Live", title: "Expiry ahead of the finalized head and no indexed use" },
  { id: "consumed", label: "Consumed", title: "Opened a channel, as indexed here" },
  { id: "expired", label: "Expired" },
  { id: "all", label: "All" },
] as const;
const SORTS = [
  { id: "newest", label: "Newest" }, { id: "min_escrow", label: "Lowest min escrow" }, { id: "max_turns", label: "Most turns" },
  { id: "duration", label: "Longest duration" }, { id: "expiry", label: "Latest expiry" },
] as const;

export function Offers({ live }: { live: boolean }) {
  // The list and the detail are separate components: neither returns before its own hooks.
  const key = useRoute().segments[1];
  return key !== undefined ? <OfferDetail offerKey={key} /> : <OffersList live={live} />;
}

function OffersList({ live }: { live: boolean }) {
  const route = useRoute();
  const state = route.query.get("state") ?? "live";
  const sort = route.query.get("sort") ?? "newest";
  const provider = route.query.get("provider") ?? undefined;
  const model = route.query.get("model") ?? undefined;
  const setQuery = (patch: Record<string, string | null>) => {
    const q = new URLSearchParams(route.query);
    for (const [k, v] of Object.entries(patch)) if (v === null || v === "") q.delete(k); else q.set(k, v);
    const s = q.toString();
    window.location.hash = `#/offers${s ? `?${s}` : ""}`;
  };
  const [draft, setDraft] = useState(provider ?? "");
  const page = useLive(
    () => getOffers({ limit: 25, state, sort, provider: provider && SS58.test(provider) ? provider : undefined, model: model && HASH.test(model) ? model : undefined }),
    [state, sort, provider, model], live, 6_000, `offers:${state}:${sort}:${provider}:${model}`,
  );
  const market = useLive(() => getOfferMarket(), [], live, 15_000, "offers:market");
  const d: OfferList | null = page.data;
  const s = d?.summary;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={tileGrid}>
        <Tile label="Offers in view" value={int(s?.offers)} hint={`for the filters below · ${int(s?.providers)} miners`} />
        <Tile label="Median min escrow" value={s ? <Flop planck={s.median_escrow_planck} /> : "—"} hint={s ? <>from <Flop planck={s.min_escrow_planck} /> to <Flop planck={s.max_escrow_planck} /></> : undefined} />
        <Tile label="Turns offered" value={s?.turns ? `${s.turns[0]} – ${s.turns[1]}` : "—"} hint="maximum turns per session, as signed" />
        <Tile label="Duration offered" value={s?.duration_blocks ? `${int(s.duration_blocks[0])} – ${int(s.duration_blocks[1])} blocks` : "—"} hint="maximum session length, as signed" />
      </div>

      <Section
        title="Signed offers"
        aside={
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end" }}>
            <input style={{ ...inputStyle, width: 210 }} placeholder="Filter by miner address" value={draft} aria-label="Filter by miner address"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") setQuery({ provider: draft.trim() }); }} />
            <Tabs value={sort} onChange={(v) => setQuery({ sort: v === "newest" ? null : v })} options={SORTS.map((o) => ({ ...o }))} />
            <select style={selectStyle} aria-label="Offer state" title="Live: expiry ahead of the finalized head and no indexed use" value={state} onChange={(e) => setQuery({ state: e.target.value === "live" ? null : e.target.value })}>
              {STATE_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </div>
        }
      >
        {page.error ? (
          <EmptyState title="Offers unavailable" text={page.error} />
        ) : d && d.offers.length === 0 ? (
          <EmptyState title="No offers match" text={state === "live" ? "No live, signature-verified offer matches these filters right now. Offers expire in minutes and are republished; an empty result is a valid observation." : "Nothing observed matches these filters."} />
        ) : (
          <ResponsiveTable primaryColumn={0}>
            <thead><tr><th style={th}>Offer</th><th style={th}>Miner</th><th style={th}>Model</th><th style={th}>State</th><th style={thNum}>Min escrow</th><th style={thNum}>Turns</th><th style={thNum}>Duration</th><th style={th}>Source</th><th style={th}>Signature</th></tr></thead>
            <tbody>
              {d?.offers.map((o: Offer) => (
                <tr key={o.offer_key}>
                  <td style={tdMono}><Hash value={o.offer_key} to={href("offers", o.offer_key)} head={8} tail={6} /></td>
                  <td style={td}><Addr address={o.provider} to={href("miners", o.provider)} /></td>
                  <td style={td}><ModelRef hash={o.model_hash} name={o.registry_name ?? o.gateway_id} /></td>
                  <td style={td}><Status s={o.state} /></td>
                  <td style={tdNum}><Flop planck={o.terms.min_escrow_planck} /></td>
                  <td style={tdNum}>{int(o.terms.max_turns)}</td>
                  <td style={tdNum}>{int(o.terms.max_duration_blocks)} blk</td>
                  <td style={td}>{o.source}</td>
                  <td style={td}><YesNo v={o.signature_valid} yes="verified" no="invalid" title={o.signature_method ?? undefined} /></td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        )}
        <div style={{ padding: "12px 16px 16px" }}><Note>{d?.note}</Note></div>
      </Section>

      <Section title="Where capacity is advertised" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>live, signature-verified offers by model</span>}>
        {market.data && market.data.market.length > 0 ? (
          <ResponsiveTable primaryColumn={0}>
            <thead><tr><th style={th}>Model</th><th style={thNum}>Live offers</th><th style={thNum}>Miners</th><th style={thNum}>Median min escrow</th><th style={thNum}>Max turns</th></tr></thead>
            <tbody>
              {market.data.market.map((m) => (
                <tr key={m.model_hash}>
                  <td style={td}><ModelRef hash={m.model_hash} name={m.name} /></td>
                  <td style={tdNum}>{int(m.offers)}</td>
                  <td style={tdNum}>{int(m.providers)}</td>
                  <td style={tdNum}><Flop planck={m.median_escrow_planck} /></td>
                  <td style={tdNum}>{int(m.max_turns)}</td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        ) : (
          <EmptyState title="No live offers observed" text="" dashed />
        )}
        <div style={{ padding: "12px 16px 16px" }}><Note>{market.data?.note}</Note></div>
      </Section>
    </div>
  );
}

function OfferDetail({ offerKey }: { offerKey: string }) {
  const q = useLoad(() => getOffer(offerKey), offerKey);
  const d: OfferDetailType | null = q.data;
  if (q.notFound) return <Section><EmptyState title="Offer not observed" text="No offer with this key was seen on chain or in the listing." /></Section>;
  if (q.error && !d) return <Section><EmptyState title="Could not load this offer" text={q.error} /></Section>;
  if (!d) return <Section><EmptyState title="Loading…" text="" /></Section>;
  const o = d.offer;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <DetailHeader back={{ to: href("offers"), label: "Back to the compute market" }} title="Signed offer" id={o.offer_key}><Status s={o.state} /></DetailHeader>
      <div style={tileGrid}>
        <Tile label="Miner signature" value={d.verification.miner_signature} tone={o.signature_valid === false ? "bad" : undefined} hint={o.signature_method ?? "not verified"} />
        <Tile label="Buyer acceptance" value={d.verification.acceptance} hint={o.acceptance_valid === null ? "only readable from an on-chain open" : undefined} />
        <Tile label="Channels opened" value={int(o.uses_accepted)} hint={`${int(o.uses_failed)} failed opens`} />
        <Tile label="Seen" value={o.source} hint={`${d.first_source} first · ${o.last_seen_at ? new Date(o.last_seen_at).toLocaleString("en-US") : ""}`} />
      </div>
      <Section title="Terms as signed">
        <Kv items={[
          { k: "Miner", v: <Addr address={o.provider} to={href("miners", o.provider)} /> },
          { k: "Model", v: <ModelRef hash={o.model_hash} name={o.registry_name ?? o.gateway_id} /> },
          { k: "Precision", v: o.precision },
          { k: "Kind", v: o.kind },
          { k: "Minimum escrow", v: <span><Flop planck={o.terms.min_escrow_planck} /> <span style={{ color: "var(--tx3)", fontFamily: "inherit" }}>(a floor, not a price)</span></span> },
          { k: "Maximum turns", v: int(o.terms.max_turns) },
          { k: "Maximum duration", v: `${int(o.terms.max_duration_blocks)} blocks` },
          { k: "Reattest every", v: `${int(o.terms.reattest_every)} turn(s)` },
          { k: "Capacity hint", v: int(o.terms.capacity_hint), title: "What the miner signed when it issued the offer; not measured capacity" },
          { k: "Expiry block", v: <Height height={o.expiry_block} /> },
          { k: "Nonce", v: o.nonce, title: "Single-use per miner" },
          { k: "Enclave key", v: <Hash value={o.enclave_key} head={10} tail={8} /> },
        ]} />
        <div style={{ padding: "0 16px 8px" }}><Json value={d.payload} label="Signed payload" /></div>
        {d.forward && <div style={{ padding: "0 16px 8px" }}><Json value={d.forward} label="Forward terms" open /></div>}
      </Section>
      <Section title="On-chain uses">
        {d.uses.length === 0 ? (
          <EmptyState title="No on-chain use indexed" text="A channel opened with this offer would be listed here, as would a failed open with the runtime's error." dashed />
        ) : (
          <ResponsiveTable primaryColumn={2}>
            <thead><tr><th style={th}>Outcome</th><th style={th}>Block</th><th style={th}>Session</th><th style={th}>Runtime error</th></tr></thead>
            <tbody>
              {d.uses.map((u, n) => (
                <tr key={n}>
                  <td style={td}><Status s={u.outcome} /></td>
                  <td style={tdMono}><a href={href("extrinsics", u.height, u.ext_index)} style={{ color: "var(--tx)", textDecoration: "none" }}>{int(u.height)}</a></td>
                  <td style={tdMono}>{u.channel_id ? <Hash value={u.channel_id} to={href("sessions", u.channel_id)} head={8} tail={6} /> : <span style={{ color: "var(--tx3)" }}>none opened</span>}</td>
                  <td style={{ ...td, color: u.error ? "var(--bad)" : undefined, font: `400 12.5px/1.45 ui-monospace, monospace` }}>{u.error ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        )}
      </Section>
      {d.listed_facts && (
        <Section title="What the listing reports about this miner">
          <div style={{ padding: 16 }}><Json value={d.listed_facts} label="Reported facts (unverified)" open /></div>
        </Section>
      )}
      <Note>{d.note}</Note>
    </div>
  );
}
