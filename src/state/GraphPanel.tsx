import { usePanelMinimization } from "./usePanelMinimization";
import { createContext, useContext, useMemo, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { useAppState } from "./AppState";
import { isGeoScope } from "../lib/institutions";

export type PanelSort = "name" | "papers" | "people" | "citations" | "patents";
type LabelsControl = { visible: boolean; available: boolean; toggle: () => void };
const GraphPanelContext = createContext<{
  minimized: boolean;
  setMinimized: Dispatch<SetStateAction<boolean>>;
  groupSort: PanelSort | null;
  setGroupSort: Dispatch<SetStateAction<PanelSort | null>>;
  researcherSort: PanelSort;
  setResearcherSort: Dispatch<SetStateAction<PanelSort>>;
  comparisonMetric: Exclude<PanelSort, "name">;
  setComparisonMetric: Dispatch<SetStateAction<Exclude<PanelSort, "name">>>;
  labels: LabelsControl | null;
  setLabels: Dispatch<SetStateAction<LabelsControl | null>>;
} | null>(null);

/** Panel preferences belong to the hierarchy, independently of the graphical lens. */
export function GraphPanelProvider({ children }: { children: ReactNode }) {
  const {minimized,setMinimized} = usePanelMinimization();
  // A fresh ranking counts people, but the menu has no explicit choice yet.
  const [groupSort, setGroupSort] = useState<PanelSort | null>(null);
  const [researcherSort, setResearcherSort] = useState<PanelSort>("name");
  const [comparisonMetric, setComparisonMetric] = useState<Exclude<PanelSort, "name">>("people");
  const [labels, setLabels] = useState<LabelsControl | null>(null);
  const value = useMemo(() => ({ minimized, setMinimized, labels, setLabels, groupSort, setGroupSort, researcherSort, setResearcherSort, comparisonMetric, setComparisonMetric }), [minimized, setMinimized, labels, groupSort, researcherSort, comparisonMetric]);
  return <GraphPanelContext.Provider value={value}>{children}</GraphPanelContext.Provider>;
}
export function useGraphPanel() {
  const context = useContext(GraphPanelContext);
  if (!context) throw new Error("GraphPanelProvider missing");
  return context;
}
export function usePanelSort() {
  const { state } = useAppState();
  const panel = useGraphPanel();
  const grouped = isGeoScope(state.scope);
  const choice = grouped ? panel.groupSort : panel.researcherSort;
  const sort = choice ?? "people";
  function setSort(next: PanelSort) {
    if (!grouped && next === "people") return;
    if (grouped) {
      panel.setGroupSort(next);
      if (next !== "name") panel.setComparisonMetric(next);
    } else panel.setResearcherSort(next);
  }
  return { sort, choice, setSort, comparisonMetric: panel.comparisonMetric };
}
