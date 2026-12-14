import type { DomainShares, PaperCounts, Person } from "../types";
import type { PersonSort, PlaceSort } from "../state/AppState";
import { COUNTRY_ORDER, NORDICS_SCOPE, labelForScope } from "./institutions";
import { DOMAIN_ORDER, aggregateGeo, type GeoAggregate } from "./geoAggregate";
import { studyInstitutionName } from "./studyInstitutionName";
import { personPaperCountForWindow } from "./people";
import type { TimeWindow } from "../types";

/** One line of the scope panel: a place to go into, or a researcher to inspect. */
export interface RosterRow {
  /** "country:XX", a university name, or a person id; the same ids the views use. */
  id: string;
  kind: "country" | "university" | "person";
  label: string;
  people: number;
  papers: number;
  citations: number;
  /** Places only: the same three measures within each domain (Geo ranks by one). */
  byDomain?: Record<keyof DomainShares, { people: number; papers: number; citations: number }>;
}

export type RosterMetric = "people" | "papers" | "citations";

function domainAmounts(agg: GeoAggregate): NonNullable<RosterRow["byDomain"]> {
  const out = {} as NonNullable<RosterRow["byDomain"]>;
  DOMAIN_ORDER.forEach((k) => {
    out[k] = { people: agg.peopleSlices[k], papers: agg.slices[k], citations: agg.citationSlices[k] };
  });
  return out;
}

/** A place's amount of `metric`, overall or within one domain. */
export function rowValue(row: RosterRow, metric: RosterMetric, domain: keyof DomainShares | null): number {
  return domain && row.byDomain ? row.byDomain[domain][metric] : row[metric];
}

export type RosterSort = PlaceSort | PersonSort;

function citationsOf(p: Person, window: TimeWindow): number {
  // Same measure the Geo aggregates use: corpus h-index over all time, or the
  // citations received inside the chosen window.
  return aggregateGeo([p], undefined, undefined, window).citations;
}

/**
 * The places one level below `scope` (countries under the New Nordics,
 * universities under a country), or the researchers of a university.
 * `people` must already be narrowed to the time window and any filter.
 */
export function rosterRows(
  people: Person[],
  scope: string,
  universityCountries: Map<string, string>,
  paperCounts: PaperCounts | null,
  window: TimeWindow,
  distinctPapers: boolean,
): RosterRow[] {
  if (scope === NORDICS_SCOPE) {
    const byCountry = new Map<string, Person[]>();
    people.forEach((p) => {
      const cc = universityCountries.get(p.university);
      if (!cc) return;
      if (!byCountry.has(cc)) byCountry.set(cc, []);
      byCountry.get(cc)!.push(p);
    });
    return COUNTRY_ORDER.filter((cc) => byCountry.has(cc)).map((cc) => {
      const members = byCountry.get(cc)!;
      const agg = aggregateGeo(members, distinctPapers ? paperCounts?.by_country?.[cc] : undefined, undefined, window);
      return {
        id: "country:" + cc,
        kind: "country",
        label: labelForScope("country:" + cc),
        people: agg.people,
        papers: agg.papers,
        citations: agg.citations,
        byDomain: domainAmounts(agg),
      };
    });
  }
  if (scope.startsWith("country:")) {
    const cc = scope.slice("country:".length);
    const byUni = new Map<string, Person[]>();
    people.forEach((p) => {
      if (universityCountries.get(p.university) !== cc) return;
      if (!byUni.has(p.university)) byUni.set(p.university, []);
      byUni.get(p.university)!.push(p);
    });
    return [...byUni.entries()].map(([name, members]) => {
      const agg = aggregateGeo(members, distinctPapers ? paperCounts?.by_institution?.[name] : undefined, undefined, window);
      return {
        id: name,
        kind: "university",
        label: studyInstitutionName(name),
        people: agg.people,
        papers: agg.papers,
        citations: agg.citations,
        byDomain: domainAmounts(agg),
      };
    });
  }
  return people
    .filter((p) => p.university === scope)
    .map((p) => ({
      id: p.id,
      kind: "person",
      label: p.name,
      people: 1,
      papers: personPaperCountForWindow(p, window) ?? p.quantum_papers ?? 0,
      citations: citationsOf(p, window),
    }));
}

/** Sorts rows; with a domain, places rank by their amount in it (A–Z then ranks by people). */
export function sortRoster(rows: RosterRow[], sort: RosterSort, domain: keyof DomainShares | null = null): RosterRow[] {
  const byName = (a: RosterRow, b: RosterRow) => a.label.localeCompare(b.label);
  const out = [...rows];
  if (sort === "name" && !domain) return out.sort(byName);
  const metric: RosterMetric = sort === "name" ? "people" : sort;
  return out.sort((a, b) => rowValue(b, metric, domain) - rowValue(a, metric, domain) || byName(a, b));
}

export const PLACE_SORT_LABELS: Record<PlaceSort, string> = { people: "People", papers: "Papers", citations: "Citations", name: "A–Z" };
export const PERSON_SORT_LABELS: Record<PersonSort, string> = { name: "A–Z", papers: "Papers", citations: "Citations" };
