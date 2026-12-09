/**
 * Helpers shared by the API's route modules.
 *
 * Conventions every route follows:
 *  - amounts leave as exact decimal strings of planck; the client formats;
 *  - Postgres bigint/numeric arrive as strings and are converted where they
 *    are counts or heights, never where they are money;
 *  - a metric names the definition it was computed under (`key@version`);
 *  - what is not indexed is a 404 with a reason, never a substitute value.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { metricRef } from "@sentinel-explorer/core";

export type Deps = { pool: pg.Pool };

export const PAGE_MAX = 100;
export const PAGE_DEFAULT = 25;
export const SS58 = /^5[1-9A-HJ-NP-Za-km-z]{47}$/;
export const HASH = /^0x[0-9a-fA-F]{64}$/;

export const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
/**
 * Money as an exact decimal string of an integer number of planck. A decimal
 * string with only trailing zeros after the point (a numeric sum such as
 * "12.000") is an integer; anything fractional, imprecise or absent is null —
 * money is never rounded or formatted here.
 */
export const amount = (v: unknown): string | null => {
  if (typeof v === "number") return Number.isSafeInteger(v) ? String(v) : null;
  if (typeof v === "string") {
    const m = v.match(/^(-?\d+)(?:\.0+)?$/);
    return m ? m[1]! : null;
  }
  return null;
};
/** Exact decimal string from a chain value: canonical hex, decimal string or a safe number. */
export const integer = (v: unknown): string | null => {
  if (typeof v === "number" && Number.isSafeInteger(v)) return String(v);
  if (typeof v === "string" && /^0x[0-9a-fA-F]{1,32}$/.test(v)) return BigInt(v).toString();
  if (typeof v === "string" && /^\d{1,39}$/.test(v)) return v;
  return null;
};
export const flag = (v: unknown): boolean | null => (typeof v === "boolean" ? v : null);

/** A clamp with a default: a number is brought to its nearest bound; anything else is the default. */
const bound = (raw: unknown, fallback: number, min: number, max: number): number => {
  const n = Number(raw);
  return raw === undefined || raw === null || raw === "" || !Number.isFinite(n) ? fallback : Math.min(max, Math.max(min, Math.trunc(n)));
};
export const limitOf = (q: Record<string, unknown> | undefined, fallback = PAGE_DEFAULT): number => bound(q?.limit, fallback, 1, PAGE_MAX);
export const hoursOf = (q: Record<string, unknown> | undefined, fallback = 24, max = 720): number => bound(q?.hours, fallback, 1, max);
export const bad = (reply: FastifyReply, message: string) => reply.code(400).send({ error: message });
export const missing = (reply: FastifyReply, what: string) => reply.code(404).send({ error: `${what} is outside what this explorer has indexed` });
export const query = (req: FastifyRequest) => (req.query ?? {}) as Record<string, string | undefined>;

/** Keyset cursor "height:position" — the last row of the previous page; rows come back newest first. */
export function cursor(before: string | undefined, position: "ext_index" | "event_index"): { sql: string; params: unknown[] } {
  const m = (before ?? "").match(/^(\d+)(?::(\d+))?$/);
  if (!m) return { sql: "true", params: [] };
  return { sql: `(height, ${position}) < ($1, $2)`, params: [Number(m[1]), Number(m[2] ?? 0)] };
}

/**
 * One place that numbers SQL parameters. Cursor parameters come first, then
 * one numbered parameter per filter, and the page limit last. A fragment
 * without a `?` placeholder is a constant condition and binds nothing.
 */
export function filters(before: string | undefined = undefined, position: "ext_index" | "event_index" = "ext_index") {
  const cur = cursor(before, position);
  const params: unknown[] = [...cur.params];
  const conds: string[] = [cur.sql];
  return {
    cur,
    add(fragment: string, value?: unknown) {
      if (!fragment.includes("?")) {
        conds.push(fragment);
        return;
      }
      params.push(value);
      conds.push(fragment.replace(/\?/g, `$${params.length}`));
    },
    where: () => conds.join(" and "),
    /** The bound values so far (cursor, then filters), for callers that add more parameters. */
    values: () => [...params],
    paramsWithLimit(limit: number) {
      return [...params, limit];
    },
    limitPlaceholder: () => `$${params.length + 1}`,
  };
}

/** Single-flight TTL memo: a burst of identical requests costs one query. Failures are never cached. */
export function memo<T>(ttlMs: number, fn: () => Promise<T>): () => Promise<T> {
  let at = 0;
  let pending: Promise<T> | null = null;
  return () => {
    if (pending && Date.now() - at < ttlMs) return pending;
    at = Date.now();
    pending = fn().catch((e) => {
      at = 0;
      throw e;
    });
    return pending;
  };
}

/** `key@version` references for a metric list, so a number is never read with the wrong meaning. */
export const definitions = (...keys: string[]): Record<string, string> => Object.fromEntries(keys.map((k) => [k, metricRef(k)]));

/** Height bounds of a time window: `[lo, hi]` are block heights; null when no blocks are indexed. */
export async function heightRange(pool: pg.Pool, hours: number): Promise<{ lo: number; hi: number } | null> {
  const { rows } = await pool.query<{ lo: string | null; hi: string | null }>(
    `select (select min(height) - 1 from blocks where time >= now() - make_interval(hours => $1)) as lo, (select max(height) from blocks) as hi`,
    [hours],
  );
  const r = rows[0];
  return r && r.hi !== null ? { lo: Number(r.lo ?? 0), hi: Number(r.hi) } : null;
}

/** Oldest height whose raw extrinsics and events are still stored. */
export async function rawWindowStart(pool: pg.Pool): Promise<number | null> {
  const { rows } = await pool.query<{ lo: string | null }>(`select min(height) as lo from extrinsics`);
  return rows[0]?.lo === null || rows[0] === undefined ? null : Number(rows[0].lo);
}

export function registerHealth(app: FastifyInstance, pool: pg.Pool): void {
  app.get("/health", async () => {
    await pool.query("select 1");
    return { ok: true };
  });
}
