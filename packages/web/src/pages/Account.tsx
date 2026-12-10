/**
 * One account: a live balance read at the finalized head, the roles observed
 * for it on each side of the market, and its activity. A paying key may be a
 * delegated session key or a one-off key — the page says so rather than
 * calling anything an "agent".
 */
import { ResponsiveTable } from "../components/ResponsiveTable";
import { EmptyState, Section, TX2, TX3 } from "../components/ui";
import { Addr, DetailHeader, Flop, Hash, Height, Kv, Note, Status, Tile, th, td, tdMono, tdNum, tileGrid, thNum } from "../components/pieces";
import { getAccountActivity, getAccountBalance, getExtrinsics, getTransfers, type Extrinsic, type Transfer } from "../api";
import { useLive } from "../useLive";
import { useLoad } from "../useLoad";
import { href, useRoute } from "../useRoute";
import { compactFlop, int } from "../format";

const SS58 = /^5[1-9A-HJ-NP-Za-km-z]{47}$/;

export function Account({ live }: { live: boolean }) {
  const address = useRoute().segments[1] ?? "";
  if (!SS58.test(address)) return <Section><EmptyState title="Not a valid address" text="Enter an SS58 address (this network uses prefix 42)." /></Section>;
  return <AccountProfile key={address} address={address} live={live}/>;
}

function AccountProfile({ address, live }: { address: string; live: boolean }) {
  const q = useLoad(() => getAccountActivity(address), address);
  const balance = useLoad(() => getAccountBalance(address), address);
  const a = q.data;
  const extrinsics = useLive(() => getExtrinsics({ signer: address, limit: 10 }), [address], live && !!a, 6_000, `account:exts:${address}`);
  const transfers = useLive(() => getTransfers({ address, limit: 10 }), [address], live && !!a, 6_000, `account:transfers:${address}`);
  if (q.error) return <Section><EmptyState title="Could not load this account" text={q.error} /><button onClick={q.reload}>Retry activity</button></Section>;
  if (!a) return <Section><EmptyState title="Loading account…" text="" /></Section>;
  if (!a.indexed && balance.data?.exists === false) return <Section><DetailHeader back={{ to: href("accounts"), label: "Back to accounts" }} title="Account" id={address} /><EmptyState title="Not observed" text="No indexed activity or finalized balance record was found for this address." /></Section>;
  const chainBalance = balance.data;
  const balanceHint = chainBalance ? `Finalized block ${int(chainBalance.read_at_height)}` : balance.loading ? "Reading finalized balance…" : "Balance unavailable";
  const miner = a.miner;
  const benchmarkCap = (miner?.benchmark_cap as { capGflopsPerSec?: number } | null | undefined)?.capGflopsPerSec ?? null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <DetailHeader back={{ to: href("accounts"), label: "Back to accounts" }} title="Account" id={address}>
        {a.roles.map((r) => <span key={r} className="chip chip-brand">{r}</span>)}
      </DetailHeader>

      {balance.error && <div role="status" className="account-notice">Finalized balance is temporarily unavailable. <button onClick={balance.reload}>Retry balance</button></div>}
      {!a.indexed && !balance.data?.exists && <Note>No indexed activity was found for this address.</Note>}
      <div style={tileGrid}>
        <Tile label="Free balance" value={compactFlop(chainBalance?.free_planck)} hint={balanceHint} />
        <Tile label="Reserved" value={compactFlop(chainBalance?.reserved_planck)} hint="reserved by the runtime" />
        <Tile label="Nonce" value={int(chainBalance?.nonce)} hint="account index" />
        <Tile label="Channels as payer" value={int(a.channels.as_payer)} hint={`${int(a.channels.payer_open)} still open · ${compactFlop(a.channels.payer_escrow_locked_planck)} escrow locked`} />
        <Tile label="Channels as miner" value={int(a.channels.as_provider)} hint={a.channels.as_provider ? "served to paying keys" : "no channel served"} />
        <Tile label="Extrinsics signed" value={`${int(a.extrinsics.sent)}${a.extrinsics.capped ? "+" : ""}`} hint={a.extrinsics.window_from !== null ? `raw rows kept from block ${int(a.extrinsics.window_from)}` : "inside the raw window"} />
      </div>

      {miner && (
        <Section title="Miner record" aside={<a href={href("miners", address)} style={{ color: "var(--brand)", font: "600 13px/1 sans-serif", textDecoration: "none" }}>Miner profile →</a>}>
          <Kv items={[
            { k: "Registered", v: miner.registered_height !== null ? <Height height={miner.registered_height} /> : <span style={{ color: TX3 }}>not in the staking registry as read</span> },
            { k: "Active", v: miner.is_active === null ? <span style={{ color: TX3 }}>unknown</span> : miner.is_active ? "yes" : "no" },
            { k: "Self stake", v: <Flop planck={miner.self_stake_planck} /> },
            { k: "Delegated stake", v: <Flop planck={miner.delegated_stake_planck} /> },
            { k: "Commission", v: miner.commission_rate_ppm === null ? "—" : `${(miner.commission_rate_ppm / 10_000).toFixed(2)}%` },
            { k: "Benchmark cap", v: benchmarkCap ? `${int(benchmarkCap)} GFLOP/s (${miner.assurance_tier ?? "—"} tier, calibration v${miner.calibration_version ?? "?"})` : <span style={{ color: TX3 }}>no accepted benchmark cap</span> },
            { k: "Blacklisted", v: miner.blacklisted ? <Status s="blacklisted" /> : "no" },
          ]} />
          <div style={{ padding: "0 16px 16px" }}><Note>{miner.note}</Note></div>
        </Section>
      )}

      <Section title="Delegated spending keys" aside={<span style={{ font: "400 12px/1 sans-serif", color: "var(--tx3)" }}>where this key spends for an owner, or owns keys that spend</span>}>
        {a.delegated_sessions.length === 0 ? (
          <EmptyState title="None observed" text="No session key links this account to another as owner or delegate in the indexed range." dashed />
        ) : (
          <ResponsiveTable primaryColumn={1}>
            <thead><tr><th style={th}>Role</th><th style={th}>Counterparty</th><th style={th}>Created</th><th style={th}>Status</th><th style={thNum}>Calls</th><th style={thNum}>Spent</th></tr></thead>
            <tbody>
              {a.delegated_sessions.map((s, n) => (
                <tr key={n}>
                  <td style={td}>{s.role}</td>
                  <td style={td}><Addr address={s.counterparty} /></td>
                  <td style={tdMono}><Height height={s.created_height} /></td>
                  <td style={td}>{s.status ? <Status s={s.status} /> : "—"}</td>
                  <td style={tdNum}>{int(s.calls_executed)}</td>
                  <td style={tdNum}><Flop planck={s.spent_planck} /></td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        )}
      </Section>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(320px,100%), 1fr))", gap: 16 }}>
        <Section title="Transfers (raw window)">
          <Kv items={[
            { k: "Sent", v: `${int(a.transfers.sent)} transfers · ${compactFlop(a.transfers.sent_planck)}` },
            { k: "Received", v: `${int(a.transfers.received)} transfers · ${compactFlop(a.transfers.received_planck)}` },
          ]} />
          {transfers.data && transfers.data.transfers.length > 0 && (
            <ResponsiveTable primaryColumn={1}>
              <thead><tr><th style={th}>Block</th><th style={th}>Direction</th><th style={th}>Counterparty</th><th style={thNum}>Amount</th></tr></thead>
              <tbody>
                {transfers.data.transfers.map((t: Transfer) => (
                  <tr key={`${t.height}:${t.event_index}`}>
                    <td style={tdMono}><Height height={t.height} /></td>
                    <td style={td}>{t.from_address === address ? "sent" : "received"}</td>
                    <td style={td}><Addr address={t.from_address === address ? t.to_address : t.from_address} /></td>
                    <td style={tdNum}><Flop planck={t.amount_planck} /></td>
                  </tr>
                ))}
              </tbody>
            </ResponsiveTable>
          )}
        </Section>

        <Section title="Recent extrinsics (raw window)">
          {extrinsics.data && extrinsics.data.extrinsics.length > 0 ? (
            <ResponsiveTable primaryColumn={1}>
              <thead><tr><th style={th}>Block</th><th style={th}>Call</th><th style={th}>Result</th></tr></thead>
              <tbody>
                {extrinsics.data.extrinsics.map((e: Extrinsic) => (
                  <tr key={`${e.height}:${e.ext_index}`}>
                    <td style={tdMono}><a href={href("extrinsics", e.height, e.ext_index)} style={{ color: "var(--tx)", textDecoration: "none" }}>{int(e.height)}</a></td>
                    <td style={td}><a href={href("extrinsics", e.height, e.ext_index)} style={{ color: "var(--brand)", textDecoration: "none", font: `500 13px/1.45 ui-monospace, monospace` }}>{e.section}.{e.method}</a></td>
                    <td style={td}>{e.success === null ? "—" : e.success ? <Status s="success" label="success" /> : <Status s="failed" label="failed" title={e.error ?? undefined} />}</td>
                  </tr>
                ))}
              </tbody>
            </ResponsiveTable>
          ) : (
            <EmptyState title="No signed extrinsics in the raw window" text="" dashed />
          )}
        </Section>
      </div>

      {(a.agent_identities.length > 0 || a.rewards.length > 0 || a.slashing.length > 0 || a.voucher_issuance.length > 0) && (
        <Section title="Other records">
          <Kv items={[
            ...a.agent_identities.map((x, n) => ({ k: `Agent identity ${n + 1}`, v: <span style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><Hash value={x.agent_id} head={8} tail={6} to={href("agents") + `?q=${encodeURIComponent(x.name ?? x.agent_id)}`} /><span style={{ fontFamily: "inherit" }}>{x.name ?? "unnamed"} · {x.status ?? "—"}{x.verified_by ? " · verified" : ""}</span></span>, title: x.agent_id })),
            ...a.rewards.map((r) => ({ k: `Rewards · ${r.kind}`, v: `${int(r.n)} records · ${compactFlop(r.planck)}` })),
            ...a.slashing.map((s, n) => ({ k: `Slashed · ${s.scope}`, v: `${compactFlop(s.amount_planck)} at block ${int(s.height)} (${s.method})` })),
            ...a.voucher_issuance.map((v, n) => ({ k: `Voucher instrument ${n + 1}`, v: `${int(v.n)} issuances · ${compactFlop(v.planck)}`, title: v.instrument })),
          ]} />
        </Section>
      )}

      <Note>{a.note}</Note>
      {chainBalance && <span style={{ font: `400 12px/1.5 sans-serif`, color: TX2 }}>{chainBalance.source}.</span>}
    </div>
  );
}
