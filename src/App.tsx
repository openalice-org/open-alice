import "./components/ViewControls/ViewControls.css";
import { PanelMetricsProvider } from "./state/PanelMetrics";
import PanelSlot, { PanelSlotProvider, GraphPanelHost } from "./components/GraphPanel/PanelSlot";
import { GraphPanelProvider, useGraphPanel } from "./state/GraphPanel";
import { ScopeHoverProvider } from "./state/ScopeHover";
import { Suspense, lazy, useLayoutEffect, useMemo } from "react";
import { AppStateProvider, useAppState } from "./state/AppState";
import { useDataset } from "./hooks/useDataset";
import { peopleForScope, universityCountryMap } from "./lib/institutions";
import { patentHolders, patentSummary, supportsPatentFilter } from "./lib/patentFilter";
import { filterByTimeWindow, paperCountsForWindow } from "./lib/people";
import Rail from "./components/Rail/Rail";
import Colophon from "./components/Colophon/Colophon";
import ScatterView from "./components/ScatterView/ScatterView";
import GeoView from "./components/GeoView/GeoView";
import TaxonomyView from "./components/TaxonomyView/TaxonomyView";
import TableView, { PersonDetail } from "./components/ResearcherStudy/TableView/TableView";
import { BeforeAliceNavigation } from "./components/ResearcherStudy/TableView/BeforeAliceNavigation";
import { AlicePeopleContext } from "./components/ResearcherStudy/PersonExplorer/AlicePeopleContext";
import { saveListHistory } from "./lib/researcherStudy/listHistory";
import "./components/ResearcherStudy/ResearcherStudy.css";
import { DetailContext } from "./components/TableView/DetailContext";
import "./App.css";
import { geographicPanelTop } from "./lib/geographicPanelAnchor";
import { useWindowedShares } from "./hooks/useWindowedShares";
import { usePanelOcclusion } from "./hooks/usePanelOcclusion";
import type { Person } from "./types";

// three.js is heavy; only fetch it when someone opens a person's details.
const PersonExplorer = lazy(() => import("./components/ResearcherStudy/PersonExplorer/PersonExplorer"));

const NO_PEOPLE: Person[] = [];

function AppInner() {
  usePanelOcclusion();
  const { minimized } = useGraphPanel();
  const { dataset, paperCounts, patentLinks, collaborations, loading, error } = useDataset();
  const { state, dispatch, restoreSeq } = useAppState();
  const explorerPerson = dataset?.people.find(person => person.id === state.explorerPersonId);
  useLayoutEffect(() => {
    const update = () => document.documentElement.style.setProperty("--geographic-panel-top", `${geographicPanelTop(window.innerWidth, window.innerHeight)}px`);
    update();
    window.addEventListener("resize", update);
    return () => { window.removeEventListener("resize", update); document.documentElement.style.removeProperty("--geographic-panel-top"); };
  }, []);

  const universityCountries = useMemo(() => (dataset ? universityCountryMap(dataset.people) : new Map<string, string>()), [dataset]);

  // everyone, with domain shares recomputed for the active time window
  const windowedPeople = useWindowedShares(dataset?.people ?? NO_PEOPLE, state.timeWindow);

  const scopedPeople = useMemo(() => {
    if (!dataset) return [];
    return peopleForScope(windowedPeople, state.scope, universityCountries);
  }, [dataset, windowedPeople, state.scope, universityCountries]);

  const visiblePeople = useMemo(() => filterByTimeWindow(scopedPeople, state.timeWindow), [scopedPeople, state.timeWindow]);
  const patentFilterActive = state.patentsOnly && supportsPatentFilter(state.mapMode);
  const selectedPeople = useMemo(() => patentFilterActive ? patentHolders(visiblePeople, state.mapMode) : visiblePeople,
    [visiblePeople, patentFilterActive, state.mapMode]);
  const shownPatents = useMemo(() => patentFilterActive ? patentSummary(selectedPeople) : null,
    [selectedPeople, patentFilterActive]);

  const timeFilteredPeople = useMemo(
    () => (dataset ? filterByTimeWindow(windowedPeople, state.timeWindow) : []),
    [dataset, windowedPeople, state.timeWindow],
  );

  const metricPeople = useMemo(() => patentFilterActive ? patentHolders(timeFilteredPeople,state.mapMode) : timeFilteredPeople,
    [timeFilteredPeople,patentFilterActive,state.mapMode]);

  const windowedPaperCounts = useMemo(
    () => paperCountsForWindow(paperCounts, state.timeWindow),
    [paperCounts, state.timeWindow],
  );

  // The full set of person ids actually present in the loaded dataset —
  // used by Tooltip/PatentsDialog to decide whether a coauthor chip or
  // co-inventor link is a valid SET_PINNED target. collaborations.json and
  // patent_links.json can reference ids (other institutions, or ids absent
  // from people_viz.json entirely) that ScatterView/TaxonomyView can never
  // resolve a pin against, which otherwise makes the click silently no-op.
  const knownPersonIds = useMemo(() => new Set(dataset?.people.map((p) => p.id) ?? []), [dataset]);
  const detailData = useMemo(
    () => ({ collaborations, peopleById: new Map((dataset?.people ?? []).map((p) => [p.id, p])) }),
    [collaborations, dataset],
  );

  if (loading) {
    return (
      <div className="boot-screen">
        <div className="boot-message">Loading Nordic quantum researchers…</div>
      </div>
    );
  }

  if (error || !dataset) {
    return (
      <div className="boot-screen">
        <div className="boot-message error">Failed to load dataset: {error ?? "unknown error"}</div>
      </div>
    );
  }

  return (
    <PanelMetricsProvider people={metricPeople} countries={universityCountries} paperCounts={patentFilterActive ? null : windowedPaperCounts ?? null} timeWindow={state.timeWindow}>
    <DetailContext.Provider value={detailData}>
    <AlicePeopleContext.Provider value={knownPersonIds}>
    <BeforeAliceNavigation.Provider value={() => saveListHistory({ app: state })}>
    <div className="app-root" data-panel-minimized={minimized} data-view={state.mapMode} data-detail-open={!!explorerPerson}>
      <div className="base-surface" inert={!!explorerPerson} aria-hidden={explorerPerson ? true : undefined}>
      {state.mapMode === "taxonomy" ? (
        <TaxonomyView
          paperCounts={patentFilterActive ? null : windowedPaperCounts}
          patentLinks={patentLinks}
          collaborations={collaborations}
          knownPersonIds={knownPersonIds}
        />
      ) : state.mapMode === "geo" ? (
        <GeoView people={metricPeople} paperCounts={patentFilterActive ? null : windowedPaperCounts} />
      ) : state.mapMode === "list" ? (
        <PanelSlot viewKey="list" className="graph-list-panel glass-panel researcher-study" ariaLabel="Researcher list"
          contentSelector=".study-table-overlay" enabled={false} scope={state.scope} depth={0}>
          <TableView key={restoreSeq} people={selectedPeople} collaborations={collaborations} />
        </PanelSlot>
      ) : (
        <ScatterView
          dataset={dataset}
          people={visiblePeople}
          patentLinks={patentLinks}
          collaborations={collaborations}
          knownPersonIds={knownPersonIds}
        />
      )}

      <GraphPanelHost view={state.mapMode} />

      <Rail people={dataset.people} />
      <Colophon people={dataset.people} paperCounts={paperCounts} shownPatents={shownPatents} />

      </div>
      {state.explorerPersonId &&
        (() => {
          const person = dataset.people.find((p) => p.id === state.explorerPersonId);
          return person ? (
            <Suspense fallback={null}>
              <div className="researcher-study">
              <PersonExplorer
                key={person.id}
                person={person}
                detail={<PersonDetail person={person} collaboration={collaborations ? collaborations[person.id] ?? null : undefined} />}
                onClose={() => dispatch({ type: "OPEN_EXPLORER", id: null })}
              />
              </div>
            </Suspense>
          ) : null;
        })()}
    </div>
    </BeforeAliceNavigation.Provider>
    </AlicePeopleContext.Provider>
    </DetailContext.Provider>
    </PanelMetricsProvider>
  );
}

export default function App() {
  return (
    <AppStateProvider>
      <GraphPanelProvider><PanelSlotProvider><ScopeHoverProvider><AppInner /></ScopeHoverProvider></PanelSlotProvider></GraphPanelProvider>
    </AppStateProvider>
  );
}
