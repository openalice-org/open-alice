import { useEffect, useLayoutEffect, useRef } from "react";
import { AnimatedCount, DOMAIN_CHANGE_EASING, DOMAIN_CHANGE_MS } from "./AnimatedCount";

/** Country identity stays stable while rank and counts change together. */
export function LandingCountryRanking({ rows, measure, full, onChoose }: {
  rows: { name: string; value: number }[];
  measure: string;
  full: boolean;
  onChoose: (name: string) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const previous = useRef<{ order: string[]; tops: Map<string, number>; full: boolean } | null>(null);
  const animations = useRef(new Map<string, Animation>());

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const stop = () => {
      animations.current.forEach(animation => animation.cancel());
      animations.current.clear();
    };
    const onChange = () => { if (motion.matches) stop(); };
    motion.addEventListener("change", onChange);
    return () => { motion.removeEventListener("change", onChange); stop(); };
  }, []);

  useLayoutEffect(() => {
    const elements = [...(list.current?.querySelectorAll<HTMLElement>("[data-country-name]") ?? [])];
    const order = rows.map(row => row.name);
    const tops = new Map(elements.map(row => [row.dataset.countryName!, row.offsetTop]));
    const old = previous.current;
    const changed = old && old.order.join("|") !== order.join("|");
    if (changed || (old && old.full !== full)) {
      const animate = old.full === full && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      elements.forEach((row, index) => {
        const name = row.dataset.countryName!;
        const transform = getComputedStyle(row).transform;
        const inFlightY = transform === "none" ? 0 : new DOMMatrixReadOnly(transform).m42;
        animations.current.get(name)?.cancel();
        animations.current.delete(name);
        if (!animate) return;
        const oldTop = old.tops.get(name);
        const dy = oldTop === undefined ? 0 : oldTop + inFlightY - row.offsetTop;
        if (oldTop !== undefined && Math.abs(dy) < 1) return;
        const rising = old.order.indexOf(name) > index;
        const layer = rising ? elements.length + 1 - index : 1;
        const animation = row.animate(oldTop === undefined ? [
          { opacity: 0 }, { opacity: 1 },
        ] : [
          { transform: `translateY(${dy}px)`, zIndex: layer },
          { transform: "translateY(0)", zIndex: layer },
        ], { duration: DOMAIN_CHANGE_MS, easing: DOMAIN_CHANGE_EASING });
        animations.current.set(name, animation);
        animation.onfinish = () => { if (animations.current.get(name) === animation) animations.current.delete(name); };
      });
      animations.current.forEach((animation, name) => {
        if (!order.includes(name)) { animation.cancel(); animations.current.delete(name); }
      });
    }
    previous.current = { order, tops, full };
  });

  return <div ref={list} className={"aid-domain-list landing-country-ranking" + (full ? " aid-domain-list-full" : "")}>
    {rows.map(row => <div className="aid-domain-row" key={row.name} data-country-name={row.name}>
      <span className="name"><button className="landing-country-link" onClick={event => { event.stopPropagation(); onChoose(row.name); }}>{row.name}</button></span>
      <span className="value"><AnimatedCount value={row.value} measure={measure} enabled /></span>
    </div>)}
  </div>;
}
