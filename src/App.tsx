import { buildIndex, matchesInPeriod, readLayer } from "./fields/layers";
import { inMockSensingArea } from "./fields/sensingAreas";
import { Shards } from "./state/ShardContext";
import "./fields/shards.css";
import { shardWindow, mockShards } from "./fields/mockShards";
import { departWithHistory } from "./lib/navHistory";
import "./components/ViewControls/ViewControls.css";
import { PanelMetricsProvider } from "./state/PanelMetrics";
import PanelSlot, { PanelSlotProvider, GraphPanelHost } from "./components/GraphPanel/PanelSlot";
import { GraphPanelProvider, useGraphPanel } from "./state/GraphPanel";
import { ScopeHoverProvider } from "./state/ScopeHover";
import { Suspense, lazy, useLayoutEffect, useMemo, useState } from "react";
import { AppStateProvider, useAppState } from "./state/AppState";
import { useDataset } from "./hooks/useDataset";
import { peopleForScope, universityCountryMap } from "./lib/institutions";
import { patentHolders, patentSummary, supportsPatentFilter } from "./lib/patentFilter";
import { filterByTimeWindow, isYearRange, paperCountsForWindow } from "./lib/people";
import Rail from "./components/Rail/Rail";
import Colophon, { SelectionTotals } from "./components/Colophon/Colophon";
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
import { primaryDomainOf } from "./lib/geoAggregate";
import { useWindowedShares } from "./hooks/useWindowedShares";
import { usePanelOcclusion } from "./hooks/usePanelOcclusion";
import type { Person } from "./types";

// three.js is heavy; only fetch it when someone opens a person's details.
const PersonExplorer = lazy(() => import("./components/ResearcherStudy/PersonExplorer/PersonExplorer"));

const NO_PEOPLE: Person[] = [];

function AppInner() {
  usePanelOcclusion();
  const { minimized, comparisonMetric } = useGraphPanel();
  const source = useDataset();
  const {loading,error} = source;
  const { state, dispatch, restoreSeq } = useAppState();
  const mocks = useMemo(() => source.dataset ? mockShards(source.dataset) : null, [source.dataset]);
  const simulated = state.shard !== "quantum";
  const mock = state.shard === "quantum" ? null : mocks?.[state.shard];
  const sharedOnly = state.sharedWith.length>0;
  const filtered = sharedOnly || !!state.domainFilter;
  // The shard remounts the footer. Only a direct switch can start its reset notice.
  const [overlapResetAt, setOverlapResetAt] = useState<number | null>(null);
  const shared = useMemo(()=>{
    const ids = new Set<string>();
    mocks?.membership.forEach((keys,id)=>{
      if(keys.length>1 && state.sharedWith.every(key=>keys.includes(key))) ids.add(id);
    });
    return ids;
  },[mocks,state.sharedWith]);
  const dataset = simulated ? mock?.dataset : source.dataset;
  // Period labels belong to the full shard, independent of filters or geography.
  const years = useMemo(() => {
    const people = dataset?.people ?? NO_PEOPLE;
    const first = people.reduce((year, p) => Math.min(year, p.first_year ?? Infinity), Infinity);
    const last = people.reduce((year, p) => Math.max(year, p.last_year ?? -Infinity), -Infinity);
    return { first, last };
  }, [dataset]);
  const paperCounts = simulated || filtered ? null : source.paperCounts;
  const patentLinks = simulated ? null : source.patentLinks;
  const collaborations = simulated ? null : source.collaborations;
  const explorerPerson = dataset?.people.find(person => person.id === state.explorerPersonId);
  useLayoutEffect(() => {
    const update = () => document.documentElement.style.setProperty("--geographic-panel-top", `${geographicPanelTop(window.innerWidth, window.innerHeight)}px`);
    update();
    window.addEventListener("resize", update);
    return () => { window.removeEventListener("resize", update); document.documentElement.style.removeProperty("--geographic-panel-top"); };
  }, []);

  const universityCountries = useMemo(() => (dataset ? universityCountryMap(dataset.people) : new Map<string, string>()), [dataset]);

  // everyone, with domain shares recomputed for the active time window
  const quantumPeople = useWindowedShares(source.dataset?.people ?? NO_PEOPLE, simulated ? "all" : state.timeWindow);
  // Geo sums the dated observations directly. Avoid rebuilding every
  // simulated research profile on every frame of a cumulative series.
  const profileWindow = state.mapMode === "geo" && isYearRange(state.timeWindow) ? "all" : state.timeWindow;
  const taxonomy = useMemo(() => simulated && mock ? { ...mock.taxonomy,
    people: shardWindow(mock.taxonomy.people, profileWindow) } : undefined,
    [mock, simulated, profileWindow]);
  const eligiblePeople = useMemo(() => {
    const all = taxonomy?.people ?? quantumPeople;
    return filterByTimeWindow(sharedOnly ? all.filter(p => shared.has(p.id)) : all, state.timeWindow);
  }, [shared, sharedOnly, taxonomy, quantumPeople, state.timeWindow]);
  const windowedPeople = useMemo(() => state.domainFilter
    ? eligiblePeople.filter(p => primaryDomainOf(p) === state.domainFilter &&
        (!state.sensingArea || inMockSensingArea(p.id, state.sensingArea)))
    : eligiblePeople, [eligiblePeople, state.domainFilter, state.sensingArea]);
  const includedIds = useMemo(() => filtered ? new Set(windowedPeople.map(p => p.id)) : null,
    [filtered, windowedPeople]);

  const visiblePeople = useMemo(() => {
    if (!dataset) return [];
    return peopleForScope(windowedPeople, state.scope, universityCountries);
  }, [dataset, windowedPeople, state.scope, universityCountries]);

  const patentFilterActive = state.patentsOnly && supportsPatentFilter(state.mapMode);
  const selectedPeople = useMemo(() => patentFilterActive ? patentHolders(visiblePeople, state.mapMode) : visiblePeople,
    [visiblePeople, patentFilterActive, state.mapMode]);
  // Overlay evidence is independent of the domain, time and view. Select
  // dated records before intersecting with the current population.
  const cohorts = useMemo(() => mocks && source.dataset ? {
    quantum: source.dataset.people, photonics: mocks.photonics.dataset.people,
    nanofab: mocks.nanofab.dataset.people,
  } : null, [mocks, source.dataset]);
  const index = useMemo(() => state.layerKey && cohorts ? buildIndex(cohorts, state.layerKey) : null,
    [cohorts, state.layerKey]);
  const matches = useMemo(() => index && matchesInPeriod(index, state.timeWindow), [index, state.timeWindow]);
  const layer = useMemo(() => state.layerKey && matches && cohorts
    ? readLayer(state.layerKey, matches, cohorts, universityCountries, selectedPeople, state.shard, state.scope, patentFilterActive)
    : null, [state.layerKey, matches, cohorts, universityCountries, selectedPeople, state.shard, state.scope, patentFilterActive]);
  const showPatentTotals = patentFilterActive || (state.mapMode === "geo" && comparisonMetric === "patents");
  const shownPatents = useMemo(() => showPatentTotals ? patentSummary(selectedPeople) : null,
    [selectedPeople, showPatentTotals]);

  // Scope the comparison before narrowing to one domain in the plot and roster.
  const domainBase = useMemo(() => patentFilterActive ? patentHolders(eligiblePeople, state.mapMode) : eligiblePeople,
    [eligiblePeople, patentFilterActive, state.mapMode]);
  const domainPeople = useMemo(() => peopleForScope(domainBase, state.scope, universityCountries),
    [domainBase, state.scope, universityCountries]);
  const metricPeople = useMemo(() => includedIds ? domainBase.filter(p => includedIds.has(p.id)) : domainBase,
    [domainBase, includedIds]);

  const windowedPaperCounts = useMemo(
    () => paperCountsForWindow(paperCounts, state.timeWindow),
    [paperCounts, state.timeWindow],
  );

  // Keep the all-years cohort stable while the year changes. Match the
  // displayed unit (distinct papers or authorships) on both sides.
  const needsReference = state.mapMode === "geo" && state.timeWindow !== "all";
  const distinct = !patentFilterActive && !!windowedPaperCounts;
  const heatBaseline = useMemo(() => {
    if (!needsReference || !dataset) return;
    let people = dataset.people;
    if (sharedOnly) people = people.filter(p => shared.has(p.id));
    if (patentFilterActive) people = patentHolders(people, "geo");
    const matching = index ? people.filter(p => index[state.shard].has(p.id)) : undefined;
    return { people, matching, paperCounts: distinct ? paperCounts : null };
  }, [needsReference, dataset, sharedOnly, shared, patentFilterActive, distinct, paperCounts, index, state.shard]);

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

  function switchShard(shard: typeof state.shard, id?: string) {
    if (shard === state.shard) return;
    const picked = id ?? state.explorerPersonId ?? state.pinnedPersonId;
    const target = shard === "quantum" ? source.dataset : mocks?.[shard].dataset;
    const person = picked && shared.has(picked) ? target?.people.find(p=>p.id === picked) : null;
    const keep = person && filterByTimeWindow([person],state.timeWindow).length ? person.id : null;
    departWithHistory(state);
    window.history.replaceState({...window.history.state, aliceListReturn:undefined},"");
    setOverlapResetAt(sharedOnly ? restoreSeq : null);
    dispatch({type:"SET_SHARD",shard,keep});
  }

  if (loading) {
    return (
      <div className="boot-screen">
        <div className="boot-message">Loading Nordic quantum researchers…</div>
      </div>
    );
  }

  if (error || !dataset || !mocks) {
    return (
      <div className="boot-screen">
        <div className="boot-message error">Failed to load dataset: {error ?? "unknown error"}</div>
      </div>
    );
  }

  const totals = <SelectionTotals people={selectedPeople} counts={windowedPaperCounts} shownPatents={shownPatents} />;

  return (
    <Shards.Provider value={{ layer, shared, domainPeople, distinctPapers: distinct, membership: mocks.membership, taxonomy, switchShard }}>
    <PanelMetricsProvider people={state.mapMode === "geo" ? NO_PEOPLE : metricPeople} countries={universityCountries} paperCounts={patentFilterActive ? null : windowedPaperCounts ?? null} timeWindow={state.timeWindow}>
    <DetailContext.Provider value={detailData}>
    <AlicePeopleContext.Provider value={knownPersonIds}>
    <BeforeAliceNavigation.Provider value={() => saveListHistory({ app: state })}>
    {/* Geo and Clusters keep their rendered geometry across shard changes. */}
    <div className="app-root" data-layer={layer?.key} data-simulated={simulated} data-simulated-totals={simulated || sharedOnly || !!state.sensingArea} data-panel-minimized={minimized} data-view={state.mapMode} data-detail-open={!!explorerPerson}>
      <div className="base-surface" inert={!!explorerPerson} aria-hidden={explorerPerson ? true : undefined}>
      {state.mapMode === "taxonomy" ? (
        <TaxonomyView key={state.shard}
          includedIds={includedIds}
          paperCounts={patentFilterActive ? null : windowedPaperCounts}
          patentLinks={patentLinks}
          collaborations={collaborations}
          knownPersonIds={knownPersonIds}
        />
      ) : state.mapMode === "geo" ? (
        <GeoView heatBaseline={heatBaseline} people={metricPeople} universityCountries={universityCountries}
          paperCounts={patentFilterActive ? null : windowedPaperCounts} />
      ) : state.mapMode === "list" ? (
        <PanelSlot key={state.shard} viewKey="list" className="graph-list-panel glass-panel researcher-study" ariaLabel="Researcher list"
          contentSelector=".study-table-overlay" enabled={false} scope={state.scope} depth={0}>
          <TableView key={restoreSeq + "-" + state.sharedWith.join(",")} people={selectedPeople} collaborations={collaborations} />
        </PanelSlot>
      ) : (
        <ScatterView key={state.mapMode === "domains" ? "clusters-view" : state.shard}
          dataset={dataset}
          people={visiblePeople}
          patentLinks={patentLinks}
          collaborations={collaborations}
          knownPersonIds={knownPersonIds}
        />
      )}

      <GraphPanelHost view={state.mapMode} />

      <Rail people={dataset.people} />
      <Colophon key={"picker-" + state.shard} years={years} switchShard={switchShard}
        overlapClearedOnEntry={overlapResetAt === restoreSeq}
        people={dataset.people} totals={totals} />

      </div>
      {state.explorerPersonId &&
        (() => {
          const person = dataset.people.find((p) => p.id === state.explorerPersonId);
          return person ? (
            <Suspense fallback={null}>
              <div className="researcher-study">
              <PersonExplorer
                key={state.shard + ":" + person.id}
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
    </Shards.Provider>
  );
}

export default function App() {
  return (
    <AppStateProvider>
      <GraphPanelProvider><PanelSlotProvider><ScopeHoverProvider><AppInner /></ScopeHoverProvider></PanelSlotProvider></GraphPanelProvider>
    </AppStateProvider>
  );
}
