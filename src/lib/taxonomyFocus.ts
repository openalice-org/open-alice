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

/** Fit the complete profile, not a single anchor, into an unobstructed area. */
export function fitProfile(bounds: Bounds[], cx: number, cy: number, frame: Bounds, maxScale = 2.4) {
  if (!bounds.length || frame.x1 <= frame.x0 || frame.y1 <= frame.y0) return null;
  const x0 = Math.min(...bounds.map(b => b.x0));
  const y0 = Math.min(...bounds.map(b => b.y0));
  const x1 = Math.max(...bounds.map(b => b.x1));
  const y1 = Math.max(...bounds.map(b => b.y1));
  const k = Math.min(maxScale, (frame.x1 - frame.x0) / Math.max(1, x1 - x0), (frame.y1 - frame.y0) / Math.max(1, y1 - y0));
  return { k, x: (frame.x0 + frame.x1) / 2 - (cx + (x0 + x1) / 2) * k,
    y: (frame.y0 + frame.y1) / 2 - (cy + (y0 + y1) / 2) * k };
}

/** Place near the click, then reserve a clear rectangle for the complete profile. */
export function placePersonCard(bounds: Bounds[], cx: number, cy: number, frame: Bounds,
  width: number, height: number, click: { x: number; y: number },
  current: { x: number; y: number; k: number }) {
  const gap = 20;
  const clampX = (x: number) => Math.max(frame.x0, Math.min(frame.x1 - width, x));
  const clampY = (y: number) => Math.max(frame.y0, Math.min(frame.y1 - height, y));
  const visible = bounds.map(b => ({ x0: (cx + b.x0) * current.k + current.x,
    x1: (cx + b.x1) * current.k + current.x, y0: (cy + b.y0) * current.k + current.y,
    y1: (cy + b.y1) * current.k + current.y }));
  const xs = [click.x + 16, click.x - width - 16, frame.x0, frame.x1 - width,
    ...visible.flatMap(b => [b.x0 - width - gap, b.x1 + gap])].map(clampX);
  const ys = [click.y - 24, click.y + 16, click.y - height - 16, frame.y0, frame.y1 - height,
    ...visible.flatMap(b => [b.y0 - height - gap, b.y1 + gap])].map(clampY);
  const choices = xs.flatMap(x => ys.map(y => {
    const spaces = [
      { ...frame, x1: x - gap, side: "left" }, { ...frame, x0: x + width + gap, side: "right" },
      { ...frame, y1: y - gap, side: "top" }, { ...frame, y0: y + height + gap, side: "bottom" },
    ].filter(f => f.x1 - f.x0 >= 100 && f.y1 - f.y0 >= 100);
    const fits = spaces.map(f => {
      const fit = fitProfile(bounds, cx, cy, f);
      if (!fit) return null;
      const bx0 = Math.min(...bounds.map(b => b.x0));
      const bx1 = Math.max(...bounds.map(b => b.x1));
      const by0 = Math.min(...bounds.map(b => b.y0));
      const by1 = Math.max(...bounds.map(b => b.y1));
      const halfW = (bx1 - bx0) * fit.k / 2;
      const halfH = (by1 - by0) * fit.k / 2;
      // Dock the enlarged, offset face to the card rather than centring it
      // in all available space, which can leave the pair far apart.
      let targetX = Math.max(frame.x0 + halfW, Math.min(frame.x1 - halfW, x + width / 2));
      let targetY = Math.max(frame.y0 + halfH, Math.min(frame.y1 - halfH, y + height / 2));
      if (f.side === "left") targetX = x - gap - halfW;
      if (f.side === "right") targetX = x + width + gap + halfW;
      if (f.side === "top") targetY = y - gap - halfH;
      if (f.side === "bottom") targetY = y + height + gap + halfH;
      return { k: fit.k, x: targetX - (cx + (bx0 + bx1) / 2) * fit.k,
        y: targetY - (cy + (by0 + by1) / 2) * fit.k };
    }).filter(f => f != null);
    fits.sort((a, b) => b.k - a.k);
    const overlap = visible.reduce((sum, b) => sum +
      Math.max(0, Math.min(x + width + gap, b.x1) - Math.max(x - gap, b.x0)) *
      Math.max(0, Math.min(y + height + gap, b.y1) - Math.max(y - gap, b.y0)), 0);
    const distance = Math.hypot(Math.max(x - click.x, 0, click.x - x - width),
      Math.max(y - click.y, 0, click.y - y - height));
    // Focus the selected block even when it was already visible in the overview.
    return { x, y, fit: fits[0], overlap, distance };
  })).filter(c => c.fit);
  choices.sort((a, b) => a.overlap - b.overlap || a.distance - b.distance || b.fit!.k - a.fit!.k);
  return choices[0];
}
