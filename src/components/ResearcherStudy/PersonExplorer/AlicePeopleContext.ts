import { createContext } from "react";

/** Membership comes from Alice's full loaded dataset, not the current filters. */
export const AlicePeopleContext = createContext<ReadonlySet<string>>(new Set());
