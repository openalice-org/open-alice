import { createContext } from "react";
import type { Collaborations, Person } from "../../types";

/** Whole-dataset lookups for the person detail panel (collaborators can sit outside the current scope/table page). */
export interface DetailData {
  collaborations: Collaborations | null;
  peopleById: Map<string, Person>;
}

export const DetailContext = createContext<DetailData>({ collaborations: null, peopleById: new Map() });
