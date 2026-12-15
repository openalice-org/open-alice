import type { MapMode, Person } from "../types";
import { isGeoScope } from "./institutions";
import { isPatentHolder } from "./patents";
import { hasShares } from "./ternary";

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

/**
 * The people a view draws, so the panel and the footer count the same set as
 * the canvas: patent holders only when Axes or Domains filters for them, and
 * in Domains only people with a domain mix to place in the triangle.
 */
export function drawnPeople(people: Person[], mapMode: MapMode, patentHolders: boolean): Person[] {
  let out = people;
  if (isScatterMode(mapMode) && patentHolders) out = out.filter(isPatentHolder);
  if (mapMode === "domains") out = out.filter(hasShares);
  return out;
}
