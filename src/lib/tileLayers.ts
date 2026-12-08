import type { MosaicTile } from "./mosaic";

/** All tiles of one colour drawn as a single shape. */
export interface TileLayer {
  fill: string;
  d: string;
}

/**
 * Merges tiles into one shape per colour. A wheel has thousands of tiles but
 * only a handful of colours, and a handful of shapes is far cheaper for the
 * browser to create, restyle and paint than thousands of elements.
 */
export function mergeTiles(tiles: Iterable<MosaicTile>): TileLayer[] {
  const byFill = new Map<string, string[]>();
  for (const tile of tiles) {
    const list = byFill.get(tile.fill);
    if (list) list.push(tile.d);
    else byFill.set(tile.fill, [tile.d]);
  }
  return [...byFill].map(([fill, parts]) => ({ fill, d: parts.join(" ") }));
}
