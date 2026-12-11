import { hasUmap, type PersonPaper } from "../personPapers";

export interface UmapFrame {
  cx: number;
  cy: number;
  scale: number;
  originX?: number;
  originZ?: number;
  firstYear?: number;
}

// Preserve the existing soft compression of outliers, then translate the whole layout.
function projectedPoint(p: { ux: number; uy: number }, frame: UmapFrame): [number, number] {
  const x = (p.ux - frame.cx) * frame.scale;
  const z = (p.uy - frame.cy) * frame.scale;
  const r = Math.hypot(x, z);
  const k = r <= 3.2 ? 1 : (3.2 + 1.4 * Math.tanh((r - 3.2) / 1.4)) / r;
  return [x * k, z * k];
}

export function topicPoint(p: { ux: number; uy: number }, frame: UmapFrame): [number, number] {
  const [x, z] = projectedPoint(p, frame);
  return [x - (frame.originX ?? 0), z - (frame.originZ ?? 0)];
}

/** Build once from the complete corpus, never from the selected year window. */
export function topicFrame(papers: PersonPaper[]): UmapFrame {
  const ps = papers.filter(hasUmap).filter(p => p.year > 0);
  const range = (values: number[]): [number, number] => {
    if (!values.length) return [0.5, 0.5];
    values.sort((a, b) => a - b);
    return [values[Math.floor(0.02 * (values.length - 1))], values[Math.ceil(0.98 * (values.length - 1))]];
  };
  const [x0, x1] = range(ps.map(p => p.ux));
  const [y0, y1] = range(ps.map(p => p.uy));
  const extent = Math.max(x1 - x0, y1 - y0, 1e-3);
  const frame: UmapFrame = { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, scale: Math.min(80, Math.max(3, 6 / extent)) };
  if (!ps.length) return frame;
  frame.firstYear = Math.min(...ps.map(p => p.year));
  const first = ps.filter(p => p.year === frame.firstYear);
  const origin = first.reduce((sum, p) => {
    const [x, z] = projectedPoint(p, frame);
    return [sum[0] + x, sum[1] + z];
  }, [0, 0]);
  frame.originX = origin[0] / first.length;
  frame.originZ = origin[1] / first.length;
  return frame;
}
