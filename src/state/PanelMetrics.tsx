import { createContext, useContext, useMemo, type ReactNode } from "react";
import { aggregateGeo } from "../lib/geoAggregate";
import type { PaperCounts, Person, TimeWindow } from "../types";

type Metrics = { people: number; papers: number; citations: number; patents: number };
const PanelMetricsContext = createContext(new Map<string, Metrics>());

/** Every graphical roster reads the same windowed population and metric definitions. */
export function PanelMetricsProvider({ people, countries, paperCounts, timeWindow, children }: {
  people: Person[]; countries: Map<string, string>; paperCounts: PaperCounts | null;
  timeWindow: TimeWindow; children: ReactNode;
}) {
  const metrics = useMemo(() => {
    const result = new Map<string, Metrics>();
    const groups = new Map<string, Person[]>();
    for (const person of people) {
      result.set(person.id, aggregateGeo([person], undefined, undefined, timeWindow));
      const country = countries.get(person.university);
      for (const key of [person.university, ...(country ? [`country:${country}`] : [])]) {
        const members = groups.get(key) ?? [];
        members.push(person);
        groups.set(key, members);
      }
    }
    for (const [key, members] of groups) {
      const papers = key.startsWith("country:") ? paperCounts?.by_country?.[key.slice(8)] : paperCounts?.by_institution?.[key];
      result.set(key, aggregateGeo(members, papers, undefined, timeWindow));
    }
    return result;
  }, [people, countries, paperCounts, timeWindow]);
  return <PanelMetricsContext.Provider value={metrics}>{children}</PanelMetricsContext.Provider>;
}
export function usePanelMetrics() { return useContext(PanelMetricsContext); }
