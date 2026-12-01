import type { PersonPaper } from "./personPapers";

/** What the trajectory line follows within each year. */
export type FollowMetric = "citations" | "fwci";

/**
 * The papers a person's trajectory runs through: exactly one per year, the one that ranks highest on
 * `metric`: the most cited paper, or the highest field-weighted citation impact (FWCI, which corrects
 * citations for field, year and document type). A year whose papers have no FWCI falls back to citations,
 * so the line never breaks. Sorted oldest to newest.
 */
export function pickHighlights(papers: PersonPaper[], metric: FollowMetric = "citations"): PersonPaper[] {
  const score = (p: PersonPaper) => (metric === "fwci" ? (p.fwci ?? -1) : p.citations);
  const rank = (a: PersonPaper, b: PersonPaper) => score(b) - score(a) || b.citations - a.citations || a.wid - b.wid;
  const best = new Map<number, PersonPaper>();
  for (const p of papers) {
    if (p.year <= 0) continue;
    const cur = best.get(p.year);
    if (!cur || rank(p, cur) < 0) best.set(p.year, p);
  }
  return [...best.values()].sort((a, b) => a.year - b.year);
}
