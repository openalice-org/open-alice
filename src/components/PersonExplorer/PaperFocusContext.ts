import { createContext } from "react";

/** Lets the researcher panel's paper lists drive the 3D view: hover brings a paper forward, click selects it. */
export interface PaperFocus {
  hover: (wid: number | null) => void;
  select: (wid: number) => void;
}

export const PaperFocusContext = createContext<PaperFocus>({ hover: () => {}, select: () => {} });
