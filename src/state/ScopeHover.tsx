import { useCallback, useMemo, useState, type ReactNode } from "react";
import { ScopeHoverContext, type HoverSource } from "./scopeHoverContext";

export function ScopeHoverProvider({ children }: { children: ReactNode }) {
  const [hover, setHoverState] = useState<{ id: string | null; source: HoverSource | null }>({ id: null, source: null });
  const setHover = useCallback((id: string | null, source: HoverSource) => {
    setHoverState((old) => {
      // Leaving only clears what the same side set: a row's mouseleave must not
      // wipe a hover the view has since taken over, and vice versa.
      if (id === null) return old.source === source && old.id !== null ? { id: null, source: null } : old;
      return old.id === id && old.source === source ? old : { id, source };
    });
  }, []);
  const value = useMemo(() => ({ ...hover, setHover }), [hover, setHover]);
  return <ScopeHoverContext.Provider value={value}>{children}</ScopeHoverContext.Provider>;
}
