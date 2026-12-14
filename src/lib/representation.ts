import type { MapMode } from "../types";
import { isGeoScope } from "./institutions";

/**
 * How Axes and Domains draw the current population. It is not a user choice:
 * the scope decides it. A whole region (New Nordics or a country) has too many
 * people for one dot each, so it is summarised; a single university shows its
 * people.
 *
 * | Scope            | Axes      | Domains                              |
 * | ---------------- | --------- | ------------------------------------ |
 * | Nordics, country | boxplot   | hexdensity                           |
 * | University       | points    | points, or clusters when grouped     |
 */
export type Representation = "points" | "boxplot" | "hexdensity" | "clusters";

export function representationFor(mapMode: MapMode, scope: string, groupByPrimary: boolean): Representation {
  const broad = isGeoScope(scope);
  if (mapMode === "cartesian") return broad ? "boxplot" : "points";
  if (mapMode === "domains") return broad ? "hexdensity" : groupByPrimary ? "clusters" : "points";
  return "points";
}

/** Axes and Domains: the two views that draw people on a canvas and offer the cog's filters. */
export function isScatterMode(mapMode: MapMode): boolean {
  return mapMode === "cartesian" || mapMode === "domains";
}
