import { createContext } from "react";

/** Connect paper titles to their map icons without changing the selection. */
export const PaperHoverContext = createContext<((wid: number | null) => void) | null>(null);
