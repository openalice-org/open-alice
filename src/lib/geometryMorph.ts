import { arcPathFor, arcFill, sectorBandPath, taxNodePath, type TaxHierarchyNode, type TaxRings } from "./taxonomy";
import type { MosaicResult } from "./mosaic";

/** The geometry of one wheel, reduced to what a change of period must interpolate. */
export interface WheelGeometry {
  /** Every sector of the taxonomy, including empty ones (which have no width). */
  arcs: Map<string, { x0: number; x1: number; depth: number; fill: string; occupied: boolean }>;
  /** Tiles by stable key, placed as a fraction of their sector so they scale with it. */
  tiles: Map<string, { arc: string; u0: number; u1: number; r0: number; r1: number; fill: string }>;
}

export function wheelGeometry(root: TaxHierarchyNode, mosaic: MosaicResult): WheelGeometry {
  const geometry: WheelGeometry = { arcs: new Map(), tiles: new Map() };
  for (const n of root.descendants()) {
    if (n.depth === 0) continue;
    geometry.arcs.set(taxNodePath(n), { x0: n.x0, x1: n.x1, depth: n.depth, fill: arcFill(n), occupied: (n.value ?? 0) > 0 });
  }
  for (const t of mosaic.tiles) {
    const arc = geometry.arcs.get(t.arc);
    if (!t.cell || !arc || arc.x1 - arc.x0 < 1e-8) continue;
    const width = arc.x1 - arc.x0;
    geometry.tiles.set(t.key, {
      arc: t.arc,
      u0: (t.cell.a0 - arc.x0) / width,
      u1: (t.cell.a1 - arc.x0) / width,
      r0: t.cell.r0,
      r1: t.cell.r1,
      fill: t.fill,
    });
  }
  return geometry;
}

const SVG = "http://www.w3.org/2000/svg";

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * An annular sector as a path string, built directly. The morph draws thousands
 * of these every frame, and this is several times cheaper than a general arc
 * generator while producing the same shape. Angles run clockwise from the top.
 */
function sectorD(a0: number, a1: number, r0: number, r1: number): string {
  if (a1 - a0 < 1e-7 || r1 - r0 < 1e-6) return "";
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const s0 = Math.sin(a0);
  const c0 = Math.cos(a0);
  const s1 = Math.sin(a1);
  const c1 = Math.cos(a1);
  return (
    `M${round(r1 * s0)},${round(-r1 * c0)}A${round(r1)},${round(r1)},0,${large},1,${round(r1 * s1)},${round(-r1 * c1)}` +
    `L${round(r0 * s1)},${round(-r0 * c1)}A${round(r0)},${round(r0)},0,${large},0,${round(r0 * s0)},${round(-r0 * c0)}Z`
  );
}
/** Smoothstep, as in the lab chapter. */
const ease = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

interface MorphOptions {
  /** The wheel's `<g>`: its arc and band paths carry `data-morph="kind:key"`, and each colour's merged tile shape `data-morph-layer`. */
  root: SVGGElement;
  /** Where the leaving shapes are drawn while they fade out. */
  ghosts: SVGGElement;
  rings: TaxRings;
  from: WheelGeometry;
  to: WheelGeometry;
  duration: number;
}

/**
 * Resizes the old wheel into the new one. The new wheel is already on screen
 * when this starts; each shape is pulled back to where it was and eased
 * forward. Sectors change width, and every block keeps its place as a fraction
 * of its sector, so blocks scale with their sector instead of travelling on
 * their own. Blocks that are new fade in where they will be; blocks that went
 * away fade out where they were, on short-lived copies. Returns a function
 * that stops the animation at once and leaves the new wheel in place.
 */
export function morphWheel({ root, ghosts, rings, from, to, duration }: MorphOptions): () => void {
  type Node = { x0: number; x1: number; depth: number };
  const arcPath = (n: Node) => arcPathFor(n as TaxHierarchyNode, rings);
  const bandPath = (n: Node) => sectorBandPath(n as TaxHierarchyNode, rings);

  interface Mover {
    el: SVGPathElement;
    /** Sets the shape for progress t, 0 = old and 1 = new. */
    at: (t: number) => { d: string | null; opacity?: number };
    final: string | null;
    fades: boolean;
  }
  const movers: Mover[] = [];

  /** Where a sector's edges are at progress t; a sector missing from one side stays where it is on the other. */
  const arcAt = (key: string, t: number): { x0: number; x1: number } | null => {
    const a = from.arcs.get(key);
    const b = to.arcs.get(key);
    if (!a && !b) return null;
    return { x0: lerp((a ?? b!).x0, (b ?? a!).x0, t), x1: lerp((a ?? b!).x1, (b ?? a!).x1, t) };
  };

  for (const el of root.querySelectorAll<SVGPathElement>("[data-morph]")) {
    const [kind, ...rest] = el.dataset.morph!.split(":");
    const key = rest.join(":");
    if (kind === "arc" || kind === "band") {
      const next = to.arcs.get(key);
      if (!next) continue;
      const pathOf = kind === "arc" ? arcPath : bandPath;
      movers.push({
        el,
        at: (t) => {
          const arc = arcAt(key, t);
          return { d: arc ? pathOf({ ...arc, depth: next.depth }) : null };
        },
        final: el.getAttribute("d"),
        fades: false,
      });
    }
  }

  // The tiles are drawn as one shape per colour. Tiles that exist in both wheels move inside their colour's
  // shape; new ones are drawn on a copy that fades in, and removed ones on a copy that fades out.
  type TileShape = WheelGeometry["tiles"] extends Map<string, infer T> ? T : never;
  const tilePath = (tile: TileShape, t: number, prev?: TileShape): string | null => {
    const arc = arcAt(tile.arc, t);
    if (!arc) return null;
    const width = arc.x1 - arc.x0;
    const u0 = lerp(prev?.u0 ?? tile.u0, tile.u0, t);
    const u1 = lerp(prev?.u1 ?? tile.u1, tile.u1, t);
    return sectorD(arc.x0 + u0 * width, arc.x0 + u1 * width, lerp(prev?.r0 ?? tile.r0, tile.r0, t), lerp(prev?.r1 ?? tile.r1, tile.r1, t));
  };
  const staying = new Map<string, { next: TileShape; prev: TileShape }[]>();
  const entering = new Map<string, TileShape[]>();
  to.tiles.forEach((next, key) => {
    const prev = from.tiles.get(key);
    const list = prev ? staying : entering;
    const entry = prev ? { next, prev } : next;
    const existing = (list as Map<string, unknown[]>).get(next.fill);
    if (existing) existing.push(entry);
    else (list as Map<string, unknown[]>).set(next.fill, [entry]);
  });
  const leavingTiles = new Map<string, TileShape[]>();
  from.tiles.forEach((prev, key) => {
    if (to.tiles.has(key)) return;
    const list = leavingTiles.get(prev.fill);
    if (list) list.push(prev);
    else leavingTiles.set(prev.fill, [prev]);
  });
  for (const el of root.querySelectorAll<SVGPathElement>("[data-morph-layer]")) {
    const fill = el.dataset.morphLayer!;
    const inside = staying.get(fill) ?? [];
    movers.push({
      el,
      at: (t) => ({ d: inside.map(({ next, prev }) => tilePath(next, t, prev)).filter(Boolean).join(" ") }),
      final: el.getAttribute("d"),
      fades: false,
    });
  }

  // Shapes that no longer exist are drawn on copies and fade or shrink away.
  const leaving: Mover[] = [];
  const ghost = (fill: string, at: Mover["at"]) => {
    const el = document.createElementNS(SVG, "path");
    el.setAttribute("fill", fill);
    el.setAttribute("class", "tax-tile-layer");
    el.setAttribute("pointer-events", "none");
    ghosts.appendChild(el);
    leaving.push({ el, at, final: null, fades: true });
  };
  from.arcs.forEach((prev, key) => {
    if (!prev.occupied || to.arcs.get(key)?.occupied) return;
    ghost(prev.fill, (t) => {
      const arc = arcAt(key, t);
      return { d: arc ? arcPath({ ...arc, depth: prev.depth }) : null };
    });
  });
  entering.forEach((tiles, fill) => {
    ghost(fill, (t) => ({ d: tiles.map((tile) => tilePath(tile, t)).filter(Boolean).join(" "), opacity: t }));
  });
  leavingTiles.forEach((tiles, fill) => {
    ghost(fill, (t) => ({
      d: tiles.map((tile) => tilePath(tile, t)).filter(Boolean).join(" "),
      opacity: 1 - t,
    }));
  });

  const all = [...movers, ...leaving];
  const apply = (t: number) => {
    const e = ease(t);
    for (const m of all) {
      const { d, opacity } = m.at(e);
      if (d) m.el.setAttribute("d", d);
      if (opacity != null) m.el.style.opacity = String(opacity);
    }
  };

  let frame = 0;
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    cancelAnimationFrame(frame);
    for (const m of movers) {
      if (m.final) m.el.setAttribute("d", m.final);
      m.el.style.opacity = "";
    }
    for (const m of leaving) m.el.remove();
  };

  const start = performance.now();
  apply(0);
  // Redrawing thousands of shapes is the cost, so the picture is refreshed about 30 times a second rather
  // than on every display frame; the motion is slow enough that this reads as smooth.
  let lastDrawn = start;
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / duration);
    if (t < 1 && now - lastDrawn < 28) {
      frame = requestAnimationFrame(step);
      return;
    }
    lastDrawn = now;
    apply(t);
    if (t < 1) frame = requestAnimationFrame(step);
    else finish();
  };
  frame = requestAnimationFrame(step);
  return finish;
}
