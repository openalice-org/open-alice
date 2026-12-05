import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { polarXY, sectorBandH, taxNodePath, type TaxHierarchyNode, type TaxRings } from "../../lib/taxonomy";
import { islandBounds, placeSubjectCard } from "../../lib/taxonomyFocus";

interface Props {
  nodes: TaxHierarchyNode[];
  rings: TaxRings;
  transform: { x: number; y: number; k: number };
  width: number;
  height: number;
  wheelAreaWidth: number;
  labelWidth: number;
  overview?: boolean;
  bloomDelays?: ReadonlyMap<string, number>;
}

export function introBloomDelays(nodes: TaxHierarchyNode[]): Map<string, number> {
  // Angular position determines order, not pauses. Both levels share one
  // evenly spaced sequence, including sectors with the same midpoint.
  const clockwise = [...nodes].sort((a, b) =>
    (a.x0 + a.x1) - (b.x0 + b.x1) || a.depth - b.depth);
  return new Map(clockwise.map((node, index) =>
    [taxNodePath(node), index * 1200 / Math.max(1, clockwise.length - 1)]));
}

export default function DisciplineCallouts({ nodes, rings, transform, width, height, wheelAreaWidth, labelWidth, overview = false, bloomDelays }: Props) {
  const refs = useRef(new Map<string, HTMLDivElement>());
  const [heights, setHeights] = useState<Record<string, number>>({});
  const cardWidth = 260;
  useLayoutEffect(() => {
    const measured: Record<string, number> = {};
    refs.current.forEach((element, key) => { measured[key] = element.getBoundingClientRect().height; });
    setHeights(measured);
  }, [nodes, labelWidth, overview]);

  const orderedNodes = [...nodes].sort((a, b) => a.depth - b.depth);
  const activeNode = orderedNodes[orderedNodes.length - 1];
  const activeAngle = activeNode ? (activeNode.x0 + activeNode.x1) / 2 : 0;
  const side = Math.sin(activeAngle) < 0 ? "left" : "right";
  const labels = orderedNodes.map(node => {
    const key = taxNodePath(node);
    const angle = (node.x0 + node.x1) / 2;
    const labelSide = overview ? (Math.sin(angle) < 0 ? "left" : "right") : side;
    const [px, py] = polarXY(angle, rings.ringIn[node.depth] + sectorBandH(node.depth) / 2);
    const [ex, ey] = polarXY(angle, rings.taxR + 10);
    const point = { x: (rings.cx + px) * transform.k + transform.x, y: (rings.cy + py) * transform.k + transform.y };
    const elbow = { x: (rings.cx + ex) * transform.k + transform.x, y: (rings.cy + ey) * transform.k + transform.y };
    const boxHeight = heights[key] ?? 100;
    return { key, node, side: labelSide, point, elbow, boxHeight, bloomDelay: bloomDelays?.get(key) ?? 0,
      left: labelSide === "left" ? 16 : wheelAreaWidth - labelWidth - 8,
      top: 0,
    };
  });

  // Read the hierarchy in one stable order; only the active level has a leader.
  const activeLabel = labels[labels.length - 1];
  const totalHeight = labels.reduce((sum, label) => sum + label.boxHeight, 0) + Math.max(0, labels.length - 1) * 24;
  let nextTop = Math.max(106, Math.min(height - 110 - totalHeight, (activeLabel?.elbow.y ?? height / 2) - totalHeight / 2));
  if (overview) {
    for (const columnSide of ["left", "right"]) {
      const column = labels.filter(label => label.side === columnSide).sort((a, b) => a.elbow.y - b.elbow.y);
      let bottom = 106;
      for (const label of column) {
        label.top = Math.max(bottom, Math.min(height - 110 - label.boxHeight, label.elbow.y - label.boxHeight / 2));
        bottom = label.top + label.boxHeight + 12;
      }
      let ceiling = height - 110;
      for (const label of column.slice().reverse()) {
        label.top = Math.min(label.top, ceiling - label.boxHeight);
        ceiling = label.top - 12;
      }
    }
  } else {
    for (const label of labels) {
      label.top = nextTop;
      nextTop += label.boxHeight + 24;
    }
  }

  if (!overview) {
    if (!activeLabel) return null;
    const cardHeight = labels.reduce((sum, label) => sum + label.boxHeight, 0)
      + Math.max(0, labels.length - 1) * 23 + 46;
    const cardTop = Math.max(106, Math.min(height - 110 - cardHeight, activeLabel.point.y - cardHeight / 2));
    const node = activeLabel.node;
    // Protect the complete active sector, including the topic's data blocks.
    const bounds = islandBounds(node.x0, node.x1, rings.ringIn[node.depth], rings.ringOut[node.depth]);
    const activeBounds = {
      x0: (rings.cx + bounds.x0) * transform.k + transform.x,
      x1: (rings.cx + bounds.x1) * transform.k + transform.x,
      y0: (rings.cy + bounds.y0) * transform.k + transform.y,
      y1: (rings.cy + bounds.y1) * transform.k + transform.y,
    };
    const placement = placeSubjectCard(activeBounds,
      { x0: 16, y0: 106, x1: wheelAreaWidth - 8, y1: height - 110 }, cardWidth, cardHeight,
      { x: side === "left" ? 16 : Math.max(16, wheelAreaWidth - cardWidth - 8), y: cardTop });
    return <div className="discipline-callouts">
      <div key={activeLabel.key} className="discipline-card" id="tax-label-reader" role="tooltip"
        style={{ left: placement.x, top: placement.y, width: cardWidth }}>
        {labels.map(label => <div key={label.key} className="discipline-card-level"
          data-depth={label.node.depth} data-active={label.key === activeLabel.key}
          ref={element => { if (element) refs.current.set(label.key, element); else refs.current.delete(label.key); }}>
          <div>
            <p>{["", "Field", "Subfield", "Topic"][label.node.depth]}</p>
            <h2>{label.node.data.name}</h2>
          </div>
        </div>)}
      </div>
    </div>;
  }

  return <div className="discipline-callouts discipline-intro">
    <svg width={width} height={height} aria-hidden="true">
      {(overview ? labels : activeLabel ? [activeLabel] : []).map(label => {
        const x = label.side === "left" ? label.left + labelWidth + 8 : label.left - 8;
        const y = label.top + Math.min(label.boxHeight / 2, 44);
        // Avoid a tiny return hook when the radial elbow overshoots the
        // label's endpoint. A direct connection has no redundant bend.
        const elbowBetween = label.elbow.x > Math.min(label.point.x, x)
          && label.elbow.x < Math.max(label.point.x, x);
        const leader = `M${label.point.x},${label.point.y} ${elbowBetween ? `L${label.elbow.x},${label.elbow.y} ` : ""}L${x},${y}`;
        return <g key={label.key} style={overview ? { "--bloom-delay": `${label.bloomDelay}ms` } as CSSProperties : undefined}>
          <path pathLength={overview ? 1 : undefined} d={leader} />
          <circle cx={label.point.x} cy={label.point.y} r={2.5} />
        </g>;
      })}
    </svg>
    {labels.map(label => <div key={label.key}
      ref={element => { if (element) refs.current.set(label.key, element); else refs.current.delete(label.key); }}
      className={`discipline-callout ${label.side}`}
      data-depth={label.node.depth}
      style={{ left: label.left, top: label.top, width: labelWidth,
        ...(overview ? { "--bloom-delay": `${label.bloomDelay + 100}ms`, "--bloom-x": label.side === "left" ? "6px" : "-6px" } : {}),
      } as CSSProperties}>
      <p>{["", "Field", "Subfield", "Topic"][label.node.depth]}</p>
      <h2>{label.node.data.name}</h2>
    </div>)}
  </div>;
}
