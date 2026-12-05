import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";

type Range = [number, number] | null;
// A reload starts a new preview; opening another researcher in the same page does not.
let seenInPage = false;
const ease = (t: number) => .5 - .5 * Math.cos(Math.PI * Math.max(0, Math.min(1, t)));

/** Demonstrate the real year filter once per page visit; any user input takes over immediately. */
export function useYearRangeDemo(ready: boolean, bounds: Range, setRange: Dispatch<SetStateAction<Range>>, enabled = true) {
  const [handleYear, setHandleYear] = useState<number | null>(null);
  const [rotation, setRotation] = useState<number | null>(null);
  const [complete, setComplete] = useState(false);
  const interrupted = useRef(false);
  const frame = useRef(0);
  useEffect(() => {
    const stop = () => {
      interrupted.current = true;
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      setHandleYear(null);
      setRotation(null);
      setComplete(true);
      // Keep the visible filter so a grab starts exactly where the user sees it.
    };
    const events = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
    events.forEach(event => window.addEventListener(event, stop, { capture: true, passive: true }));
    return () => {
      events.forEach(event => window.removeEventListener(event, stop, true));
      cancelAnimationFrame(frame.current);
    };
  }, []);

  useEffect(() => {
    if (!ready || !bounds) return;
    if (!enabled || bounds[1] - bounds[0] < 2 || interrupted.current || seenInPage || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      frame.current = requestAnimationFrame(() => setComplete(true));
      return () => cancelAnimationFrame(frame.current);
    }
    const [min, max] = bounds;
    const excursion = Math.min(6, Math.max(1, Math.round((max - min) * .15)));
    const start = performance.now() + 350; // Let the slider finish fading in first.
    const step = (now: number) => {
      if (interrupted.current) return;
      const t = now - start;
      if (t >= 1800) {
        setRange(null);
        setHandleYear(null);
        setRotation(0);
        // Allow the last restored papers to finish their appearance before the explanation.
        if (t < 2100) frame.current = requestAnimationFrame(step);
        else { frame.current = 0; setComplete(true); }
        return;
      }
      if (t >= 0) {
        seenInPage = true;
        const amount = t < 700 ? ease(t / 700) : t < 950 ? 1 : 1 - ease((t - 950) / 850);
        // A small orbit shares the slider's easing and returns to its starting angle.
        setRotation(amount * Math.PI / 10);
        const year = min + excursion * amount;
        const lo = Math.round(year);
        setHandleYear(year);
        setRange(previous => {
          if (lo === min) return previous === null ? previous : null;
          return previous?.[0] === lo && previous[1] === max ? previous : [lo, max];
        });
      }
      frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame.current);
  }, [ready, bounds, setRange, enabled]);
  return { handleYear, rotation, complete: ready && complete };
}
