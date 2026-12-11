import IntroLeaders from "./IntroLeaders";
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { polarXY, sectorBandH, taxNodePath, type TaxHierarchyNode, type TaxRings } from "../../lib/taxonomy";

export function introBloomDelays(nodes: TaxHierarchyNode[], wave=true): Map<string, number> {
  // Angular position determines order, not pauses. Both levels share one
  // evenly spaced sequence, including sectors with the same midpoint.
  const clockwise = [...nodes].sort((a, b) =>
    (a.x0 + a.x1) - (b.x0 + b.x1) || a.depth - b.depth);
  if(wave) {
    const first=clockwise[0] ? (clockwise[0].x0+clockwise[0].x1)/2 : 0;
    let previous=-280;
    return new Map(clockwise.map(node=>{
      const angular=((node.x0+node.x1)/2-first)/(2*Math.PI)*2400;
      const delay=Math.max(angular,previous+280);
      previous=delay;
      return [taxNodePath(node),delay];
    }));
  }
  return new Map(clockwise.map((node, index) =>
    [taxNodePath(node), index * 1200 / Math.max(1, clockwise.length - 1)]));
}


const LEVEL_NAMES = ["", "Field", "Subfield", "Topic"];
/** Room kept clear above and below the labels (the page's top controls and footer). */
const TOP = 106;
const BOTTOM = 110;
const LABEL_GAP = 12;

interface Props {
  /** The sectors to name (fields and subfields). */
  nodes: TaxHierarchyNode[];
  rings: TaxRings;
  transform: { x: number; y: number; k: number };
  width: number;
  height: number;
  /** Width of one label; left-hand labels end, right-hand ones start, just outside the wheel. */
  labelWidth: number;
  visible: boolean;
  automatic?: boolean;
  bloomDelays?: ReadonlyMap<string, number>;
}

interface Placed {
  key: string;
  node: TaxHierarchyNode;
  side: "left" | "right";
  point: { x: number; y: number };
  elbow: { x: number; y: number };
  height: number;
  left: number;
  top: number;
  delay: number;
}

/** Every field and subfield named beside the wheel, joined to its sector by a
 * thin line. They arrive clockwise and stay until `visible` turns false. */
export default function DisciplineCallouts({ nodes, rings, transform, width, height, labelWidth, visible, automatic = false, bloomDelays }: Props) {
  const refs = useRef(new Map<string, HTMLDivElement>());
  const [heights, setHeights] = useState<Record<string, number>>({});
  const [ready,setReady] = useState(false);
  useLayoutEffect(() => {
    let cancelled = false;
    const measure = () => {
      if (cancelled) return;
      const measured: Record<string,number> = {};
      refs.current.forEach((element,key) => { measured[key] = element.getBoundingClientRect().height; });
      setHeights(measured); setReady(true);
    };
    if (document.fonts.status !== "loaded") void document.fonts.ready.then(measure); else measure();
    return () => { cancelled=true; };
  }, [nodes,labelWidth]);

  const placed = useMemo<Placed[]>(() => {
    // One evenly spaced clockwise sequence across both levels.
    const clockwise = [...nodes].sort((a, b) => a.x0 + a.x1 - (b.x0 + b.x1) || a.depth - b.depth);
    const delays = new Map(
      clockwise.map((node, index) => [taxNodePath(node), automatic ? bloomDelays?.get(taxNodePath(node)) ?? index * 280 : (index * 1200) / Math.max(1, clockwise.length - 1)]),
    );
    const toScreen = ([x, y]: [number, number]) => ({
      x: (rings.cx + x) * transform.k + transform.x,
      y: (rings.cy + y) * transform.k + transform.y,
    });
    const labels: Placed[] = nodes.map((node) => {
      const key = taxNodePath(node);
      const angle = (node.x0 + node.x1) / 2;
      const side = Math.sin(angle) < 0 ? "left" : "right";
      const wheelEdge = rings.taxR * transform.k;
      return {
        key,
        node,
        side,
        point: toScreen(polarXY(angle, rings.ringIn[node.depth] + sectorBandH(node.depth) / 2)),
        elbow: toScreen(polarXY(angle, rings.taxR + 10)),
        height: heights[key] ?? 48,
        left:
          side === "left"
            ? rings.cx * transform.k + transform.x - wheelEdge - 16 - labelWidth
            : rings.cx * transform.k + transform.x + wheelEdge + 16,
        top: 0,
        delay: delays.get(key) ?? 0,
      };
    });
    // Stack each side top to bottom, as close to its sector as the neighbours allow.
    for (const side of ["left", "right"] as const) {
      const column = labels.filter((l) => l.side === side).sort((a, b) => a.elbow.y - b.elbow.y);
      let bottom = TOP;
      for (const label of column) {
        label.top = Math.max(bottom, Math.min(height - BOTTOM - label.height, label.elbow.y - label.height / 2));
        bottom = label.top + label.height + LABEL_GAP;
      }
      let ceiling = height - BOTTOM;
      for (const label of column.slice().reverse()) {
        label.top = Math.min(label.top, ceiling - label.height);
        ceiling = label.top - LABEL_GAP;
      }
    }
    return labels;
  }, [nodes, rings, transform, heights, labelWidth, height, automatic, bloomDelays]);

  return (
    <div className="discipline-callouts" data-visible={visible} data-automatic={automatic} data-ready={ready} aria-hidden={!visible}>
      {automatic ? <IntroLeaders ready={ready} leaders={placed.map(label => {
        const x=label.side === "left" ? label.left+labelWidth+8 : label.left-8;
        const y=label.top+Math.min(label.height/2,22);
        const between=label.elbow.x>Math.min(label.point.x,x) && label.elbow.x<Math.max(label.point.x,x);
        const xs=[label.point.x,x,...(between?[label.elbow.x]:[])];
        const ys=[label.point.y,y,...(between?[label.elbow.y]:[])];
        const left=Math.floor(Math.min(...xs)-4),top=Math.floor(Math.min(...ys)-4);
        return {key:label.key,point:label.point,delay:label.delay,path:`M${label.point.x},${label.point.y} ${between?`L${label.elbow.x},${label.elbow.y} `:""}L${x},${y}`,
          bounds:{left,top,width:Math.ceil(Math.max(...xs)+4-left),height:Math.ceil(Math.max(...ys)+4-top)}};
      })} /> : <svg width={width} height={height} aria-hidden="true">
        {placed.map((label) => {
          const x = label.side === "left" ? label.left + labelWidth + 8 : label.left - 8;
          const y = label.top + Math.min(label.height / 2, 22);
          // Skip the radial elbow when it would only add a small hook.
          const elbowBetween =
            label.elbow.x > Math.min(label.point.x, x) && label.elbow.x < Math.max(label.point.x, x);
          const path = `M${label.point.x},${label.point.y} ${elbowBetween ? `L${label.elbow.x},${label.elbow.y} ` : ""}L${x},${y}`;
          return (
            <g key={label.key} style={{ "--delay": `${label.delay}ms` } as CSSProperties}>
              <path pathLength={1} d={path} />
              <circle cx={label.point.x} cy={label.point.y} r={2.5} />
            </g>
          );
        })}
      </svg>}
      {placed.map((label) => (
        <div
          key={label.key}
          ref={(element) => {
            if (element) refs.current.set(label.key, element);
            else refs.current.delete(label.key);
          }}
          className={`discipline-callout ${label.side}`}
          data-depth={label.node.depth}
          style={
            {
              left: label.left,
              top: label.top,
              width: labelWidth,
              "--delay": `${label.delay + (automatic ? 0 : 100)}ms`,
              "--shift": label.side === "left" ? "6px" : "-6px",
            } as CSSProperties
          }
        >
          <p>{LEVEL_NAMES[label.node.depth]}</p>
          <h2>{label.node.data.name}</h2>
        </div>
      ))}
    </div>
  );
}
