import { useLayoutEffect, useRef, useState } from "react";
import type { BoxGeom } from "../../lib/boxplot";

type Frame = { geometry: BoxGeom; opacity: number; outlierOpacity: number[] };
const DURATION = 520;

/** Keep the displayed frame so a rapid reversal starts where the box is now. */
export default function BoxPlotGlyph({ geometry, zoom, onFlip }: {
  geometry: BoxGeom | null; zoom: number; onFlip: () => void;
}) {
  const [frame,setFrame] = useState<Frame | null>(() => geometry
    ? {geometry,opacity:1,outlierOpacity:geometry.outliers.map(() => 1)} : null);
  const displayed = useRef(frame);
  useLayoutEffect(() => {
    let request = 0;
    const previous = displayed.current;
    if (!previous && !geometry) return;
    const target = geometry ?? previous!.geometry;
    const from = previous ?? {geometry:target,opacity:0,outlierOpacity:target.outliers.map(() => 0)};
    const targetOpacity = geometry ? 1 : 0;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const start = performance.now();
    function tick(now: number) {
      const progress = reduced ? 1 : Math.min(1,(now-start)/DURATION);
      const t = progress * progress * (3 - 2 * progress);
      const lerp = (a: number,b: number) => a+(b-a)*t;
      const nextGeometry = {...target};
      for (const key of Object.keys(target) as (keyof BoxGeom)[]) {
        if (key !== "outliers") nextGeometry[key] = lerp(from.geometry[key],target[key]);
      }
      const outlierOpacity: number[] = [];
      nextGeometry.outliers = Array.from({length:Math.max(from.geometry.outliers.length,target.outliers.length)}, (_,i) => {
        const a = from.geometry.outliers[i] ?? target.outliers[i];
        const b = target.outliers[i] ?? a;
        outlierOpacity.push(lerp(from.outlierOpacity[i] ?? 0,target.outliers[i] ? 1 : 0));
        return {x:lerp(a.x,b.x),y:lerp(a.y,b.y)};
      });
      const next = progress === 1 ? (geometry ? {geometry,opacity:1,outlierOpacity:geometry.outliers.map(() => 1)} : null)
        : {geometry:nextGeometry,opacity:lerp(from.opacity,targetOpacity),outlierOpacity};
      displayed.current = next;
      setFrame(next);
      if (progress < 1) request = requestAnimationFrame(tick);
    }
    request = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(request);
  },[geometry]);
  if (!frame) return null;
  const g = frame.geometry;
  return <g className="box-glyph" opacity={frame.opacity} style={{pointerEvents:geometry ? undefined : "none"}}>
    <line className="box-whisker" x1={g.whiskerLoX1} y1={g.whiskerLoY1} x2={g.whiskerLoX2} y2={g.whiskerLoY2} strokeWidth={1/zoom}/>
    <line className="box-whisker" x1={g.whiskerHiX1} y1={g.whiskerHiY1} x2={g.whiskerHiX2} y2={g.whiskerHiY2} strokeWidth={1/zoom}/>
    <line className="box-whisker" x1={g.capLoX1} y1={g.capLoY1} x2={g.capLoX2} y2={g.capLoY2} strokeWidth={1/zoom}/>
    <line className="box-whisker" x1={g.capHiX1} y1={g.capHiY1} x2={g.capHiX2} y2={g.capHiY2} strokeWidth={1/zoom}/>
    <rect className="box-rect" x={g.rectX} y={g.rectY} width={g.rectW} height={g.rectH} rx={3} strokeWidth={1/zoom}/>
    <line className="box-median" x1={g.medianX1} y1={g.medianY1} x2={g.medianX2} y2={g.medianY2} strokeWidth={2/zoom}/>
    {g.outliers.map((o,i) => <circle key={i} className="box-outlier" cx={o.x} cy={o.y} r={2.2/zoom} opacity={frame.outlierOpacity[i]}/>)}
    <g className="box-flip" role="button" tabIndex={geometry ? 0 : -1} aria-label="Flip boxplot orientation"
      transform={`translate(${g.rectX+g.rectW-26/zoom},${g.rectY+2/zoom}) scale(${1/zoom})`}
      onPointerDown={event => event.stopPropagation()}
      onClick={event => {event.stopPropagation();onFlip();}}
      onKeyDown={event => {if (event.key === "Enter" || event.key === " ") {event.preventDefault();event.stopPropagation();onFlip();}}}>
      <rect className="box-flip-plate" width="24" height="24" rx="4"/>
      <path d="M18 9a6.5 6.5 0 0 0-11-2M18 4v5h-5M6 15a6.5 6.5 0 0 0 11 2M6 20v-5h5"
        fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round"/>
    </g>
  </g>;
}
