import { useCallback, useLayoutEffect, useRef, useState } from "react";
export const TIME_PIE_MS = 2400;

/** A finite demonstration after an explicit time-window change. New data
 * arriving during it extends the hold so the final proportions can settle. */
export function useTimeWindowReveal(window: string, metric: string, scope: string | null, geometryKey: string) {
  const [active, setActive] = useState(false);
  const revealing = useRef(false);
  const previous = useRef({ window, metric, scope });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cancel = useCallback(() => {
    clearTimeout(timer.current);
    revealing.current = false;
    setActive(false);
  }, []);
  useLayoutEffect(() => {
    const old = previous.current;
    previous.current = { window, metric, scope };
    const motion = globalThis.matchMedia("(prefers-reduced-motion: reduce)");
    if (scope || old.scope !== scope || old.metric !== metric || motion.matches) {
      cancel();
      return;
    }
    if (old.window !== window || revealing.current) {
      revealing.current = true;
      setActive(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(cancel, TIME_PIE_MS + 550);
    }
  }, [window, metric, scope, geometryKey, cancel]);
  useLayoutEffect(() => {
    const motion = globalThis.matchMedia("(prefers-reduced-motion: reduce)");
    const onMotion = () => { if (motion.matches) cancel(); };
    motion.addEventListener("change", onMotion);
    return () => { clearTimeout(timer.current); motion.removeEventListener("change", onMotion); };
  }, [cancel]);
  return { active, cancel };
}
