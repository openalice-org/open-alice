import type { DomainShares, Person, TimeWindow } from "../types";
import { inMockSensingArea, sensingAreas, sensingKey, sensingOrder } from "../fields/sensingAreas";
import { patentSummary } from "./patentFilter";
import { personPaperCountForWindow, yearBounds } from "./people";
import { simulatedDomains as purposes, domains, type Shard } from "../fields/mockShards";
import { DOMAIN_COLORS_VIVID, dominantDomainOf } from "./ternary";

export const DOMAIN_ORDER: (keyof DomainShares)[] = ["computing", "communication", "sensing"];
export const domainOrder = {quantum:DOMAIN_ORDER, photonics:domains.photonics.map(d=>d.id), nanofab:domains.nanofab.map(d=>d.id)};
export const GEO_COLOURS: Record<string,string> = {
  ...DOMAIN_COLORS_VIVID, ...Object.fromEntries(purposes.map(d=>[d.id,d.colour])),
  ...Object.fromEntries(sensingAreas.map(a => [sensingKey(a.id), a.colour])),
};
export const DOMAIN_LABELS: Record<string, string> = {
  ...Object.fromEntries(purposes.map(d=>[d.id,d.label])),
  ...Object.fromEntries(sensingAreas.map(a => [sensingKey(a.id), a.label])),
  computing: "Computing",
  communication: "Communication",
  sensing: "Sensing",
};
// Deliberately achromatic (dark/mid/light shades, not red/green/blue) so the
// geo map doesn't compete with the scatter view's colour language — ported
// from SPRINT 13's GEO_SHADES.
export const DOMAIN_SHADES: Record<string, string> = {
  ...Object.fromEntries(purposes.map((d,i)=>[d.id,["#3a3a37","#686863","#96968e","#bdbdb7","#3a3a37","#5d5d57","#86867e","#a3a39d","#cacac2"][i]])),
  ...Object.fromEntries(sensingAreas.map((a,i) => [sensingKey(a.id), ["#3a3a37","#7a7a74","#b7b7b1"][i]])),
  computing: "#3a3a37",
  communication: "#7a7a74",
  sensing: "#b7b7b1",
};

export interface GeoAggregate {
  people: number;
  /** Per-person patent counts when the export lacks record IDs. */
  patents: number;
  papers: number;
  /** true when `papers` came from the precomputed distinct-paper file rather
   *  than a person-summed fallback (which double-counts co-authored work). */
  papersDistinct: boolean;
  /** Citations to works in the publication window, summed per tracked author. */
  citations: number;
  slices: Record<string,number>;
  /** Same per-domain breakdown as `slices`, but weighted by each member's
   *  citation contribution (the same value summed into `citations`) instead
   *  of their paper count — lets the aid panel show a citations-by-domain
   *  split when Geo is sized by citations. Always person-summed: unlike
   *  `slices` there's no precomputed distinct source to prefer, so this
   *  double-counts a co-authored paper's citations once per co-author the
   *  same way the plain `citations` total does. */
  citationSlices: Record<string,number>;
  /** One entry per person at the domain level. Sensing subdomains may overlap. */
  peopleSlices: Record<string,number>;
}

/** A domain in the filter always selects people, even when the roster sorts by output. */
export function primaryDomainOf(person: Person) {
  const profile = person.shardProfile;
  return profile ? domains[profile.shard][profile.primary].id : dominantDomainOf(person);
}

// Count each membership once, keeping a person's contribution intact in each
// matching option. Geographic totals still count the person just once.
function sensingMemberships(person: Person) {
  return sensingAreas.filter(a => inMockSensingArea(person.id, a.id)).map(a => sensingKey(a.id));
}

export function primaryDomainTotals(
  members: Person[], shard: Shard, window: TimeWindow, metric: "people" | "papers" | "citations" | "patents",
  includeSensingAreas = false,
): Record<string, number> {
  const keys = includeSensingAreas ? [...domainOrder[shard], ...sensingOrder] : domainOrder[shard];
  const totals: Record<string, number> = Object.fromEntries(keys.map(k => [k, 0]));
  // A patent can have several inventors. Deduplicate within each selectable
  // group, just as we do for the corresponding country and university rows.
  if (metric === "patents") {
    const groups = new Map(keys.map(key => [key, [] as Person[]]));
    for (const person of members) {
      const key = primaryDomainOf(person);
      if (!key) continue;
      groups.get(key)?.push(person);
      if (includeSensingAreas && key === "sensing") {
        for (const area of sensingMemberships(person)) groups.get(area)?.push(person);
      }
    }
    for (const [key, group] of groups) totals[key] = patentSummary(group).patents;
    return totals;
  }
  const [from, to] = yearBounds(window);
  for (const person of members) {
    const key = primaryDomainOf(person);
    if (!key) continue;
    const amount = metric === "people" ? 1 : metric === "papers"
      ? personPaperCountForWindow(person, window) ?? 0 : windowedCitations(person, from, to);
    totals[key] += amount;
    if (includeSensingAreas && key === "sensing") {
      for (const area of sensingMemberships(person)) totals[area] += amount;
    }
  }
  return totals;
}

function windowedCitations(p: Person, from: number, to: number): number {
  if (!p.yearly) return 0;
  let sum = 0;
  for (const year in p.yearly) {
    if (+year >= from && +year <= to) sum += p.yearly[year].citations;
  }
  return sum;
}

/**
 * Rolls up a group of people into people/papers counts plus a domain-share
 * breakdown, weighted by each person's quantum paper count — mirrors
 * SPRINT 13's geoAggregatesByUni/geoAggregatesByCountry. Prefers precomputed
 * distinct values (from paper_counts_geo.json) when available; falls back to
 * summing person-level fields otherwise.
 */
export function aggregateGeo(
  members: Person[],
  distinctPapers?: number,
  distinctSlices?: DomainShares,
  window: TimeWindow = "all",
  shard:Shard = members[0]?.shardProfile?.shard ?? "quantum",
  bySensingArea = false,
): GeoAggregate {
  let summedPapers = 0;
  let summedCitations = 0;
  const [from, to] = yearBounds(window);
  const order = bySensingArea ? sensingOrder : domainOrder[shard];
  const empty = ():Record<string,number> => Object.fromEntries(order.map(key=>[key,0]));
  const slices = empty(), citationSlices = empty(), peopleSlices = empty();
  members.forEach((p) => {
    const primary = primaryDomainOf(p);
    if (!bySensingArea && primary) peopleSlices[primary]++;
    if (p.shardProfile) {
      for (const paper of p.shardProfile.papers) {
        if (paper.year < from || paper.year > to) continue;
        slices[paper.mockDomain!]++;
        citationSlices[paper.mockDomain!] += paper.citations;
        summedCitations += paper.citations;
        summedPapers++;
      }
      return;
    }
    const papers = personPaperCountForWindow(p,window) ?? 0;
    summedPapers += papers;
    const personCitations = windowedCitations(p, from, to);
    summedCitations += personCitations;
    if (bySensingArea) {
      for (const area of sensingMemberships(p)) {
        peopleSlices[area]++;
        slices[area] += papers;
        citationSlices[area] += personCitations;
      }
    } else if (p.computing_share != null && p.communication_share != null && p.sensing_share != null) {
      slices.computing += papers * p.computing_share;
      slices.communication += papers * p.communication_share;
      slices.sensing += papers * p.sensing_share;
      citationSlices.computing += personCitations * p.computing_share;
      citationSlices.communication += personCitations * p.communication_share;
      citationSlices.sensing += personCitations * p.sensing_share;
    }
  });
  const papersDistinct = distinctPapers != null;
  return {
    people: members.length,
    patents: patentSummary(members).patents,
    papers: papersDistinct ? distinctPapers! : summedPapers,
    papersDistinct,
    citations: summedCitations,
    slices: distinctSlices && !bySensingArea ? {...distinctSlices} : slices,
    citationSlices,
    peopleSlices,
  };
}
