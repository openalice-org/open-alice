import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { DomainShares } from "../../types";
import { DOMAIN_ORDER } from "../../lib/geoAggregate";

export function useAnimatedPieShares(slices: DomainShares, enabled: boolean) {
  const { computing, communication, sensing } = slices;
  const target = useMemo(() => {
    const values = { computing, communication, sensing };
    const total = computing + communication + sensing;
    return DOMAIN_ORDER.map(key => total > 0 ? values[key] / total : 0);
  }, [computing, communication, sensing]);
  const [shown, setShown] = useState(target);
  const current = useRef(target);

  useLayoutEffect(() => {
    if (!enabled || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      current.current = target;
      setShown(target);
      return;
    }
    const from = current.current;
    if (target.every((value, index) => Math.abs(value - from[index]) < 0.000001)) return;
    const started = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - started) / 750);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = target.map((value, index) => from[index] + (value - from[index]) * eased);
      current.current = next;
      setShown(next);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, enabled]);

  return enabled ? shown : target;
}
