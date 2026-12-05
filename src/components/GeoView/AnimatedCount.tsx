import { useLayoutEffect, useRef, useState } from "react";
import { fmtInt } from "../../lib/format";

export const DOMAIN_CHANGE_MS = 1200;
// Smoothstep: zero starting/ending speed, shared with each movement phase.
export const DOMAIN_CHANGE_EASING = "cubic-bezier(.333333,0,.666667,1)";

/** Animate changed counts, never initial data or a change of measurement unit.
 * New targets continue from the visible value; assistive technology reads the
 * exact final value, not a stream of intermediate numbers. */
export function AnimatedCount({ value, measure, enabled }: { value: number; measure: string; enabled: boolean }) {
  const [shown, setShown] = useState(value);
  const visible = useRef(value);
  const previousMeasure = useRef(measure);
  const width = useRef(fmtInt(value).length);
  useLayoutEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const from = visible.current;
    const changedMeasure = previousMeasure.current !== measure;
    previousMeasure.current = measure;
    width.current = Math.max(fmtInt(from).length, fmtInt(value).length);
    let frame = 0;
    const show = (next: number) => { visible.current = next; setShown(next); };
    const finish = () => { cancelAnimationFrame(frame); show(value); };
    const onMotion = () => { if (motion.matches) finish(); };
    if (!enabled || motion.matches || changedMeasure || from === value) {
      finish();
      return;
    }
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / DOMAIN_CHANGE_MS);
      show(t === 1 ? value : from + (value - from) * (t * t * (3 - 2 * t)));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    motion.addEventListener("change", onMotion);
    return () => {
      cancelAnimationFrame(frame);
      motion.removeEventListener("change", onMotion);
    };
  }, [value, measure, enabled]);
  if (!enabled) return <>{fmtInt(value)}</>;
  return <span className="landing-count">
    <span className="landing-count-visual" aria-hidden="true" style={{ minWidth: `${width.current}ch` }}>{fmtInt(shown)}</span>
    <span className="landing-count-final">{fmtInt(value)}</span>
  </span>;
}
