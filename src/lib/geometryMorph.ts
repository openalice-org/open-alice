import { arcPathFor, arcFill, cellPath, sectorBandPath, taxNodePath, type TaxHierarchyNode, type TaxRings } from "./taxonomy";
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
/** Smoothstep, as in the lab chapter. */
const ease = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

interface MorphOptions {
  /** The wheel's `<g>`: its tile, arc and band paths carry `data-morph="kind:key"`. */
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
    if (kind === "tile") {
      const next = to.tiles.get(key);
      if (!next) continue;
      const prev = from.tiles.get(key);
      const at = (t: number) => {
        const arc = arcAt(next.arc, t);
        if (!arc) return { d: null };
        const u0 = lerp(prev?.u0 ?? next.u0, next.u0, t);
        const u1 = lerp(prev?.u1 ?? next.u1, next.u1, t);
        const width = arc.x1 - arc.x0;
        return {
          d: cellPath(arc.x0 + u0 * width, arc.x0 + u1 * width, lerp(prev?.r0 ?? next.r0, next.r0, t), lerp(prev?.r1 ?? next.r1, next.r1, t)),
          opacity: prev ? undefined : t,
        };
      };
      movers.push({ el, at, final: el.getAttribute("d"), fades: !prev });
    } else if (kind === "arc" || kind === "band") {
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

  // Shapes that no longer exist are drawn on copies and fade or shrink away.
  const leaving: Mover[] = [];
  const ghost = (fill: string, at: Mover["at"]) => {
    const el = document.createElementNS(SVG, "path");
    el.setAttribute("fill", fill);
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
  from.tiles.forEach((prev, key) => {
    if (to.tiles.has(key)) return;
    ghost(prev.fill, (t) => {
      const arc = arcAt(prev.arc, t);
      if (!arc) return { d: null };
      const width = arc.x1 - arc.x0;
      return { d: cellPath(arc.x0 + prev.u0 * width, arc.x0 + prev.u1 * width, prev.r0, prev.r1), opacity: 1 - t };
    });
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
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / duration);
    apply(t);
    if (t < 1) frame = requestAnimationFrame(step);
    else finish();
  };
  frame = requestAnimationFrame(step);
  return finish;
}
