import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { PaperAnchor } from "../PaperCube/PaperCube";

export default function PaperCard({ anchor: a, children, label = "Paper details", variant = "paper" }: { anchor: PaperAnchor; children: ReactNode; label?: string; variant?: "paper" | "branch" }) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 320, height: 240 });
  useLayoutEffect(() => {
    const el = ref.current!;
    const measure = () => setSize({ width: el.offsetWidth, height: el.offsetHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const margin = 12;
  const gap = variant === "branch" ? 16 : a.radius + 18;
  const width = Math.min(320, a.width - 2 * margin);
  const right = a.x + gap;
  const leftSpace = a.x - gap - width;
  let left: number;
  let top: number;
  let side: "left" | "right" | "top" | "bottom";
  let maxHeight = a.height - 2 * margin;
  if (right + width <= a.width - margin || leftSpace >= margin) {
    left = right + width <= a.width - margin ? right : leftSpace;
    side = left === right ? "left" : "right";
    // Anchor the heading to the paper, regardless of how long the card's text is.
    top = Math.max(margin, Math.min(a.y - 32, a.height - size.height - margin));
  } else {
    left = Math.max(margin, Math.min(a.x - width / 2, a.width - width - margin));
    const verticalGap = variant === "branch" ? 16 : a.radius * 1.6 + 18;
    const below = a.height - a.y - verticalGap - margin;
    const above = a.y - verticalGap - margin;
    if (below >= size.height || below >= above) {
      side = "top";
      top = a.y + verticalGap;
      maxHeight = Math.max(48, below);
    } else {
      side = "bottom";
      maxHeight = Math.max(48, above);
      top = Math.max(margin, a.y - verticalGap - Math.min(size.height, maxHeight));
    }
  }
  const height = Math.min(size.height, maxHeight);
  const x = Math.max(left + 18, Math.min(a.x, left + width - 18));
  const y = Math.max(top + 18, Math.min(a.y, top + height - 18));
  const tip = variant === "branch" ? `${a.x} ${a.y}` : null;
  // The filled base overlaps the border by one pixel, joining the pointer to the sheet.
  const pointer = side === "left"
    ? `M ${left + 1} ${y - 8} L ${tip ?? `${left - 10} ${y}`} L ${left + 1} ${y + 8}`
    : side === "right"
      ? `M ${left + width - 1} ${y - 8} L ${tip ?? `${left + width + 10} ${y}`} L ${left + width - 1} ${y + 8}`
      : side === "top"
        ? `M ${x - 8} ${top + 1} L ${tip ?? `${x} ${top - 10}`} L ${x + 8} ${top + 1}`
        : `M ${x - 8} ${top + height - 1} L ${tip ?? `${x} ${top + height + 10}`} L ${x + 8} ${top + height - 1}`;
  return <div className="study-pe-card-reveal" style={{ transformOrigin: `${a.x}px ${a.y}px` }}>
    <div ref={ref} className={`study-pe-card study-pe-card-anchored${variant === "branch" ? " study-pe-branch-card" : ""}`} role="region" aria-label={label} style={{left, top, width, maxHeight}}>{children}</div>
    <svg className="study-pe-card-pointer" width={a.width} height={a.height} aria-hidden="true">
      <path d={pointer} />
    </svg>
  </div>;
}

/** Keep the last card mounted just long enough to fold back into its anchor. */
export function CardPresence({ children }: { children: ReactNode }) {
  const [retained, setRetained] = useState(children);
  if (children && children !== retained) setRetained(children);
  useEffect(() => {
    if (children || !retained) return;
    const timer = window.setTimeout(() => setRetained(null), 180);
    return () => window.clearTimeout(timer);
  }, [children, retained]);
  return retained ? <div className={children ? "study-pe-card-presence" : "study-pe-card-presence is-closing"} aria-hidden={children ? undefined : true} inert={children ? undefined : true}>{children || retained}</div> : null;
}
