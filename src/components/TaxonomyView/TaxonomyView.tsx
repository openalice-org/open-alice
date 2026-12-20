import { FundingRows } from "../../funding/Funding";
import { useSubjectPanel } from "../GraphPanel/useSubjectPanel";
import { usePanelMetrics } from "../../state/PanelMetrics";
import { buildFieldScene, sceneMosaic, type FieldScene } from "../../lib/dynamicFields";
import { paintFieldScene } from "../../lib/paintFieldScene";
import { disciplineSelection } from "../../lib/disciplineSelection";
import { useFieldMotion } from "../../hooks/useFieldMotion";
import { useWheelArrival } from "../../hooks/useWheelArrival";
import SplinterOverlay from "./SplinterOverlay";
import { useGraphPanel } from "../../state/GraphPanel";
import { useScopeHover } from "../../state/ScopeHover";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { zoom as d3zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from "d3-zoom";
import { select } from "d3-selection";
import "d3-transition"; // augments Selection with .transition() used below
import { scaleSqrt } from "d3-scale";
import { max } from "d3-array";
import { useAppState } from "../../state/AppState";
import { useShards } from "../../state/ShardContext";
import { useTaxonomyDataset } from "../../hooks/useTaxonomyDataset";
import type { Collaborations, PaperCounts, PatentLinks, TaxPerson } from "../../types";
import { fmtInt } from "../../lib/format";
import { filterByTimeWindow } from "../../lib/people";
import { patentHolders } from "../../lib/patentFilter";
import { countryOfScope, labelForScope, NORDICS_SCOPE } from "../../lib/institutions";
import { studyInstitutionName } from "../../lib/studyInstitutionName";
import {
  TAX_UNIS,
  TAX_UNI_COUNTRY,
  computeRings,
  buildPathIndex,
  arcPathFor,
  arcFill,
  sectorBandPath,
  curvedLabelGeom,
  taxNodePath,
  anchorNodeFor,
  anchorFor,
  taxColour,
} from "../../lib/taxonomy";
import { isUniOwner, type AnchorEntry, type MosaicIsland, type MosaicOwner, type MosaicTile } from "../../lib/mosaic";
import { mergeTiles } from "../../lib/tileLayers";
import { buildIslandIndex } from "../../lib/islandHitTest";
import { resolveProfileIsland, profileSurfaceBounds } from "../../lib/profileIsland";
import { placePersonCard } from "../../lib/taxonomyFocus";
import { PROFILE_CAPTIONS } from "../../lib/profileCaptions";
import { fetchPersonPapers, type PersonPaper } from "../../lib/personPapers";
import Tooltip from "../Tooltip/Tooltip";
import CountryFlag from "../GeoView/CountryFlag";
import InstitutionIsotype from "../GeoView/InstitutionIsotype";
import DisciplineCard from "./DisciplineCard";
import DisciplineCallouts, { introBloomDelays } from "./DisciplineCallouts";
import ProfileSurface from "./ProfileSurface";
import ResearchProfile from "./ResearchProfile";
import AnimatedRosterList from "./AnimatedRosterList";
import PanelSlot from "../GraphPanel/PanelSlot";
import { AnimatedNumber } from "../AnimatedNumber";
import "./TaxonomyView.css";

interface Dot {
  person: TaxPerson;
  x: number;
  y: number;
  r: number;
  color: string;
}

interface RosterRow {
  id: string;
  label: string;
  sub: string;
  isUniversity: boolean;
  papers?: number | null;
  isCountry?: boolean;
}

const CARD_COLUMN_WIDTH = 256;
const PANEL_WIDTH = 260;
const PANEL_GAP = 56;
/** Width of an overview label; the panel keeps one column of them clear. */
const CALLOUT_WIDTH = 170;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** Small inline hover/click card for a country-wheel "university" mosaic
 * tile — a synthetic aggregate, not a TaxPerson, so it isn't a fit for
 * <Tooltip> (which requires a full Person shape). Reuses Tooltip.css's
 * classes (already loaded globally by <Tooltip> elsewhere in this view) so
 * it matches the real tooltip's visual style. */
function UniversityCard({
  name,
  arcName,
  arcDepth,
  people,
  totalPeople,
  papers,
  totalPapers,
  x,
  y,
}: {
  name: string;
  arcName: string;
  arcDepth: number;
  people: number;
  totalPeople: number;
  papers: number;
  totalPapers: number;
  x: number;
  y: number;
}) {
  // Wider than a plain stat card — the "Quantum papers on {arcName}" row's
  // label can run long (a subfield name plus the fixed "Quantum papers on"
  // prefix) and was cropping/overlapping its value at the old 260px.
  const width = 340;
  const left = clamp(x + 16, 8, window.innerWidth - width - 8);
  const top = clamp(y + 16, 8, window.innerHeight - 200);
  return (
    <div className="tooltip glass-panel" style={{ left, top, width }}>
      <div className="tip-head">
        <div>
          <h3>{name}</h3>
          <div className="inst">
            {["", "Field", "Subfield", "Topic"][arcDepth]}: {arcName}
          </div>
        </div>
      </div>
      <div className="tax-card-counts">
        <span>
          <b>{fmtInt(papers)}</b>
          {papers === totalPapers ? "" : ` of ${fmtInt(totalPapers)}`} papers
        </span>
        <span>
          <b>{fmtInt(people)}</b>
          {people === totalPeople ? "" : ` of ${fmtInt(totalPeople)}`} researchers
        </span>
      </div>
    </div>
  );
}

interface TaxonomyViewProps {
  includedIds?: ReadonlySet<string> | null;
  /** Distinct-paper counts (see PaperCounts' doc) — used to show a
   * university's real paper total on the country/Nordics wheel's roster
   * instead of summing each person's own quantum_papers, which double-
   * counts any paper co-authored by two people at the same university.
   * Optional: a dataset built before paper_counts_geo.json existed falls
   * back to the summed (over-)count for that one university. */
  paperCounts?: PaperCounts | null;
  patentLinks?: PatentLinks | null;
  collaborations?: Collaborations | null;
  knownPersonIds?: Set<string>;
}

export default function TaxonomyView({
  includedIds,
  paperCounts,
  patentLinks,
  collaborations,
  knownPersonIds,
}: TaxonomyViewProps = {}) {
  const { state, dispatch } = useAppState();
  const { setLabels, minimized } = useGraphPanel();
  const { header, subject, sort: rosterSort, comparingFunding } = useSubjectPanel();
  const panelMetrics = usePanelMetrics();
  const {hoveredScope,hoverScope,clearHover:clearScopeHover}=useScopeHover();
  const { taxonomy, layer } = useShards();
  const { data: original, loading, error } = useTaxonomyDataset(taxonomy);
  const data = useMemo(() => original && includedIds ?
    {...original, people:original.people.filter(p=>includedIds.has(p.id))} : original,
    [original,includedIds]);

  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);

  const [size, setSize] = useState({ width: 900, height: 700 });
  const [transform, setTransform] = useState<ZoomTransform>(zoomIdentity);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  // Every field and subfield is named beside the wheel until the user starts
  // exploring.
  const [overview, setOverview] = useState(false);
  const [manualOverview, setManualOverview] = useState(false);
  const [overviewRun, setOverviewRun] = useState(0);
  // A deliberate action (a click, a drag or the wheel) puts the names away at once.
  const hideOverview = () => { setOverview(false); setManualOverview(false); };
  const hideOverviewOnHover = hideOverview;
  // The one block under the pointer; the owner's other blocks show as related.
  const [hoveredIslandId, setHoveredIslandId] = useState<string | null>(null);
  // Set ONLY by hovering a mosaic tile, never a roster row — the roster's
  // hover should highlight the matching tile (via hoveredId, which feeds
  // highlightedId below) without ever popping the tooltip; only actually
  // hovering (or pinning) the mosaic itself should.
  const [hoveredMosaicId, setHoveredMosaicId] = useState<string | null>(null);
  const [hoverScreen, setHoverScreen] = useState<{ x: number; y: number } | null>(null);
  const inspectionTimer = useRef<number | null>(null);
  const pendingInspection = useRef<string | null>(null);
  const motionUntil = useRef(0);
  const [layoutMoving, setLayoutMoving] = useState(false);
  function cancelInspection() {
    if (inspectionTimer.current != null) window.clearTimeout(inspectionTimer.current);
    inspectionTimer.current = null;
    pendingInspection.current = null;
  }
  function inspectAfter(id: string, inspect: () => void, delay: number) {
    if (performance.now() < motionUntil.current || motion.moving || arrival.active || pinnedPath || pendingInspection.current === id) return;
    cancelInspection();
    pendingInspection.current = id;
    inspectionTimer.current = window.setTimeout(inspect, delay);
  }
  useEffect(() => () => cancelInspection(), []);
  useLayoutEffect(() => {
    cancelInspection();
    const duration = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1400;
    motionUntil.current = performance.now() + duration;
    setLayoutMoving(duration > 0);
    const timer = window.setTimeout(() => setLayoutMoving(false), duration);
    return () => window.clearTimeout(timer);
  }, [state.scope, state.timeWindow, state.patentsOnly]);
  useLayoutEffect(() => {
    setAreaPin(null);
    stopReading();
  }, [state.patentsOnly]);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchButtonRef = useRef<HTMLButtonElement>(null);
  const searchId = useId();
  useEffect(() => { if (searchOpen) searchInputRef.current?.focus(); }, [searchOpen]);
  function closeSearch() {
    setQuery("");
    setSearchOpen(false);
    searchButtonRef.current?.focus();
  }
  // The sector label under the cursor; its full names show in a card.
  const [readingPath, setReadingPath] = useState<string | null>(null);
  const readingTimer = useRef<number | null>(null);
  function readPath(path: string) {
    hideOverviewOnHover();
    if (pinnedPath || state.pinnedPersonId) return;
    if (readingTimer.current != null) window.clearTimeout(readingTimer.current);
    readingTimer.current = window.setTimeout(() => setReadingPath(path), 250);
  }
  // A clicked label stays pinned, with its leading countries/universities, until released.
  const scopeLevel = state.scope === NORDICS_SCOPE ? 0 : state.scope.startsWith("country:") ? 1 : 2;
  const [areaPin, setAreaPin] = useState<{ path: string; level: number } | null>(null);
  const pinnedPath = areaPin?.level === scopeLevel ? areaPin.path : null;
  const setPinnedPath = useCallback((next: string | null | ((old: string | null) => string | null)) => {
    setAreaPin(old => {
      const path = typeof next === "function" ? next(old?.level === scopeLevel ? old.path : null) : next;
      return path ? { path, level: scopeLevel } : null;
    });
  }, [scopeLevel]);
  useLayoutEffect(() => { if (areaPin && areaPin.level !== scopeLevel) setAreaPin(null); }, [scopeLevel, areaPin]);
  function stopReading() {
    if (readingTimer.current != null) window.clearTimeout(readingTimer.current);
    readingTimer.current = null;
    setReadingPath(null);
  }
  useEffect(() => () => { if (readingTimer.current != null) window.clearTimeout(readingTimer.current); }, []);
  // The exact mosaic tile owner under the cursor, captured directly at
  // hover-time — a university can have separate islands (and separate local
  // people/papers counts) in many different arcs, so highlightedId alone
  // (used for cross-arc dim/outline highlighting) isn't enough to know which
  // specific arc's numbers the hover card should show.
  const [hoveredOwner, setHoveredOwner] = useState<MosaicOwner | null>(null);
  // Roster row elements keyed by row id, so a mosaic hover can scroll the
  // matching row into view without re-querying the DOM by id/class.
  const rowRefs = useRef(new Map<string, HTMLDivElement>());

  // ---- measure the container, mirroring ScatterView's approach but via
  // ResizeObserver so the wheel also reacts to the roster/rail panels
  // changing layout, not just window resizes.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) setSize({ width, height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // ---- d3-zoom, attached imperatively; transform mirrored into React state
  // (same pattern as ScatterView.tsx).
  useEffect(() => {
    if (!svgRef.current) return;
    const z = d3zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.5, 8])
      .on("zoom", (event) => setTransform(event.transform));
    zoomRef.current = z;
    const sel = select(svgRef.current);
    sel.call(z);
    return () => {
      sel.on(".zoom", null);
    };
  }, []);

  // ---- navigating between wheels (country <-> university) reuses this same
  // mounted component (AppState's SET_SCOPE keeps mapMode "taxonomy" as long
  // as the new scope is still allowed) — reset per-scope interaction state
  // and the zoom transform so a stale view of the old wheel never lingers.
  useEffect(() => {
    setTransform(zoomIdentity);
    if (svgRef.current && zoomRef.current) {
      select(svgRef.current).interrupt().call(zoomRef.current.transform, zoomIdentity);
    }
    cancelInspection();
    setHoveredId(null);
    setHoveredIslandId(null);
    setHoveredMosaicId(null);
    setHoverScreen(null);
    setHoveredOwner(null);
    setQuery("");
    setSearchOpen(false);
  }, [state.scope]);

  useLayoutEffect(() => {
    cancelInspection();
    setHoveredId(null); setHoveredIslandId(null); setHoveredMosaicId(null); setHoveredOwner(null);
    setSurfaceIsland(null); setSurfaceRaised(false); setWheelDesaturated(false);
  }, [state.scope, state.timeWindow]);

  // "Multi-uni wheel": country: scopes and Nordics both roll several
  // universities into one wheel with a per-university roster/mosaic
  // breakdown, as opposed to a single-university scope. Kept the
  // isCountryWheel name (used throughout this file and mosaic.ts) even
  // though it now also covers Nordics — renaming it everywhere would be a
  // much bigger diff for no behavior change.
  const isCountryWheel = state.scope.startsWith("country:") || state.scope === NORDICS_SCOPE;
  const wheelCountry = countryOfScope(state.scope);
  // On the Nordics wheel the side panel lists countries, not universities.
  const isRegionRoster = state.scope === NORDICS_SCOPE;

  // Everyone in the scope, whatever the period: they all keep a place on the wheel.
  const basePeople = useMemo<TaxPerson[]>(() => {
    if (!data) return [];
    return wheelCountry
      ? data.people.filter((p) => TAX_UNI_COUNTRY.get(p.university) === wheelCountry)
      : state.scope === NORDICS_SCOPE
        ? data.people.filter((p) => TAX_UNIS.has(p.university))
        : data.people.filter((p) => p.university === state.scope);
  }, [data, wheelCountry, state.scope]);
  // Apply the same researcher selection as the other views, then the period.
  const scopedPeople = useMemo<TaxPerson[]>(
    () => {
      const selected = state.patentsOnly ? patentHolders(basePeople, "taxonomy") : basePeople;
      return (state.projectLeadsOnly ? selected : filterByTimeWindow(selected, state.timeWindow)) as TaxPerson[];
    },
    [basePeople, state.timeWindow, state.patentsOnly, state.projectLeadsOnly],
  );
  const activeIds = useMemo(() => new Set(scopedPeople.map((p) => p.id)), [scopedPeople]);
  // Left to right: a column for the name cards, the wheel, a small gap and the
  // side panel. The whole group is centred, so the panel stays close to the wheel.
  const { rings, panelLeft, cardColumnRight } = useMemo(() => {
    const margin = 32;
    const cardColumn = CARD_COLUMN_WIDTH;
    const radius = Math.max(
      110,
      Math.min((size.width - margin * 2 - cardColumn - PANEL_GAP - CALLOUT_WIDTH - PANEL_WIDTH) / 2, size.height / 2 - 110),
    );
    const fitted = computeRings((radius + 104) * 2, (radius + 104) * 2);
    const groupWidth = cardColumn + fitted.taxR * 2 + PANEL_GAP + CALLOUT_WIDTH + PANEL_WIDTH;
    const cx = Math.max(margin, (size.width - groupWidth) / 2) + cardColumn + fitted.taxR;
    return {
      rings: { ...fitted, cx, cy: size.height / 2 },
      panelLeft: size.width - 64 - PANEL_WIDTH,
      cardColumnRight: cx - fitted.taxR - 8,
    };
  }, [size.width, size.height]);

  const targetScene = useMemo(() => data
    ? buildFieldScene(data.taxonomy, data.people, scopedPeople, state.timeWindow, isCountryWheel, layer?.works) : null,
    [data, scopedPeople, state.timeWindow, isCountryWheel, layer?.works]);
  const motionCanvas = useRef<HTMLCanvasElement>(null);
  const paintMotion = useCallback((scene: FieldScene) => {
    if (motionCanvas.current) paintFieldScene(motionCanvas.current, scene, rings, size, transform, state.pinnedPersonId ? null : pinnedPath);
  }, [rings, size, transform, pinnedPath, state.pinnedPersonId]);
  const motion = useFieldMotion(targetScene, true, 1400, paintMotion);
  const arrival = useWheelArrival(motion.scene, true, state.scope, rings, size, transform);
  const layout = motion.scene;

  const byPath = useMemo(() => (layout ? buildPathIndex(layout.root) : null), [layout]);
  // Fields and subfields large enough to be named.
  const overviewNodes = useMemo(
    () => layout?.arcs.filter((n) => n.depth <= 2 && curvedLabelGeom(n, rings) != null) ?? [],
    [layout, rings],
  );
  const readingNodes = useMemo(() => {
    const activePath = state.pinnedPersonId ? null : pinnedPath ?? readingPath;
    const node = activePath ? byPath?.get(activePath) : null;
    return node ? node.ancestors().reverse().filter((n) => n.depth > 0) : [];
  }, [pinnedPath, readingPath, byPath, state.pinnedPersonId]);
  const pinnedArea = useMemo(() => pinnedPath && targetScene ? disciplineSelection(targetScene, pinnedPath, rings) : null, [pinnedPath, targetScene, rings]);

  const sizeScale = useMemo(() => {
    const domainMax = max(scopedPeople, (p) => p.quantum_h_index ?? p.h_index ?? 0) ?? 1;
    const scale = scaleSqrt()
      .domain([0, domainMax || 1])
      .range([3.2, 26]);
    return (v: number) => scale(v);
  }, [scopedPeople]);

  // One pass per person: their anchor node (deepest occupied taxonomy arc)
  // plus jittered position. `dots` (roster ordering + pin-zoom target) and
  // `anchorOf` (the paper-mosaic's per-person angle/ancestor-chain lookup,
  // see lib/mosaic.ts) both derive from this so the anchorNodeFor/anchorFor
  // walk only happens once per person per render.
  const anchors = useMemo(() => {
    const list: { person: TaxPerson; entry: AnchorEntry; x: number; y: number; r: number }[] = [];
    if (!layout || !byPath) return list;
    basePeople.forEach((p) => {
      const nd = anchorNodeFor(p, byPath, layout.root);
      if (!nd) return;
      const { x, y, r, a } = anchorFor(p, nd, rings, sizeScale);
      list.push({ person: p, entry: { a, node: nd, ancestorSet: new Set(nd.ancestors()) }, x, y, r });
    });
    return list;
  }, [layout, byPath, basePeople, rings, sizeScale]);

  const dots = useMemo<Dot[]>(
    () =>
      anchors
        .filter((e) => activeIds.has(e.person.id))
        .map((e) => ({ person: e.person, x: e.x, y: e.y, r: e.r, color: taxColour(e.person) })),
    [anchors, activeIds],
  );

  const anchorOf = useMemo(() => new Map(anchors.map((e) => [e.person.id, e.entry])), [anchors]);

  // Who works in the pinned area: the people whose main subject lies inside it.
  const pinnedSummary = useMemo(() => {
    const node = pinnedPath ? byPath?.get(pinnedPath) : null;
    if (!node) return null;
    const inArea = scopedPeople.filter((p) => anchorOf.get(p.id)?.ancestorSet.has(node));
    const leaders = (keyOf: (p: TaxPerson) => string | undefined, labelOf: (key: string) => string) => {
      const counts = new Map<string, number>();
      inArea.forEach((p) => {
        const key = keyOf(p);
        if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
      });
      const top = Math.max(0, ...counts.values());
      const names = [...counts].filter(([, n]) => n === top).map(([key]) => labelOf(key)).sort();
      return { count: top, names };
    };
    return {
      researchers: inArea.length,
      share: targetScene?.classified ? inArea.length / targetScene.classified : 0,
      countries: isRegionRoster
        ? leaders((p) => TAX_UNI_COUNTRY.get(p.university), (cc) => labelForScope(`country:${cc}`))
        : null,
      universities: isCountryWheel ? leaders((p) => p.university, studyInstitutionName) : null,
    };
  }, [pinnedPath, byPath, scopedPeople, anchorOf, isRegionRoster, isCountryWheel, targetScene]);

  // Same-level comparisons retain the subject. A researcher temporarily takes precedence.
  useEffect(() => { if (pinnedPath) { clearHover(); hideOverview(); } }, [pinnedPath]);
  useEffect(() => {
    if (!pinnedPath) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !state.pinnedPersonId && setPinnedPath(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pinnedPath, state.pinnedPersonId, setPinnedPath]);

  // Country wheel only: each university's wheel-wide {people, papers}, over
  // ALL of scopedPeople (not per-arc) — feeds uniAggregateEntries' "here of
  // total" hover-card math.
  const uniTotals = useMemo(() => {
    const m = new Map<string, { people: number; papers: number }>();
    if (!isCountryWheel) return m;
    scopedPeople.forEach((p) => {
      const uni = p.university || p.institution || "Unknown";
      const g = m.get(uni) ?? { people: 0, papers: 0 };
      g.people += 1;
      // Summed per-person quantum_papers double-counts any paper coauthored
      // by two people at the same university — overridden below with the
      // real distinct count when paper_counts_geo.json has one.
      g.papers += +(p.quantum_papers || 0);
      m.set(uni, g);
    });
    if (paperCounts?.by_institution) {
      m.forEach((g, uni) => {
        const distinct = paperCounts.by_institution[uni];
        if (distinct != null) g.papers = distinct;
      });
    }
    return m;
  }, [isCountryWheel, scopedPeople, paperCounts]);

  // The full paper-mosaic tile set (+ island boundary outlines) for every
  // occupied arc. Memoized on layout/scope inputs only — NOT on hover state
  // — so a hover-only re-render never recomputes the treemap/tile geometry,
  // just which already-built tiles paint dimmed/highlighted below.
  const mosaic = useMemo(() => {
    if (!layout) return { islands: [], tiles: [] };
    return sceneMosaic(layout, rings);
  }, [layout, rings]);

  const [delayedScope, setDelayedScope] = useState<string | null>(null);
  useEffect(() => {
    if (!hoveredScope || pinnedPath || motion.moving || arrival.active || performance.now() < motionUntil.current) { setDelayedScope(null); return; }
    const timer = window.setTimeout(() => setDelayedScope(hoveredScope), 300);
    return () => window.clearTimeout(timer);
  }, [hoveredScope, pinnedPath, motion.moving, arrival.active]);
  const sharedHoverId = delayedScope && isCountryWheel && (
    state.scope === NORDICS_SCOPE || TAX_UNI_COUNTRY.get(delayedScope) === countryOfScope(state.scope)
  ) ? (delayedScope.startsWith("country:") ? delayedScope : `uni::${delayedScope}`) : null;
  const inspectedId = pinnedPath ? null : sharedHoverId ?? hoveredId;
  // A short reading of the place on show, bottom right. It follows a country or
  // university being hovered, and otherwise the current scope.
  const captionKey =
    inspectedId?.startsWith("uni::") ? inspectedId.slice(5) : inspectedId?.startsWith("country:") ? inspectedId : state.scope;
  const caption = taxonomy || includedIds ? null : PROFILE_CAPTIONS[captionKey] ?? PROFILE_CAPTIONS[state.scope] ?? null;

  const dotById = useMemo(() => new Map(dots.map((d) => [d.person.id, d])), [dots]);
  const peopleById = useMemo(() => new Map(scopedPeople.map((p) => [p.id, p])), [scopedPeople]);

  const highlightedId = state.pinnedPersonId ?? inspectedId;

  const pinnedPerson = state.pinnedPersonId ? (peopleById.get(state.pinnedPersonId) ?? null) : null;
  // Roster hover/lock deliberately does NOT feed the tooltip (see
  // hoveredMosaicId's doc above) — only a pin or an actual mosaic hover does.
  const hoveredPerson = !pinnedPerson && hoveredMosaicId ? (peopleById.get(hoveredMosaicId) ?? null) : null;
  const displayedPerson = pinnedPerson ?? hoveredPerson ?? null;

  // A hovered "uni::"-prefixed tile (country wheel only) never collides with
  // pinnedPersonId, which is always a real person id — so
  // this is naturally mutually exclusive with displayedPerson above. Reads
  // `hoveredOwner` (captured at the exact hovered tile, see its state doc)
  // rather than looking the id back up in `mosaic.tiles`, since a
  // university can own tiles across many arcs with different local counts —
  // the id alone doesn't say which one is under the cursor.
  const displayedUni = useMemo(() => {
    if (!highlightedId || !highlightedId.startsWith("uni::")) return null;
    if (hoveredOwner && isUniOwner(hoveredOwner) && hoveredOwner.id === highlightedId) return hoveredOwner;
    return null;
  }, [highlightedId, hoveredOwner]);

  // Every island belonging to the currently highlighted owner (a person can
  // anchor into up to 3 — one per ring depth — and a university can span
  // many arcs), so its boundary gets a "hot" stroke wherever it appears.
  // A country row on the Nordics panel highlights every university in that
  // country; every other highlight is a single owner.
  const ownerMatches = (ownerId: string): boolean => {
    if (!highlightedId) return false;
    if (ownerId === highlightedId) return true;
    return highlightedId.startsWith("country:") && ownerId.startsWith("uni::") &&
      `country:${TAX_UNI_COUNTRY.get(ownerId.slice(5))}` === highlightedId;
  };
  const hotIslands = useMemo(
    () => (state.pinnedPersonId ? [] : mosaic.islands.filter((isl) => ownerMatches(isl.ownerId))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [highlightedId, mosaic.islands, state.pinnedPersonId],
  );
  // The pointer leaves a row without an event when the list changes under it.
  useEffect(() => setHoveredId(null), [state.scope]);

  // Hovering a person's mosaic tile scrolls their roster entry into view —
  // hoveredMosaicId only fires from mosaic hover (never roster hover/lock,
  // see its state doc above), so this never fights the user's own scrolling
  // of the roster.
  useEffect(() => {
    if (!hoveredMosaicId || state.pinnedPersonId) return; // a pinned researcher stays where the roster shows them
    rowRefs.current.get(hoveredMosaicId)?.scrollIntoView({ block: "nearest" });
  }, [hoveredMosaicId, state.pinnedPersonId]);

  // ---- focusing on one researcher --------------------------------------
  // Clicking a block pins that person: the wheel greys out, the camera fits the
  // person's block and a card, and a larger white "face" is lifted over the block.
  const [pinnedIslandId, setPinnedIslandId] = useState<string | null>(null);
  // The block a person's own main subject lies in; their other blocks are context.
  const profileIslandIds = useMemo(
    () =>
      new Set(
        mosaic.islands
          .filter((island) => {
            if (isUniOwner(island.owner)) return true;
            const node = anchorOf.get(island.ownerId)?.node;
            return node && island.id.split("::")[0] === taxNodePath(node);
          })
          .map((island) => island.id),
      ),
    [mosaic, anchorOf],
  );
  const pinnedIsland = useMemo(
    () => resolveProfileIsland(mosaic.islands, profileIslandIds, state.pinnedPersonId, pinnedIslandId),
    [mosaic, profileIslandIds, state.pinnedPersonId, pinnedIslandId],
  );
  // The face stays mounted on close so it can settle back during the return zoom.
  const [surfaceIsland, setSurfaceIsland] = useState<MosaicIsland | null>(null);
  const [surfaceRaised, setSurfaceRaised] = useState(false);
  const [wheelDesaturated, setWheelDesaturated] = useState(false);
  const monochromeFilterId = `tax-monochrome-${useId().replace(/:/g, "")}`;

  // The blocks are drawn as one shape per colour (see lib/tileLayers). When something is highlighted the
  // whole set dims, and the highlighted owner's blocks are drawn again over it at full strength.
  const baseLayers = useMemo(() => mergeTiles(mosaic.tiles), [mosaic]);
  const layerTiles = useMemo(() => layer
    ? mergeTiles(mosaic.tiles.filter(tile => tile.opacity === 1)) : [], [layer, mosaic]);
  const tilesByOwner = useMemo(() => {
    const byOwner = new Map<string, MosaicTile[]>();
    for (const tile of mosaic.tiles) {
      const list = byOwner.get(tile.ownerId);
      if (list) list.push(tile);
      else byOwner.set(tile.ownerId, [tile]);
    }
    return byOwner;
  }, [mosaic]);
  const highlightLayers = useMemo(() => {
    const primary: MosaicTile[] = [];
    const related: MosaicTile[] = [];
    if (highlightedId) {
      tilesByOwner.forEach((tiles, ownerId) => {
        if (!ownerMatches(ownerId)) return;
        for (const tile of tiles) {
          // With a researcher pinned, only the pinned block counts as theirs.
          if (pinnedIsland && !isUniOwner(tile.owner) && tile.islandId !== pinnedIsland.id) continue;
          (hoveredIslandId && tile.islandId !== hoveredIslandId ? related : primary).push(tile);
        }
      });
    }
    // The block outlines belong to the highlight, so they come and go with it (the hovered block's last).
    const outlines = highlightedId
      ? [...hotIslands]
          .sort((x, y) => Number(x.id === hoveredIslandId) - Number(y.id === hoveredIslandId))
          .map((isl) => ({
            id: isl.id,
            d: isl.d,
            kind: hoveredIslandId ? (isl.id === hoveredIslandId ? " primary" : " related") : "",
          }))
      : [];
    return { primary: mergeTiles(primary), related: mergeTiles(related), outlines };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlightedId, tilesByOwner, pinnedIsland, hoveredIslandId, hotIslands]);

  const splinterSelection = useMemo(() => {
    if (!highlightedId || state.pinnedPersonId || pinnedPath || motion.moving || arrival.active) return null;
    const islands = hotIslands;
    const ids = new Set(islands.map(island => island.id));
    return { key: `${highlightedId}:${hoveredIslandId ?? "all"}`, islands, tiles: mosaic.tiles.filter(tile => ids.has(tile.islandId)) };
  }, [highlightedId, state.pinnedPersonId, pinnedPath, motion.moving, arrival.active, hotIslands, hoveredIslandId, mosaic]);

  // Which block the pointer is over, found from its position (there is no element per block to ask).
  const islandIndex = useMemo(
    () => (layout ? buildIslandIndex(layout.arcs, mosaic.islands, rings) : null),
    [layout, mosaic, rings],
  );
  function islandUnder(pointer: { clientX: number; clientY: number }): MosaicIsland | null {
    const box = svgRef.current?.getBoundingClientRect();
    if (!box || !islandIndex) return null;
    return islandIndex.at(
      (pointer.clientX - box.left - transform.x) / transform.k - rings.cx,
      (pointer.clientY - box.top - transform.y) / transform.k - rings.cy,
    );
  }

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setSurfaceRaised(false);
    if (pinnedIsland) {
      setSurfaceIsland(pinnedIsland);
      setWheelDesaturated(true);
      const timer = window.setTimeout(() => setSurfaceRaised(true), reduced ? 0 : 700);
      return () => window.clearTimeout(timer);
    }
    const timer = window.setTimeout(
      () => {
        setSurfaceIsland(null);
        setWheelDesaturated(false);
      },
      reduced ? 0 : 650,
    );
    return () => window.clearTimeout(timer);
  }, [pinnedIsland]);

  // The pinned researcher's papers, which fill the raised face.
  const [pinnedPapers, setPinnedPapers] = useState<{ id: string; papers: PersonPaper[] } | null>(null);
  useEffect(() => {
    const id = state.pinnedPersonId;
    if (!id) return;
    let current = true;
    const local = peopleById.get(id)?.shardProfile;
    (local ? Promise.resolve(local.papers) : fetchPersonPapers(id))
      .then((papers) => current && setPinnedPapers({ id, papers }))
      .catch(() => current && setPinnedPapers(null));
    return () => {
      current = false;
    };
  }, [state.pinnedPersonId,peopleById]);

  function clearHover() {
    cancelInspection();
    setHoveredId(null);
    setHoveredIslandId(null);
    setHoveredMosaicId(null);
    setHoveredOwner(null);
    setHoverScreen(null);
  }

  function unpin() {
    dispatch({ type: "SET_PINNED", id: null });
    clearHover();
  }

  const bloomDelays = useMemo(() => introBloomDelays(overviewNodes), [overviewNodes]);
  const introVisit = useRef({ scope: state.scope, played: false });
  const settled = layout === targetScene && !motion.moving && (!arrival.active || arrival.labelsReady);
  useEffect(() => {
    if (introVisit.current.scope !== state.scope) introVisit.current = { scope: state.scope, played: false };
    if (!settled || !layout || pinnedPath || state.pinnedPersonId) { setOverview(false); setManualOverview(false); return; }
    if (introVisit.current.played || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    introVisit.current.played = true;
    setOverview(true); setManualOverview(false); setOverviewRun(run => run + 1);
  }, [state.scope, settled, layout, pinnedPath, state.pinnedPersonId]);
  useEffect(() => {
    if (!overview || manualOverview) return;
    const timer = window.setTimeout(() => setOverview(false), Math.max(0, ...bloomDelays.values()) + 1480);
    return () => window.clearTimeout(timer);
  }, [overview, manualOverview, overviewRun, bloomDelays]);
  const arrivalSurface = !state.pinnedPersonId && !pinnedPath && !splinterSelection && !motion.moving
    && (arrival.active || (state.scope === arrival.scope && overview && !manualOverview));

  // Labels belong to the overview, not the focused researcher or a moving layout.
  const overviewAvailable = !state.pinnedPersonId && !layoutMoving && !motion.moving && !arrival.active && overviewNodes.length > 0;
  useEffect(() => {
    setLabels({ visible: overview && manualOverview, available: overviewAvailable, toggle: () => {
      if (!overviewAvailable) return;
      if (overview && manualOverview) { setOverview(false); setManualOverview(false); return; }
      setManualOverview(true);
      setPinnedPath(null);
      setOverview(true);
      setOverviewRun(run => run + 1);
    }});
  }, [setLabels, overview, manualOverview, overviewAvailable]);
  useEffect(() => () => setLabels(null), [setLabels]);

  const beforePersonSelection = useRef(zoomIdentity);
  const personClick = useRef({ x: 0, y: 0, transform: zoomIdentity });
  const [personCardSize, setPersonCardSize] = useState<{ width: number; height: number } | null>(null);
  const [personPlacement, setPersonPlacement] = useState({ x: 0, y: 0, ready: false });
  const measurePersonCard = useCallback((next: { width: number; height: number }) => {
    setPersonCardSize((old) => (old?.width === next.width && old?.height === next.height ? old : next));
  }, []);
  // The card sits left of the side panel, with a small gap.
  const personCardRight = panelLeft - 16;
  const previousPinnedId = useRef<string | null>(null);
  useEffect(() => {
    const wasPinned = previousPinnedId.current;
    previousPinnedId.current = state.pinnedPersonId;
    if (!svgRef.current || !zoomRef.current) return;
    if (!state.pinnedPersonId && !wasPinned) return;
    let target = beforePersonSelection.current;
    if (state.pinnedPersonId) {
      // Wait for the face to be lifted and the card to be measured.
      if (!surfaceRaised || surfaceIsland?.id !== pinnedIsland?.id) return;
      const bounds = pinnedIsland ? [profileSurfaceBounds(pinnedIsland)] : [];
      if (!personCardSize) return;
      const frame = { x0: 16, y0: 100, x1: personCardRight, y1: size.height - 100 };
      const plan = placePersonCard(
        bounds, rings.cx, rings.cy, frame, personCardSize.width, personCardSize.height,
        personClick.current, personClick.current.transform,
      );
      if (!plan) return;
      setPersonPlacement({ x: plan.x, y: plan.y, ready: false });
      const fitted = plan.fit!;
      target = zoomIdentity.translate(fitted.x, fitted.y).scale(fitted.k);
    }
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const sameView =
      Math.abs(transform.x - target.x) < 0.01 && Math.abs(transform.y - target.y) < 0.01 && Math.abs(transform.k - target.k) < 0.001;
    select(svgRef.current)
      .interrupt()
      .transition()
      .duration(reduced || sameView ? 0 : 650)
      .call(zoomRef.current.transform, target)
      .on("end.personCard", () => setPersonPlacement((old) => ({ ...old, ready: true })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.pinnedPersonId, pinnedIsland, rings, size.width, size.height, personCardSize, personCardRight, surfaceRaised, surfaceIsland]);

  useEffect(() => {
    if (!state.pinnedPersonId) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") dispatch({ type: "SET_PINNED", id: null });
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [state.pinnedPersonId, dispatch]);

  function pinAndZoom(p: TaxPerson, click?: { x: number; y: number }, islandId: string | null = null) {
    if (state.pinnedPersonId === p.id && pinnedIslandId === islandId) return;
    if (!state.pinnedPersonId) beforePersonSelection.current = transform;
    setPinnedIslandId(islandId);
    personClick.current = { ...(click ?? { x: size.width / 2, y: size.height / 2 }), transform };
    if (state.pinnedPersonId !== p.id) setPersonCardSize(null);
    setPersonPlacement((old) => ({ ...old, ready: false }));
    clearHover();
    stopReading();
    dispatch({ type: "SET_PINNED", id: p.id });
  }

  const rosterRows = useMemo<RosterRow[]>(() => {
    if (isRegionRoster) {
      const countries = new Set(
        [...uniTotals.keys()].map((uni) => TAX_UNI_COUNTRY.get(uni)).filter((cc): cc is string => !!cc),
      );
      return [...countries].map((cc) => {
        const papers = paperCounts?.by_country?.[cc] ?? [...uniTotals.entries()]
          .reduce((total, [uni, counts]) => total + (TAX_UNI_COUNTRY.get(uni) === cc ? counts.papers : 0), 0);
        return {
          id: `country:${cc}`,
          label: labelForScope(`country:${cc}`),
          sub: papers == null ? "—" : fmtInt(papers),
          papers,
          isUniversity: false,
          isCountry: true,
        };
      });
    }
    if (isCountryWheel) {
      return [...uniTotals.keys()].map((uni) => ({
        id: uni,
        label: studyInstitutionName(uni),
        sub: fmtInt(uniTotals.get(uni)?.papers ?? 0),
        papers: uniTotals.get(uni)?.papers ?? 0,
        isUniversity: true,
      }));
    }
    return dots
      .slice()
      .sort((a, b) => (b.person.quantum_papers ?? 0) - (a.person.quantum_papers ?? 0))
      .map((d) => ({
        id: d.person.id,
        label: d.person.name,
        sub: fmtInt(d.person.quantum_papers),
        papers: d.person.quantum_papers ?? 0,
        isUniversity: false,
      }));
  }, [isRegionRoster, isCountryWheel, uniTotals, paperCounts, dots]);

  const filteredRows = useMemo(() => {
    const q = isCountryWheel ? "" : query.trim().toLowerCase();
    const rows = q ? rosterRows.filter((r) => r.label.toLowerCase().includes(q)) : [...rosterRows];
    rows.sort((a, b) => (rosterSort === "name" || rosterSort === "funding" ? 0 : (panelMetrics.get(b.id)?.[rosterSort] ?? 0) - (panelMetrics.get(a.id)?.[rosterSort] ?? 0)) || a.label.localeCompare(b.label));
    return rows;
  }, [rosterRows, query, isCountryWheel, rosterSort, panelMetrics]);

  // Selecting a researcher the roster isn't showing, because the search excludes them, clears the search and
  // scrolls the roster to them. A search that matches them is kept.
  const rosterRevealed = useRef<string | null>(null);
  useEffect(() => {
    const id = state.pinnedPersonId;
    if (!id || isCountryWheel) {
      rosterRevealed.current = null;
      return;
    }
    if (rosterRevealed.current === id) return;
    if (query.trim() && !filteredRows.some((r) => r.id === id)) {
      setQuery(""); // runs again once the full roster is back
      return;
    }
    rowRefs.current.get(id)?.scrollIntoView({ block: "nearest" });
    rosterRevealed.current = id;
  }, [state.pinnedPersonId, isCountryWheel, query, filteredRows]);

  return (
    <div
      className={"tax-view" + (wheelDesaturated ? " tax-person-selected" : "") + (surfaceRaised ? " tax-surface-raised" : "")}
      data-field-moving={motion.moving} data-arriving={arrival.active} data-arrival-surface={arrivalSurface}
      ref={containerRef}
      onPointerDownCapture={e => { if (!(e.target as Element).closest(".graph-panel-toggle")) hideOverview(); }}
      onWheelCapture={hideOverview}
    >
      <canvas ref={motionCanvas} className="field-motion-canvas" aria-hidden="true" />
      <canvas ref={arrival.canvas} className="field-arrival-canvas" aria-hidden="true" />
      <svg
        ref={svgRef}
        width={size.width}
        height={size.height}
        className="tax-svg"
        style={{ cursor: hoveredIslandId ? "pointer" : undefined }}
        onMouseMove={(e) => {
          if (performance.now() < motionUntil.current || motion.moving || arrival.active) return;
          const island = (e.target as Element).closest?.(".tax-label-group") ? null : islandUnder(e);
          if (!island) {
            clearHover();
            return;
          }
          setHoverScreen({ x: e.clientX, y: e.clientY });
          if (island.id === hoveredIslandId || pinnedPath) return;
          inspectAfter(island.id, () => {
            hideOverviewOnHover();
            setHoveredIslandId(island.id);
            setHoveredId(island.ownerId);
            setHoveredMosaicId(island.ownerId);
            setHoveredOwner(island.owner);
          }, 300);
        }}
        onMouseLeave={clearHover}
        onClick={(e) => {
          if (performance.now() < motionUntil.current || motion.moving || arrival.active) return;
          const island = (e.target as Element).closest?.(".tax-label-group") ? null : islandUnder(e);
          if (!island) {
            if (state.pinnedPersonId) unpin();
            return;
          }
          if (isUniOwner(island.owner)) dispatch({ type: "SET_SCOPE", scope: island.owner.university });
          else pinAndZoom(island.owner, { x: e.clientX, y: e.clientY }, island.id);
        }}
      >
        <g transform={`translate(${transform.x},${transform.y}) scale(${transform.k})`}>
          {layout && (
            <g transform={`translate(${rings.cx},${rings.cy})`} >
              <g>
              <g className="tax-arcs">
                {layout.arcs.map((n) => (
                  <path
                    key={taxNodePath(n)}
                    data-morph={"arc:" + taxNodePath(n)}
                    d={arcPathFor(n, rings) ?? undefined}
                    fill={arcFill(n)}
                  />
                ))}
              </g>

              {wheelDesaturated && (
                <defs>
                  <filter id={monochromeFilterId} colorInterpolationFilters="sRGB">
                    <feColorMatrix type="saturate" values="0">
                      {!window.matchMedia("(prefers-reduced-motion: reduce)").matches && (
                        <animate attributeName="values" from="1" to="0" dur="0.7s" fill="freeze" />
                      )}
                    </feColorMatrix>
                  </filter>
                </defs>
              )}
              <g filter={wheelDesaturated ? `url(#${monochromeFilterId})` : undefined}>
                <g style={{ opacity: layer && !state.pinnedPersonId ? .14 : undefined }} className={"tax-tiles-base" + (wheelDesaturated ? " dim" : "")}>
                  {baseLayers.map((layer) => (
                    <path key={layer.fill} data-morph-layer={layer.fill} className="tax-tile-layer" fill={layer.fill} d={layer.d} />
                  ))}
                </g>
                {layer && !state.pinnedPersonId && <g className="tax-tiles-highlight" pointerEvents="none">
                  {layerTiles.map(tile => <path key={tile.fill} className="tax-tile-layer" fill={tile.fill} d={tile.d} />)}
                </g>}
                {state.pinnedPersonId && <g className="tax-tiles-highlight">
                  {[...highlightLayers.related, ...highlightLayers.primary].map(layer => <path key={layer.fill} className="tax-tile-layer" fill={layer.fill} d={layer.d} />)}
                </g>}
              </g>
              <g className="field-resting-boundaries" pointerEvents="none">{mosaic.islands.map(island => <path key={island.id} d={island.d} />)}</g>

              <g className="tax-labels">
                {layout.arcs.map((n) => {
                  if (n.x1 - n.x0 < 1e-8) return null;
                  // Names are not drawn on the wheel; hovering a band shows them in a card.
                  const band = sectorBandPath(n, rings);
                  return (
                    <g
                      key={taxNodePath(n)}
                      className="tax-label-group"
                      tabIndex={0}
                      role="button"
                      aria-label={taxNodePath(n).split("›").join(" / ")}
                      onMouseEnter={() => readPath(taxNodePath(n))}
                      onMouseLeave={stopReading}
                      onFocus={() => readPath(taxNodePath(n))}
                      onBlur={stopReading}
                      onKeyDown={(e) => {
                        const path = taxNodePath(n);
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setPinnedPath((prev) => (prev === path ? null : path));
                        } else if (e.key === "Escape") {
                          setPinnedPath(null); stopReading();
                        }
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        const path = taxNodePath(n);
                        setPinnedPath((prev) => (prev === path ? null : path));
                      }}
                    >
                      {band && (
                        <path
                          data-morph={"band:" + taxNodePath(n)}
                          className="tax-sector-band"
                          d={band}
                        />
                      )}
                    </g>
                  );
                })}
              </g>

              <circle className="tax-center-hole" r={rings.ringIn[1]} />

              {surfaceIsland && (
                <ProfileSurface
                  key={surfaceIsland.id}
                  island={surfaceIsland}
                  scale={transform.k}
                  raised={surfaceRaised && !!state.pinnedPersonId}
                  papers={pinnedPapers?.id === surfaceIsland.ownerId ? pinnedPapers.papers : null}
                />
              )}
              </g>
            </g>
          )}
        </g>
      </svg>

      <SplinterOverlay key={`${state.scope}:${state.timeWindow}`} selection={splinterSelection} scene={motion.scene} rings={rings}
        enabled={!motion.moving && !arrivalSurface && !state.pinnedPersonId && !pinnedPath}
        width={size.width} height={size.height} transform={transform} />
      {readingNodes.length > 0 && !motion.moving && !state.pinnedPersonId && <svg className="field-metadata-overlay" width={size.width} height={size.height} aria-hidden="true">
        <g transform={`translate(${transform.x},${transform.y}) scale(${transform.k}) translate(${rings.cx},${rings.cy})`}>
          <g key={pinnedPath ?? readingPath} className={pinnedPath ? "tax-area-pin" : "tax-hierarchy-wave"}>
            {pinnedArea?.outline && <path className="tax-area-pin-outline" d={pinnedArea.outline} />}
            {readingNodes.filter(node => node.x1-node.x0 > 1e-8).map((node,index) => <path key={taxNodePath(node)} d={sectorBandPath(node,rings) ?? undefined}
              style={{"--wave-delay":`${index*160}ms`} as CSSProperties} />)}
          </g>
        </g>
      </svg>}

      {caption && !layer && (
        <p className="view-caption tax-caption" data-hidden={!!highlightedId && !highlightedId.startsWith("uni::") && !highlightedId.startsWith("country:")} aria-hidden={!!highlightedId && !highlightedId.startsWith("uni::") && !highlightedId.startsWith("country:")}>
          {caption}
        </p>
      )}

      {layout && overviewNodes.length > 0 && (
        <DisciplineCallouts
          key={overviewRun}
          nodes={overviewNodes}
          rings={rings}
          transform={transform}
          width={size.width}
          height={size.height}
          labelWidth={CALLOUT_WIDTH}
          automatic={!manualOverview}
          bloomDelays={bloomDelays}
          visible={overview}
        />
      )}

      {readingNodes.length > 0 && !state.pinnedPersonId && (
        <DisciplineCard key={pinnedPath ?? readingPath}
          moving={motion.moving}
          nodes={readingNodes}
          pinned={pinnedPath != null}
          onUnpin={() => setPinnedPath(null)}
          summary={pinnedPath ? pinnedSummary : null}
          scopeLabel={labelForScope(state.scope)}
          rings={rings}
          transform={transform}
          frame={{ x0: 16, y0: 96, x1: cardColumnRight, y1: size.height - 100 }}
        />
      )}

      {loading && (
        <div className="tax-status glass-panel">
          <div className="tax-status-message">Loading discipline taxonomy…</div>
        </div>
      )}

      {error && (
        <div className="tax-status glass-panel">
          <div className="tax-status-message error">Failed to load taxonomy: {error}</div>
        </div>
      )}

      {data && !loading && !error && (
        <PanelSlot viewKey={state.mapMode} populationKey={[state.shard,state.domainFilter,state.sensingArea,...state.sharedWith,state.patentsOnly,state.projectLeadsOnly].join("/")} className="tax-roster glass-panel" ariaLabel={subject + ", " + labelForScope(state.scope)} contentSelector=".tax-roster-list" bodySelector=".tax-roster-body" enabled={!minimized} scope={state.scope} depth={isRegionRoster ? 0 : isCountryWheel ? 1 : 2}
          style={{ width: PANEL_WIDTH }}>
          <div className="tax-roster-body">
            {header}
            {comparingFunding ? <div className="tax-roster-list"><FundingRows /></div> : <AnimatedRosterList period={state.timeWindow} sort={rosterSort} contextKey={`${state.scope}:${query}`}>
              {filteredRows.map((row) => {
                const rowKey = row.isUniversity ? "uni::" + row.id : row.id;
                // A country row also lights up while one of its universities is hovered.
                const active =
                  highlightedId === rowKey ||
                  (!!row.isCountry && !!highlightedId?.startsWith("uni::") &&
                    `country:${TAX_UNI_COUNTRY.get(highlightedId.slice(5))}` === row.id);
                return (
                  <div
                    key={row.id}
                    data-roster-id={row.id}
                    data-layer-muted={!!layer && !layer.counts.has(row.id) && !layer.works.has(row.id) || undefined}
                    ref={(el) => {
                      if (el) rowRefs.current.set(row.id, el);
                      else rowRefs.current.delete(row.id);
                    }}
                    className={"tax-roster-row" + (active ? " active" : "") + (hoveredScope === row.id ? " inspecting" : "")}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        e.currentTarget.click();
                      }
                    }}
                    onMouseEnter={() => {
                      if (!pinnedPath && !motion.moving && !arrival.active && performance.now() >= motionUntil.current && (row.isUniversity || row.isCountry)) hoverScope(row.id, "view");
                      inspectAfter(rowKey, () => {
                        if (!pinnedPath && !motion.moving && !arrival.active && performance.now() >= motionUntil.current && (row.isUniversity || row.isCountry)) hoverScope(row.id, "view");
                        hideOverviewOnHover();
                        setHoveredId(rowKey);
                      }, 300);
                    }}
                    onMouseMove={() => {
                      if (!pinnedPath && !motion.moving && !arrival.active && performance.now() >= motionUntil.current && (row.isUniversity || row.isCountry)) hoverScope(row.id, "view");
                      inspectAfter(rowKey, () => {
                        if (!pinnedPath && !motion.moving && !arrival.active && performance.now() >= motionUntil.current && (row.isUniversity || row.isCountry)) hoverScope(row.id, "view");
                        hideOverviewOnHover();
                        setHoveredId(rowKey);
                      }, 300);
                    }}
                    onMouseLeave={() => {cancelInspection();setHoveredId(null);clearScopeHover("view");}}
                    onFocus={() => {
                      if (!pinnedPath && !motion.moving && !arrival.active && performance.now() >= motionUntil.current && (row.isUniversity || row.isCountry)) hoverScope(row.id, "view");
                      inspectAfter(rowKey, () => {
                        if (!pinnedPath && !motion.moving && !arrival.active && performance.now() >= motionUntil.current && (row.isUniversity || row.isCountry)) hoverScope(row.id, "view");
                        hideOverviewOnHover();
                        setHoveredId(rowKey);
                      }, 300);
                    }}
                    onBlur={() => {cancelInspection();setHoveredId(null);clearScopeHover("view");}}
                    onClick={(e) => {
                      if (performance.now() < motionUntil.current || motion.moving || arrival.active) return;
                      cancelInspection();
                      if (row.isUniversity || row.isCountry) {
                        dispatch({ type: "SET_SCOPE", scope: row.id });
                        return;
                      }
                      const person = dotById.get(row.id)?.person;
                      if (!person) return;
                      // From the keyboard there is no pointer position; use the row itself.
                      const rect = e.currentTarget.getBoundingClientRect();
                      pinAndZoom(
                        person,
                        e.detail === 0
                          ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
                          : { x: e.clientX, y: e.clientY },
                      );
                    }}
                  >
                    <span className={"label" + (row.isCountry || row.isUniversity ? " tax-country-name" : "")}>
                      {row.isCountry && <CountryFlag country={countryOfScope(row.id)!} />}
                      {row.isUniversity && wheelCountry && <InstitutionIsotype country={wheelCountry} name={row.id} />}
                      {row.label}
                    </span>
                    {rosterSort === "name" && (row.isCountry || row.isUniversity) && (
                      <svg className="tax-row-enter" viewBox="0 0 16 16" aria-hidden="true">
                        <path d="M3 8h10M9 4l4 4-4 4" />
                      </svg>
                    )}
                    {rosterSort !== "name" && rosterSort !== "funding" && (
                      <span className="sub">{layer && isCountryWheel && rosterSort === "people" && <span className="layer-fraction"><AnimatedNumber value={layer.counts.get(row.id) ?? 0} duration={180} /> / </span>}
                        <AnimatedNumber value={panelMetrics.get(row.id)?.[rosterSort] ?? 0} duration={layer ? 180 : undefined} /></span>
                    )}
                  </div>
                );
              })}
              {filteredRows.length === 0 && <div className="tax-roster-empty">No matches</div>}
            </AnimatedRosterList>}
          {!isCountryWheel && !comparingFunding && <div className="tax-roster-footer" data-search-open={searchOpen || !!query}>
          <div className="tax-roster-search-line">
          <input
            ref={searchInputRef} id={searchId} type="search"
            className="tax-roster-search" aria-label="Search researchers"
            disabled={!searchOpen && !query} aria-hidden={!searchOpen && !query}
            value={query} onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); closeSearch(); } }}
          />
          </div>
            <button type="button" className="tax-roster-search-toggle"
              ref={searchButtonRef} aria-label={searchOpen || query ? "Close search" : "Search researchers"}
              aria-expanded={searchOpen || !!query} aria-controls={searchId}
              onClick={() => { if (searchOpen || query) closeSearch(); else setSearchOpen(true); }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5" />
              </svg>
            </button>
          </div>}
          </div>
        </PanelSlot>
      )}

      {displayedPerson &&
        (pinnedPerson ? (
          <Tooltip
            key={pinnedPerson.id}
            person={pinnedPerson}
            researchProfile={<ResearchProfile person={pinnedPerson} />}
            placement={personPlacement}
            onMeasure={measurePersonCard}
            maxHeight={Math.max(120, size.height - 200)}
            rightBoundary={personCardRight}
            x={size.width / 2}
            y={size.height / 2 - 100}
            pinned
            onClose={unpin}
            patentLinks={patentLinks}
            collaborations={collaborations}
            knownPersonIds={knownPersonIds}
          />
        ) : (
          hoverScreen && (
            <Tooltip
              person={displayedPerson}
              x={hoverScreen.x}
              y={hoverScreen.y}
              pinned={false}
              patentLinks={patentLinks}
              collaborations={collaborations}
              knownPersonIds={knownPersonIds}
            />
          )
        ))}

      {!displayedPerson && displayedUni && hoverScreen && (
        <UniversityCard
          name={studyInstitutionName(displayedUni.name)}
          arcName={displayedUni.arcName}
          arcDepth={displayedUni.arcDepth}
          people={displayedUni.people}
          totalPeople={displayedUni.totalPeople}
          papers={displayedUni.quantum_papers}
          totalPapers={displayedUni.totalPapers}
          x={hoverScreen.x}
          y={hoverScreen.y}
        />
      )}
    </div>
  );
}
