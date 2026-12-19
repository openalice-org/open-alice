// Small formatting helpers, ported from SPRINT 13's fmtInt-style space grouping.

export function fmtInt(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return "0";
  return Math.round(n).toLocaleString("en-US").replace(/,/g, " ");
}
/** Metric keys are plural. A single early observation needs a singular label. */
export function metricUnit(unit: string, count: number) {
  if (count !== 1) return unit;
  return unit === "people" ? "person" : unit.replace(/s$/, "");
}
