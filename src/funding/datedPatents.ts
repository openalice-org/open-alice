import type { Person, TimeWindow } from "../types";
import { yearBounds } from "../lib/people";
import records from "./patentYears.json";

// One entry per researcher and WO publication. Several researchers can share
// a document. The year dates publication, not filing, grant or employment.
const byPerson = new Map(Object.entries(records).map(([id, links]) => [id, Object.values(links)]));
const dates = [...byPerson.values()].flat();
export const patentYears = { first: Math.min(...dates), last: Math.max(...dates) };

export function patentScale(grants: { first: number; last: number } | null) {
  if (!grants) return patentYears;
  // Do not compare planned projects with years of unobserved patent activity.
  return { first: Math.max(grants.first, patentYears.first), last: Math.min(grants.last, patentYears.last) };
}

export function datedPatentHolders(people: Person[], period: TimeWindow): Person[] {
  const [start, end] = yearBounds(period);
  const result: Person[] = [];
  for (const person of people) {
    const years = byPerson.get(person.id);
    if (!years) continue;
    const count = years.filter(year => year >= start && year <= end).length;
    if (count) result.push({ ...person, patents: undefined, total_patents: count });
  }
  return result;
}
