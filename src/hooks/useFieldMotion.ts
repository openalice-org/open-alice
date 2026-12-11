import { useLayoutEffect, useRef, useState } from "react";
import { createFieldInterpolator, type FieldScene } from "../lib/dynamicFields";

export function useFieldMotion(target:FieldScene|null, enabled:boolean, duration:number,
  paint:(scene:FieldScene,progress:number)=>void) {
  const [frame,setFrame]=useState(target);
  const [moving,setMoving]=useState(false);
  const current=useRef(target);
  const painter=useRef(paint);
  useLayoutEffect(()=>{ painter.current=paint; },[paint]);
  useLayoutEffect(()=>{
    const from=current.current;
    if (!enabled || !target || !from || from===target || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      current.current=target; setFrame(target); setMoving(false); return;
    }
    const interpolate=createFieldInterpolator(from,target);
    let raf=0; let start:number|null=null;
    const intervals:number[]=[]; let previous=0;
    const debug=import.meta.env.DEV && new URLSearchParams(location.search).has("motionPerf");
    // Paint the starting scene before exposing the canvas. React only updates
    // before motion starts and when it ends. Prepare the hidden target SVG now,
    // avoiding a large DOM rebuild on the final animation frame. Interruption
    // still retains the actual displayed numeric frame.
    painter.current(from,0); setFrame(target); setMoving(true);
    const tick=(now:number)=>{
      if(start===null) { start=now; previous=now; }
      else if(debug) { intervals.push(now-previous); previous=now; }
      const p=Math.min(1,(now-start)/duration), t=p*p*(3-2*p);
      const next=p===1 ? target : interpolate(t);
      current.current=next; painter.current(next,t);
      if(p<1) raf=requestAnimationFrame(tick);
      else {
        setFrame(target); setMoving(false);
        if(debug) console.info("motion-perf",JSON.stringify({frames:intervals.length,elapsed:Math.round(now-start),
          medianMs:Math.round([...intervals].sort((a,b)=>a-b)[Math.floor(intervals.length/2)]),
          over32ms:intervals.filter(ms=>ms>32).length,maxMs:Math.round(Math.max(...intervals))}));
      }
    };
    raf=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(raf);
  },[target,enabled,duration]);
  return {scene:enabled ? frame ?? target : target,moving:enabled && (moving || frame !== target)};
}
