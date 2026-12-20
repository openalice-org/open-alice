import { createContext, useContext, useMemo, useState } from "react";
import { projects, type Currency, type Project } from "./fundingData";
import type { Reading, Mix } from "./mapReadings";

// The timeline and the map must start from the same unwindowed records.
export function useFundingSource() {
  const [currency, setCurrency] = useState<Currency>("EUR");
  // An ORCID filter in Swecris should never change the DOI selection in CORDIS.
  const [candidates, setCandidates] = useState({ EUR: true, SEK: true });
  const includeCandidates = candidates[currency];
  const setIncludeCandidates = (value: boolean) => setCandidates(previous =>
    previous[currency] === value ? previous : { ...previous, [currency]: value });
  const records = useMemo(() => projects.filter(p =>
    candidates[p.currency] || p.evidence === "publication" || p.evidence === "person"), [candidates]);
  return { currency, setCurrency, includeCandidates, setIncludeCandidates, records };
}

export const FundingContext = createContext<{
  sites: Map<string, Reading>; baseline: Map<string, Reading>;
  mapMix: Mix | null;
  currency: Currency; setCurrency: (value: Currency) => void; entries: Project[]; allYears: Project[];
  leadProjects: Set<string> | null;
  includeCandidates: boolean; setIncludeCandidates: (value: boolean) => void;
  restricted: boolean; unavailable: boolean;
  open: (scope: string, projectId?: string) => void;
} | null>(null);
export function useFunding() {
  const value = useContext(FundingContext);
  if (!value) throw new Error("FundingProvider missing");
  return value;
}
