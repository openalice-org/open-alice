import { domains, type SimulatedShard } from "./mockShards";
import { hexRadius, type HexItem } from "../lib/hexbin";
import type { Person } from "../types";

// Keep the same clockwise order as the domain bar. The grid is local to
// the polygon, so a change in panel width cannot shuffle people across bins.
export function domainPolygon(shard: SimulatedShard, width: number, height: number, minimized: boolean) {
  const categories = domains[shard];
  const available = width - (minimized ? 0 : width <= 760 ? 280 : 324);
  const compact = available < 550;
  // Leave room for both lines of the side labels and a gap to the panel.
  const gutter = (compact ? 110 : 140) + (shard === "nanofab" ? 14 : 0);
  const directions = categories.map((_, i) => {
    const angle = 2 * Math.PI * i / categories.length;
    return { x: Math.sin(angle), y: -Math.cos(angle) };
  });
  const halfWidth = Math.max(...directions.map(d => d.x));
  const bottom = Math.max(...directions.map(d => d.y));
  const radius = Math.max(50, Math.min(
    (available / 2 - gutter) / halfWidth,
    Math.min(height - 240, height * .66) / (1 + bottom),
  ));
  const cx = available / 2;
  const cy = height / 2 - 12 + radius * (1 - bottom) / 2;
  const gridRadius = hexRadius(2 * radius * halfWidth / .6);
  const gap = gridRadius * 1.35 + 8;
  const vertices = categories.map(({ label, colour }, i) => {
    const d = directions[i];
    const x = radius * d.x, y = radius * d.y;
    const side = Math.abs(d.y) < .5;
    const rgb = parseInt(colour.slice(1), 16);
    const text = side || label.length > 21
      ? label.replace(/ & | (?=Processing$)/, match => match === " & " ? "\n& " : "\n")
      : label;
    return {
      x, y, red: rgb >> 16, green: rgb >> 8 & 255, blue: rgb & 255,
      label: text.toUpperCase(),
      labelX: x + (side ? Math.sign(x) * gap : 0),
      labelY: y + (side ? 0 : Math.sign(y) * gap),
      anchor: side ? (x > 0 ? "start" : "end") : "middle",
    } as const;
  });

  // One observation per person. Position and colour use the same normalized
  // shares. With more than three vertices different profiles can coincide.
  function project(p: Person): HexItem {
    const shares = p.shardProfile!.shares;
    let x = 0, y = 0, red = 0, green = 0, blue = 0;
    for (let i = 0; i < vertices.length; i++) {
      const v = vertices[i], w = shares[i];
      x += v.x * w;
      y += v.y * w;
      red += v.red * w;
      green += v.green * w;
      blue += v.blue * w;
    }
    return { cx: x, cy: y, colorRgb: [red, green, blue] };
  }
  return { cx, cy, vertices, gridRadius, project, compact };
}

// At institution level several researchers can have exactly the same profile.
// Keep the first dot at its projection and search nearby rings for room for
// the others. Never feed these small display offsets into the density bins.
export function individualPositions(shape: ReturnType<typeof domainPolygon>, people: Person[]) {
  const dots = new Map<string, {cx:number; cy:number; fill:string}>();
  const spacing = 9;
  for (const person of people) {
    const {cx, cy, colorRgb} = shape.project(person);
    let x = cx, y = cy;
    const free = () => {
      for (const dot of dots.values()) {
        if ((dot.cx - x) ** 2 + (dot.cy - y) ** 2 < (spacing - .01) ** 2) return false;
      }
      return true;
    };
    if (!free()) {
      // Prefer the inside of a corner, keeping its caption clear.
      const inward = Math.atan2(-cy, -cx);
      search: for (let ring = 1; ; ring++) {
        for (let i = 0; i < ring * 6; i++) {
          const angle = inward + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * Math.PI / (3 * ring);
          x = cx + spacing * ring * Math.cos(angle);
          y = cy + spacing * ring * Math.sin(angle);
          if (ring < 5 && shape.vertices.some((a, j) => {
            const b = shape.vertices[(j + 1) % shape.vertices.length];
            return (b.x-a.x)*(y-a.y) - (b.y-a.y)*(x-a.x) < -1e-6;
          })) continue;
          if (free()) break search;
        }
      }
    }
    dots.set(person.id, { cx:x, cy:y, fill:"rgb(" + colorRgb.map(Math.round).join(",") + ")" });
  }
  return dots;
}
