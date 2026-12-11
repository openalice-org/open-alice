import { memo, useLayoutEffect, useRef, type CSSProperties } from "react";

export interface IntroLeader {
  key:string; path:string; point:{x:number;y:number}; delay:number;
  bounds:{left:number;top:number;width:number;height:number};
}

/** Each connector is rasterized once into a tightly cropped image. CSS fades
 * the image on the exact same timeline as its text; no per-frame drawing or
 * independent RAF clock to restart when the parent renders. */
const LeaderImage=memo(function LeaderImage({leader,ready}:{leader:IntroLeader;ready:boolean}) {
  const canvas=useRef<HTMLCanvasElement>(null);
  const {left,top,width,height}=leader.bounds;
  const {path,point}=leader;
  useLayoutEffect(()=>{
    const output=canvas.current;
    if(!output || !ready) return;
    const dpr=window.devicePixelRatio || 1;
    output.width=Math.ceil(width*dpr); output.height=Math.ceil(height*dpr);
    const ctx=output.getContext("2d")!;
    ctx.setTransform(dpr,0,0,dpr,-left*dpr,-top*dpr);
    ctx.globalAlpha=.7; ctx.lineWidth=.8; ctx.strokeStyle="#4e6d80"; ctx.fillStyle="#4e6d80";
    ctx.stroke(new Path2D(path));
    ctx.beginPath(); ctx.arc(point.x,point.y,2.5,0,Math.PI*2); ctx.fill();
  },[path,point.x,point.y,left,top,width,height,ready]);
  return <canvas ref={canvas} className="field-intro-leader" aria-hidden="true"
    style={{left,top,width,height,"--bloom-delay":`${leader.delay}ms`} as CSSProperties} />;
});

export default function IntroLeaders({leaders,ready}:{leaders:IntroLeader[];ready:boolean}) {
  return leaders.map(leader=><LeaderImage key={leader.key} leader={leader} ready={ready} />);
}
