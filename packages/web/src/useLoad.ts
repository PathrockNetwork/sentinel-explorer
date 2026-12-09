import { useEffect, useState } from "react";
import { ApiError } from "./api";

export type Loaded<T> = { data: T | null; error: string | null; notFound: boolean; loading: boolean; reload: () => void };

/**
 * Load once per key (a detail page's identifier) and reload when it changes.
 * An error keeps the previous data off screen: stale figures are never shown
 * as if they belonged to the requested record.
 */
export function useLoad<T>(load: () => Promise<T>, key: string): Loaded<T> {
  const [state, setState] = useState<{ key: string; data: T | null; error: string | null; notFound: boolean }>({ key, data: null, error: null, notFound: false });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setState({ key, data: null, error: null, notFound: false });
    load()
      .then((data) => {
        if (!cancelled) setState({ key, data, error: null, notFound: false });
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        const notFound = e instanceof ApiError && e.status === 404;
        setState({ key, data: null, error: e instanceof Error ? e.message : "Request failed", notFound });
      });
    return () => {
      cancelled = true;
    };
    // The key identifies the load; `load` closes over it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, revision]);
  return {
    data: state.key === key ? state.data : null,
    error: state.key === key ? state.error : null,
    notFound: state.key === key && state.notFound,
    loading: state.key !== key || (state.data === null && state.error === null),
    reload: () => setRevision((n) => n + 1),
  };
}
