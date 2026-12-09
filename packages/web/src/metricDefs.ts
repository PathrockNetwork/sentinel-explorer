import { useEffect, useState } from "react";
import { getMetrics, type MetricDefinition } from "./api";

/**
 * Metric definitions, fetched once per page load and shared by every label.
 * A number on screen is only honest next to what it means, so tiles carry
 * `key@version` and resolve the wording from here.
 */
type Store = { value: Record<string, MetricDefinition> | null; promise: Promise<Record<string, MetricDefinition>> | null; at: number };
const store: Store = { value: null, promise: null, at: 0 };
const listeners = new Set<() => void>();

const load = (): Promise<Record<string, MetricDefinition>> => {
  if (store.value && Date.now() - store.at < 3_600_000) return Promise.resolve(store.value);
  if (store.promise) return store.promise;
  store.promise = getMetrics()
    .then((m) => {
      store.value = Object.fromEntries(m.metrics.map((d) => [`${d.key}@${d.version}`, d]));
      store.at = Date.now();
      return store.value;
    })
    .finally(() => {
      store.promise = null;
      listeners.forEach((l) => l());
    });
  return store.promise;
};

export const useMetricDefs = (): Record<string, MetricDefinition> => {
  const [, bump] = useState(0);
  useEffect(() => {
    const l = () => bump((n) => n + 1);
    listeners.add(l);
    load().catch(() => {});
    return () => {
      listeners.delete(l);
    };
  }, []);
  return store.value ?? {};
};

/** Short label for `key@version`, or the key itself when the definition is not loaded. */
export const metricLabel = (defs: Record<string, MetricDefinition>, ref: string | undefined | null): string | null => {
  if (!ref) return null;
  return defs[ref]?.label ?? ref.split("@")[0]?.replaceAll("_", " ") ?? ref;
};
