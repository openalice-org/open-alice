import { createContext, useContext, useEffect, useReducer, useRef, useState, type ReactNode } from "react";
import type { SensingArea } from "../fields/sensingAreas";
import type { AggMode, BoxOrient, GlassesMode, MapMode, TimeWindow } from "../types";
import { NORDICS_SCOPE, isGeoScope } from "../lib/institutions";
import { taxScopeAllowed } from "../lib/taxonomy";
import { aggModeAllowed } from "../lib/aggMode";
import { enterHistoryEntry } from "../lib/navHistory";
import { ALL_PROJECTS } from "../funding/fundingData";

export interface AppState {
  shard: import("../fields/mockShards").Shard;
  sharedWith: import("../fields/mockShards").Shard[];
  domainFilter: string | null;
  sensingArea: SensingArea | null;
  layerKey: import("../fields/layers").LayerKey | null;
  scope: string; // institution name | "country:XX" | "Nordics"
  scopeChosen?: boolean; // An explicit choice takes precedence over the initial project study.
  glassesMode: GlassesMode;
  mapMode: MapMode;
  aggMode: AggMode; // positional overlay shared by the Glasses (boxplot/hexdensity) and Aggregations (clusters) lenses
  projectLeadsOnly: boolean; // recorded PIs of projects overlapping the selected years
  patentsOnly: boolean; // researcher filter shared by every view
  boxOrient: BoxOrient;
  timeWindow: TimeWindow; // global time-window filter: narrows people by first_year/last_year across every view
  search: string;
  searchOpen: boolean;
  pinnedPersonId: string | null;
  focusPersonId: string | null; // one-shot request for the scatter map to pin + zoom to this person
  explorerPersonId: string | null; // person whose "See details" modal (profile + 3D paper explorer) is open
}

// The cog popout's mode-specific display config (glassesMode/aggMode/
// boxOrient) is remembered per mapMode in localStorage, so
// switching views and coming back — or reloading the page — restores
// whatever was last set for that view. Deliberately NOT persisted: scope,
// search, pinned person, or which rail menu is open.
interface ViewConfig {
  glassesMode: GlassesMode;
  aggMode: AggMode;
  boxOrient: BoxOrient;
  patentsOnly: boolean;
}

type ConfigByMode = Partial<Record<MapMode, ViewConfig>>;

const VIEW_CONFIG_STORAGE_KEY = "openalice.viewConfig";

// Whitelists for the three persisted enum fields — a stale/corrupted
// localStorage entry (e.g. from a renamed enum value in a future build)
// should be dropped rather than flowing straight into state unchecked.
const VALID_GLASSES_MODES: readonly GlassesMode[] = ["constant", "quantum_h_index", "global_h_index"];
const VALID_AGG_MODES: readonly AggMode[] = ["none", "boxplot", "hexdensity", "clusters", "patents"];
const VALID_BOX_ORIENTS: readonly BoxOrient[] = ["h", "v"];

function sanitizeViewConfig(raw: unknown): ViewConfig | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const candidate = raw as Partial<Record<keyof ViewConfig, unknown>>;
  const out: Partial<ViewConfig> = {};
  if (VALID_GLASSES_MODES.includes(candidate.glassesMode as GlassesMode)) {
    out.glassesMode = candidate.glassesMode as GlassesMode;
  }
  if (VALID_AGG_MODES.includes(candidate.aggMode as AggMode)) {
    out.aggMode = candidate.aggMode === "patents" ? "none" : candidate.aggMode as AggMode;
  }
  out.patentsOnly = typeof candidate.patentsOnly === "boolean" ? candidate.patentsOnly : candidate.aggMode === "patents";
  if (VALID_BOX_ORIENTS.includes(candidate.boxOrient as BoxOrient)) {
    out.boxOrient = candidate.boxOrient as BoxOrient;
  }
  return out as ViewConfig;
}

function configOf(state: AppState): ViewConfig {
  return {
    glassesMode: state.glassesMode,
    aggMode: state.aggMode,
    boxOrient: state.boxOrient,
    patentsOnly: state.patentsOnly,
  };
}

function loadConfigByMode(): ConfigByMode {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(VIEW_CONFIG_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const out: ConfigByMode = {};
    for (const [mode, config] of Object.entries(parsed as Record<string, unknown>)) {
      const sanitized = sanitizeViewConfig(config);
      if (sanitized) out[mode as MapMode] = sanitized;
    }
    return out;
  } catch {
    return {};
  }
}

function saveViewConfig(mode: MapMode, config: ViewConfig): void {
  if (typeof window === "undefined") return;
  try {
    const all = loadConfigByMode();
    all[mode] = { ...config, patentsOnly: false };
    window.localStorage.setItem(VIEW_CONFIG_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // localStorage unavailable/full/corrupt — persistence is best-effort only.
  }
}

function baseInitialState(): AppState {
  return {
    shard: "quantum",
    sharedWith: [],
    domainFilter: null,
    sensingArea: null,
    layerKey: null,
    scope: NORDICS_SCOPE,
    glassesMode: "quantum_h_index",
    mapMode: "geo",
    aggMode: "none",
    patentsOnly: false,
    projectLeadsOnly: false,
    boxOrient: "h",
    timeWindow: "all",
    search: "",
    searchOpen: false,
    pinnedPersonId: null,
    explorerPersonId: null,
    focusPersonId: null,
  };
}

function createInitialState(): AppState {
  const state = baseInitialState();
  const savedJourney = typeof window !== "undefined" ? window.history.state?.aliceListReturn?.app as AppState | undefined : undefined;
  if (savedJourney) return normalizePresentation({ ...state, ...savedJourney, ...sanitizeViewConfig(savedJourney) });
  // A link to a researcher: ?researcher=A5035932611 opens them in the list, and
  // adding &researcherView=popup opens their details window instead.
  if (typeof window !== "undefined") {
    const params = new URLSearchParams(window.location.search);
    const researcher = params.get("researcher");
    if (researcher && /^A\d+$/.test(researcher)) {
      const id = `https://openalex.org/${researcher}`;
      const popup = params.get("researcherView") === "popup";
      return { ...state, mapMode: "list", pinnedPersonId: popup ? null : id, explorerPersonId: popup ? id : null };
    }
  }
  const saved = loadConfigByMode()[state.mapMode];
  return normalizePresentation({ ...state, ...saved, patentsOnly: false });
}

type Action =
  | { type: "SET_PROJECT_LEADS_ONLY"; enabled: boolean }
  | { type: "SET_LAYER"; key: AppState["layerKey"] }
  | { type: "SET_SHARD"; shard: AppState["shard"]; keep: string | null }
  | { type: "SET_DOMAIN_FILTER"; domain: string | null; area?: SensingArea }
  | { type: "SET_SHARED_ONLY"; shard: AppState["shard"]; enabled: boolean }
  | { type: "SET_SCOPE"; scope: string }
  | { type: "SET_GLASSES"; mode: GlassesMode }
  | { type: "SET_MAP"; mode: MapMode; scope?: string }
  | { type: "SET_AGG"; mode: AggMode }
  | { type: "SET_PATENTS_ONLY"; enabled: boolean }
  | { type: "SET_BOX_ORIENT"; orient: BoxOrient }
  | { type: "SET_TIME_WINDOW"; window: TimeWindow }
  | { type: "SET_SEARCH"; query: string }
  | { type: "SET_SEARCH_OPEN"; open: boolean }
  | { type: "SET_PINNED"; id: string | null }
  | { type: "OPEN_EXPLORER"; id: string | null }
  | { type: "FOCUS_PERSON"; id: string | null }
  | { type: "RESTORE"; state: AppState };

// Views are keyed off mapMode alone now (List/Geo/Disciplines/Axes/Domains
// are all lens options) — so a scope change has to carry mapMode along to
// wherever it still makes sense, the same way the old isGeoScope-overrides-
// mapMode routing did implicitly. List, Domains, and Axes are all
// scope-independent (each renders whatever's in `people` — Nordics, a
// country, or a single university — same as Geo/List) so all three are left
// alone; only Disciplines and Geo actually care which scope they land on.
function nextMapMode(mode: MapMode, scope: string): MapMode {
  if (mode === "projects" || mode === "list" || mode === "domains" || mode === "cartesian") return mode;
  const geo = isGeoScope(scope);
  if (mode === "taxonomy") return taxScopeAllowed(scope) ? mode : geo ? "geo" : "cartesian";
  return geo ? "geo" : taxScopeAllowed(scope) ? "taxonomy" : "cartesian"; // Geo enters a supported university through Disciplines.
}

// Broad scopes aggregate automatically; universities show individual people.
function aggForScope(mapMode: MapMode, agg: AggMode, scope: string): AggMode {
  if (mapMode === "cartesian") return isGeoScope(scope) ? "boxplot" : "none";
  if (mapMode === "domains") {
    if (isGeoScope(scope)) return "hexdensity";
    return agg === "clusters" ? "clusters" : "none";
  }
  if (agg === "universities" && !isGeoScope(scope)) return "none";
  return agg;
}

function normalizePresentation(state: AppState): AppState {
  return { ...state, aggMode: aggForScope(state.mapMode, state.aggMode, state.scope) };
}

function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case "SET_LAYER":
      return { ...state, layerKey: action.key };
    case "SET_SHARD":
      if (state.shard === action.shard) return state;
      return normalizePresentation({ ...state, shard: action.shard, sharedWith: [], domainFilter: null, sensingArea: null,
        pinnedPersonId: action.keep, focusPersonId: null,
        explorerPersonId: state.explorerPersonId ? action.keep : null });
    case "SET_DOMAIN_FILTER": {
      const sensingArea = state.shard === "quantum" && action.domain === "sensing" ? action.area ?? null : null;
      if (state.domainFilter === action.domain && state.sensingArea === sensingArea) return state;
      return { ...state, domainFilter: action.domain, sensingArea, pinnedPersonId: null, focusPersonId: null };
    }
    case "SET_SHARED_ONLY":
      return { ...state, sharedWith: action.enabled ? [...state.sharedWith,action.shard] : state.sharedWith.filter(id=>id!==action.shard), pinnedPersonId: null, focusPersonId: null };
    case "SET_SCOPE": {
      if (action.scope === state.scope && state.scopeChosen) return state;
      const mapMode = nextMapMode(state.mapMode, action.scope);
      let aggMode = aggModeAllowed(state.aggMode, mapMode) ? state.aggMode : "none";
      aggMode = aggForScope(mapMode, aggMode, action.scope);
      return {
        ...state,
        scope: action.scope,
        scopeChosen: true,
        mapMode,
        aggMode,
        patentsOnly: state.patentsOnly,
        pinnedPersonId: null,
      };
    }
    case "SET_GLASSES": {
      // Layers (radius weighting) and Config's positional overlay (aggMode)
      // are independent controls now — picking a weighting metric shouldn't
      // touch whichever Domains/Axes lens is currently active.
      if (action.mode === state.glassesMode) return state;
      const next = { ...state, glassesMode: action.mode };
      saveViewConfig(next.mapMode, configOf(next));
      return next;
    }
    case "SET_MAP": {
      // Geo is the only view not scoped to a single university — picking it
      // from a university has to pull scope out to that university's own
      // country (caller resolves and passes it via action.scope); Nordics/
      // country scopes already work as Geo scopes and are left alone. Fall
      // back to the Nordics map only if no resolved scope was given.
      const scope = state.scope === ALL_PROJECTS && action.mode !== "projects" ? NORDICS_SCOPE :
        action.mode === "geo" && !isGeoScope(state.scope) ? (action.scope ?? NORDICS_SCOPE) : state.scope;
      if (action.mode === state.mapMode && scope === state.scope) return state;
      // a projection change can strand the current overlay (e.g. leaving
      // Cartesian while Boxplot is active) — drop it rather than showing a
      // stale glyph that no longer applies to this projection
      let aggMode = aggModeAllowed(state.aggMode, action.mode) ? state.aggMode : "none";
      aggMode = aggForScope(action.mode, aggMode, scope);
      // Restore whatever display config was last used for the view being
      // switched to, so hopping between views (and back) doesn't lose
      // per-view settings. The restored aggMode must pass through the same
      // guards as the live-state value above — localStorage can hold a
      // value that's no longer valid for this mode/scope combo.
      const saved = loadConfigByMode()[action.mode];
      const restoredAgg = saved?.aggMode ?? aggMode;
      aggMode = aggForScope(action.mode, aggModeAllowed(restoredAgg, action.mode) ? restoredAgg : "none", scope);
      return {
        ...state,
        mapMode: action.mode,
        aggMode,
        glassesMode: saved?.glassesMode ?? state.glassesMode,
        boxOrient: saved?.boxOrient ?? state.boxOrient,
        patentsOnly: state.patentsOnly,
        scope,
        pinnedPersonId: null,
      };
    }
    case "SET_AGG": {
      const aggMode = aggForScope(state.mapMode, action.mode, state.scope);
      if (aggMode === state.aggMode) return state;
      const next = { ...state, aggMode };
      saveViewConfig(next.mapMode, configOf(next));
      return next;
    }
    case "SET_BOX_ORIENT": {
      if (action.orient === state.boxOrient) return state;
      const next = { ...state, boxOrient: action.orient };
      saveViewConfig(next.mapMode, configOf(next));
      return next;
    }
    case "SET_PROJECT_LEADS_ONLY":
      return { ...state, projectLeadsOnly: action.enabled, pinnedPersonId: null, focusPersonId: null };
    case "SET_PATENTS_ONLY": {
      const patentsOnly = action.enabled;
      if (patentsOnly === state.patentsOnly) return state;
      const next = { ...state, patentsOnly, pinnedPersonId: null };
      saveViewConfig(next.mapMode, configOf(next));
      return next;
    }
    case "SET_TIME_WINDOW": {
      if (action.window === state.timeWindow) return state;
      return { ...state, timeWindow: action.window };
    }
    case "SET_SEARCH":
      return { ...state, search: action.query };
    case "SET_SEARCH_OPEN":
      return { ...state, searchOpen: action.open, search: action.open ? state.search : "" };
    case "SET_PINNED":
      return { ...state, pinnedPersonId: action.id };
    case "FOCUS_PERSON":
      return { ...state, focusPersonId: action.id, pinnedPersonId: action.id ?? state.pinnedPersonId, explorerPersonId: null };
    case "OPEN_EXPLORER":
      return { ...state, explorerPersonId: action.id };
    case "RESTORE":
      return normalizePresentation({ ...baseInitialState(), ...action.state, ...sanitizeViewConfig(action.state) });
    default:
      return state;
  }
}

interface AppContextValue {
  state: AppState;
  dispatch: React.Dispatch<Action>;
  /** Counts the times a page was put back by Back/Forward, so views holding their own state can start afresh. */
  restoreSeq: number;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, createInitialState);
  const [restoreSeq, setRestoreSeq] = useState(0);
  const latest = useRef(state);
  useEffect(() => {
    latest.current = state;
  }, [state]);
  // Back and Forward between researcher pages (see lib/navHistory).
  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      const restored = enterHistoryEntry(event.state, latest.current) ?? event.state?.aliceListReturn?.app as AppState | undefined;
      if (!restored) return;
      dispatch({ type: "RESTORE", state: restored });
      setRestoreSeq((n) => n + 1);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  // Person filters belong to rosters. Keep them for the return trip without
  // narrowing the geographic award or patent population behind the scenes.
  // Open the portfolio on Sweden without changing the map's starting region.
  const visible = state.mapMode === "projects" && !state.scopeChosen && state.scope === NORDICS_SCOPE
    ? { ...state, scope: "country:SE" }
    : state.mapMode === "geo" && (state.patentsOnly || state.projectLeadsOnly)
    ? { ...state, patentsOnly: false, projectLeadsOnly: false } : state;
  return <AppContext.Provider value={{ state: visible, dispatch, restoreSeq }}>{children}</AppContext.Provider>;
}

// Descendants read the period actually displayed. Only moving a handle or
// playing the timeline changes the underlying user selection.
export function WindowedAppState({ state, children }: { state: AppState; children: ReactNode }) {
  const { dispatch, restoreSeq } = useAppState();
  return <AppContext.Provider value={{ state, dispatch, restoreSeq }}>{children}</AppContext.Provider>;
}

export function useAppState(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useAppState must be used within AppStateProvider");
  return ctx;
}
