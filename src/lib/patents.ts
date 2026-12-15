import type { Person } from "../types";

export function isPatentHolder(p: Person): boolean {
  return (p.total_patents || 0) > 0;
}

export interface PatentSummary {
  holders: number;
  /**
   * Patent records counted once each (a patent shared by two holders is one),
   * plus the own count of every holder who has no records.
   */
  patents: number;
  /** True when every holder carries records, so `patents` is exact. */
  distinct: boolean;
  /** The part of `patents` that only comes from counts (no record behind it). */
  unrecorded: number;
}

export function patentSummary(people: Person[]): PatentSummary {
  const holders = people.filter(isPatentHolder);
  const ids = new Set<string>();
  let unrecorded = 0;
  holders.forEach((p) => {
    if (p.patents?.length) p.patents.forEach((pt) => ids.add(pt.epo_id));
    else unrecorded += p.total_patents || 0;
  });
  return { holders: holders.length, patents: ids.size + unrecorded, distinct: holders.length > 0 && unrecorded === 0, unrecorded };
}
