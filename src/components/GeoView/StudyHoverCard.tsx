import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";

type Side = "left" | "right" | "top" | "bottom";
export function StudyHoverCard({ anchor, preferred, panelRef, onOverlap, children }: {
  anchor: SVGGraphicsElement; preferred: "left" | "right"; children: ReactNode;
  panelRef?: RefObject<HTMLDivElement | null>; onOverlap?: (overlaps: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ x: number; y: number; side: Side; arrow: number } | null>(null);
  useLayoutEffect(() => {
    const update = () => {
      const card = ref.current;
      if (!card) return;
      const r = anchor.getBoundingClientRect();
      const w = card.offsetWidth, h = card.offsetHeight, gap = 14, margin = 12;
      const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
      const room = { right: window.innerWidth - r.right, left: r.left };
      let side: Side = preferred;
      if (room[preferred] < w + gap + margin) {
        side = r.top >= h + gap + margin ? "top" : (r.bottom + gap + h <= window.innerHeight - margin ? "bottom" : "top");
      }
      const clamp = (v: number, max: number) => Math.max(margin, Math.min(v, max - margin));
      const x = clamp(side === "right" ? r.right + gap : side === "left" ? r.left - gap - w : cx - w / 2, window.innerWidth - w);
      const y = clamp(side === "bottom" ? r.bottom + gap : side === "top" ? r.top - gap - h : cy - h / 2, window.innerHeight - h);
      const vertical = side === "left" || side === "right";
      const arrow = Math.max(16, Math.min(vertical ? cy - y : cx - x, (vertical ? h : w) - 16));
      setPosition({ x, y, side, arrow });
      const panel = panelRef?.current?.getBoundingClientRect();
      onOverlap?.(!!panel && x < panel.right && x + w > panel.left && y < panel.bottom && y + h > panel.top);
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => { window.removeEventListener("resize", update); window.removeEventListener("scroll", update, true); onOverlap?.(false); };
  }, [anchor, preferred, panelRef, onOverlap]);
  const side = position?.side ?? preferred;
  const origin = side === "right" ? `0px ${position?.arrow}px` : side === "left" ? `100% ${position?.arrow}px` : side === "bottom" ? `${position?.arrow}px 0px` : `${position?.arrow}px 100%`;
  return <div ref={ref} role="tooltip" className="geo-hover-card glass-panel study-hover-card" data-side={side}
    data-ready={!!position} style={{ left: position?.x ?? 0, top: position?.y ?? 0,
      visibility: position ? "visible" : "hidden", transformOrigin: origin,
      "--card-arrow": `${position?.arrow ?? 16}px` } as CSSProperties}>
    <span className="study-card-arrow" aria-hidden="true" />{children}
  </div>;
}
