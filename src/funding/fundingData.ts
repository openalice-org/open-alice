import type { TimeWindow } from "../types";
import { yearBounds } from "../lib/people";
import data from "./fundingIndex.json";

export type Currency = "EUR" | "SEK";
export type Participation = { id: string; institution: string; country: string; name: string; amount: number | null;
  basis: "net" | "contribution" | "administered"; role: string | null; ended: boolean; conflicting: boolean };
export type Project = {
  id: string; sourceId: string; title: string; fullTitle: string; funder: string; currency: Currency;
  start: string | null; end: string | null; fundingStart: string | null; fundingEnd: string | null;
  award: number | null; signature: string | null; source: string;
  evidence: "publication" | "person" | "candidate" | "reference"; keywords: boolean;
  members: Participation[]; roles: { person: string; role: "PI" | "Co-investigator" }[];
  authors: string[]; publications: number; planned: boolean; detail: string;
};
export const projects = data as Project[];
export const FUNDING_LAST_YEAR = Math.max(...projects.map(p => Number(p.end?.slice(0, 4) || 2026)));
export const NORDIC_COUNTRIES = new Set(["SE", "NO", "DK", "IS", "FI", "EE", "LV", "LT"]);
export const ALL_PROJECTS = "all-projects";
export const projectById = new Map(projects.map(p => [p.id, p]));

// Keep the role on the source record. A participant in the selected region
// need not be the coordinator, and some coordinators are not universities.
export function projectOrganisation(project: Project) {
  const role = project.currency === "EUR" ? "coordinator" : "administering organisation";
  const member = project.members.find(m => m.role === role);
  if (!member || member.name === "Unknown organisation") return null;
  return { label: organisationLabel(member), full: member.name, country: member.country };
}

export function organisationLabel(member: Pick<Participation, "institution" | "name">) {
  const mapped = !member.institution.startsWith("org:");
  const name = mapped ? member.institution : member.name.trim().replace(/^"(.+)"$/, "$1").replace(/""/g, '"');
  const short = mapped && name.match(/\(([A-Za-z0-9&.-]+)\)$/)?.[1];
  const label = short || (name === name.toUpperCase()
    ? name.replace(/\p{Lu}{4,}/gu, s => s[0] + s.slice(1).toLowerCase()).replace(/\b(FOR|OF|DE|LA|DEL|DA|IN|AND|THE)\b/g, s => s.toLowerCase())
    : name.replace(/^University of | University$/g, ""));
  return label;
}

// A Swecris record identifies the administrator of the award. It contains
// no allocation to that organisation or to individual consortium members.
export function regionalMembers(project: Project, scope: string) {
  const region = scope === ALL_PROJECTS || scope.startsWith("country:") ? scope : "Nordics";
  if (project.currency === "SEK") return [];
  return project.members.filter(m => memberInScope(m, region))
    .map(m => ({ ...m, label: organisationLabel(m), coordinator: m.role === "coordinator" }))
    .sort((a,b) => Number(b.coordinator) - Number(a.coordinator) || a.label.localeCompare(b.label, "en"));
}

export const projectsByPerson = new Map<string, Project[]>();
for (const project of projects) {
  for (const id of new Set([...project.roles.map(r => r.person), ...project.authors])) {
    const list = projectsByPerson.get(id) ?? [];
    list.push(project); projectsByPerson.set(id, list);
  }
}
export function activeProject(project: Project, window: TimeWindow) {
  if (window === "all") return true;
  if (!project.start || !project.end) return false;
  const [from, to] = yearBounds(window);
  return Number(project.start.slice(0, 4)) <= to && Number(project.end.slice(0, 4)) >= from;
}
// These are recorded PIs of projects overlapping the interval. Sources do not
// provide historical appointment intervals. Co-investigators are not leads.
export function leadIds(window: TimeWindow) {
  return new Set(projects.filter(p => activeProject(p, window)).flatMap(p => p.roles.filter(r => r.role === "PI").map(r => r.person)));
}
export function memberInScope(member: Pick<Participation, "institution" | "country">, scope: string) {
  return scope === ALL_PROJECTS || (scope === "Nordics" ? NORDIC_COUNTRIES.has(member.country)
    : scope.startsWith("country:") ? member.country === scope.slice(8) : member.institution === scope);
}
export function projectsInScope(entries: Project[], scope: string) {
  if (scope.startsWith("person:")) return entries.filter(p => p.roles.some(r => r.person === scope.slice(7)) || p.authors.includes(scope.slice(7)));
  return entries.filter(p => scope === ALL_PROJECTS || p.members.some(m => memberInScope(m, scope)));
}
export function fundingTotal(entries: Project[], scope: string, currency: Currency) {
  let amount = 0, known = 0, unknown = 0, legacy = 0;
  const seen = new Set<string>();
  for (const project of entries) {
    if (project.currency !== currency) continue;
    for (const member of project.members) {
      const key = project.id + ":" + member.country + ":" + member.id;
      if (!memberInScope(member, scope) || seen.has(key)) continue;
      seen.add(key);
      if (member.amount === null) unknown++;
      else { amount += member.amount; known++; if (member.basis === "contribution") legacy++; }
    }
  }
  return { amount: known ? amount : null, known, unknown, legacy };
}
export function money(amount: number | null, currency: Currency, compact = true) {
  if (amount === null) return "—";
  return new Intl.NumberFormat("en-GB", { style: "currency", currency,
    currencyDisplay: currency === "EUR" ? "symbol" : "code",
    notation: compact ? "compact" : "standard", maximumFractionDigits: compact ? 2 : 2 }).format(amount);
}
export function dateLabel(date: string | null) {
  if (!date) return "Unknown";
  if (date.length === 4) return date;
  return new Date(date.slice(0, 10) + "T12:00:00Z").toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
}
export function evidenceLabel(project: Project) {
  return project.evidence === "publication" ? `${project.publications} linked DOI`
    : project.evidence === "person" ? "ORCID-linked researcher" : project.evidence === "reference" ? "Research example" : "Candidate match";
}
