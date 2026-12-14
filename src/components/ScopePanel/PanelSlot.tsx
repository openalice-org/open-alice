import { createContext, useContext, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

// A view can add something above the panel's roster (Geo adds its domain pie)
// without owning the panel: it portals into this slot. The panel itself lives
// in App, so it survives view changes instead of being rebuilt by each view.
const SlotContext = createContext<{ el: HTMLElement | null; setEl: (el: HTMLElement | null) => void }>({
  el: null,
  setEl: () => {},
});

export function PanelSlotProvider({ children }: { children: ReactNode }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  return <SlotContext.Provider value={{ el, setEl }}>{children}</SlotContext.Provider>;
}

/** Where the panel mounts the slot. */
export function usePanelSlotTarget(): (el: HTMLElement | null) => void {
  return useContext(SlotContext).setEl;
}

/** Renders its children in the scope panel, above the roster. */
export function PanelHeaderSlot({ children }: { children: ReactNode }) {
  const { el } = useContext(SlotContext);
  return el ? createPortal(children, el) : null;
}

// The list opens out of the panel: the panel leaves its last on-screen box here
// for the list to grow from.
let lastPanelRect: DOMRect | null = null;
export function rememberPanelRect(rect: DOMRect | null): void {
  lastPanelRect = rect;
}
export function takePanelRect(): DOMRect | null {
  const rect = lastPanelRect;
  lastPanelRect = null;
  return rect;
}

// A card in front of the panel (Geo's university hover card) softens the panel
// underneath. The panel lives in App, so views reach it through these.
const panelElement = () => document.querySelector<HTMLElement>(".scope-panel");
export const scopePanelRef = {
  get current(): HTMLDivElement | null {
    return panelElement() as HTMLDivElement | null;
  },
};
export function setPanelObscured(obscured: boolean): void {
  const panel = panelElement();
  if (!panel) return;
  if (obscured) panel.dataset.obscured = "";
  else delete panel.dataset.obscured;
}
