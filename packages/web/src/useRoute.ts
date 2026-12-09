import { useEffect, useState } from "react";

/** The hash route split into path segments and query parameters. */
export type Route = { segments: string[]; path: string; query: URLSearchParams };

export function readRoute(): Route {
  const raw = window.location.hash.replace(/^#\/?/, "");
  const [pathPart, queryPart = ""] = raw.split("?");
  const segments = pathPart.split("/").filter(Boolean).map((s) => decodeURIComponent(s));
  return { segments, path: pathPart, query: new URLSearchParams(queryPart) };
}

/** Current hash route, re-read on every navigation. */
export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(readRoute);
  useEffect(() => {
    const onHash = () => setRoute(readRoute());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  return route;
}

/** A stable link to a hash route. */
export const href = (...parts: (string | number | null | undefined)[]) =>
  `#/${parts.filter((p) => p !== null && p !== undefined && p !== "").map((p) => encodeURIComponent(String(p))).join("/")}`;
