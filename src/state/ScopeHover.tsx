import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { useAppState } from "./AppState";

type Source = "picker" | "view";
const ScopeHoverContext = createContext<{
  hoveredScope: string | null;
  hoverScope: (scope: string, source: Source) => void;
  clearHover: (source: Source) => void;
}>({hoveredScope:null,hoverScope:()=>{},clearHover:()=>{}});

/** Transient inspection is shared by the two navigation surfaces, never history. */
export function ScopeHoverProvider({children}:{children:ReactNode}) {
  const {state}=useAppState();
  const context=`${state.scope}:${state.mapMode}`;
  const [hover,setHover]=useState<{scope:string;source:Source;context:string}|null>(null);
  const hoverScope=useCallback((scope:string,source:Source)=>setHover({scope,source,context}),[context]);
  const clearHover=useCallback((source:Source)=>setHover(old=>old?.source===source?null:old),[]);
  const hoveredScope=hover?.context===context?hover.scope:null;
  const value=useMemo(()=>({hoveredScope,hoverScope,clearHover}),[hoveredScope,hoverScope,clearHover]);
  return <ScopeHoverContext.Provider value={value}>{children}</ScopeHoverContext.Provider>;
}
export function useScopeHover(){return useContext(ScopeHoverContext);}
