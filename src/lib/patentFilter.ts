import type { MapMode, Person } from "../types";
import { hasShares } from "./ternary";

export function supportsPatentFilter(view: MapMode): boolean {
  return view === "cartesian" || view === "domains" || view === "geo" || view === "list" || view === "taxonomy" || view === "projects";
}

export function patentHolders<T extends Person>(people: T[], view: MapMode): T[] {
  return people.filter(person => (person.total_patents || 0) > 0 && (view !== "domains" || person.shardProfile || hasShares(person)));
}

/** Use the same distinct record IDs and unmatched-record fallback as the patent graph. */
export function patentSummary(holders: Person[]) {
  const ids = new Set<string>();
  for (const person of holders) {
    if (person.patents?.length) {
      for (const patent of person.patents) ids.add(`pat-${patent.epo_id}`);
    } else {
      for (let i=0; i<(person.total_patents || 0); i++) ids.add(`pat-${person.id}-${i}`);
    }
  }
  return { people: holders.length, patents: ids.size };
}
