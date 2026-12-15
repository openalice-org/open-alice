export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface CardPlacementInput {
  /** The point the card belongs to (the pointer, or the pinned node), in viewport pixels. */
  x: number;
  y: number;
  width: number;
  height: number;
  viewportWidth: number;
  viewportHeight: number;
  /** Surfaces the card should not cover, such as the scope panel. */
  obstacles: Rect[];
}

const MARGIN = 8;
const GAP = 16;

function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Where a person card goes: beside its point, on the right when it fits,
 * otherwise on the left, and on whichever side covers the obstacles least.
 * `covers` says whether it still overlaps one (then the caller softens it).
 */
export function placeCard({ x, y, width, height, viewportWidth, viewportHeight, obstacles }: CardPlacementInput): {
  x: number;
  y: number;
  covers: boolean;
} {
  const clampX = (v: number) => Math.max(MARGIN, Math.min(viewportWidth - MARGIN - width, v));
  const top = Math.max(MARGIN, Math.min(viewportHeight - MARGIN - height, y + GAP));
  const right = x + GAP;
  const left = x - GAP - width;
  // Right first when it fits on screen, then left, then just clear of each obstacle.
  const candidates = (right + width <= viewportWidth - MARGIN ? [right, left] : [left, right])
    .concat(obstacles.map((o) => o.left - GAP - width))
    .map(clampX);
  const cost = (cx: number) => {
    const card = { left: cx, top, right: cx + width, bottom: top + height };
    return obstacles.reduce((sum, o) => sum + overlapArea(card, o), 0);
  };
  let best = candidates[0];
  let bestCost = cost(best);
  for (const c of candidates.slice(1)) {
    if (bestCost === 0) break;
    const k = cost(c);
    if (k < bestCost) {
      best = c;
      bestCost = k;
    }
  }
  return { x: best, y: top, covers: bestCost > 0 };
}
