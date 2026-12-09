import { useCallback } from "react";
import { usePolling } from "./usePolling";

/**
 * A polled loader with a stable identity per parameter set, so a page can pass
 * an inline loader without re-fetching on every render.
 */
export function useLive<T>(loader: () => Promise<T>, deps: unknown[], live: boolean, interval: number, cacheKey?: string) {
  // The dependencies define the request; the loader closes over them.
  const load = useCallback(loader, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return usePolling<T>(load, live, interval, cacheKey);
}
