/** Formatting for chain figures. Money is only ever converted here, exactly. */

/** Planck (an exact decimal string) → FLOP as a number for charts; precision to 10⁻⁶ FLOP. */
export const planckToFlop = (planck: string | number | null | undefined): number | null => {
  if (planck === null || planck === undefined) return null;
  if (typeof planck === "number") return Number.isSafeInteger(planck) ? planck / 1e18 : null;
  if (!/^-?\d+$/.test(planck)) return null;
  return Number(BigInt(planck) / 10n ** 12n) / 1e6;
};

export const compact = (n: number | null | undefined, digits = 1): string =>
  n === null || n === undefined || !Number.isFinite(n) ? "—" : n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: digits });

/** "12.3k FLOP" for tiles where the exact figure would not fit. */
export const compactFlop = (planck: string | null | undefined, digits = 2): string => {
  const v = planckToFlop(planck);
  return v === null ? "—" : `${compact(v, digits)} FLOP`;
};

export const int = (n: number | string | null | undefined): string => {
  if (n === null || n === undefined || n === "") return "—";
  const v = Number(n);
  return Number.isFinite(v) ? v.toLocaleString("en-US", { maximumFractionDigits: 0 }) : "—";
};

/** A count from an exact string that may exceed double precision. */
export const bigCount = (n: string | number | null | undefined): string => {
  if (n === null || n === undefined || n === "") return "—";
  if (typeof n === "number") return int(n);
  return /^\d+$/.test(n) ? BigInt(n).toLocaleString("en-US") : "—";
};

export const windowLabel = (hours: number): string => (hours <= 24 ? `${hours}h` : hours % 24 === 0 ? `${hours / 24}d` : `${hours}h`);

export const pctText = (part: number | null | undefined, whole: number | null | undefined, digits = 1): string => {
  if (!part || !whole || !Number.isFinite(part) || !Number.isFinite(whole) || whole === 0) return "—";
  return `${((part / whole) * 100).toFixed(digits)}%`;
};

/** Short relative time ("4m 12s"), from the shared helper. */
export { agoFrom } from "./lib";
