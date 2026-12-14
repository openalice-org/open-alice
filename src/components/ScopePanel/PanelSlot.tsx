import { useContext, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { SlotContext } from "./panelSlotContext";

export function PanelSlotProvider({ children }: { children: ReactNode }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  return <SlotContext.Provider value={{ el, setEl }}>{children}</SlotContext.Provider>;
}

/** Renders its children in the scope panel, above the roster. */
export function PanelHeaderSlot({ children }: { children: ReactNode }) {
  const { el } = useContext(SlotContext);
  return el ? createPortal(children, el) : null;
}
