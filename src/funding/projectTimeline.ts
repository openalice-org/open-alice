import type { TimeWindow } from "../types";
import { yearBounds } from "../lib/people";
import { activeProject, projectOrganisation, regionalMembers, type Project } from "./fundingData";
import links from "./projectPapers.json";
import range from "./citationRange.json";

export type TimeAxis = "calendar" | "relative";
export type SortField = "name" | "organisation" | "partners" | "start" | "award" | "papers" | "lead" | "funder";
const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base", ignorePunctuation: true });

export function hasProjectLink(project: Project) {
  return project.currency === "EUR" ? project.publications > 0 : project.evidence === "person";
}
type Paper = [doiKey: number, year: number | null];
const paperIndex = links as unknown as Record<string, Paper[]>;
export function bounds(from: string | null, to: string | null): [number, number] | null {
  if (!from || !to || from > to) return null;
  return [Number(from.slice(0,4)), Number(to.slice(0,4))];
}

export function timelineRow(project: Project) {
  return scopedTimelineRow(project, "Nordics");
}

export function scopedTimelineRow(project: Project, scope: string, names?: Map<string,string>) {
  const papers = paperIndex[project.id] ?? [];
  const years = new Map<number, number>();
  for (const [, year] of papers) {
    if (year != null) years.set(year, (years.get(year) ?? 0) + 1);
  }
  const span = bounds(project.start, project.end);
  const members = regionalMembers(project, scope);
  const partners = members.filter(m => !m.coordinator).map(m => m.label);
  const pi = project.roles.find(role => role.role === "PI");
  const lead = pi ? names?.get(pi.person) : undefined;
  const funder = project.currency === "SEK" ? project.sourceId.split("_").at(-1) : undefined;
  return { project, organisation: projectOrganisation(project), members, partners, lead, funder,
    papers, years, span, grant: bounds(project.fundingStart, project.fundingEnd) };
}
export type TimelineRow = ReturnType<typeof timelineRow>;

export function axisYear(year: number, start: number, axis: TimeAxis) {
  return axis === "relative" ? year - start : year;
}

export function yearLabel(year: number, axis: TimeAxis) {
  if (axis === "calendar" || year === 0) return String(year);
  return year > 0 ? "+" + year : "−" + Math.abs(year);
}

// Keep one DOI per bar. After aligning project starts, a shared paper
// can belong to different offsets, but only once at any given offset.
function addPaper(bins: Map<number, Set<number>>, x: number, doi: number) {
  const bin = bins.get(x);
  if (bin) bin.add(doi);
  else bins.set(x, new Set([doi]));
}

export function activeProjectCounts(rows: TimelineRow[], axis: TimeAxis, from = -Infinity, to = Infinity) {
  const bins = new Map<number, number>();
  for (const {span} of rows) {
    if (!span) continue;
    for (let year = Math.max(span[0],from); year <= Math.min(span[1],to); year++) {
      const x = axisYear(year,span[0],axis);
      bins.set(x,(bins.get(x) ?? 0) + 1);
    }
  }
  return bins;
}

// Use a common ruler when switching sources. Each histogram still scales
// to its own selected cohort before the playback window is applied.
export function axisScale(rows: TimelineRow[], axis: TimeAxis, ruler = rows) {
  let lo = Infinity, hi = -Infinity;
  const bins = new Map<number, Set<number>>();
  for (const {span,papers} of rows) {
    if (!span) continue;
    for (const [doi, year] of papers) if (year != null) addPaper(bins, axisYear(year,span[0],axis), doi);
  }
  for (const { project, span, grant, years } of ruler) {
    if (!span) continue;
    const origin = axis === "relative" ? span[0] : 0;
    if (years.size) {
      const first = (range.earliest as Record<string,number>)[project.id];
      if (first) lo = Math.min(lo, first - origin);
      hi = Math.max(hi, range.through - origin);
    }
    lo = Math.min(lo, span[0] - origin, (grant?.[0] ?? Infinity) - origin, ...Array.from(years.keys(), y => y - origin));
    hi = Math.max(hi, span[1] - origin, (grant?.[1] ?? -Infinity) - origin, ...Array.from(years.keys(), y => y - origin));
  }
  if (!Number.isFinite(lo)) return null;
  if (axis === "relative") {
    lo = Math.min(-2, lo);
    hi = Math.max(6, hi);
  } else {
    lo -= 1;
    hi = Math.max(hi + 1, lo + 6);
  }
  const length = hi - lo + 1;
  return { lo, hi, length, peak: Math.max(1, ...Array.from(bins.values(), bin => bin.size)), years: Array.from({ length }, (_, i) => lo + i),
    position: (year: number) => 100 * (year - lo + .5) / length };
}
export type Scale = NonNullable<ReturnType<typeof axisScale>>;

export function projectSeries(rows: TimelineRow[], window: TimeWindow, axis: TimeAxis) {
  const [from, to] = yearBounds(window);
  const papers = new Set<number>();
  const series = new Map<number, number>();
  const bins = new Map<number, Set<number>>();
  let undatedLinks = 0, linkedProjects = 0;
  const visible = [];
  for (const row of rows) {
    const { project, span } = row;
    const observed = row.papers.filter(([, y]) => y === null ? window === "all" : y >= from && y <= to);
    // Keep an earlier/later linked publication visible in its own year.
    if (window !== "all" && !observed.length && (!span || !activeProject(project, window))) continue;
    for (const [doi, year] of observed) {
      papers.add(doi);
      if (year == null || !span) { undatedLinks++; continue; }
      const x = axisYear(year, span[0], axis);
      addPaper(bins, x, doi);
      series.set(x, (series.get(x) ?? 0) + 1);
    }
    if (row.papers.length) linkedProjects++;
    visible.push({ ...row, count: row.papers.length ? observed.length : null });
  }
  const paperCounts = new Map(Array.from(bins, ([x, bin]) => [x, bin.size] as const));
  return { visible, series, paperCounts, papers: papers.size, linkedProjects, undatedLinks, from, to };
}
export type Reading = ReturnType<typeof projectSeries>["visible"][number];

export function orderBy(field: SortField, descending: boolean) {
  return (a: Reading, b: Reading) => {
    const value = (r: Reading) => field === "name" ? r.project.title : field === "organisation" ? r.organisation?.label :
      field === "partners" ? r.partners.join(", ") || null : field === "lead" ? r.lead : field === "funder" ? r.funder : field === "start" ? r.project.start :
      field === "award" ? r.project.award : r.count;
    const left = value(a), right = value(b);
    if (left == null && right != null) return 1;
    if (right == null && left != null) return -1;
    // Keep monetary rankings within one denomination, in both directions.
    if (field === "award" && a.project.currency !== b.project.currency)
      return a.project.currency === "EUR" ? -1 : 1;
    const delta = typeof left === "number" && typeof right === "number" ? left - right :
      collator.compare(String(left ?? ""), String(right ?? ""));
    return (descending ? -delta : delta) || collator.compare(a.project.title, b.project.title) || a.project.id.localeCompare(b.project.id);
  };
}
