import type { Person } from "../types";
import { NORDICS_SCOPE, isGeoScope, labelForScope } from "./institutions";
import { hasShares, ternaryUnit } from "./ternary";

/** One vote per positioned researcher, never one vote per university.
 * Country membership uses the same full-corpus institution map as the picker.
 * `people` has already been filtered to the selected scope and period.
 */
export function scatterScopeGroups(
  people: Person[],
  scope: string,
  mode: "cartesian" | "domains",
  universityCountries: Map<string, string>,
) {
  if (!isGeoScope(scope)) return [];
  const groups = new Map<string, Person[]>();
  for (const person of people) {
    const country = universityCountries.get(person.university);
    if (scope === NORDICS_SCOPE && !country) continue;
    const key = scope === NORDICS_SCOPE ? `country:${country}` : person.university;
    const members = groups.get(key) ?? [];
    members.push(person);
    groups.set(key, members);
  }
  return [...groups].flatMap(([groupScope, allMembers]) => {
    const members = allMembers.filter(person => mode === "domains"
      ? hasShares(person) && [person.sensing_share!, person.communication_share!, person.computing_share!]
        .every(value => Number.isFinite(value) && value >= 0)
        && person.sensing_share! + person.communication_share! + person.computing_share! > 0
      : Number.isFinite(person.x) && Number.isFinite(person.y));
    if (!members.length) return [];
    let x = 0;
    let y = 0;
    for (const person of members) {
      if (mode === "domains") {
        const { ux, uy } = ternaryUnit(person);
        x += ux;
        y += uy;
      } else {
        // Person-point jitter is display-only and must not move centroids.
        x += person.x;
        y += person.y;
      }
    }
    return [{
      scope: groupScope,
      label: labelForScope(groupScope),
      x: x / members.length,
      y: y / members.length,
      count: members.length,
      totalCount: allMembers.length,
      members,
    }];
  });
}
