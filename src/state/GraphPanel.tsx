import { usePanelMinimization } from "./usePanelMinimization";
import { createContext, useContext, useMemo, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { useAppState } from "./AppState";
import { isGeoScope } from "../lib/institutions";
import { type MapMeasures } from "../funding/mapMeasures";

export type PanelSort = "name" | "papers" | "people" | "citations" | "patents" | "funding";
type LabelsControl = { visible: boolean; available: boolean; toggle: () => void };
const GraphPanelContext = createContext<{
  measures: MapMeasures;
  setMeasures: Dispatch<SetStateAction<MapMeasures>>;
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
  const { state } = useAppState();
  const [mapMeasures, setMeasures] = useState<MapMeasures>(null);
  const geo = state.mapMode === "geo";
  const {minimized,setMinimized} = usePanelMinimization();
  // A fresh ranking counts people, but the menu has no explicit choice yet.
  const [groupSort, setGroupSort] = useState<PanelSort | null>(null);
  const [researcherSort, setResearcherSort] = useState<PanelSort>("name");
  const [comparisonMetric, setComparisonMetric] = useState<Exclude<PanelSort, "name">>("people");
  const [labels, setLabels] = useState<LabelsControl | null>(null);
  // Map layers temporarily replace the comparison. Unchecking the last one
  // restores the previous metric and order, even after a country drill-down.
  const measures = geo ? mapMeasures : null;
  const fromRoster = geo && (comparisonMetric === "patents" || comparisonMetric === "funding");
  const activeMetric = measures?.by ?? (fromRoster ? "people" : comparisonMetric);
  const activeSort = measures ? measures.alphabetical ? "name" : measures.by : fromRoster ? null : groupSort;
  const value = useMemo(() => ({ minimized, setMinimized, labels, setLabels, groupSort: activeSort, setGroupSort, researcherSort, setResearcherSort, comparisonMetric: activeMetric, setComparisonMetric, measures, setMeasures }), [minimized, setMinimized, labels, activeSort, researcherSort, activeMetric, measures]);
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
    if (state.mapMode === "geo") {
      if (next === "funding" || next === "patents") {
        panel.setMeasures({ by: next, both: panel.measures?.both ?? false, alphabetical: false });
        return;
      }
      if (next === "name" && panel.measures) {
        panel.setMeasures({ ...panel.measures, alphabetical: true });
        return;
      }
      panel.setMeasures(null);
      if (next === "name") panel.setComparisonMetric(panel.comparisonMetric);
    }
    if (!grouped && next === "people") return;
    if (grouped) {
      panel.setGroupSort(next);
      if (next !== "name") panel.setComparisonMetric(next);
    } else panel.setResearcherSort(next);
  }
  return { sort, choice, setSort, comparisonMetric: panel.comparisonMetric };
}
