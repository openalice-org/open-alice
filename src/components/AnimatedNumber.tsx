import { useEffect, useRef, useState } from "react";
import { fmtInt } from "../lib/format";

const DURATION_MS = 700;
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

/** An integer that counts from its previous value to the new one instead of jumping (no tween on first mount). `delay` (ms) holds the old value first, so a group of numbers can update in sequence. */
export function AnimatedNumber({ value, delay = 0 }: { value: number; delay?: number }) {
  const [shown, setShown] = useState(value);
  const shownRef = useRef(value);
  shownRef.current = shown;

  useEffect(() => {
    const from = shownRef.current;
    if (from === value) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setShown(value);
      return;
    }
    let raf = 0;
    const start = performance.now() + delay;
    const tick = (now: number) => {
      const t = Math.max(0, Math.min(1, (now - start) / DURATION_MS));
      setShown(from + (value - from) * easeOutCubic(t));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return <>{fmtInt(Math.round(shown))}</>;
}
