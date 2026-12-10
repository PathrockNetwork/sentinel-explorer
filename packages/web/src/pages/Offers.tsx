/**
 * The compute market: signed offers with their terms. Every offer's miner
 * signature was verified by this explorer; `min_escrow` is a floor the payer
 * must cover, not a price; a live offer is not proof of available capacity.
 */
import { OffersList } from "./OffersList";
import { ResponsiveTable } from "../components/ResponsiveTable";
import { EmptyState, Section } from "../components/ui";
import { Addr, DetailHeader, Flop, Hash, Json, Kv, ModelRef, Note, Status, Tile, th, td, tdMono, tileGrid, Height } from "../components/pieces";
import { getOffer, type OfferDetail as OfferDetailType } from "../api";
import { useLoad } from "../useLoad";
import { href, useRoute } from "../useRoute";
import { int } from "../format";

export function Offers({ live }: { live: boolean }) {
  // The list and the detail are separate components: neither returns before its own hooks.
  const key = useRoute().segments[1];
  return key !== undefined ? <OfferDetail offerKey={key} /> : <OffersList live={live} />;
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
