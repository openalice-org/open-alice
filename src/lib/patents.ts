import type { Person } from "../types";

export function isPatentHolder(p: Person): boolean {
  return (p.total_patents || 0) > 0;
}

export interface PatentSummary {
  holders: number;
  patents: number;
  /**
   * True when every holder carries patent records, so a patent shared by two
   * holders is counted once. Otherwise `patents` sums each holder's own count
   * and can count a shared patent twice (the current export has counts only).
   */
  distinct: boolean;
}

export function patentSummary(people: Person[]): PatentSummary {
  const holders = people.filter(isPatentHolder);
  const distinct = holders.length > 0 && holders.every((p) => (p.patents?.length ?? 0) > 0);
  if (distinct) {
    const ids = new Set<string>();
    holders.forEach((p) => p.patents!.forEach((pt) => ids.add(pt.epo_id)));
    return { holders: holders.length, patents: ids.size, distinct };
  }
  return { holders: holders.length, patents: holders.reduce((sum, p) => sum + (p.total_patents || 0), 0), distinct };
}
