import type { AppState } from "../../state/AppState";

interface ListHistory {
  app?: AppState;
  table?: { search: string; sortKey: string; sortDir: "asc" | "desc"; page: number; scrollTop: number };
  orders?: Record<string, string>;
}

/** Per-history-entry return state; never shared between tabs or unrelated visits. */
export function readListHistory(): ListHistory {
  return window.history.state?.aliceListReturn ?? {};
}

export function saveListHistory(patch: ListHistory): void {
  window.history.replaceState({ ...window.history.state,
    aliceListReturn: { ...readListHistory(), ...patch },
  }, "");
}
