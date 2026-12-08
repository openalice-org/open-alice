import type { MosaicIsland } from "./mosaic";
import { taxNodePath, type TaxHierarchyNode, type TaxRings } from "./taxonomy";

/** What the pointer is over: finds a block from a position, with no element per block. */
export interface IslandIndex {
  at: (wheelX: number, wheelY: number) => MosaicIsland | null;
}

/**
 * Builds a lookup from the wheel's centre-relative coordinates to the block
 * there. The ring says which depth, the angle says which sector, and the
 * sector's own few blocks are checked in turn.
 */
export function buildIslandIndex(arcs: TaxHierarchyNode[], islands: MosaicIsland[], rings: TaxRings): IslandIndex {
  const byArc = new Map<string, MosaicIsland[]>();
  for (const island of islands) {
    const key = island.id.split("::")[0];
    const list = byArc.get(key);
    if (list) list.push(island);
    else byArc.set(key, [island]);
  }
  const arcsByDepth = new Map<number, TaxHierarchyNode[]>();
  for (const arc of arcs) {
    const list = arcsByDepth.get(arc.depth);
    if (list) list.push(arc);
    else arcsByDepth.set(arc.depth, [arc]);
  }
  return {
    at(x, y) {
      const r = Math.hypot(x, y);
      let angle = Math.atan2(x, -y);
      if (angle < 0) angle += Math.PI * 2;
      for (let depth = 1; depth <= 3; depth++) {
        if (r < rings.ringIn[depth] || r > rings.ringOut[depth]) continue;
        const arc = arcsByDepth.get(depth)?.find((a) => angle >= a.x0 && angle < a.x1);
        const candidates = arc ? byArc.get(taxNodePath(arc)) : undefined;
        return (
          candidates?.find((i) => angle >= i.cell.a0 && angle <= i.cell.a1 && r >= i.cell.r0 && r <= i.cell.r1) ?? null
        );
      }
      return null;
    },
  };
}
