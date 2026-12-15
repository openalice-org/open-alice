import { createContext, useContext } from "react";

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

export interface ScopeHoverValue {
  id: string | null;
  source: HoverSource | null;
  setHover: (id: string | null, source: HoverSource) => void;
}

export const ScopeHoverContext = createContext<ScopeHoverValue>({ id: null, source: null, setHover: () => {} });

export function useScopeHover(): ScopeHoverValue {
  return useContext(ScopeHoverContext);
}
