import { useLayoutEffect, useRef, useState } from "react";
import type { DomainShares } from "../../types";
import { DOMAIN_CHANGE_MS } from "./AnimatedCount";

function geometry(r: number, computing: number, communication: number, sensing: number) {
  const total = computing + communication + sensing;
  return { r, slices: total > 0
    ? { computing: computing / total, communication: communication / total, sensing: sensing / total }
    : { computing: 0, communication: 0, sensing: 0 } };
}

/** Interpolate normalized sector proportions and radius, not SVG path strings.
 * Slice order is fixed; retargeting starts at the currently visible geometry. */
export function usePieGeometry(r: number, slices: DomainShares, enabled: boolean, duration = DOMAIN_CHANGE_MS) {
  const { computing, communication, sensing } = slices;
  const [shown, setShown] = useState(() => geometry(r, computing, communication, sensing));
  const visible = useRef(shown);
  useLayoutEffect(() => {
    const target = geometry(r, computing, communication, sensing);
    const from = visible.current;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    const show = (next: typeof target) => { visible.current = next; setShown(next); };
    const finish = () => { cancelAnimationFrame(frame); show(target); };
    const onMotion = () => { if (motion.matches) finish(); };
    const unchanged = from.r === target.r && Object.keys(target.slices).every(k =>
      from.slices[k as keyof DomainShares] === target.slices[k as keyof DomainShares]);
    if (!enabled || motion.matches || unchanged) {
      finish();
      return;
    }
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const ease = t * t * (3 - 2 * t);
      const mix = (a: number, b: number) => a + (b - a) * ease;
      show(t === 1 ? target : { r: mix(from.r, target.r), slices: {
        computing: mix(from.slices.computing, target.slices.computing),
        communication: mix(from.slices.communication, target.slices.communication),
        sensing: mix(from.slices.sensing, target.slices.sensing),
      } });
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    motion.addEventListener("change", onMotion);
    return () => { cancelAnimationFrame(frame); motion.removeEventListener("change", onMotion); };
  }, [r, computing, communication, sensing, enabled, duration]);
  return enabled ? shown : geometry(r, computing, communication, sensing);
}
