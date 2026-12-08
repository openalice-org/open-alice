export interface Bounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Keep a reading card inside its frame and clear of the active sector. */
export function placeSubjectCard(
  active: Bounds,
  frame: Bounds,
  width: number,
  height: number,
  preferred: { x: number; y: number },
) {
  const gap = 12;
  const clampX = (x: number) => Math.max(frame.x0, Math.min(frame.x1 - width, x));
  const clampY = (y: number) => Math.max(frame.y0, Math.min(frame.y1 - height, y));
  const xs = [preferred.x, active.x0 - width - gap, active.x1 + gap, frame.x0, frame.x1 - width].map(clampX);
  const ys = [preferred.y, active.y0 - height - gap, active.y1 + gap, frame.y0, frame.y1 - height].map(clampY);
  const candidates = xs.flatMap((x) =>
    ys.map((y) => ({
      x,
      y,
      overlap:
        Math.max(0, Math.min(x + width, active.x1 + gap) - Math.max(x, active.x0 - gap)) *
        Math.max(0, Math.min(y + height, active.y1 + gap) - Math.max(y, active.y0 - gap)),
      distance: Math.hypot(x - preferred.x, y - preferred.y),
    })),
  );
  // On a viewport too small for a clear placement, minimize the obstruction.
  candidates.sort((a, b) => a.overlap - b.overlap || a.distance - b.distance);
  return candidates[0];
}

/** Exact Cartesian bounds of an annular sector, including arc extrema. */
export function islandBounds(a0: number, a1: number, r0: number, r1: number): Bounds {
  const angles = [a0, a1];
  const quarter = Math.PI / 2;
  for (let i = Math.ceil(a0 / quarter); i * quarter < a1; i++) angles.push(i * quarter);
  const points = angles.flatMap((a) => [r0, r1].map((r) => [Math.sin(a) * r, -Math.cos(a) * r]));
  return {
    x0: Math.min(...points.map((p) => p[0])),
    y0: Math.min(...points.map((p) => p[1])),
    x1: Math.max(...points.map((p) => p[0])),
    y1: Math.max(...points.map((p) => p[1])),
  };
}
