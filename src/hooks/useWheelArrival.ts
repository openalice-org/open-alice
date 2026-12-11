import { useLayoutEffect, useRef, useState } from "react";
import type { FieldScene } from "../lib/dynamicFields";
import type { TaxRings } from "../lib/taxonomy";
import { paintFieldScene } from "../lib/paintFieldScene";

/** First entry: grow a cached wheel with a gentle turn. Metadata starts near
 * the landing; scope changes continue to use the ordinary morph. */
export function useWheelArrival(scene:FieldScene|null, enabled:boolean, scope:string,
  rings:TaxRings, size:{width:number;height:number}, transform:{x:number;y:number;k:number}) {
  const canvas=useRef<HTMLCanvasElement>(null);
  const [complete,setComplete]=useState(false);
  const [labelsReady,setLabelsReady]=useState(false);
  const initialScope=useRef(scope);
  useLayoutEffect(()=>{
    if(complete) return;
    if(!enabled || scope!==initialScope.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setComplete(true); return;
    }
    if(!scene || !canvas.current) return;
    const output=canvas.current;
    const image=document.createElement("canvas");
    paintFieldScene(image,scene,rings,size,transform);
    output.width=image.width; output.height=image.height;
    const ctx=output.getContext("2d")!;
    const dpr=window.devicePixelRatio || 1;
    const cx=(rings.cx*transform.k+transform.x)*dpr;
    const cy=(rings.cy*transform.k+transform.y)*dpr;
    let raf=0, start:number|null=null, labelsStarted=false;
    const tick=(now:number)=>{
      start??=now;
      const p=Math.min(1,(now-start)/420);
      if(p>=.7 && !labelsStarted) { labelsStarted=true; setLabelsReady(true); }
      ctx.clearRect(0,0,output.width,output.height);
      ctx.save();
      const growth=1-(1-p)**3;
      const scale=.76+.24*growth;
      ctx.translate(cx,cy); ctx.rotate((growth-1)*Math.PI/7);
      ctx.scale(scale,scale); ctx.translate(-cx,-cy);
      ctx.globalAlpha=Math.min(1,p*4);
      ctx.drawImage(image,0,0); ctx.restore();
      if(p<1) raf=requestAnimationFrame(tick); else setComplete(true);
    };
    raf=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(raf);
  },[scene,enabled,scope,rings,size.width,size.height,transform,complete]);
  return {canvas,active:enabled && !complete,labelsReady,scope:initialScope.current};
}
