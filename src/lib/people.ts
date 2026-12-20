import type { PaperCounts, Person, PresetWindow, TimeWindow } from "../types";

/** Match the person fields exposed by the scatter and table search UIs. */
export function matchesPersonSearch(person: Person, query: string): boolean {
  const needle = query.toLowerCase();
  return (
    person.name.toLowerCase().includes(needle) ||
    person.institution.toLowerCase().includes(needle) ||
    (person.topic ?? "").toLowerCase().includes(needle)
  );
}

/** Recent windows include the current calendar year. */
export function timeWindowCutoff(window: Exclude<PresetWindow, "all">): number {
  return new Date().getFullYear() - (window === "last5" ? 5 : 10) + 1;
}

export function isYearRange(window: TimeWindow): window is Exclude<TimeWindow, PresetWindow> {
  return window !== "all" && window !== "last5" && window !== "last10";
}

export function yearBounds(window: TimeWindow): [number, number] {
  if (window === "all") return [-Infinity, Infinity];
  if (!isYearRange(window)) return [timeWindowCutoff(window), Infinity];
  const separator = window.indexOf("-");
  const start = window.startsWith("through-") ? -Infinity : Number(window.slice(0, separator));
  return [start, Number(window.slice(separator + 1))];
}

// Project a selection onto the current scale without overwriting it on
// source changes. A disjoint selection opens the whole available period.
export function windowOnScale(requested: TimeWindow, years: { first: number; last: number }, bounded: boolean): TimeWindow {
  if (!bounded && !isYearRange(requested)) return requested;
  const [from, to] = yearBounds(requested);
  const start = Math.max(from, years.first), end = Math.min(to, years.last);
  if (start > end) return bounded ? `${years.first}-${years.last}` : "all";
  if (!bounded && start === years.first && end === years.last) return "all";
  return `${start}-${end}`;
}

/** Authorships in the selected window. Missing year data stays unknown. */
export function personPaperCountForWindow(person: Person, window: TimeWindow): number | null {
  if (window === "all") return person.quantum_papers;
  if (!person.yearly || Object.keys(person.yearly).length === 0) return null;
  const [from, to] = yearBounds(window);
  let papers = 0;
  for (const year in person.yearly) {
    if (+year >= from && +year <= to) papers += person.yearly[year].papers;
  }
  return papers;
}

export function filterByTimeWindow(people: Person[], window: TimeWindow): Person[] {
  if (window === "all") return people;
  const [from, to] = yearBounds(window);
  return people.filter(person => {
    // A career can span the interval without a single paper in it.
    if (person.yearly && Object.keys(person.yearly).length) {
      for (const year in person.yearly) {
        if (+year >= from && +year <= to && person.yearly[year].papers > 0) return true;
      }
      return false;
    }
    return [person.first_year, person.last_year].some(year => year != null && year >= from && year <= to);
  });
}

// The export only has deduplicated paper counts for its named windows.
export function paperCountsForWindow(counts: PaperCounts | null, window: TimeWindow): PaperCounts | null {
  if (!counts || window === "all") return counts;
  return isYearRange(window) ? null : counts[window] ?? null;
}
