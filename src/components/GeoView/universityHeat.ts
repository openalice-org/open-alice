import type { GeoProjection } from "d3-geo";
import { curveBasisClosed, line } from "d3-shape";
import { UNI_GEO } from "../../lib/uniGeo";

export interface HeatNode {
  mix?: Record<string,number>;
  name: string;
  cc: string;
  x: number;
  y: number;
  value: number;
}

export function overviewShift(cc: string) {
  // The same shortened sea crossing for the outlines, heat and zoom.
  return cc === "IS" ? 40 : -40;
}

export function projectInstitutions(
  values: {name: string; value: number; mix?:Record<string,number>}[], countries: Map<string, string>, projection: GeoProjection,
): HeatNode[] {
  return values.flatMap(({name, value, mix}) => {
    const cc = countries.get(name);
    const point = UNI_GEO[name] && projection(UNI_GEO[name]);
    if (!cc || !point || !(value > 0)) return [];
    return [{ name, cc, value, mix, x: point[0] + overviewShift(cc), y: point[1] }];
  }).sort((a, b) => a.y - b.y || a.x - b.x || a.name.localeCompare(b.name));
}

// One fixed grid in the overview's 1000 × 700 viewBox, including when a
// filter leaves a single location or no observations at all.
const STEP = 2.5;
const WIDTH = 1000 / STEP + 1;
const HEIGHT = 700 / STEP + 1;
const ring = line().curve(curveBasisClosed).digits(1);

// More intervals near zero keep small centres visible alongside large ones.
// Apply the same square root to the levels and field for interpolation.
export const LEVELS = [.00036, .0024, .012, .05, .155, .36, .66, .87].map(Math.sqrt);

// Use the full period with the same topic, metric and filters as the yardstick.
// The reference is independent of playhead position, including on direct entry.
export function heatReference(nodes: HeatNode[]) {
  return {
    peak: accumulate(nodes, 1, new Float32Array(WIDTH * HEIGHT)),
    totals: new Map(nodes.map(node => [node.name, node.value])),
  };
}

function accumulate(nodes: HeatNode[], spread: number, field: Float32Array, totals?: Map<string, number>) {
  field.fill(0);
  let peak = 0;
  for (const node of nodes) {
    const total = totals?.get(node.name);
    // Area follows the local fraction. Keep a small footprint so a lone
    // early publication can still register on the grid.
    const share = total ? Math.min(1, node.value / total) : 1;
    const width = spread * Math.sqrt(.16 + .84 * share);
    const radius = Math.ceil(70 * width / STEP);
    const distanceScale = (STEP / width) ** 2;
    const cx = node.x / STEP, cy = node.y / STEP;
    for (let j = Math.max(1, Math.ceil(cy - radius)); j <= Math.min(HEIGHT - 2, cy + radius); j++) {
      const dy = (j - cy) ** 2;
      for (let i = Math.max(1, Math.ceil(cx - radius)); i <= Math.min(WIDTH - 2, cx + radius); i++) {
        const d2 = ((i - cx) ** 2 + dy) * distanceScale;
        // Nearby campuses share foothills but retain their own summits.
        const weight = .61 * Math.exp(-d2 / (2 * 4.3 ** 2)) + .39 * Math.exp(-d2 / (2 * 14 ** 2));
        const index = j * WIDTH + i;
        field[index] += weight * node.value;
        peak = Math.max(peak, field[index]);
      }
    }
  }
  return peak;
}

export function densityField(nodes: HeatNode[], spread = 1, field = new Float32Array(WIDTH * HEIGHT),
  reference?: ReturnType<typeof heatReference>) {
  const localPeak = accumulate(nodes, spread, field, reference?.totals);
  const peak = reference?.peak || localPeak;
  if (peak) {
    for (let i = 0; i < field.length; i++) field[i] = Math.sqrt(field[i] / peak);
  }
  return field;
}

type Links = Map<number, number[]>;
function connect(links: Links, a: number, b: number) {
  if (!links.has(a)) links.set(a, []);
  if (!links.has(b)) links.set(b, []);
  links.get(a)!.push(b);
  links.get(b)!.push(a);
}

// Marching squares. All levels share one pass over the grid. A shared
// edge identifies one crossing, even where a moving ridge splits in two.
export function contourPaths(field: Float32Array) {
  const bands = LEVELS.map((): Links => new Map());
  for (let row = 0; row < HEIGHT - 1; row++) {
    for (let col = 0; col < WIDTH - 1; col++) {
      const i = row * WIDTH + col;
      const a = field[i], b = field[i + 1], c = field[i + WIDTH + 1], d = field[i + WIDTH];
      const high = Math.max(a, b, c, d);
      if (high < LEVELS[0]) continue;
      const low = Math.min(a, b, c, d);
      for (let k = 0; k < LEVELS.length && LEVELS[k] <= high; k++) {
        const t = LEVELS[k];
        if (t <= low) continue;
        const links = bands[k];
        // Edges run right (even) or down (odd) from the indexed vertex.
        const top = 2 * i, right = top + 3, bottom = top + 2 * WIDTH, left = top + 1;
        const mask = (a >= t ? 1 : 0) | (b >= t ? 2 : 0) | (c >= t ? 4 : 0) | (d >= t ? 8 : 0);
        switch (mask) {
          case 1: case 14: connect(links, left, top); break;
          case 2: case 13: connect(links, top, right); break;
          case 3: case 12: connect(links, left, right); break;
          case 4: case 11: connect(links, right, bottom); break;
          case 6: case 9: connect(links, top, bottom); break;
          case 7: case 8: connect(links, left, bottom); break;
          case 5: case 10:
            // Bilinear saddle: keep the stronger diagonal joined.
            if ((a - t) * (c - t) > (b - t) * (d - t)) {
              connect(links, top, right);
              connect(links, bottom, left);
            } else {
              connect(links, left, top);
              connect(links, right, bottom);
            }
        }
      }
    }
  }
  return bands.map((links, k) => traceRings(links, field, LEVELS[k]));
}

function traceRings(links: Links, field: Float32Array, threshold: number) {
  const paths: string[] = [];
  for (const start of links.keys()) {
    const points: [number, number][] = [];
    let edge = start;
    while (links.has(edge)) {
      const i = edge >> 1, vertical = edge & 1;
      const fraction = (threshold - field[i]) / (field[i + (vertical ? WIDTH : 1)] - field[i]);
      points.push([
        (i % WIDTH + (vertical ? 0 : fraction)) * STEP,
        (Math.floor(i / WIDTH) + (vertical ? fraction : 0)) * STEP,
      ]);
      const [first, second] = links.get(edge)!;
      links.delete(edge);
      edge = links.has(first) ? first : second;
    }
    if (points.length >= 3) paths.push(ring(points) + "Z");
  }
  return paths.join("");
}
