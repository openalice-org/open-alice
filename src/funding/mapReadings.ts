import type { Person } from "../types";
import { UNI_GEO } from "../lib/uniGeo";
import { primaryDomainOf } from "../lib/geoAggregate";
import { type Currency, type Project } from "./fundingData";

// Keep the scale fixed across countries and domains. Older project records
// without a participant amount cannot produce a mark on the funding map.
export function fundingYears(records: Project[], currency: Currency, countries?: Map<string, string>) {
  let first = Infinity, last = -Infinity;
  for (const p of records) {
    if (p.currency !== currency || !p.start || !p.end || p.end < p.start) continue;
    if (!p.members.some(m => m.amount !== null && m.amount > 0 &&
      (!countries || (UNI_GEO[m.institution] && countries.get(m.institution) === m.country)))) continue;
    first = Math.min(first, Number(p.start.slice(0, 4)));
    last = Math.max(last, Number(p.end.slice(0, 4)));
  }
  return first <= last ? { first, last } : null;
}

export type Mix = Record<string, number>;
export type Reading = {
  name: string; country: string; patents: number; amount: number | null;
  unknown: number; projects: Set<string>; patentMix: Mix; researchMix: Mix;
};

export function reading(name: string, country: string): Reading {
  return { name, country, patents: 0, amount: null, unknown: 0, projects: new Set(), patentMix: {}, researchMix: {} };
}

export function addMix(mix: Mix, other: Mix) {
  for (const [k,v] of Object.entries(other)) mix[k] = (mix[k] ?? 0) + v;
}

// Source amounts and patent links are independent observations. Not even
// the joint display intersects the project population with inventors.
export function readMap(countries: Map<string, string>, cohort: Person[], projects: Project[], currency: Currency,
  domains: Map<string, string | null>) {
  const sites = new Map<string, Reading>();
  for (const [name, cc] of countries) if (UNI_GEO[name]) sites.set(name, reading(name, cc));
  for (const p of cohort) {
    const row = sites.get(p.university);
    if (!row || !p.total_patents) continue;
    row.patents += p.total_patents;
    const k = primaryDomainOf(p) ?? "unknown";
    row.patentMix[k] = (row.patentMix[k] ?? 0) + p.total_patents;
  }
  const seen = new Set<string>();
  const linked = new Map<string, Set<string>>();
  for (const project of projects) {
    if (project.currency !== currency) continue;
    for (const member of project.members) {
      const row = sites.get(member.institution);
      const key = project.id + ":" + member.country + ":" + member.id;
      if (!row || row.country !== member.country || seen.has(key)) continue;
      seen.add(key);
      row.projects.add(project.id);
      if (member.amount === null) row.unknown++;
      else row.amount = (row.amount ?? 0) + member.amount;

      // Colour describes the profiles linked to this project portfolio.
      // Count each researcher once at this site, never split money by field.
      let people = linked.get(row.name);
      if (!people) linked.set(row.name, people = new Set());
      for (const id of project.authors) people.add(id);
      for (const role of project.roles) people.add(role.person);
    }
  }
  for (const [name, people] of linked) {
    const mix = sites.get(name)!.researchMix;
    for (const id of people) {
      const k = domains.get(id) ?? "unknown";
      mix[k] = (mix[k] ?? 0) + 1;
    }
  }
  return sites;
}

export function rollUp(rows: Reading[], name: string, country = "") {
  const result = reading(name, country);
  for (const row of rows) {
    result.patents += row.patents;
    if (row.amount != null) result.amount = (result.amount ?? 0) + row.amount;
    result.unknown += row.unknown;
    for (const id of row.projects) result.projects.add(id);
    addMix(result.patentMix, row.patentMix);
    addMix(result.researchMix, row.researchMix);
  }
  return result;
}

export function localSites(sites: Map<string, Reading>, scope: string) {
  return [...sites.values()].filter(r => scope === "Nordics" || scope === "country:" + r.country || scope === r.name);
}
