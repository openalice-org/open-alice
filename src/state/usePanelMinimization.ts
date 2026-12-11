import { useCallback, useEffect, useLayoutEffect, useRef, useState, type SetStateAction } from "react";
import { useAppState } from "./AppState";
import { isGeoScope } from "../lib/institutions";

const selector = ".app-root :is(.tax-roster,.geo-aid-panel,.scatter-panel)";
export function usePanelMinimization() {
  const {state} = useAppState();
  const [minimized,setValue] = useState(false);
  const current = useRef(minimized);
  const before = useRef<{rect:DOMRect;ghost:HTMLElement | null} | null>(null);
  const running = useRef<Animation[]>([]);
  const ghostNode = useRef<HTMLElement | null>(null);
  const setMinimized = useCallback((action:SetStateAction<boolean>) => {
    const next = typeof action === "function" ? action(current.current) : action;
    if (next === current.current) return;
    const panel = document.querySelector<HTMLElement>(selector);
    before.current = panel ? {rect:panel.getBoundingClientRect(),ghost:next ? panel.cloneNode(true) as HTMLElement : null} : null;
    running.current.forEach(animation=>animation.cancel());
    ghostNode.current?.remove();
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
    const from = before.current;
    before.current = null;
    const panel = document.querySelector<HTMLElement>(selector);
    if (!panel || !from || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // A view change may still be animating the same frame. Capture was
    // taken before cancellation; measure the actual folded destination now.
    panel.getAnimations().forEach(animation=>animation.cancel());
    panel.style.height="";
    const to = panel.getBoundingClientRect();
    panel.dataset.folding = "true";
    const animation = panel.animate([
      {translate:`${from.rect.left-to.left}px ${from.rect.top-to.top}px`,height:`${from.rect.height}px`},
      {translate:"0 0",height:`${to.height}px`},
    ],{duration:520,easing:"cubic-bezier(.4,0,.2,1)"});
    running.current = [animation];
    if (from.ghost) {
      const ghost = from.ghost;
      ghost.className = "panel-fold-ghost";
      ghost.inert = true;
      ghost.setAttribute("aria-hidden","true");
      ghost.querySelectorAll("[id]").forEach(node=>node.removeAttribute("id"));
      // Only carry the outgoing body; the real heading remains crisp while moving.
      ghost.querySelectorAll(".scatter-panel-heading,.tax-roster-context,.aid-heading,.graph-panel-toggle").forEach(node=>(node as HTMLElement).style.visibility="hidden");
      Object.assign(ghost.style,{position:"absolute",inset:"0 auto auto 0",width:`${from.rect.width}px`,height:`${from.rect.height}px`,padding:"14px",boxSizing:"border-box",pointerEvents:"none"});
      panel.appendChild(ghost);
      ghostNode.current = ghost;
      running.current.push(ghost.animate([{opacity:1},{opacity:0}],{duration:220,fill:"forwards"}));
    }
    void animation.finished.then(() => {
      if (!running.current.includes(animation)) return;
      running.current.forEach(item=>item.cancel());
      running.current=[];
      ghostNode.current?.remove(); ghostNode.current=null;
      delete panel.dataset.folding;
    }).catch(()=>{});
  },[minimized]);
  useEffect(()=>()=>{running.current.forEach(animation=>animation.cancel());ghostNode.current?.remove();},[]);
  return {minimized,setMinimized};
}
