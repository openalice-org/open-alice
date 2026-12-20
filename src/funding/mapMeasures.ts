export type Measure = "patents" | "funding";
export type MapMeasures = { by: Measure; both: boolean; alphabetical: boolean } | null;

export function toggleMeasure(current: MapMeasures, key: Measure): MapMeasures {
  if (!current) return { by: key, both: false, alphabetical: false };
  if (current.both) return { ...current, both: false, by: key === "patents" ? "funding" : "patents" };
  if (current.by === key) return null;
  return { by: key, both: true, alphabetical: false };
}

export function hasMeasure(current: MapMeasures, key: Measure) {
  return !!current && (current.both || current.by === key);
}
