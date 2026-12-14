import { createContext, useContext } from "react";

// A view can add something above the panel's roster (Geo adds its domain pie)
// without owning the panel: it portals into this slot. The panel itself lives
// in App, so it survives view changes instead of being rebuilt by each view.
export const SlotContext = createContext<{ el: HTMLElement | null; setEl: (el: HTMLElement | null) => void }>({
  el: null,
  setEl: () => {},
});

/** Where the panel mounts the slot. */
export function usePanelSlotTarget(): (el: HTMLElement | null) => void {
  return useContext(SlotContext).setEl;
}
