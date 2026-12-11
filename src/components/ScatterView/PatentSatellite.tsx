import { useLayoutEffect, useRef, type ReactNode } from "react";

/** A patent departs from its holder and returns there before unmounting. */
export default function PatentSatellite({active,originX,originY,children}: {
  active:boolean;originX:number;originY:number;children:ReactNode;
}) {
  const node = useRef<SVGGElement>(null);
  const animation = useRef<Animation | null>(null);
  const mounted = useRef(false);
  useLayoutEffect(()=>{
    const element=node.current;
    if (!element) return;
    const origin=`translate(${originX}px,${originY}px) scale(.05)`;
    const style=getComputedStyle(element);
    const from = mounted.current && animation.current?.playState !== "idle" ? {transform:style.transform,opacity:style.opacity} : {transform:origin,opacity:0};
    animation.current?.cancel();
    mounted.current=true;
    const target = active ? {transform:"translate(0px,0px) scale(1)",opacity:1} : {transform:origin,opacity:0};
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    animation.current=element.animate([from,target],{
      duration:active ? 760 : 680,delay:active ? 540 : 0,
      easing:"cubic-bezier(.4,0,.2,1)",fill:"both",
    });
    // Sample the current force-layout origin only at a filter edge. Simulation
    // ticks update the circle, but must not restart this entrance animation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[active]);
  useLayoutEffect(()=>()=>animation.current?.cancel(),[]);
  return <g ref={node} className="patent-satellite" style={{
    transformBox:"fill-box",transformOrigin:"center",pointerEvents:active ? undefined : "none",
    transform:active ? "translate(0px,0px) scale(1)" : `translate(${originX}px,${originY}px) scale(.05)`,opacity:active ? 1 : 0,
  }}>{children}</g>;
}
