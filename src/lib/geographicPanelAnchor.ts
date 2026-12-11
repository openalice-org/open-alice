import { geoMercator, geoPath } from "d3-geo";
import nordicsGeo from "../data/nordicsGeo.json";

export const GEO_VIEW_WIDTH = 1000;
export const GEO_VIEW_HEIGHT = 700;

export function geographicProjection(country?: string | null) {
  const outlines = nordicsGeo as Record<string, unknown>;
  const geometry = country ? outlines[country]
    : { type: "GeometryCollection", geometries: Object.values(outlines) };
  return geoMercator().fitExtent([[90, 60], [GEO_VIEW_WIDTH - 90, GEO_VIEW_HEIGHT - 60]], geometry as never);
}

const norwayTop = geoPath(geographicProjection()).bounds(nordicsGeo.NO as never)[0][1];

/** Match GeoView.css's reserved panel space, SVG limits and xMidYMid meet
 * letterboxing. The map's Norway coastline defines the shared desktop anchor,
 * including when the page opens directly in the discipline view. */
export function geographicPanelTop(width: number, height: number) {
  const svgWidth = Math.min(Math.max(0, width - 460), 1100);
  const svgHeight = Math.min(height, 780);
  const scale = Math.min(svgWidth / GEO_VIEW_WIDTH, svgHeight / GEO_VIEW_HEIGHT);
  return Math.round((height - GEO_VIEW_HEIGHT * scale) / 2 + norwayTop * scale);
}
