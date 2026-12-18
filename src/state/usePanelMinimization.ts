import { useCallback, useEffect, useLayoutEffect, useRef, useState, type SetStateAction } from "react";
import { useAppState } from "./AppState";
import { isGeoScope } from "../lib/institutions";
const selector = ".app-root :is(.tax-roster,.geo-aid-panel,.scatter-panel)";
export function usePanelMinimization() {
  const {state} = useAppState();
  const [minimized,setValue] = useState(false);
  const current = useRef(minimized);
  const changed = useRef(false);
  const running = useRef<Animation | null>(null);
  const lastTarget = useRef<DOMRect | null>(null);
  const setMinimized = useCallback((action:SetStateAction<boolean>) => {
    const next = typeof action === "function" ? action(current.current) : action;
    if (next === current.current) return;
    running.current?.cancel();
    changed.current = true;
    current.current = next;
    setValue(next);
  },[]);
  const foldOnEntry = state.mapMode === "domains" ? "domains"
    : state.mapMode === "cartesian" && isGeoScope(state.scope) ? "boxes" : null;
  const previousEntry = useRef<string | null>(null);
  useEffect(() => {
    if (foldOnEntry && foldOnEntry !== previousEntry.current) setMinimized(true);
    previousEntry.current = foldOnEntry;
  },[foldOnEntry,setMinimized]);
  useLayoutEffect(() => {
    if (!changed.current) return;
    changed.current = false;
    const panel = document.querySelector<HTMLElement>(selector);
    const control = document.querySelector<HTMLElement>(".context-control, .panel-return-eye");
    const target = control?.getBoundingClientRect() ?? lastTarget.current;
    if (!panel || !target || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    lastTarget.current = target;
    const rect=panel.getBoundingClientRect();
    const dx=target.x+target.width/2-(rect.x+rect.width/2);
    const dy=target.y+target.height/2-(rect.y+rect.height/2);
    const base = getComputedStyle(panel).transform;
    const transform = (x:number,y:number,sx:number,sy:number) =>
      `${base === "none" ? "" : base} translate(${x}px,${y}px) scale(${sx},${sy})`;
    // First draw the top of the panel into a neck, then pull the body into it.
    // Keep the content visible until it reaches the control rather than fading early.
    const closing: Keyframe[] = [
      {offset:0,transform:transform(0,0,1,1),clipPath:"polygon(0% 0%,100% 0%,100% 100%,0% 100%)",opacity:1},
      {offset:.32,transform:transform(dx*.22,dy*.22,.78,.96),clipPath:"polygon(34% 0%,66% 0%,100% 100%,0% 100%)",opacity:1},
      {offset:.68,transform:transform(dx*.72,dy*.65,.22,.62),clipPath:"polygon(36% 0%,64% 0%,94% 100%,6% 100%)",opacity:1},
      {offset:.9,transform:transform(dx*.97,dy*.93,.055,.18),clipPath:"polygon(25% 0%,75% 0%,90% 100%,10% 100%)",opacity:.95},
      {offset:1,transform:transform(dx,dy,.012,.012),clipPath:"polygon(0% 0%,100% 0%,100% 100%,0% 100%)",opacity:0},
    ];
    const frames = minimized ? closing : [...closing].reverse().map(frame => ({...frame,offset:1-Number(frame.offset)}));
    const animation=panel.animate(frames.map(frame => ({...frame,visibility:"visible"})),{
      duration:minimized ? 580 : 640,easing:"cubic-bezier(.4,0,.2,1)",
    });
    running.current=animation;
    void animation.finished.then(()=>{if(running.current===animation) {animation.cancel();running.current=null;}}).catch(()=>{});
  },[minimized]);
  useEffect(()=>()=>{running.current?.cancel();},[]);
  return {minimized,setMinimized};
}
