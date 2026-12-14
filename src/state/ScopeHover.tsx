import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

/**
 * What is being inspected right now, shared by the scope panel and the view
 * behind it: a person id, a university name, or "country:XX".
 *
 * `source` says where the inspection started. Hovering a node in a view
 * reveals its row in the panel; hovering a row highlights the node, but the
 * view must not answer with a tooltip or a camera move, and the panel must not
 * scroll itself under the pointer.
 */
export type HoverSource = "panel" | "view";

interface ScopeHoverValue {
  id: string | null;
  source: HoverSource | null;
  setHover: (id: string | null, source: HoverSource) => void;
}

const ScopeHoverContext = createContext<ScopeHoverValue>({ id: null, source: null, setHover: () => {} });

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

export function useScopeHover(): ScopeHoverValue {
  return useContext(ScopeHoverContext);
}
