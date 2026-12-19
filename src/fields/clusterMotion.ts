import { hexAlpha, type HexCell } from "../lib/hexbin";
import type { DomainKey } from "../lib/ternary";
import type { domainPolygon } from "./domainPolygon";
import type { Shard } from "./mockShards";

type Point = { x: number; y: number };
type Caption = { text: string; dx: number; dy: number; anchor: "start" | "end" | "middle"; size: number; alpha: number };
type Corner = Point & { spoke: number; caption?: Caption };
type Cell = Point & { r: number; g: number; b: number; alpha: number; visibility: number };
export type ClusterFrame = {
  shard: Shard;
  center: Point;
  corners: Corner[];
  grid: Point & { radius: number };
  cells: Map<string, Cell>;
};

export function clusterFrame(shard: Shard, polygon: ReturnType<typeof domainPolygon> | null,
  triangle: Record<DomainKey, Point>, centroid: Point, labels: (Point & {label: string})[],
  layer: {cells: HexCell[]; maxCount: number; radius: number; hits?: Map<string, number> | null} | null): ClusterFrame {
  // Five clockwise slots. The diamond's bottom corner splits in two, while
  // the triangle starts both new corners halfway along its bottom edge.
  const center = polygon ? { x: polygon.cx, y: polygon.cy } : centroid;
  const corners: Corner[] = polygon ? polygon.vertices.map(v => ({
    x: center.x + v.x, y: center.y + v.y, spoke: 1,
    caption: { text:v.label, dx:v.labelX-v.x, dy:v.labelY-v.y, anchor:v.anchor, size:polygon.compact ? 10 : 12, alpha:1 },
  })) : (["sensing", "computing", "communication"] as const).map(key => {
    const p = triangle[key];
    const label = labels.find(l => l.label === key.toUpperCase())!;
    return { ...p, spoke:1, caption:{text:label.label, dx:label.x-p.x, dy:label.y-p.y, anchor:"middle", size:13, alpha:1} };
  });
  if (corners.length === 3) corners.splice(2, 0, {x:center.x, y:corners[1].y, spoke:0});
  if (corners.length === 4) corners.splice(3, 0, {x:corners[2].x, y:corners[2].y, spoke:0});

  // Align the existing hex lattices by whole columns and paired rows.
  // Match locations, never individuals or domain names across different shards.
  const radius = layer?.radius ?? 1;
  const dx = radius * Math.sqrt(3);
  const dy = radius * 3;
  const x = polygon ? 0 : Math.round(center.x / dx) * dx;
  const y = polygon ? 0 : Math.round((corners[0].y + corners[2].y) / (2 * dy)) * dy;
  const grid = {x: polygon?.cx ?? x, y: polygon?.cy ?? y, radius};
  const cells = new Map<string, Cell>();
  if (layer) for (const cell of layer.cells) {
    const col = Math.round(2 * (cell.x - x) / dx);
    const row = Math.round(2 * (cell.y - y) / dy);
    const hitCount = layer.hits?.get(cell.id) ?? 0;
    cells.set(col + "/" + row, {
      x: col * Math.sqrt(3) / 2, y: row * 1.5,
      r: cell.sumR / cell.count, g: cell.sumG / cell.count, b: cell.sumB / cell.count,
      alpha: !layer.hits ? hexAlpha(cell.count, layer.maxCount)
        : hitCount ? .32 + .60 * Math.sqrt(hitCount / cell.count) : .05,
      visibility:1,
    });
  }
  return { shard, center, corners, grid, cells };
}

export function ease(t: number) {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
}

export function morphClusters(from: ClusterFrame, to: ClusterFrame, time: number): ClusterFrame {
  if (time <= 0) return from;
  if (time >= 1) return to;
  const t = ease(time);
  const mix = (a:number,b:number) => a + (b-a)*t;
  const point = (a:Point,b:Point) => ({x:mix(a.x,b.x),y:mix(a.y,b.y)});
  const corners = from.corners.map((a,i) => {
    const b = to.corners[i];
    // Exchange captions when their corners are travelling fastest.
    const label = time < .4 ? a.caption : b.caption;
    const alpha = time < .4 ? 1 - ease(time / .4) : ease((time - .4) / .55);
    return { ...point(a,b), spoke:mix(a.spoke,b.spoke),
      caption: label && { ...label, alpha: label.alpha * alpha } };
  });
  const cells = new Map<string, Cell>();
  const leave = 1 - ease(time / .76);
  const enter = ease((time - .18) / .82);
  for (const [id,a] of from.cells) {
    const b = to.cells.get(id);
    if (b) cells.set(id, {x:b.x, y:b.y, r:mix(a.r,b.r), g:mix(a.g,b.g), b:mix(a.b,b.b),
      alpha:mix(a.alpha,b.alpha), visibility:mix(a.visibility,1)});
    else if (leave) cells.set(id, {...a, visibility:a.visibility * leave});
  }
  if (enter) for (const [id,b] of to.cells) {
    if (!from.cells.has(id)) cells.set(id, {...b, visibility:enter});
  }
  return {shard:to.shard, center:point(from.center,to.center), corners,
    grid:{...point(from.grid,to.grid),radius:mix(from.grid.radius,to.grid.radius)}, cells};
}
