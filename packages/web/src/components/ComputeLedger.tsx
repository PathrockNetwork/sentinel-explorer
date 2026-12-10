import type { ComponentProps } from "react";
import { LedgerMetric } from "./ChainLedger";
import { flop, formatUnits } from "../lib";
import { useMetricDefs } from "../metricDefs";
import { href, readRoute } from "../useRoute";
import "./compute-ledger.css";

export function ComputeAmount({ planck }: { planck: string | null | undefined }) {
  if (planck == null) return <>—</>;
  return <span title={flop(planck, 18)}>{formatUnits(planck, 18, 4)}<span className="compute-unit"> FLOP</span></span>;
}

export function ComputeMetric({ definition, title, ...props }: ComponentProps<typeof LedgerMetric> & { definition?: string; title?: string }) {
  const definitions = useMetricDefs();
  const description = definition && definitions[definition]?.description;
  return <div title={[title, description].filter(Boolean).join(" ") || undefined}><LedgerMetric {...props}/></div>;
}

export function setComputeFilter(section: "sessions" | "settlements", key: string, value: string) {
  const { query } = readRoute();
  if (value) query.set(key, value);
  else query.delete(key);
  location.hash = href(section) + (query.size ? "?" + query : "");
}
