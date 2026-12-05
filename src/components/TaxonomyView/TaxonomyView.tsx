import { studyInstitutionName } from "../../lib/studyInstitutionName";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { zoom as d3zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from "d3-zoom";
import { select } from "d3-selection";
import "d3-transition"; // augments Selection with .transition() used below
import { scaleSqrt } from "d3-scale";
import { max } from "d3-array";
import { useAppState } from "../../state/AppState";
import { useTaxonomyDataset } from "../../hooks/useTaxonomyDataset";
import type { Collaborations, PaperCounts, PatentLinks, TaxPerson } from "../../types";
import { fmtInt } from "../../lib/format";
import { filterByTimeWindow, personPaperCountForWindow } from "../../lib/people";
import { countryOfScope, labelForScope, isGeoScope, NORDICS_SCOPE } from "../../lib/institutions";
import {
  TAX_UNIS,
  TAX_UNI_COUNTRY,
  computeRings,
  buildSunLayout,
  buildPathIndex,
  arcPathFor,
  arcFill,
  sectorBandPath,
  curvedLabelGeom,
  fitLabelText,
  labelPathId,
  taxNodePath,
  anchorNodeFor,
  anchorFor,
  taxColour,
} from "../../lib/taxonomy";
import { buildMosaic, isUniOwner, type AnchorEntry, type MosaicOwner, type MosaicIsland } from "../../lib/mosaic";
import Tooltip from "../Tooltip/Tooltip";
import "./TaxonomyView.css";
import { useStudyView } from "../../useStudyView";
import DisciplineCallouts, { introBloomDelays } from "./DisciplineCallouts";
import AnimatedRosterList from "./AnimatedRosterList";
import WheelTransition from "./WheelTransition";
import CountryFlag from "./CountryFlag";
import ResearchProfile from "./ResearchProfile";
import ProfileSurface from "./ProfileSurface";
import { resolveProfileIsland, profileSurfaceBounds } from "../../lib/profileIsland";
import { AnimatedNumber } from "../AnimatedNumber";
import { placePersonCard } from "../../lib/taxonomyFocus";

interface LabelReading {
  path: string;
}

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
  papers: number | null;
  isUniversity: boolean;
  isCountry?: boolean;
}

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
  people,
  totalPeople,
  papers,
  totalPapers,
  x,
  y,
}: {
  name: string;
  arcName: string;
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
  const researchers = people === totalPeople ? fmtInt(people) : `${fmtInt(people)} of ${fmtInt(totalPeople)}`;
  const quantumPapers = papers === totalPapers ? fmtInt(papers) : `${fmtInt(papers)} of ${fmtInt(totalPapers)}`;
  return (
    <div className="tooltip glass-panel" style={{ left, top, width }}>
      <div className="tip-head">
        <div>
          <h3>{name}</h3>
          <div className="inst">Click to open this university&rsquo;s disciplines</div>
        </div>
      </div>
      <div className="row">
        <span>Researchers</span>
        <b>{researchers}</b>
      </div>
      <div className="row">
        <span>Quantum papers on {arcName}</span>
        <b>{quantumPapers}</b>
      </div>
    </div>
  );
}

interface TaxonomyViewProps {
  /** Distinct-paper counts (see PaperCounts' doc) — used to show a
   * university's real paper total on the country/Nordics wheel's roster
   * instead of summing each person's own quantum_papers, which double-
   * counts any paper co-authored by two people at the same university.
   * Optional: a dataset built before paper_counts_geo.json existed falls
   * back to the summed (over-)count for that one university. */
  paperCounts?: PaperCounts | null;
  paperPeriodLabel?: string;
  patentLinks?: PatentLinks | null;
  collaborations?: Collaborations | null;
  knownPersonIds?: Set<string>;
}

// Retain the introduction across geography-driven unmounts in the shared journey.
let introductionShown = false;

export default function TaxonomyView({
  paperCounts,
  paperPeriodLabel = "All corpus",
  patentLinks,
  collaborations,
  knownPersonIds,
}: TaxonomyViewProps = {}) {
  const { state, dispatch } = useAppState();
  const isSketch = useStudyView();
  const returnToGeography = (scope: string) => {
    dispatch({ type: "SET_SCOPE", scope });
    dispatch({ type: "SET_MAP", mode: "geo", scope });
  };
  const monochromeFilterId = `tax-monochrome-${useId().replace(/:/g, "")}`;
  const [labelReading, setLabelReading] = useState<LabelReading | null>(null);
  const labelReadingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelLabelReadingTimer = useCallback(() => {
    if (labelReadingTimer.current !== null) clearTimeout(labelReadingTimer.current);
    labelReadingTimer.current = null;
  }, []);
  const dismissLabelReading = useCallback(() => {
    cancelLabelReadingTimer();
    setLabelReading(null);
  }, [cancelLabelReadingTimer]);
  useEffect(() => cancelLabelReadingTimer, [cancelLabelReadingTimer]);
  const [tileTaxPath, setTileTaxPath] = useState<string | null>(null);
  const [introVisible, setShowIntroLabels] = useState(false);
  const introScope = useRef<string | null>(null);
  const introPreviouslyShown = useRef(introductionShown);
  const showIntroLabels = introVisible && introScope.current === state.scope;
  const { data, loading, error } = useTaxonomyDataset();

  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);

  const [size, setSize] = useState({ width: 900, height: 700 });
  const [transform, setTransform] = useState<ZoomTransform>(zoomIdentity);
  useEffect(() => {
    dismissLabelReading();
    setShowIntroLabels(false);
    setTileTaxPath(null);
    setHoveredIslandId(null);
  }, [isSketch, state.scope, state.timeWindow]);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [hoveredIslandId, setHoveredIslandId] = useState<string | null>(null);
  const [pinnedIslandId, setPinnedIslandId] = useState<string | null>(null);
  // Set ONLY by hovering a mosaic tile, never a roster row — the roster's
  // hover/click should highlight the matching tile (via hoveredId/
  // lockedRosterId, both feed highlightedId below) without ever popping the
  // tooltip; only actually hovering (or pinning) the mosaic itself should.
  const [hoveredMosaicId, setHoveredMosaicId] = useState<string | null>(null);
  const [hoverScreen, setHoverScreen] = useState<{ x: number; y: number } | null>(null);
  const [lockedRosterId, setLockedRosterId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const searchButtonRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (searchOpen && isSketch) searchInputRef.current?.focus();
  }, [searchOpen, isSketch]);
  function closeSearch() {
    setQuery("");
    setSearchOpen(false);
    searchButtonRef.current?.focus();
  }

  const isRegionRoster = isSketch && state.scope === NORDICS_SCOPE;
  const [countrySort, setCountrySort] = useState<"name" | "papers">("name");
  const [universitySort, setUniversitySort] = useState<"name" | "papers">("name");
  const [researcherSort, setResearcherSort] = useState<"name" | "papers">("name");
  const rosterSort = isRegionRoster ? countrySort : isGeoScope(state.scope) ? universitySort : researcherSort;
  const universityCountry = TAX_UNI_COUNTRY.get(state.scope);
  const parentScope = universityCountry ? `country:${universityCountry}` : NORDICS_SCOPE;
  // The exact mosaic tile owner under the cursor, captured directly at
  // hover-time — a university can have separate islands (and separate local
  // people/papers counts) in many different arcs, so highlightedId alone
  // (used for cross-arc dim/outline highlighting) isn't enough to know which
  // specific arc's numbers the hover card should show.
  const [hoveredOwner, setHoveredOwner] = useState<MosaicOwner | null>(null);
  const hoverExitTimer = useRef<number | null>(null);
  function cancelHoverExit() {
    if (hoverExitTimer.current != null) window.clearTimeout(hoverExitTimer.current);
    hoverExitTimer.current = null;
  }
  function clearMosaicHover() {
    setTileTaxPath(null);
    setHoveredIslandId(null);
    setHoveredId(null);
    setHoveredMosaicId(null);
    setHoveredOwner(null);
    setHoverScreen(null);
  }
  useEffect(() => {
    cancelHoverExit();
    return cancelHoverExit;
  }, [isSketch, state.scope, state.timeWindow]);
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

  // A new viewport gets a fresh fitted overview. An old pan/zoom is expressed
  // in the previous viewport's pixels and can leave the resized wheel tiny
  // or off-centre. Keep Current's behaviour and normal in-place zoom intact.
  const previousViewport = useRef(size);
  useLayoutEffect(() => {
    const previous = previousViewport.current;
    previousViewport.current = size;
    if (!isSketch || (previous.width === size.width && previous.height === size.height)) return;
    setTransform(zoomIdentity);
    if (svgRef.current && zoomRef.current) {
      select(svgRef.current).interrupt().call(zoomRef.current.transform, zoomIdentity);
    }
  }, [size, isSketch]);

  // ---- navigating between wheels (country <-> university) reuses this same
  // mounted component (AppState's SET_SCOPE keeps mapMode "taxonomy" as long
  // as the new scope is still allowed) — reset per-scope interaction state
  // and the zoom transform so a stale view of the old wheel never lingers.
  useLayoutEffect(() => {
    setTransform(zoomIdentity);
    if (svgRef.current && zoomRef.current) {
      select(svgRef.current).interrupt().call(zoomRef.current.transform, zoomIdentity);
    }
    setLockedRosterId(null);
    setHoveredId(null);
    setHoveredMosaicId(null);
    setHoverScreen(null);
    setHoveredOwner(null);
    setQuery("");
    setSearchOpen(false);
  }, [state.scope]);

  // "Multi-uni wheel": country: scopes and Nordics both roll several
  // universities into one wheel with a per-university roster/mosaic
  // breakdown, as opposed to a single-university scope. Kept the
  // isCountryWheel name (used throughout this file and mosaic.ts) even
  // though it now also covers Nordics — renaming it everywhere would be a
  // much bigger diff for no behavior change.
  const isCountryWheel = state.scope.startsWith("country:") || state.scope === NORDICS_SCOPE;
  const wheelCountry = countryOfScope(state.scope);

  const scopedPeople = useMemo<TaxPerson[]>(() => {
    if (!data) return [];
    const base = wheelCountry
      ? data.people.filter((p) => TAX_UNI_COUNTRY.get(p.university) === wheelCountry)
      : state.scope === NORDICS_SCOPE
        ? data.people.filter((p) => TAX_UNIS.has(p.university))
        : data.people.filter((p) => p.university === state.scope);
    return filterByTimeWindow(base, state.timeWindow) as TaxPerson[];
  }, [data, wheelCountry, state.scope, state.timeWindow]);

  const calloutWidth = clamp(size.width * 0.14, 130, 190);
  const wheelAreaWidth = Math.max(580, size.width - 330);
  // Match the fixed roster's 64px right inset and 260px width, with a
  // 16px clear gap. The shared tooltip applies this bound to its full width.
  const personCardRight = isSketch ? Math.min(size.width, window.innerWidth) - 64 - 260 - 16 : undefined;
  const rings = useMemo(() => {
    if (!isSketch) return computeRings(size.width, size.height);
    // Reserve room for horizontal labels on either side and the existing roster.
    const radius = Math.max(110, Math.min((wheelAreaWidth - calloutWidth * 2 - 48) / 2, size.height / 2 - 110));
    const fitted = computeRings((radius + 104) * 2, (radius + 104) * 2);
    return { ...fitted, cx: wheelAreaWidth / 2, cy: size.height / 2 };
  }, [size.width, size.height, isSketch, wheelAreaWidth, calloutWidth]);

  const layout = useMemo(() => {
    if (!data) return null;
    return buildSunLayout(data.taxonomy, scopedPeople);
  }, [data, scopedPeople]);

  const introReady = !!layout && !loading;
  useEffect(() => {
    setShowIntroLabels(false);
    if (!isSketch || !introReady || introPreviouslyShown.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    introductionShown = true;
    introScope.current = state.scope;
    setShowIntroLabels(true);
    // Remove only after the last label has completed its own exit:
    // 1200 ms sweep + 100 ms name offset + 2800 ms lifecycle.
    const finish = window.setTimeout(() => setShowIntroLabels(false), 4200);
    return () => window.clearTimeout(finish);
    // Geographic navigation dismisses the introduction; it never restarts it.
  }, [isSketch, introReady]);
  const introNodes = useMemo(() => layout?.arcs.filter(n => n.depth <= 2 && curvedLabelGeom(n, rings) != null) ?? [], [layout, rings]);
  const bloomDelays = useMemo(() => introBloomDelays(introNodes), [introNodes]);

  const byPath = useMemo(() => (layout ? buildPathIndex(layout.root) : null), [layout]);
  const activeLabelPath = labelReading?.path ?? null;
  const calloutNodes = useMemo(() => {
    const node = activeLabelPath ? byPath?.get(activeLabelPath) : null;
    return node ? node.ancestors().reverse().filter(n => n.depth > 0) : [];
  }, [activeLabelPath, byPath]);
  const calloutPaths = useMemo(() => new Set(calloutNodes.map(taxNodePath)), [calloutNodes]);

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
    scopedPeople.forEach((p) => {
      const nd = anchorNodeFor(p, byPath, layout.root);
      if (!nd) return;
      const { x, y, r, a } = anchorFor(p, nd, rings, sizeScale);
      list.push({ person: p, entry: { a, node: nd, ancestorSet: new Set(nd.ancestors()) }, x, y, r });
    });
    return list;
  }, [layout, byPath, scopedPeople, rings, sizeScale]);

  const dots = useMemo<Dot[]>(
    () => anchors.map((e) => ({ person: e.person, x: e.x, y: e.y, r: e.r, color: taxColour(e.person) })),
    [anchors],
  );

  const anchorOf = useMemo(() => new Map(anchors.map((e) => [e.person.id, e.entry])), [anchors]);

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
    return buildMosaic(layout.arcs, scopedPeople, anchorOf, rings, isCountryWheel, uniTotals);
  }, [layout, scopedPeople, anchorOf, rings, isCountryWheel, uniTotals, isSketch]);

  const dotById = useMemo(() => new Map(dots.map((d) => [d.person.id, d])), [dots]);
  const peopleById = useMemo(() => new Map(scopedPeople.map((p) => [p.id, p])), [scopedPeople]);
  // The deepest supported subject is the default for roster selection.
  // Pointer interaction instead keeps the actual island under the pointer.
  const profileIslandIds = useMemo(() => new Set(mosaic.islands.filter(island => {
    if (isUniOwner(island.owner)) return true;
    const node = anchorOf.get(island.ownerId)?.node;
    return node && island.id.split("::")[0] === taxNodePath(node);
  }).map(island => island.id)), [mosaic, anchorOf]);

  function rosterOwnerId(ownerId: string): string {
    if (!isRegionRoster || !ownerId.startsWith("uni::")) return ownerId;
    const country = TAX_UNI_COUNTRY.get(ownerId.slice(5));
    return country ? `country:${country}` : ownerId;
  }
  const ownerMatches = (ownerId: string) => rosterOwnerId(ownerId) === highlightedId;
  const highlightedId = state.pinnedPersonId ?? lockedRosterId ?? hoveredId;
  const pinnedIsland = useMemo(() => resolveProfileIsland(mosaic.islands, profileIslandIds,
    state.pinnedPersonId, pinnedIslandId), [mosaic, profileIslandIds, state.pinnedPersonId, pinnedIslandId]);
  // Keep the face mounted on close so it can settle back during the return zoom.
  const [surfaceIsland, setSurfaceIsland] = useState<MosaicIsland | null>(null);
  const [surfaceRaised, setSurfaceRaised] = useState(false);
  const [wheelDesaturated, setWheelDesaturated] = useState(false);
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setSurfaceRaised(false);
    if (!isSketch) {
      setSurfaceIsland(null);
      setWheelDesaturated(false);
      return;
    }
    if (pinnedIsland) {
      setSurfaceIsland(pinnedIsland);
      setWheelDesaturated(true);
      const timer = window.setTimeout(() => setSurfaceRaised(true), reduced ? 0 : 700);
      return () => window.clearTimeout(timer);
    }
    const timer = window.setTimeout(() => {
      setSurfaceIsland(null);
      setWheelDesaturated(false);
    }, reduced ? 0 : 650);
    return () => window.clearTimeout(timer);
  }, [isSketch, pinnedIsland]);
  const activeIsland = state.pinnedPersonId ? pinnedIsland : resolveProfileIsland(
    mosaic.islands, profileIslandIds, highlightedId, hoveredIslandId);
  // Regional blocks and roster rows both highlight the whole country.
  const profileOverview = isSketch && highlightedId != null && (!!state.pinnedPersonId || ((!tileTaxPath || isRegionRoster) && !labelReading));
  const personHover = isSketch && !state.pinnedPersonId && !labelReading &&
    !!activeIsland && !isUniOwner(activeIsland.owner);

  const pinnedPerson = state.pinnedPersonId ? (peopleById.get(state.pinnedPersonId) ?? null) : null;
  // Roster hover/lock deliberately does NOT feed the tooltip (see
  // hoveredMosaicId's doc above) — only a pin or an actual mosaic hover does.
  const hoveredPerson = !pinnedPerson && hoveredMosaicId ? (peopleById.get(hoveredMosaicId) ?? null) : null;
  const displayedPerson = pinnedPerson ?? (isSketch ? null : hoveredPerson) ?? null;

  // A hovered "uni::"-prefixed tile (country wheel only) never collides with
  // pinnedPersonId/lockedRosterId, which are always real person ids — so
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

  // Aggregate highlights span the hierarchy; an individual appears once.
  const hotIslands = useMemo(() => {
    if (!highlightedId) return [];
    return mosaic.islands.filter((isl) => rosterOwnerId(isl.ownerId) === highlightedId &&
      (!isSketch || isUniOwner(isl.owner) || isl.id === activeIsland?.id));
  }, [highlightedId, mosaic.islands, isRegionRoster, isSketch, activeIsland]);

  // Hovering a person's mosaic tile scrolls their roster entry into view —
  // hoveredMosaicId only fires from mosaic hover (never roster hover/lock,
  // see its state doc above), so this never fights the user's own scrolling
  // of the roster.
  useEffect(() => {
    if (!hoveredMosaicId || (isSketch && state.pinnedPersonId)) return;
    const rowId = isRegionRoster ? rosterOwnerId(hoveredMosaicId) : isSketch && hoveredMosaicId.startsWith("uni::") ? hoveredMosaicId.slice(5) : hoveredMosaicId;
    rowRefs.current.get(rowId)?.scrollIntoView({ block: "nearest" });
  }, [hoveredMosaicId, isSketch, isRegionRoster, state.pinnedPersonId]);

  function unpin() {
    dispatch({ type: "SET_PINNED", id: null });
    if (isSketch) {
      clearMosaicHover();
      setLockedRosterId(null);
      dismissLabelReading();
      return;
    }
    if (svgRef.current && zoomRef.current) {
      select(svgRef.current).interrupt().transition().duration(400).call(zoomRef.current.transform, zoomIdentity);
    }
  }

  const beforePersonSelection = useRef(zoomIdentity);
  const personClick = useRef({ x: 0, y: 0, transform: zoomIdentity });
  const [personCardSize, setPersonCardSize] = useState<{ width: number; height: number } | null>(null);
  const [personPlacement, setPersonPlacement] = useState({ x: 0, y: 0, ready: false });
  const measurePersonCard = useCallback((next: { width: number; height: number }) => {
    setPersonCardSize(old => old?.width === next.width && old?.height === next.height ? old : next);
  }, []);
  const previousPinnedId = useRef<string | null>(null);
  useEffect(() => {
    const wasPinned = previousPinnedId.current;
    previousPinnedId.current = state.pinnedPersonId;
    if (!isSketch || !svgRef.current || !zoomRef.current) return;
    if (!state.pinnedPersonId && !wasPinned) return;
    let target = beforePersonSelection.current;
    if (state.pinnedPersonId) {
      if (!surfaceRaised || surfaceIsland?.id !== pinnedIsland?.id) return;
      const bounds = pinnedIsland ? [profileSurfaceBounds(pinnedIsland)] : [];
      if (!personCardSize) return;
      const frame = { x0: 16, y0: 100, x1: personCardRight!, y1: size.height - 100 };
      const plan = placePersonCard(bounds, rings.cx, rings.cy, frame, personCardSize.width,
        personCardSize.height, personClick.current, personClick.current.transform);
      if (!plan) return;
      setPersonPlacement({ x: plan.x, y: plan.y, ready: false });
      const fitted = plan.fit!;
      target = zoomIdentity.translate(fitted.x, fitted.y).scale(fitted.k);
    }
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const sameView = Math.abs(transform.x - target.x) < .01 && Math.abs(transform.y - target.y) < .01 && Math.abs(transform.k - target.k) < .001;
    select(svgRef.current).interrupt().transition().duration(reduced || sameView ? 0 : 650)
      .call(zoomRef.current.transform, target)
      .on("end.personCard", () => setPersonPlacement(old => ({ ...old, ready: true })));
  }, [isSketch, state.pinnedPersonId, pinnedIsland, rings, size.width, size.height, personCardSize, personCardRight, surfaceRaised, surfaceIsland]);

  useEffect(() => {
    if (!isSketch || !state.pinnedPersonId) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !state.explorerPersonId) {
        dispatch({ type: "SET_PINNED", id: null });
        dismissLabelReading();
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [isSketch, state.pinnedPersonId, state.explorerPersonId, dispatch]);

  function pinAndZoom(p: TaxPerson, click?: { x: number; y: number }, islandId: string | null = null) {
    if (isSketch) {
      if (state.pinnedPersonId === p.id && pinnedIslandId === islandId) return;
      if (!state.pinnedPersonId) beforePersonSelection.current = transform;
      setPinnedIslandId(islandId);
      personClick.current = { ...(click ?? { x: size.width / 2, y: size.height / 2 }), transform };
      if (state.pinnedPersonId !== p.id) setPersonCardSize(null);
      setPersonPlacement(old => ({ ...old, ready: false }));
      clearMosaicHover();
      dismissLabelReading();
      setLockedRosterId(null);
    }
    dispatch({ type: "SET_PINNED", id: p.id });
    if (isSketch) return;
    const dot = dotById.get(p.id);
    if (!dot || !svgRef.current || !zoomRef.current) return;
    const cx = rings.cx + dot.x;
    const cy = rings.cy + dot.y;
    const k = 2.4;
    const tx = size.width / 2 - cx * k;
    const ty = size.height / 2 - cy * k;
    select(svgRef.current)
      .transition()
      .duration(500)
      .call(zoomRef.current.transform, zoomIdentity.translate(tx, ty).scale(k));
  }

  const rosterRows = useMemo<RosterRow[]>(() => {
    if (isRegionRoster) {
      const countries = new Set([...uniTotals.keys()].map(uni => TAX_UNI_COUNTRY.get(uni)).filter((cc): cc is string => !!cc));
      return [...countries].map(country => {
        const papers = paperCounts?.by_country?.[country] ?? null;
        return { id: `country:${country}`, label: labelForScope(`country:${country}`),
          sub: papers == null ? "—" : fmtInt(papers), papers, isUniversity: false, isCountry: true };
      });
    }
    if (isCountryWheel) {
      return [...uniTotals.keys()].map((uni) => ({
        id: uni,
        label: isSketch ? studyInstitutionName(uni) : uni,
        sub: fmtInt(uniTotals.get(uni)?.papers ?? 0),
        papers: uniTotals.get(uni)?.papers ?? 0,
        isUniversity: true,
      }));
    }
    return dots
      .slice()
      .sort((a, b) => (b.person.quantum_papers ?? 0) - (a.person.quantum_papers ?? 0))
      .map((d) => {
        const papers = isSketch ? personPaperCountForWindow(d.person, state.timeWindow) : d.person.quantum_papers;
        return {
          id: d.person.id,
          label: d.person.name,
          sub: papers == null ? "—" : fmtInt(papers),
          papers,
          isUniversity: false,
        };
      });
  }, [isCountryWheel, isRegionRoster, uniTotals, paperCounts, dots, isSketch, state.timeWindow]);

  const filteredRows = useMemo(() => {
    const q = isSketch && isCountryWheel ? "" : query.trim().toLowerCase();
    const rows = rosterRows.filter(r => !q || r.label.toLowerCase().includes(q));
    if (isSketch) {
      const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });
      rows.sort((a, b) => {
        const byName = collator.compare(a.label, b.label);
        return rosterSort === "papers" ? (b.papers ?? -1) - (a.papers ?? -1) || byName : byName;
      });
    }
    return rows;
  }, [rosterRows, query, isSketch, isCountryWheel, rosterSort]);

  const lastRosterSelection = useRef<string | null>(null);
  const pendingRosterReveal = useRef<string | null>(null);
  useLayoutEffect(() => {
    const id = state.pinnedPersonId;
    const changed = id !== lastRosterSelection.current;
    lastRosterSelection.current = id;
    if (!isSketch || isCountryWheel || !id) {
      pendingRosterReveal.current = null;
      return;
    }
    if (changed) {
      pendingRosterReveal.current = id;
      if (query.trim() && !filteredRows.some(row => row.id === id)) {
        setQuery("");
        setSearchOpen(false);
        return; // Reveal after the unfiltered rows have mounted.
      }
    }
    if (pendingRosterReveal.current === id) {
      rowRefs.current.get(id)?.scrollIntoView({ block: "nearest" });
      pendingRosterReveal.current = null;
    }
  }, [state.pinnedPersonId, isSketch, isCountryWheel, query, filteredRows]);

  function readTaxonomyPath(path: string) {
    setShowIntroLabels(false);
    cancelHoverExit();
    clearMosaicHover();
    dismissLabelReading();
    labelReadingTimer.current = setTimeout(() => {
      labelReadingTimer.current = null;
      setLabelReading({ path });
    }, 300);
  }

  return (
    <div className={"tax-view" + (isSketch && wheelDesaturated ? " tax-person-selected" : "") +
      (surfaceRaised ? " tax-surface-raised" : "") +
      (personHover ? " tax-person-hover" : "")} ref={containerRef}
      onPointerDownCapture={() => setShowIntroLabels(false)}
      onWheelCapture={() => setShowIntroLabels(false)}>
      <svg
        ref={svgRef}
        width={size.width}
        height={size.height}
        className="tax-svg"
        onClick={() => {
          dismissLabelReading();
          if (state.pinnedPersonId) unpin();
        }}
      >
        <WheelTransition scope={state.scope} depth={isRegionRoster ? 0 : isCountryWheel ? 1 : 2}
          enabled={isSketch} cx={rings.cx} cy={rings.cy}>
        <g transform={`translate(${transform.x},${transform.y}) scale(${transform.k})`}>
          {layout && (
            <g transform={`translate(${rings.cx},${rings.cy})`}>
              <g className="tax-arcs">
                {layout.arcs.map((n) => (
                  <path key={taxNodePath(n)} d={arcPathFor(n, rings) ?? undefined} fill={arcFill(n)} />
                ))}
              </g>

              {isSketch && wheelDesaturated && <defs>
                <filter id={monochromeFilterId} colorInterpolationFilters="sRGB">
                  <feColorMatrix type="saturate" values="0">
                    {!window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
                      <animate attributeName="values" from="1" to="0" dur="0.7s" fill="freeze" />}
                  </feColorMatrix>
                </filter>
              </defs>}
              <g className="tax-tiles" filter={isSketch && wheelDesaturated ? `url(#${monochromeFilterId})` : undefined}>
                {mosaic.tiles.map((t) => {
                  const owned = ownerMatches(t.ownerId) && (!isSketch || isUniOwner(t.owner) || t.islandId === activeIsland?.id);
                  const dim = (highlightedId != null || wheelDesaturated) && !owned;
                  const focused = isSketch && !isRegionRoster && !state.pinnedPersonId && owned && t.islandId === hoveredIslandId;
                  return (
                    <path
                      key={t.id}
                      d={t.d}
                      fill={t.fill}
                      className={"tax-mosaic-tile" + (dim ? " dim" : "") +
                        (isSketch && owned ? (focused || profileOverview ? " branch-tile" : " university-context-tile") : "")}
                      onMouseEnter={(e) => {
                        cancelHoverExit();
                        if (isSketch) {
                          setShowIntroLabels(false);
                          dismissLabelReading();
                          setTileTaxPath(t.id.split("::")[0]);
                          setHoveredIslandId(t.islandId);
                        }
                        setHoveredId(rosterOwnerId(t.ownerId));
                        setHoveredMosaicId(t.ownerId);
                        setHoveredOwner(t.owner);
                        setHoverScreen({ x: e.clientX, y: e.clientY });
                      }}
                      onMouseMove={(e) => setHoverScreen({ x: e.clientX, y: e.clientY })}
                      onMouseLeave={() => {
                        if (!isSketch) { clearMosaicHover(); return; }
                        // Bridge small tile gaps without restarting the branch entrance.
                        cancelHoverExit();
                        hoverExitTimer.current = window.setTimeout(clearMosaicHover, 90);
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isUniOwner(t.owner)) {
                          dispatch({ type: "SET_SCOPE", scope: isRegionRoster ? rosterOwnerId(t.ownerId) : t.owner.university });
                        } else {
                          pinAndZoom(t.owner, { x: e.clientX, y: e.clientY }, t.islandId);
                        }
                      }}
                    />
                  );
                })}
              </g>


              <g className="tax-islands">
                {hotIslands.filter(isl => !isSketch || isl.id !== pinnedIsland?.id).map((isl) => {
                  const focused = isSketch && !isRegionRoster && !state.pinnedPersonId && isl.id === hoveredIslandId;
                  return <path
                    key={isl.id + (focused ? "::focus" : "")}
                    d={isl.d}
                    className={"tax-island-outline " + (isSketch ? (focused ? "branch-focus" : profileOverview ? "university-profile" : "university-context") : "hot")}
                  />;
                })}
              </g>

              <g className="tax-labels">
                {layout.arcs.map((n) => {
                  const geom = curvedLabelGeom(n, rings);
                  if (!geom && !isSketch) return null;
                  // font size + truncation are resolved from the LIVE zoom
                  // level every render (not memoized with the geometry) —
                  // as you zoom in past the cap the local size shrinks to
                  // hold a stable on-screen size, which frees up room to
                  // un-truncate the name instead of just growing the "…".
                  const showText = !isSketch;
                  const fitted = showText && geom ? fitLabelText(geom, transform.k) : null;
                  const band = sectorBandPath(n, rings);
                  const nodePath = taxNodePath(n);
                  const pathId = labelPathId(nodePath);
                  const readLabel = () => readTaxonomyPath(nodePath);
                  return (
                    <g key={nodePath}
                      className={isSketch ? "tax-readable-label" + (calloutPaths.has(nodePath) ? " branch-label" : "") : undefined}
                      tabIndex={isSketch && geom ? 0 : undefined}
                      role={isSketch ? "group" : undefined}
                      aria-label={isSketch ? nodePath.split("›").join(" / ") : undefined}
                      aria-describedby={isSketch && labelReading?.path === nodePath ? "tax-label-reader" : undefined}
                      onMouseEnter={isSketch ? readLabel : undefined}
                      onMouseLeave={isSketch ? () => dismissLabelReading() : undefined}
                      onFocus={isSketch ? readLabel : undefined}
                      onBlur={isSketch ? () => dismissLabelReading() : undefined}
                      onClick={isSketch ? (e) => e.stopPropagation() : undefined}
                      onKeyDown={isSketch ? (e) => {
                        if (e.key === "Escape") dismissLabelReading();
                      } : undefined}
                    >
                      {band && <path key={showIntroLabels ? "intro" : "rest"}
                        className={"tax-sector-band" + (isSketch && showIntroLabels && bloomDelays.has(nodePath) ? " tax-bloom-band" : "")}
                        style={isSketch && showIntroLabels ? { "--bloom-delay": `${bloomDelays.get(nodePath) ?? 0}ms` } as CSSProperties : undefined}
                        d={band} />}
                      {geom && fitted && <><path id={pathId} d={geom.pathD} className="tax-arc-label-path" />
                      <text className={"tax-curved-label depth-" + n.depth} fontSize={fitted.fontSize}>
                        <textPath href={"#" + pathId} startOffset="50%" textAnchor="middle">
                          {fitted.text}
                        </textPath>
                      </text></>}
                    </g>
                  );
                })}
              </g>

              <circle className="tax-center-hole" r={rings.ringIn[1]} />

              {isSketch && surfaceIsland && <ProfileSurface key={surfaceIsland.id} island={surfaceIsland}
                scale={transform.k} raised={surfaceRaised && !!state.pinnedPersonId} />}

            </g>
          )}
        </g>
        </WheelTransition>
      </svg>

      {isSketch && labelReading && <DisciplineCallouts nodes={calloutNodes} rings={rings}
        transform={transform} width={size.width} height={size.height}
        wheelAreaWidth={wheelAreaWidth} labelWidth={calloutWidth} />}
      {isSketch && showIntroLabels && !activeLabelPath && <DisciplineCallouts key={state.scope}
        overview bloomDelays={bloomDelays} nodes={introNodes} rings={rings} transform={transform}
        width={size.width} height={size.height} wheelAreaWidth={wheelAreaWidth} labelWidth={calloutWidth} />}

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
        <div className="tax-roster glass-panel">
          {isSketch && !isCountryWheel && <div className="tax-roster-context">
            <div className="tax-roster-parent"><button type="button" onClick={() => returnToGeography(parentScope)}>
              ← {labelForScope(parentScope)}
            </button></div>
            <h2>{studyInstitutionName(labelForScope(state.scope))}</h2>
            <p>Quantum papers · {paperPeriodLabel}</p>
          </div>}
          {isSketch && isCountryWheel && <div className="tax-roster-context">
            <div className="tax-roster-parent">{state.scope !== NORDICS_SCOPE && <button type="button"
              onClick={() => returnToGeography(NORDICS_SCOPE)}>
              ← {labelForScope(NORDICS_SCOPE)}
            </button>}</div>
            <h2>{studyInstitutionName(labelForScope(state.scope))}</h2>
            <p>Quantum papers · {paperPeriodLabel}</p>
          </div>}
          {!isSketch && <div className="tax-roster-head">
            <span>{isCountryWheel ? "Universities" : "Researchers"}</span>
            <span className="tax-roster-head-sub">papers</span>
          </div>}
          {!isSketch && <input
            type="text"
            className="tax-roster-search"
            placeholder="Search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />}
          {isSketch && <div className="tax-roster-sort">

            <span className="tax-roster-sort-menu">
              <select aria-label={isRegionRoster ? "Sort countries" : isCountryWheel ? "Sort universities" : "Sort researchers"} title="Change sorting"
                value={rosterSort}
                onChange={(event) => (isRegionRoster ? setCountrySort : isCountryWheel ? setUniversitySort : setResearcherSort)(event.target.value === "papers" ? "papers" : "name")}>
                <option value="name">A–Z</option>
                <option value="papers">Papers</option>
              </select>
            </span>
          </div>}

          <AnimatedRosterList
            enabled={isSketch} period={state.timeWindow} sort={rosterSort} contextKey={`${state.scope}:${query}`}>
            {filteredRows.map((row) => {
              const active = row.isUniversity ? highlightedId === "uni::" + row.id : highlightedId === row.id;
              return (
                <div
                  key={row.id}
                  data-roster-id={row.id}
                  role={isSketch ? "button" : undefined}
                  tabIndex={isSketch ? 0 : undefined}
                  onKeyDown={(event) => {
                    if (isSketch && (event.key === "Enter" || event.key === " ")) {
                      event.preventDefault();
                      event.currentTarget.click();
                    }
                  }}
                  ref={(el) => {
                    if (el) rowRefs.current.set(row.id, el);
                    else rowRefs.current.delete(row.id);
                  }}
                  className={"tax-roster-row" + (active ? " active" : "")}
                  onMouseEnter={(e) => {
                    if (row.isUniversity && !isSketch) return;
                    if (isSketch) {
                      setShowIntroLabels(false);
                      cancelHoverExit();
                      clearMosaicHover();
                      dismissLabelReading();
                    }
                    setHoveredId(row.isUniversity ? "uni::" + row.id : row.id);
                    setHoverScreen({ x: e.clientX, y: e.clientY });
                  }}
                  onMouseLeave={() => {
                    if (row.isUniversity && !isSketch) return;
                    setHoveredId(null);
                  }}
                  onClick={(e) => {
                    if (row.isUniversity || row.isCountry) {
                      dispatch({ type: "SET_SCOPE", scope: row.id });
                      return;
                    }
                    if (isSketch) {
                      const person = dotById.get(row.id)?.person;
                      if (person) pinAndZoom(person, { x: e.clientX, y: e.clientY });
                      return;
                    }
                    setHoverScreen({ x: e.clientX, y: e.clientY });
                    setLockedRosterId(lockedRosterId === row.id ? null : row.id);
                  }}
                >
                  <span className={"label" + (row.isCountry ? " tax-country-name" : "")}>
                    {row.isCountry && <CountryFlag country={countryOfScope(row.id)!} />}
                    {row.label}
                  </span>
                  {row.isCountry && <svg className="tax-country-enter" viewBox="0 0 16 16" aria-hidden="true">
                    <path d="M3 8h10M9 4l4 4-4 4" />
                  </svg>}
                  {(!isSketch || rosterSort === "papers") && <span className="sub">{isSketch && row.papers != null ? <AnimatedNumber value={row.papers} /> : row.sub}</span>}
                </div>
              );
            })}
            {filteredRows.length === 0 && <div className="tax-roster-empty">No matches</div>}
          </AnimatedRosterList>
          {isSketch && !isCountryWheel && <div className="tax-roster-footer" data-search-open={searchOpen || !!query}>
          <div className="tax-roster-search-line">
          <input
            ref={searchInputRef} id="tax-researcher-search" type="search"
            className="tax-roster-search" aria-label="Search researchers"
            disabled={!searchOpen && !query} aria-hidden={!searchOpen && !query}
            value={query} onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); closeSearch(); } }}
          />
          </div>
            <button type="button" className="tax-roster-search-toggle"
              ref={searchButtonRef} aria-label={searchOpen || query ? "Close search" : "Search researchers"}
              aria-expanded={searchOpen || !!query} aria-controls="tax-researcher-search"
              onClick={() => { if (searchOpen || query) closeSearch(); else setSearchOpen(true); }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5" />
              </svg>
            </button>
          </div>}
        </div>
      )}

      {displayedPerson && !(isSketch && labelReading) &&
        (pinnedPerson ? (
          <Tooltip
            key={isSketch ? pinnedPerson.id : undefined}
            person={pinnedPerson}
            researchProfile={isSketch ? <ResearchProfile person={pinnedPerson} /> : undefined}
            placement={isSketch ? personPlacement : undefined}
            onMeasure={isSketch ? measurePersonCard : undefined}
            maxHeight={isSketch ? Math.max(120, size.height - 200) : undefined}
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
              rightBoundary={personCardRight}
              x={hoverScreen.x}
              y={hoverScreen.y}
              pinned={false}
              patentLinks={patentLinks}
              collaborations={collaborations}
              knownPersonIds={knownPersonIds}
            />
          )
        ))}

      {!isSketch && !displayedPerson && displayedUni && hoverScreen && (
        <UniversityCard
          name={displayedUni.name}
          arcName={displayedUni.arcName}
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
