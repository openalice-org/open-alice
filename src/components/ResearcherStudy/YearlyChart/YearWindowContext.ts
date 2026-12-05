import { createContext } from "react";

/** The explorer's shared year window; YearlyChart edits it when a provider is present. */
export interface YearWindow {
  /** Full extent of the person's papers. */
  min: number;
  max: number;
  /** Current window (equals [min, max] when unfiltered). */
  lo: number;
  hi: number;
  filtered: boolean;
  revealYear?: number | null;
  ready?: boolean;
  /** Smooth handle position during the one-time demonstration; the filter stays on whole years. */
  demoHandleYear?: number | null;
  onChange: (range: [number, number]) => void;
  onReset: () => void;
  onHoverYear?: (year: number | null) => void;
}

export const YearWindowContext = createContext<YearWindow | null>(null);
