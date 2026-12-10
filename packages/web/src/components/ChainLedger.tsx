import type { ReactNode } from "react";
import { ExplorerIcon, type ExplorerIconName } from "./ExplorerBrand";
import { int } from "../format";
import "./chain-ledger.css";

export const ledgerWindows = [
  { hours: 0, label: "All" }, { hours: 24, label: "24h" }, { hours: 168, label: "7d" }, { hours: 720, label: "30d" },
];
export const ledgerSizes = [10, 25, 50];

export function LedgerMetric({ label, value, note, icon, children }: {
  label: string; value: ReactNode; note?: string; icon: ExplorerIconName; children?: ReactNode;
}) {
  return <div className="block-metric">
    <ExplorerIcon name={icon}/>
    <div><h2>{label}</h2><strong>{value}</strong>{note && <small>{note}</small>}</div>
    {children}
  </div>;
}

export function LedgerPagination({ total, current, limit, noun, label, rangeLabel, sizes = ledgerSizes, onSize, onPage }: {
  total?: number; current: number; limit: number; noun: string; label: string; rangeLabel?: string; sizes?: readonly number[];
  onSize: (size: number) => void; onPage: (page: number) => void;
}) {
  const last = Math.max(1, Math.ceil((total ?? 0) / limit));
  const firstNumber = Math.max(1, Math.min(current - 2, last - 4));
  const pages = Array.from({ length: Math.min(5, last) }, (_, i) => firstNumber + i);
  return <footer className="block-footer"><label>Rows per page <select value={limit} onChange={e => onSize(Number(e.target.value))}>
        {sizes.map(n => <option key={n}>{n}</option>)}</select></label>
        {total !== undefined && <span>{total ? int((current - 1) * limit + 1) + "–" + int(Math.min(current * limit, total)) : "0"} of {int(total)} {noun}{rangeLabel && " (" + rangeLabel + ")"}</span>}
        {total !== undefined && <nav aria-label={label}>
          <button aria-label="First page" disabled={current === 1} onClick={() => onPage(1)}>«</button>
          <button aria-label="Previous page" disabled={current === 1} onClick={() => onPage(current - 1)}>‹</button>
          {pages[0] > 1 && <span aria-hidden="true">…</span>}
          {pages.map(p => <button key={p} aria-label={"Page " + p} aria-current={p === current ? "page" : undefined} onClick={() => onPage(p)}>{int(p)}</button>)}
          {pages[pages.length - 1] < last && <>{pages[pages.length - 1] < last - 1 && <span aria-hidden="true">…</span>}
            <button aria-label={"Page " + last} onClick={() => onPage(last)}>{int(last)}</button></>}
          <button aria-label="Next page" disabled={current >= last} onClick={() => onPage(current + 1)}>›</button>
          <button aria-label="Last page" disabled={current >= last} onClick={() => onPage(last)}>»</button>
        </nav>}
      </footer>;
}
