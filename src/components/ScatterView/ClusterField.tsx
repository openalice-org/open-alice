import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { hexagonPath } from "../../lib/hexbin";
import { ease, morphClusters, type ClusterFrame } from "../../fields/clusterMotion";

const DURATION = 680;
type Dots = { key: string; nodes: ReactNode; opacity: number };
type Scene = { field: ClusterFrame; dots: Dots[] };

// Animate just this layer. The panel and the picker already show the chosen
// subject, and no people need reclassifying on animation frames.
export default function ClusterField({ target, zoom, hexFade, children }: {
  target: ClusterFrame; zoom: number; hexFade: number; children: ReactNode;
}) {
  const { shard } = target;
  const [motion, setMotion] = useState<{from: Scene; time: number} | null>(null);
  const last = useRef<Scene | null>(null);
  const field = motion ? morphClusters(motion.from.field, target, motion.time) : target;
  const dots: Dots[] = [];
  if (motion) for (const old of motion.from.dots) {
    if (old.key !== shard && motion.time < .55) {
      dots.push({...old, opacity:old.opacity * (1 - ease(motion.time / .55))});
    }
  }
  if (children) {
    const start = motion?.from.dots.find(d => d.key === shard)?.opacity ?? 0;
    const opacity = motion ? start + (1 - start) * ease((motion.time - .33) / .67) : 1;
    dots.push({key:shard, nodes:children, opacity});
  }

  useLayoutEffect(() => {
    const from = last.current;
    if (!from || from.field.shard === shard || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setMotion(null);
      return;
    }
    const start = performance.now();
    let request = 0;
    const tick = (now: number) => {
      const time = Math.max(0, (now - start) / DURATION);
      setMotion(time >= 1 ? null : {from, time});
      if (time < 1) request = requestAnimationFrame(tick);
    };
    tick(start);
    return () => cancelAnimationFrame(request);
  }, [shard]);
  useLayoutEffect(() => {
    // Capture what was painted, including partial fades on a rapid reversal.
    last.current = {field, dots};
  });

  const {center, corners, grid, cells} = field;
  const path = hexagonPath(grid.radius);
  return <>
    <g className="chrome domain-triangle">
      <polygon className="tri-edge" points={corners.map(p => p.x + "," + p.y).join(" ")} />
      {corners.map((p,i) => p.spoke > 0 && <line key={i} className="axis-cross" opacity={p.spoke}
        x1={center.x} y1={center.y} x2={p.x} y2={p.y} />)}
    </g>
    {cells.size > 0 && <g className="agg-hex" data-moving={motion ? true : undefined} transform={`translate(${grid.x},${grid.y})`}>
      {Array.from(cells, ([id,c]) => <path key={id} className="hex" d={path}
        transform={`translate(${c.x * grid.radius},${c.y * grid.radius}) scale(${.78 + .22 * c.visibility})`}
        fill={`rgb(${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)})`}
        opacity={c.visibility} fillOpacity={c.alpha * hexFade} strokeWidth={1 / zoom} />)}
    </g>}
    {dots.map(layer => <g key={layer.key} opacity={layer.opacity}
      className={layer.key !== shard || layer.opacity < .1 ? "cluster-dots-exit" : undefined}
      aria-hidden={layer.key !== shard || undefined}>{layer.nodes}</g>)}
    <g className="cluster-captions">
      {corners.map(({caption, x, y},i) => {
        if (!caption) return null;
        const lines = caption.text.split("\n");
        return <text key={i} opacity={caption.alpha} fontSize={caption.size}
          textAnchor={caption.anchor}
          transform={`translate(${x + caption.dx},${y + caption.dy}) scale(${1 / zoom})`}>
          {lines.map((line,j) => <tspan key={j} x={0}
            y={(j - (lines.length - 1) / 2) * 1.15 + .32 + "em"}>{line}</tspan>)}
        </text>;
      })}
    </g>
  </>;
}
