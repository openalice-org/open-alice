import { useLayoutEffect, useRef, useState } from "react";
import { type TaxHierarchyNode, type TaxRings } from "../../lib/taxonomy";
import { islandBounds, placeSubjectCard } from "../../lib/taxonomyFocus";

const LEVEL_NAMES = ["", "Field", "Subfield", "Topic"];
const CARD_WIDTH = 240;

interface Props {
  /** The hovered sector and its ancestors, outermost last (root excluded). */
  nodes: TaxHierarchyNode[];
  rings: TaxRings;
  transform: { x: number; y: number; k: number };
  /** Area the card may use, in screen pixels. */
  frame: { x0: number; y0: number; x1: number; y1: number };
}

/** Full names for the hovered sector, placed beside the wheel and clear of it. */
export default function DisciplineCard({ nodes, rings, transform, frame }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(100);
  useLayoutEffect(() => {
    if (ref.current) setHeight(ref.current.getBoundingClientRect().height);
  }, [nodes]);

  const active = nodes[nodes.length - 1];
  if (!active) return null;

  const b = islandBounds(active.x0, active.x1, rings.ringIn[active.depth], rings.ringOut[active.depth]);
  const screen = {
    x0: (rings.cx + b.x0) * transform.k + transform.x,
    x1: (rings.cx + b.x1) * transform.k + transform.x,
    y0: (rings.cy + b.y0) * transform.k + transform.y,
    y1: (rings.cy + b.y1) * transform.k + transform.y,
  };
  const onLeft = Math.sin((active.x0 + active.x1) / 2) < 0;
  const preferredY = (screen.y0 + screen.y1) / 2 - height / 2;
  const at = placeSubjectCard(screen, frame, CARD_WIDTH, height, {
    x: onLeft ? frame.x0 : frame.x1 - CARD_WIDTH,
    y: preferredY,
  });

  return (
    <div
      ref={ref}
      className="discipline-card"
      role="tooltip"
      style={{ left: at.x, top: at.y, width: CARD_WIDTH }}
    >
      {nodes.map((node) => (
        <div
          key={node.depth}
          className="discipline-card-level"
          data-depth={node.depth}
          data-active={node === active}
        >
          <p>{LEVEL_NAMES[node.depth]}</p>
          <h2>{node.data.name}</h2>
        </div>
      ))}
    </div>
  );
}
