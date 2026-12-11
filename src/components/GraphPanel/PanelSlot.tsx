import { createContext, useContext, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import AnimatedScopePanel, { type ScopePanelProps } from "./AnimatedScopePanel";
import PanelToggle from "./PanelToggle";

function createPanelStore() {
  let current: ScopePanelProps | null = null;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => current,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    publish: (next: ScopePanelProps) => { current = next; listeners.forEach(listener => listener()); },
  };
}
const Context = createContext<ReturnType<typeof createPanelStore> | null>(null);
export function PanelSlotProvider({ children }: { children: ReactNode }) {
  const [store] = useState(createPanelStore);
  return <Context.Provider value={store}>{children}</Context.Provider>;
}
function useStore() {
  const store = useContext(Context);
  if (!store) throw new Error("PanelSlotProvider missing");
  return store;
}

/** Views supply content; the shared host owns the continuously mounted frame. */
export default function PanelSlot(props: ScopePanelProps) {
  const store = useStore();
  useLayoutEffect(() => { store.publish(props); });
  return null;
}

export function GraphPanelHost({ view }: { view: string }) {
  const store = useStore();
  const props = useSyncExternalStore(store.subscribe, store.getSnapshot);
  if (!props) return null;
  return <AnimatedScopePanel {...props} waiting={props.viewKey !== view}>
    {props.children}{props.viewKey !== "list" && <PanelToggle />}
  </AnimatedScopePanel>;
}
