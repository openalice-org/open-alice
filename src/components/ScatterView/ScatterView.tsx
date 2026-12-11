import PatentSatellite from "./PatentSatellite";
import BoxPlotGlyph from "./BoxPlotGlyph";
import ScatterPanel from "../GraphPanel/ScatterPanel";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useCallback,
  type CSSProperties,
} from "react";
import { zoom as d3zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from "d3-zoom";
import { select } from "d3-selection";
import "d3-transition"; // augments Selection with .transition() used below
import { scaleLinear, scaleSqrt } from "d3-scale";
import { max } from "d3-array";
import {
  forceSimulation,
  forceX,
  forceY,
  forceManyBody,
  forceCollide,
  forceLink,
  type Simulation,
  type SimulationNodeDatum,
  type SimulationLinkDatum,
} from "d3-force";
import { useAppState } from "../../state/AppState";
import { isGeoScope, universityCountryMap } from "../../lib/institutions";
import { scatterScopeGroups } from "../../lib/scatterScopeGroups";
import { patentHolders } from "../../lib/patentFilter";
import { useScopeHover } from "../../state/ScopeHover";
import { matchesPersonSearch } from "../../lib/people";
import type { Collaborations, Dataset, GlassesMode, Person, PatentLinks } from "../../types";
import {
  hasShares,
  ternaryUnit,
  domainColorOf,
  dominantDomainOf,
  boundaryPairOf,
  DOMAIN_COLORS_PRIMARY,
  TRI,
  type DomainKey,
} from "../../lib/ternary";
import { BOX_ROWS, BOX_COLS, computeBoxBins, boxGeom } from "../../lib/boxplot";
import { hexRadius, hexbinCells, hexagonPath, hexAlpha, cssRgbToTuple } from "../../lib/hexbin";
import { aggregateGeo } from "../../lib/geoAggregate";
import Tooltip from "../Tooltip/Tooltip";
import "./ScatterView.css";

interface ScatterViewProps {
  dataset: Dataset;
  people: Person[]; // already scoped to the current institution
  patentLinks?: PatentLinks | null;
  collaborations?: Collaborations | null;
  knownPersonIds?: Set<string>;
}

const MARGIN = 90;

// Hex density owns low zoom, raw points own high zoom — crossfade between
// them over this zoom-scale band instead of an all-or-nothing swap, so
// zooming in past a threshold reveals the real points underneath (ported
// from SPRINT 13's HEX_FADE_LO/HEX_FADE_HI).
const HEX_FADE_LO = 1.9;
const HEX_FADE_HI = 3.3;
function hexFadeOpacity(k: number): number {
  if (k <= HEX_FADE_LO) return 1;
  if (k >= HEX_FADE_HI) return 0;
  return 1 - (k - HEX_FADE_LO) / (HEX_FADE_HI - HEX_FADE_LO);
}

// Primary domain (clusters) reads a bit small at the shared point radius —
// bumped up just for this glyph rather than the shared radiusScale, which
// also drives Domain mix/Axes sizing. The collide force's boost is kept
// LARGER than the render boost on purpose — it's the spacing between
// circles, not the circles themselves, so the visible dot can be smaller
// while the sim still keeps them loosely apart.
const CLUSTER_R_BOOST = 1.5;
const CLUSTER_COLLIDE_BOOST = 2.1;

// ---- Quantum-only jitter (Axes/cartesian mode only) ----------------------
// A large share of "quantum-only" people (every one of their papers is
// quantum-tagged) share the EXACT same x/y coordinate — one coordinate has
// 57 people stacked on top of each other — which only matters in cartesian
// mode since Domains projects a different, unaffected ternary position.
// Deterministic (seeded by the stable person.id) so a given person always
// jitters to the same spot on every render/zoom/pan — no visible jumping.
const QUANTUM_JITTER_MAGNITUDE = 0.02; // data-space units, domain is ~[-1,1]

/** Basic FNV-1a-style string hash -> unsigned 32-bit int. */
function hashStringFNV1a(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Two independent pseudo-random floats in [-1, 1], pure function of `id` —
 * salted differently per axis so x/y offsets aren't correlated. */
function jitterOffsetsOf(id: string): { dx: number; dy: number } {
  const hx = hashStringFNV1a(`${id}|x`);
  const hy = hashStringFNV1a(`${id}|y`);
  return {
    dx: ((hx % 20000) / 10000 - 1) * QUANTUM_JITTER_MAGNITUDE,
    dy: ((hy % 20000) / 10000 - 1) * QUANTUM_JITTER_MAGNITUDE,
  };
}

/** All of this person's papers are quantum-tagged — the population that
 * collides onto shared coordinates in cartesian mode (see jitter above). */
function isQuantumOnly(p: Person): boolean {
  return p.total_papers > 0 && p.total_papers === p.quantum_papers;
}

// Rail's Emphasis dropdown owns the real label list — duplicated as a
// 2-entry lookup here rather than importing from Rail.tsx, since the legend
// only ever needs to echo the current one back as plain text.
const EMPHASIS_LABEL: Record<string, string> = {
  quantum_h_index: "Corpus influence",
  constant: "Equal weight",
};

/** Shared by radiusScale/intensityScale below — the value each glasses mode
 * weights a point by. "constant" is handled separately by each scale's own
 * early return, so it never reaches here. */
function emphasisMetricOf(mode: GlassesMode, p: Person): number {
  if (mode === "global_h_index") return p.global_h_index ?? 0;
  return p.quantum_h_index ?? p.h_index ?? 0;
}

// The three unordered domain pairs, each already in the same canonical
// DOMAIN_ORDER boundaryPairOf returns — so `${a}-${b}` is a stable id both
// here (building the zebra <pattern> defs) and at each point's fill lookup.
const BOUNDARY_PAIRS: [DomainKey, DomainKey][] = [
  ["sensing", "communication"],
  ["sensing", "computing"],
  ["communication", "computing"],
];

// ---- Universities-mode entry/exit transition -----------------------------
// Purely presentational and component-local (no AppState involvement): the
// two moments where the view swaps between one-circle-per-person and
// one-bubble-per-university used to snap instantly on re-render. Both are
// staged here with plain CSS transitions on the SVG geometry properties
// (cx/cy) and opacity, driven by the small phase machine below:
//
//   ENTER (scope widened out of a single university, so "universities"
//   became active): converge -> revealUnis -> idle
//   EXIT (a bubble was clicked): hideUnis -> [SET_SCOPE dispatch] -> explode
//   -> idle
//
// Every non-idle phase paints its START values first and flips to its END
// values on the SECOND animation frame — browsers coalesce style changes
// made within one frame, so without that gap the transition never runs.
type AnimPhase = "idle" | "converge" | "revealUnis" | "hideUnis" | "explode";

// How long each phase lasts, matched to the inline CSS durations below.
const PHASE_MS: Record<Exclude<AnimPhase, "idle">, number> = {
  converge: 500,
  revealUnis: 350,
  hideUnis: 300,
  explode: 450,
};
// Time-window preset swap, staged so each movement can be read on its own:
// 1) leaving dots fade out, 2) the rest glide to their new spots, 3) joining
// dots grow in. Keep these in step with the .staged rules in ScatterView.css;
// the total is how long leaving circles stay mounted.
const WINDOW_SWAP_MS = 1750;
const CONVERGE_EASE = "cx 450ms ease, cy 450ms ease";
const EXPLODE_EASE = "cx 450ms ease, cy 450ms ease, opacity 0.18s ease";
const REVEAL_EASE = "opacity 350ms ease";
const HIDE_EASE = "opacity 300ms ease";

/** One person's captured start position for the converge phase — snapshotted
 * at detection time so the phase can keep drawing the people who were on
 * screen a moment ago even though the `people` prop has already widened. */
interface ConvergingPoint {
  id: string;
  cx: number;
  cy: number;
  r: number;
  fill: string;
  fillOpacity: number;
}

interface AnimState {
  phase: AnimPhase;
  /** Bumped on EVERY phase entry so the driver effect below re-runs (and so
   * its cleanup cancels the previous phase's timer/rAFs) even when the same
   * phase is entered twice in a row. Also used to stamp async callbacks so a
   * stale timer can never mutate a newer sequence. */
  seq: number;
  /** false = start values are on screen; true = end values applied. */
  flipped: boolean;
  converging: ConvergingPoint[] | null;
  target: { scope: string; cx: number; cy: number } | null;
  burstOrigin: { cx: number; cy: number } | null;
  pendingScope: string | null;
}

const IDLE_ANIM: AnimState = {
  phase: "idle",
  seq: 0,
  flipped: false,
  converging: null,
  target: null,
  burstOrigin: null,
  pendingScope: null,
};

export default function ScatterView({ dataset, people, patentLinks, collaborations, knownPersonIds }: ScatterViewProps) {
  const { state, dispatch } = useAppState();
  const patentFilterOn = !!state.patentsOnly;
  // Filtering preserves the full cohort's axes and point sizes. It also narrows
  // the roster and aggregate presentations, independently of their selected mode.
  const filteredPeople = useMemo(() => patentFilterOn ? patentHolders(people,state.mapMode) : people,
    [people, patentFilterOn,state.mapMode]);
  const { hoveredScope, hoverScope, clearHover } = useScopeHover();
  const universityCountries = useMemo(() => universityCountryMap(dataset.people), [dataset.people]);
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);

  const [size, setSize] = useState({ width: 1200, height: 800 });
  const [transform, setTransform] = useState<ZoomTransform>(zoomIdentity);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [hoverScreen, setHoverScreen] = useState<{ x: number; y: number } | null>(null);
  const [hoveredPatent, setHoveredPatent] = useState<{ id: string; title?: string; x: number; y: number } | null>(null);

  // ---- Time-window enter/exit. Changing the preset narrows or widens
  // `people`; without this, circles for people who drop out unmount in the
  // same commit that the axes rescale, so only the survivors glide and the
  // rest vanish. Diffed DURING render (not in an effect) so the leaving
  // circles are never unmounted: they stay in the tree under the same key,
  // glide with the rescale while fading/shrinking, then are dropped by the
  // timer below. Scope changes have their own phase machine, so they are
  // excluded.
  const [windowSwap, setWindowSwap] = useState<{
    people: Person[];
    window: string;
    scope: string;
    leaving: Person[];
    entering: Set<string>;
    /** True for the whole staged sequence, even when nobody enters or leaves. */
    active: boolean;
  }>({ people, window: state.timeWindow, scope: state.scope, leaving: [], entering: new Set(), active: false });
  if (windowSwap.people !== people) {
    const sameScope = windowSwap.scope === state.scope;
    const animate = sameScope && windowSwap.window !== state.timeWindow;
    // Same window and scope, new people array (e.g. the windowed shares just
    // arrived): carry on with whatever sequence is already running.
    const carryOn = sameScope && !animate;
    const nextIds = new Set(people.map((p) => p.id));
    const prevIds = new Set(windowSwap.people.map((p) => p.id));
    setWindowSwap({
      people,
      window: state.timeWindow,
      scope: state.scope,
      leaving: animate ? windowSwap.people.filter((p) => !nextIds.has(p.id)) : carryOn ? windowSwap.leaving : [],
      entering: animate
        ? new Set(people.filter((p) => !prevIds.has(p.id)).map((p) => p.id))
        : carryOn
          ? windowSwap.entering
          : new Set(),
      active: animate ? true : carryOn ? windowSwap.active : false,
    });
    // A hovered circle that starts leaving goes pointer-events:none, which
    // browsers don't reliably report as a mouseleave — clear it by hand.
    if (animate && hoveredId != null && !nextIds.has(hoveredId)) {
      setHoveredId(null);
      setHoverScreen(null);
    }
  }
  const leavingPeople = windowSwap.leaving;
  const enteringIds = windowSwap.entering;
  const swapActive = windowSwap.active;
  useEffect(() => {
    if (!swapActive) return;
    const t = window.setTimeout(() => {
      setWindowSwap((s) => (s.leaving === leavingPeople ? { ...s, leaving: [], entering: new Set(), active: false } : s));
    }, WINDOW_SWAP_MS);
    return () => window.clearTimeout(t);
  }, [swapActive, leavingPeople, enteringIds]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    // ResizeObserver over a window "resize" listener: this view's box can
    // change size from things other than the browser window resizing (a
    // sidebar panel toggling, devtools opening/closing, etc.), and a stale
    // `size` here is exactly what desyncs the domains triangle/labels from
    // the actual viewport.
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width, height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // domains mode only shows people with all three domain shares present —
  // but everyone stays mounted across a mode switch (see projectOf/render
  // below) so the transition reads as a flight + fade, not a jump cut.

  const { xScale, yScale } = useMemo(() => {
    const xDom = Math.max(0.2, max(people, (d) => Math.abs(d.x)) ?? 1) * 1.12;
    const yDom = Math.max(0.2, max(people, (d) => Math.abs(d.y)) ?? 1) * 1.12;
    return {
      xScale: scaleLinear().domain([-xDom, xDom]).range([MARGIN, size.width - MARGIN]),
      yScale: scaleLinear().domain([-yDom, yDom]).range([size.height - MARGIN, MARGIN]),
    };
  }, [people, size]);

  const triX = useCallback((u: number) => MARGIN + u * (size.width - 2 * MARGIN), [size]);
  const triY = useCallback((v: number) => MARGIN + v * (size.height - 2 * MARGIN), [size]);

  const projectOf = useCallback(
    (p: Person): { cx: number; cy: number } => {
      // people without domain shares stay parked at their cartesian spot
      // and just fade out (below) instead of flying to a shared (0,0)
      // corner — keeps the transition legible instead of a pile-up.
      if (state.mapMode === "domains" && hasShares(p)) {
        const { ux, uy } = ternaryUnit(p);
        return { cx: triX(ux), cy: triY(uy) };
      }
      // Nudge quantum-only people apart so a stack of dozens sharing an
      // identical raw coordinate reads as a small cluster instead of one
      // point (see QUANTUM_JITTER_MAGNITUDE doc above) — cartesian only,
      // and only the plotted position; xScale/yScale's domain (above) is
      // computed from the un-jittered raw x/y so the jitter can't distort
      // the axis extent.
      if (state.mapMode === "cartesian" && isQuantumOnly(p)) {
        const { dx, dy } = jitterOffsetsOf(p.id);
        return { cx: xScale(p.x + dx), cy: yScale(p.y + dy) };
      }
      return { cx: xScale(p.x), cy: yScale(p.y) };
    },
    [state.mapMode, xScale, yScale, triX, triY],
  );

  const radiusScale = useMemo(() => {
    if (state.glassesMode === "constant") return () => 4;
    const metricOf = (p: Person) => emphasisMetricOf(state.glassesMode, p);
    const domainMax = max(people, metricOf) ?? 1;
    const scale = scaleSqrt().domain([0, domainMax || 1]).range([3, 15]);
    return (p: Person) => scale(metricOf(p));
  }, [state.glassesMode, people]);

  const intensityScale = useMemo(() => {
    if (state.glassesMode === "constant") return () => 1;
    const metricOf = (p: Person) => emphasisMetricOf(state.glassesMode, p);
    const domainMax = max(people, metricOf) ?? 1;
    const scale = scaleLinear().domain([0, domainMax || 1]).range([0.35, 1]);
    return (p: Person) => scale(metricOf(p));
  }, [state.glassesMode, people]);

  // ---- Boxplot aggregation: only meaningful in Cartesian; the Rail can
  // still leave aggMode==="boxplot" transiently while mapMode briefly
  // disagrees during a mode-switch, so guard defensively rather than bin.
  const boxplotActive = state.aggMode === "boxplot" && state.mapMode === "cartesian";
  const boxBins = useMemo(() => {
    if (!boxplotActive) return null;
    const horiz = state.boxOrient === "h";
    const binCount = horiz ? BOX_ROWS : BOX_COLS;
    const scale = horiz ? yScale : xScale;
    const dom = scale.domain();
    const binDomain: [number, number] = [dom[0], dom[1]];
    const binValueOf = horiz ? (p: Person) => p.y : (p: Person) => p.x;
    const summaryValueOf = horiz ? (p: Person) => p.x : (p: Person) => p.y;
    return computeBoxBins(filteredPeople, binValueOf, summaryValueOf, binDomain, binCount);
  }, [boxplotActive, state.boxOrient, filteredPeople, xScale, yScale]);

  const boxGeometries = useMemo(() => boxBins ? Array.from({length:Math.max(BOX_ROWS,BOX_COLS)}, (_,index) => {
    const bin = boxBins[index];
    return bin ? boxGeom(bin,state.boxOrient === "h",xScale,yScale) : null;
  }) : null,[boxBins,state.boxOrient,xScale,yScale]);

  // ---- Hex density aggregation: Domains-only (see aggModeAllowed). Bins
  // every person's already-projected screen position (same projectOf used
  // for normal points), so it follows the ternary projection.
  const hexActive = state.aggMode === "hexdensity";
  const hexLayer = useMemo(() => {
    if (!hexActive) return null;
    const plotWidthPx = size.width - 2 * MARGIN;
    const r = hexRadius(plotWidthPx);
    const items = filteredPeople
      .filter((p) => state.mapMode !== "domains" || hasShares(p))
      .map((p) => {
        const { cx, cy } = projectOf(p);
        const colorRgb: [number, number, number] =
          state.mapMode === "domains" ? cssRgbToTuple(domainColorOf(p)) : [0, 0, 0];
        return { cx, cy, colorRgb };
      });
    const cells = hexbinCells(items, r);
    const maxCount = max(cells, (c) => c.count) ?? 1;
    return { cells, maxCount, path: hexagonPath(r) };
  }, [hexActive, state.mapMode, filteredPeople, projectOf, size.width]);

  // ---- Clusters aggregation: Domains-only. Recolors every shared person
  // to their SOLID dominant-domain hue and force-packs them into three
  // loose bubbles centered on the ternary triangle's corners. Guarded
  // defensively against mapMode per the SET_MAP reducer note above.
  const clustersActive = state.aggMode === "clusters" && state.mapMode === "domains";

  const vennCenters = useMemo<Record<DomainKey, { x: number; y: number }>>(() => {
    return {
      sensing: { x: triX(TRI.A[0]), y: triY(TRI.A[1]) },
      communication: { x: triX(TRI.B[0]), y: triY(TRI.B[1]) },
      computing: { x: triX(TRI.C[0]), y: triY(TRI.C[1]) },
    };
  }, [triX, triY]);

  const vennCentroid = useMemo(() => {
    const corners = Object.values(vennCenters);
    return {
      x: corners.reduce((s, c) => s + c.x, 0) / corners.length,
      y: corners.reduce((s, c) => s + c.y, 0) / corners.length,
    };
  }, [vennCenters]);

  // Domain corner labels (SENSING/COMMUNICATION/COMPUTING), positioned from
  // the SAME vennCenters/vennCentroid the triangle chrome and cluster foci
  // already use — not independent CSS percentages, which drift out of sync
  // with the actual vertex position as the window resizes (a fixed-px
  // MARGIN means a vertex's position as a fraction of width isn't constant
  // across sizes). Nudged outward from centroid->corner so they sit close
  // to their vertex without overlapping it.
  const domainLabelPos = useMemo(() => {
    const OFFSET = 20;
    return (["sensing", "communication", "computing"] as const).map((key) => {
      const c = vennCenters[key];
      const dx = c.x - vennCentroid.x;
      const dy = c.y - vennCentroid.y;
      const len = Math.hypot(dx, dy) || 1;
      return { label: key.toUpperCase(), x: c.x + (dx / len) * OFFSET, y: c.y + (dy / len) * OFFSET };
    });
  }, [vennCenters, vennCentroid]);

  // Live-updated every render so the sim-start effect (keyed narrowly on
  // clustersActive/people, see below) can seed from the CURRENT projection
  // and radius scale without needing them in its dependency array — the
  // same "read latest via ref, react to a narrow trigger" shape used
  // elsewhere for imperative external state (d3-zoom above).
  interface ClusterSeed {
    people: Person[];
    projectOf: (p: Person) => { cx: number; cy: number };
    radiusScale: (p: Person) => number;
    vennCenters: Record<DomainKey, { x: number; y: number }>;
    vennCentroid: { x: number; y: number };
  }
  const clusterSeedRef = useRef<ClusterSeed>({
    people: filteredPeople,
    projectOf,
    radiusScale,
    vennCenters,
    vennCentroid,
  });
  // Refs must not be written during render — update it in an effect that
  // runs after every commit instead (no dep array), so it's still current
  // by the time the narrowly-keyed sim-start effect below reads it.
  useEffect(() => {
    clusterSeedRef.current = { people: filteredPeople, projectOf, radiusScale, vennCenters, vennCentroid };
  });

  interface ClusterNode extends SimulationNodeDatum {
    id: string;
    r: number;
    dominantDomain: DomainKey;
    // Set for someone straddling two domains (see boundaryPairOf) — their
    // own focus becomes the midpoint of both foci instead of just their
    // (near-arbitrary) argmax domain, so they settle between the two
    // clusters they actually belong to rather than snapping fully into one.
    boundaryPair: [DomainKey, DomainKey] | null;
  }

  const [clusterPositions, setClusterPositions] = useState<Map<
    string,
    { x: number; y: number }
  > | null>(null);
  // Group labels follow the actual packed people, not the ternary vertices.
  // Use solid-domain members for the label center; striped boundary members sit
  // between groups and should not pull a group's label into that gap.
  const groupLabelPos = useMemo(() => {
    if (!clustersActive || !clusterPositions) return [];
    return (["sensing", "communication", "computing"] as const).flatMap(key => {
      const members = filteredPeople.filter(p => dominantDomainOf(p) === key && !boundaryPairOf(p));
      const points = members.flatMap(p => {
        const pos = clusterPositions.get(p.id);
        return pos ? [{x:pos.x * transform.k + transform.x, y:pos.y * transform.k + transform.y,
          r:radiusScale(p) * CLUSTER_R_BOOST}] : [];
      });
      if (!points.length) return [];
      const left = Math.min(...points.map(p => p.x-p.r));
      const right = Math.max(...points.map(p => p.x+p.r));
      const top = Math.min(...points.map(p => p.y-p.r));
      const bottom = Math.max(...points.map(p => p.y+p.r));
      if (right < 0 || left > size.width || bottom < 0 || top > size.height) return [];
      return [{label:key.toUpperCase(),
        x:Math.max(90,Math.min(size.width-90,points.reduce((sum,p)=>sum+p.x,0)/points.length)),
        y:Math.max(90,Math.min(size.height-80,points.reduce((sum,p)=>sum+p.y,0)/points.length))}];
    });
  },[clustersActive,clusterPositions,filteredPeople,transform,radiusScale,size.width,size.height]);
  const clusterSimRef = useRef<Simulation<ClusterNode, undefined> | null>(null);

  useEffect(() => {
    if (!clustersActive) {
      clusterSimRef.current?.stop();
      clusterSimRef.current = null;
      setClusterPositions(null);
      return;
    }

    const seed = clusterSeedRef.current;
    const nodes: ClusterNode[] = [];
    for (const p of seed.people) {
      const dom = dominantDomainOf(p);
      if (!dom) continue; // no share data: excluded from the sim entirely
      const { cx, cy } = seed.projectOf(p);
      nodes.push({
        id: p.id,
        x: cx,
        y: cy,
        r: seed.radiusScale(p) * CLUSTER_COLLIDE_BOOST,
        dominantDomain: dom,
        boundaryPair: boundaryPairOf(p),
      });
    }

    const centers = seed.vennCenters;
    const centroid = seed.vennCentroid;
    // Cluster foci sit PARTWAY from the centroid to each actual corner
    // (0 = all three collapse to the centroid, 1 = right at the corner,
    // same as the triangle chrome/labels) — pulling the three lobes in
    // closer to the middle of the plot instead of hugging the edges.
    const FOCUS_T = 0.4;
    const foci: Record<DomainKey, { x: number; y: number }> = {
      sensing: {
        x: centroid.x + (centers.sensing.x - centroid.x) * FOCUS_T,
        y: centroid.y + (centers.sensing.y - centroid.y) * FOCUS_T,
      },
      communication: {
        x: centroid.x + (centers.communication.x - centroid.x) * FOCUS_T,
        y: centroid.y + (centers.communication.y - centroid.y) * FOCUS_T,
      },
      computing: {
        x: centroid.x + (centers.computing.x - centroid.x) * FOCUS_T,
        y: centroid.y + (centers.computing.y - centroid.y) * FOCUS_T,
      },
    };

    const publishPositions = () => {
      setClusterPositions(new Map(nodes.map((n) => [n.id, { x: n.x ?? 0, y: n.y ?? 0 }])));
    };

    // A boundary person's own focus is the midpoint of BOTH domains they
    // straddle, not just whichever one happened to win the (near-tied)
    // argmax — otherwise they snap fully into one lobe and read as
    // misplaced relative to their actual (mixed) domain mix.
    const focusOf = (n: ClusterNode): { x: number; y: number } => {
      if (n.boundaryPair) {
        const [a, b] = n.boundaryPair;
        return { x: (foci[a].x + foci[b].x) / 2, y: (foci[a].y + foci[b].y) / 2 };
      }
      return foci[n.dominantDomain];
    };

    const sim = forceSimulation<ClusterNode>(nodes)
      .alpha(0.7)
      .alphaDecay(0.05)
      .velocityDecay(0.62)
      .force("x", forceX<ClusterNode>((n) => focusOf(n).x).strength(0.12))
      .force("y", forceY<ClusterNode>((n) => focusOf(n).y).strength(0.12))
      // centering pull kept WEAKER than the domain foci so the three-lobe
      // shape survives.
      .force("cx", forceX<ClusterNode>(() => centroid.x).strength(0.03))
      .force("cy", forceY<ClusterNode>(() => centroid.y).strength(0.03))
      .force("charge", forceManyBody<ClusterNode>().strength(-3))
      .force("collide", forceCollide<ClusterNode>((n) => n.r + 1.5).strength(0.85).iterations(2))
      .stop();

    // silent warm-up: run ticks before the first paint so entry doesn't
    // read as a visible jumbled overlap resolving itself.
    for (let i = 0; i < 12; i++) sim.tick();
    publishPositions();

    sim.on("tick", publishPositions);
    sim.restart();
    clusterSimRef.current = sim;

    return () => {
      sim.stop();
    };
    // size.width/height: the domain-mix per-point view re-projects every
    // person fresh each render, so it naturally tracks a resize — but the
    // cluster sim's foci are baked into its forces at creation time, so
    // without these in the deps it keeps pulling toward the PRE-resize
    // triangle geometry until people/clustersActive happen to change too.
  }, [clustersActive, filteredPeople, size.width, size.height]);

  // Cluster mode owns cx/cy directly via the ticking sim; everywhere else
  // (pin/zoom target) should read from it too while active so interaction
  // ---- Patents aggregation: Cartesian or Domains (see aggModeAllowed). A
  // d3-force overlay on top of the plain scatter (Domain mix's own ternary
  // projection in Domains, via the same projectOf everything else uses),
  // ported from SPRINT 13's vanilla-D3 enterPatents/exitPatents. Non-holders
  // are hidden entirely (see pointPeople below) rather than just faded, so
  // the wheel/plot only ever shows the people the satellites are attached
  // to. People with >=1 patent are PINNED (fx/fy) at their current position;
  // each real patent is a free node, keyed by its EPO id (person.patents,
  // from build_author_patents.py) so a patent shared by two on-screen
  // holders (real co-inventorship) collapses to one node instead of two. A
  // holder whose `patents` array is empty despite a nonzero total_patents (a
  // handful of counted patents have no matched per-record detail — see the
  // Person.patents doc) falls back to that many solo, unlinked synthetic
  // nodes rather than inventing fake coauthors.
  const [retainedPatentView,setRetainedPatentView] = useState<string | null>(patentFilterOn ? state.mapMode : null);
  useEffect(() => {
    if (patentFilterOn) { setRetainedPatentView(state.mapMode); return; }
    const timer = window.setTimeout(() => setRetainedPatentView(null),720);
    return () => window.clearTimeout(timer);
  },[patentFilterOn,state.mapMode]);
  // Retraction belongs to the view where the filter was active. A fresh
  // Domains entry must not briefly inherit the preceding view's patent layer.
  const patentsActive = (patentFilterOn || retainedPatentView === state.mapMode) && state.aggMode === "none";
  const holders = useMemo(
    () =>
      patentsActive
        ? patentHolders(people,state.mapMode)
        : [],
    [patentsActive, people,state.mapMode],
  );
  // Holders' own pinned positions, for the patent-link lines' person endpoint
  // — kept separate from the sim's internal copy (built fresh at sim setup,
  // not re-rendered) since this one needs to track live pan/zoom.
  const holderPositions = useMemo(
    () => new Map(holders.map((p) => [p.id, projectOf(p)])),
    [holders, projectOf],
  );

  interface PatentSimNode extends SimulationNodeDatum {
    id: string;
    kind: "person" | "patent";
    epoId?: string;
    title?: string;
    link?: string;
  }
  interface PatentGraphMeta {
    patents: { id: string; title?: string; link?: string }[];
    links: { source: string; target: string }[];
  }

  const patentSeedRef = useRef({ holders, projectOf });
  useEffect(() => {
    patentSeedRef.current = { holders, projectOf };
  });

  const [patentPositions, setPatentPositions] = useState<Map<string, { x: number; y: number }> | null>(null);
  const [patentGraph, setPatentGraph] = useState<PatentGraphMeta | null>(null);
  const patentSimRef = useRef<Simulation<PatentSimNode, SimulationLinkDatum<PatentSimNode>> | null>(null);

  useEffect(() => {
    if (!patentsActive) {
      patentSimRef.current?.stop();
      patentSimRef.current = null;
      setPatentPositions(null);
      setPatentGraph(null);
      return;
    }

    const seed = patentSeedRef.current;
    const peopleNodes: PatentSimNode[] = seed.holders.map((p) => {
      const { cx, cy } = seed.projectOf(p);
      return { id: p.id, kind: "person", fx: cx, fy: cy, x: cx, y: cy };
    });
    const peoplePos = new Map(peopleNodes.map((n) => [n.id, { x: n.x ?? 0, y: n.y ?? 0 }]));

    const patentById = new Map<string, PatentSimNode>();
    const links: { source: string; target: string }[] = [];
    seed.holders.forEach((p) => {
      const anchor = peoplePos.get(p.id) ?? { x: 0, y: 0 };
      const patents = p.patents ?? [];
      if (patents.length) {
        patents.forEach((pt) => {
          const nodeId = `pat-${pt.epo_id}`;
          if (!patentById.has(nodeId)) {
            patentById.set(nodeId, {
              id: nodeId,
              kind: "patent",
              epoId: pt.epo_id,
              title: pt.title,
              link: pt.link,
              x: anchor.x,
              y: anchor.y,
            });
          }
          links.push({ source: nodeId, target: p.id });
        });
      } else {
        // no matched per-patent record for this holder -> fall back to solo
        // unlinked nodes, no fake coauthors.
        const count = p.total_patents || 0;
        for (let i = 0; i < count; i++) {
          const nodeId = `pat-${p.id}-${i}`;
          patentById.set(nodeId, { id: nodeId, kind: "patent", x: anchor.x, y: anchor.y });
          links.push({ source: nodeId, target: p.id });
        }
      }
    });
    const patentNodes = Array.from(patentById.values());
    const allNodes = peopleNodes.concat(patentNodes);

    const publish = () => {
      setPatentPositions(new Map(patentNodes.map((n) => [n.id, { x: n.x ?? 0, y: n.y ?? 0 }])));
    };
    setPatentGraph({ patents: patentNodes.map((n) => ({ id: n.id, title: n.title, link: n.link })), links });

    // forceLink MUTATES its input array in place, replacing each link's
    // string source/target with the actual node object once the sim ticks
    // — hand it its own shallow-cloned links so the plain-string version
    // above (what patentGraph/patentOwners/render key their Map.get()
    // lookups on) never gets silently turned into object references.
    const simLinks = links.map((l) => ({ ...l }));

    const sim = forceSimulation<PatentSimNode>(allNodes)
      .force(
        "link",
        forceLink<PatentSimNode, SimulationLinkDatum<PatentSimNode>>(simLinks)
          .id((n) => n.id)
          .distance(24)
          .strength(0.6),
      )
      .force("charge", forceManyBody<PatentSimNode>().strength(-16))
      .force("collide", forceCollide<PatentSimNode>((n) => (n.kind === "patent" ? 5 : 2)).strength(0.9))
      .stop();

    for (let i = 0; i < 12; i++) sim.tick();
    publish();
    sim.on("tick", publish);
    sim.restart();
    patentSimRef.current = sim;

    return () => {
      sim.stop();
    };
    // size.width/height: holders' pinned fx/fy come from projectOf, baked in
    // at sim creation — same resize-tracking reasoning as the cluster sim.
  }, [patentsActive, holders, size.width, size.height]);

  // The stored "universities" mode now follows scope: countries at region
  // level, universities within a country, and people inside a university.
  const groupsActive = state.aggMode === "universities"
    && (state.mapMode === "cartesian" || state.mapMode === "domains");
  const scopeBubbles = useMemo(() => {
    if (!groupsActive || (state.mapMode !== "cartesian" && state.mapMode !== "domains")) return [];
    return scatterScopeGroups(filteredPeople, state.scope, state.mapMode, universityCountries).map(group => {
      let fill = "var(--point)";
      if (state.mapMode === "domains") {
        // Retain the existing paper-weighted dominant-domain colour.
        // Position is separately the equally weighted researcher centroid.
        const shares = aggregateGeo(group.members).slices;
        if (shares.sensing + shares.communication + shares.computing > 0) {
          const dom = (["sensing", "communication", "computing"] as const).reduce((best, k) =>
            shares[k] > shares[best] ? k : best,
          );
          fill = DOMAIN_COLORS_PRIMARY[dom];
        }
      }
      return {
        ...group,
        cx: state.mapMode === "domains" ? triX(group.x) : xScale(group.x),
        cy: state.mapMode === "domains" ? triY(group.y) : yScale(group.y),
        fill,
      };
    });
  }, [groupsActive, filteredPeople, state.scope, state.mapMode, universityCountries, triX, triY, xScale, yScale]);

  const groupRadiusScale = useMemo(() => {
    const maxCount = max(scopeBubbles, g => g.count) ?? 1;
    return scaleSqrt().domain([0, maxCount]).range([4, 26]);
  }, [scopeBubbles]);
  const [hoveredGroup, setHoveredGroup] = useState<{ scope: string; x: number; y: number } | null>(null);
  const inspectedGroup = scopeBubbles.find(group => group.scope === hoveredScope);

  // ---- Universities-mode entry/exit transition (see the phase machine doc
  // at the top of this file). Local presentational state only.
  const [anim, setAnim] = useState<AnimState>(IDLE_ANIM);

  // Phase driver: owns BOTH the double-rAF "flip to the end values" step and
  // the timer that advances to the next phase. Keyed on phase+seq only (NOT
  // on `flipped`, which this very effect sets — including it would cancel and
  // restart the advance timer halfway through every phase). React runs the
  // cleanup before any re-run and on unmount, so an interrupted or
  // re-triggered sequence can never leave a live timer or rAF behind.
  useEffect(() => {
    if (anim.phase === "idle") return;
    const seq = anim.seq;
    const phase = anim.phase;
    // Read alongside phase/seq: both are written in the same state update, so
    // this is always the payload belonging to THIS phase entry.
    const pendingScope = anim.pendingScope;

    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        setAnim((a) => (a.seq === seq && !a.flipped ? { ...a, flipped: true } : a));
      });
    });

    const timer = window.setTimeout(() => {
      if (phase === "hideUnis") {
        // The bubbles have finished fading out — only now does the real scope
        // change land. The reducer's aggForScope drops aggMode to "none" for
        // a single-university scope, so the next render is the per-person
        // view that the explode phase animates outward.
        if (pendingScope) dispatch({ type: "SET_SCOPE", scope: pendingScope });
        setAnim((a) =>
          a.seq === seq
            ? { ...a, phase: "explode", seq: a.seq + 1, flipped: false, pendingScope: null }
            : a,
        );
        return;
      }
      setAnim((a) => {
        if (a.seq !== seq) return a;
        if (a.phase === "converge") {
          return { ...a, phase: "revealUnis", seq: a.seq + 1, flipped: false, converging: null };
        }
        // revealUnis / explode both end the sequence: back to fully normal,
        // override-free rendering.
        return { ...IDLE_ANIM, seq: a.seq + 1 };
      });
    }, PHASE_MS[anim.phase]);

    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anim.phase, anim.seq]);

  // Bail-out guard: if the world changes under an in-flight sequence (the
  // user switches map/agg mode, or a scope change lands that we didn't
  // schedule), drop straight back to idle instead of rendering a phase whose
  // preconditions no longer hold. Combined with the always-firing advance
  // timer above, there is no path that can strand a non-idle phase.
  useEffect(() => {
    if (anim.phase === "idle") return;
    const wantsUniversities = anim.phase !== "explode"; // converge/revealUnis/hideUnis
    if (wantsUniversities !== groupsActive) {
      setAnim((a) => (a.phase === anim.phase ? { ...IDLE_ANIM, seq: a.seq + 1 } : a));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anim.phase, groupsActive]);

  // ---- ENTER detection. The scope selector lives outside this component, so
  // widening out of a single university is only visible here as changed
  // props/context on the next render — diff it against the previous render's
  // values. No dependency array on purpose: read the OLD values first, then
  // write the new ones, so one effect body holds both.
  const prevScopeRef = useRef(state.scope);
  const prevAggModeRef = useRef(state.aggMode);
  const prevPeopleRef = useRef(people);

  // useLayoutEffect, not useEffect: the render that first turns
  // groupsActive on would otherwise paint the complete bubble set for
  // one frame before this effect swapped it for the converge phase — a
  // visible flash of exactly the thing the animation is supposed to build up
  // to. A layout effect's state update is flushed before that paint.
  useLayoutEffect(() => {
    const prevScope = prevScopeRef.current;
    const prevAggMode = prevAggModeRef.current;
    const prevPeople = prevPeopleRef.current;
    prevScopeRef.current = state.scope;
    prevAggModeRef.current = state.aggMode;
    prevPeopleRef.current = people;

    if (anim.phase !== "idle") return; // never interleave sequences
    // Must be a fresh entry into universities mode...
    if (prevAggMode === "universities" || state.aggMode !== "universities" || !groupsActive) return;
    // ...arriving from a single-university (per-person) view that actually
    // had people on screen. Anything else (initial mount, a geo->geo scope
    // change, an empty previous view) just renders normally.
    if (prevScope === state.scope || isGeoScope(prevScope) || prevPeople.length === 0) return;

    const targetBubble = scopeBubbles.find((b) => b.scope === prevScope);
    if (!targetBubble) return; // nothing to converge onto — render instantly

    // Positions are taken with the CURRENT projection/scales so they share a
    // coordinate system with the bubble centroid they fly to.
    const converging: ConvergingPoint[] = [];
    for (const p of prevPeople) {
      if (state.mapMode === "domains" && !hasShares(p)) continue;
      const { cx, cy } = projectOf(p);
      converging.push({
        id: p.id,
        cx,
        cy,
        r: radiusScale(p),
        fill: state.mapMode === "domains" ? domainColorOf(p) : "var(--point)",
        fillOpacity: state.mapMode === "domains" ? 1 : intensityScale(p),
      });
    }
    if (converging.length === 0) return;

    setAnim((a) => ({
      ...IDLE_ANIM,
      seq: a.seq + 1,
      phase: "converge",
      converging,
      target: { scope: targetBubble.scope, cx: targetBubble.cx, cy: targetBubble.cy },
    }));
  });

  // Pinning a person (a click) doesn't touch hoveredId — without this, the
  // patent highlight/dim goes dark the moment you pin someone, exactly when
  // you'd want it to stay put and let you inspect their satellites at
  // leisure. Same priority order the tooltip itself already uses.
  const highlightedHolderId = state.pinnedPersonId ?? hoveredId;

  // Which holders a given patent is linked to — hovering a person grays out
  // every patent NOT in their own set, so it reads as "these are theirs".
  const patentOwners = useMemo(() => {
    const m = new Map<string, Set<string>>();
    patentGraph?.links.forEach((l) => {
      const set = m.get(l.source) ?? new Set<string>();
      set.add(l.target);
      m.set(l.source, set);
    });
    return m;
  }, [patentGraph]);

  // Cluster mode owns cx/cy directly via the ticking sim; everywhere else
  // (pin/zoom target) should read from it too while active so interaction
  // targets match what's on screen.
  const positionOf = useCallback(
    (p: Person): { cx: number; cy: number } => {
      if (clustersActive) {
        const pos = clusterPositions?.get(p.id);
        if (pos) return { cx: pos.x, cy: pos.y };
      }
      return projectOf(p);
    },
    [clustersActive, clusterPositions, projectOf],
  );

  // per this overlay: raw per-point circles would be redundant clutter
  // once an aggregate glyph is showing for the same axis/projection. Hex
  // density is the exception — it crossfades with the point layer by zoom
  // level (see HEX_FADE_LO/HI) rather than hiding points outright — but only
  // once scoped down to a single university; at Nordics/country scope there
  // are too many people for the reveal to stay legible, so it's pinned at
  // hexFade=1 (hex fully opaque, points fully hidden — see the opacity math
  // below, NOT 0, which would make the hex layer itself invisible instead).
  const showPoints = !boxplotActive && !clustersActive && !groupsActive;
  // Patents keeps the point layer (unlike Boxplot/Clusters, which replace it
  // outright) but narrows it to holders — everyone else fades out, same as
  // the vanilla app's non-holder fade.
  const pointPeople = people;
  // Leaving dots must keep their place in the DOM: React moves a keyed node that
  // changes position, and moving an SVG node cancels its running CSS transition,
  // so a leaving dot appended at the end would vanish instead of fading. Merge
  // them back in dataset order (the order `people` already has).
  const datasetOrder = useMemo(() => new Map(dataset.people.map((p, i) => [p.id, i])), [dataset.people]);
  const pointLayer = useMemo(
    () =>
      leavingPeople.length === 0
        ? pointPeople
        : [...pointPeople, ...leavingPeople].sort((a, b) => (datasetOrder.get(a.id) ?? 0) - (datasetOrder.get(b.id) ?? 0)),
    [pointPeople, leavingPeople, datasetOrder],
  );
  const hexRevealsPoints = !isGeoScope(state.scope);
  const hexFade = !hexActive ? 0 : hexRevealsPoints ? hexFadeOpacity(transform.k) : 1;

  // ---- d3-zoom, attached imperatively; transform mirrored into React state
  useEffect(() => {
    if (!svgRef.current) return;
    const z = d3zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.6, 14])
      .on("zoom", (event) => setTransform(event.transform));
    zoomRef.current = z;
    const sel = select(svgRef.current);
    sel.call(z);
    return () => {
      sel.on(".zoom", null);
    };
  }, []);

  const pinnedPerson = useMemo(
    () => (state.pinnedPersonId ? people.find((p) => p.id === state.pinnedPersonId) : null),
    [people, state.pinnedPersonId],
  );
  const hoveredPerson = useMemo(
    () => (hoveredId ? people.find((p) => p.id === hoveredId) : null),
    [people, hoveredId],
  );
  const displayedTooltipPerson = pinnedPerson ?? hoveredPerson ?? null;

  function unpin() {
    dispatch({ type: "SET_PINNED", id: null });
    if (svgRef.current && zoomRef.current) {
      select(svgRef.current).transition().duration(400).call(zoomRef.current.transform, zoomIdentity);
    }
  }

  function pinAndZoom(p: Person) {
    dispatch({ type: "SET_PINNED", id: p.id });
    if (!svgRef.current || !zoomRef.current) return;
    const { cx, cy } = positionOf(p);
    const k = 2.4;
    const tx = size.width / 2 - cx * k;
    const ty = size.height / 2 - cy * k;
    select(svgRef.current)
      .transition()
      .duration(500)
      .call(zoomRef.current.transform, zoomIdentity.translate(tx, ty).scale(k));
  }

  // A collaborator link from the details panel asks the map to pin + zoom to that person (once they are in view).
  useEffect(() => {
    if (!state.focusPersonId) return;
    const p = people.find((pp) => pp.id === state.focusPersonId);
    if (!p) return;
    pinAndZoom(p);
    dispatch({ type: "FOCUS_PERSON", id: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.focusPersonId, people]);

  const ax = dataset.meta.axes;

  return (
    <div className="scatter-view" ref={containerRef} data-patent-filter={patentFilterOn} data-domain-grouped={clustersActive}>
      <svg
        ref={svgRef}
        width={size.width}
        height={size.height}
        onClick={() => {
          if (state.pinnedPersonId) unpin();
        }}
      >
        {clustersActive && (
          <defs>
            {BOUNDARY_PAIRS.map(([a, b]) => (
              <pattern
                key={`${a}-${b}`}
                id={`zebra-${a}-${b}`}
                width="12"
                height="12"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
              >
                <rect width="12" height="12" fill={DOMAIN_COLORS_PRIMARY[a]} />
                <rect width="6" height="12" fill={DOMAIN_COLORS_PRIMARY[b]} />
              </pattern>
            ))}
          </defs>
        )}
        <g transform={`translate(${transform.x},${transform.y}) scale(${transform.k})`}>
          {state.mapMode === "cartesian" ? (
            <g className="chrome">
              <line
                className="axis-cross"
                x1={MARGIN}
                x2={size.width - MARGIN}
                y1={yScale(0)}
                y2={yScale(0)}
              />
              <line
                className="axis-cross"
                x1={xScale(0)}
                x2={xScale(0)}
                y1={MARGIN}
                y2={size.height - MARGIN}
              />
            </g>
          ) : (
            <g className="chrome domain-triangle" aria-hidden={clustersActive}>
              <polygon
                className="tri-edge"
                points={`${vennCenters.sensing.x},${vennCenters.sensing.y} ${vennCenters.communication.x},${vennCenters.communication.y} ${vennCenters.computing.x},${vennCenters.computing.y}`}
              />
              <line className="axis-cross" x1={vennCentroid.x} y1={vennCentroid.y} x2={vennCenters.sensing.x} y2={vennCenters.sensing.y} />
              <line className="axis-cross" x1={vennCentroid.x} y1={vennCentroid.y} x2={vennCenters.communication.x} y2={vennCenters.communication.y} />
              <line className="axis-cross" x1={vennCentroid.x} y1={vennCentroid.y} x2={vennCenters.computing.x} y2={vennCenters.computing.y} />
            </g>
          )}

          {/* Rendered here (before the point layer) rather than alongside
              patent-nodes below, so the connecting lines sit BEHIND every
              circle — person points included — instead of drawing over
              them. */}
          {patentsActive && patentGraph && patentPositions && (
            <g className="patent-links">
              {patentGraph.links.map((l, i) => {
                const source = patentPositions.get(l.source);
                const target = holderPositions.get(l.target);
                if (!source || !target) return null;
                const owners = patentOwners.get(l.source);
                const dim = highlightedHolderId != null && !owners?.has(highlightedHolderId);
                return (
                  <line
                    key={i}
                    className={"pat-link" + (dim ? " dim" : "")}
                    x1={source.x}
                    y1={source.y}
                    x2={target.cx}
                    y2={target.cy}
                    strokeWidth={1 / transform.k}
                  />
                );
              })}
            </g>
          )}

          {/* showPoints is already false for every universities-mode phase
              (converge/revealUnis/hideUnis all require groupsActive),
              so the normal point layer is suppressed during those on its own.
              The "explode" phase DOES run through here — it is the normal
              per-person rendering, only with each circle's starting position
              forced to the clicked bubble's centre for one frame. */}
          {showPoints &&
            pointLayer.map((p) => {
              const leaving = leavingPeople.includes(p);
              const { cx, cy } = projectOf(p);
              const exploding = anim.phase === "explode" && anim.burstOrigin != null;
              // Frame 1 of the burst: every point is stacked on the bubble we
              // just came from. The double-rAF flip (see the phase driver)
              // then hands each one its own real position and CSS animates
              // them outward.
              const burstCx = exploding && !anim.flipped ? anim.burstOrigin!.cx : cx;
              const burstCy = exploding && !anim.flipped ? anim.burstOrigin!.cy : cy;
              const r = radiusScale(p) * (leaving ? 0.35 : 1);
              // in domains mode, a person without domain shares has nowhere
              // meaningful to sit — keep them mounted at their cartesian spot
              // (see projectOf) but faded out, so switching modes reads as a
              // flight + fade rather than points vanishing/appearing outright.
              const hiddenInDomains = state.mapMode === "domains" && !hasShares(p);
              // Hovering a patent fades every holder NOT linked to it — the
              // mirror of hovering a holder fading their unrelated patents.
              const patentHoverDim = patentsActive && hoveredPatent != null && !patentOwners.get(hoveredPatent.id)?.has(p.id);
              const hoverDim = (hoveredId != null && hoveredId !== p.id) || patentHoverDim;
              const searchDim = state.search.trim() !== "" && !matchesPersonSearch(p, state.search);
              let opacity = 0.88;
              if (hiddenInDomains || leaving) opacity = 0;
              else if (hoverDim) opacity *= 0.12;
              else if (searchDim) opacity *= 0.22;
              // hex density owns low zoom; points fade in as you zoom past
              // HEX_FADE_LO and fully own the view again past HEX_FADE_HI.
              if (hexActive) opacity *= 1 - hexFade;
              const fill =
                state.mapMode === "domains" ? domainColorOf(p) : "var(--point)";
              const fillOpacity = state.mapMode === "domains" ? 1 : intensityScale(p);
              const hexHidden = hexActive && hexFade >= 1;
              const patentHidden = patentFilterOn && !(p.total_patents && p.total_patents > 0);
              return (
                <g key={p.id} className="patent-person" data-patent-hidden={patentHidden || undefined}>
                <circle
                  data-person-id={p.id}
                  cx={burstCx}
                  cy={burstCy}
                  r={r / transform.k}
                  fill={fill}
                  fillOpacity={fillOpacity}
                  opacity={opacity}
                  style={{
                    pointerEvents: patentHidden || hiddenInDomains || hexHidden || exploding || leaving ? "none" : "auto",
                    ...(exploding ? { transition: EXPLODE_EASE } : null),
                  }}
                  className={
                    "point" +
                    (p.id === state.pinnedPersonId ? " pinned" : "") +
                    (swapActive ? " staged" : "") +
                    (leaving ? " leaving" : "") +
                    (enteringIds.has(p.id) ? " entering" : "")
                  }
                  onMouseEnter={(e) => {
                    setHoveredId(p.id);
                    setHoverScreen({ x: e.clientX, y: e.clientY });
                  }}
                  onMouseMove={(e) => setHoverScreen({ x: e.clientX, y: e.clientY })}
                  onMouseLeave={() => {
                    setHoveredId(null);
                    setHoverScreen(null);
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    pinAndZoom(p);
                  }}
                />
                </g>
              );
            })}

          {clustersActive && clusterPositions && (
            <g className="agg-clusters">
              {filteredPeople.filter(hasShares).map((p) => {
                const pos = clusterPositions.get(p.id);
                if (!pos) return null; // sim hasn't seeded this person yet
                const dom = dominantDomainOf(p);
                const boundary = boundaryPairOf(p);
                const fill = boundary
                  ? `url(#zebra-${boundary[0]}-${boundary[1]})`
                  : dom
                    ? DOMAIN_COLORS_PRIMARY[dom]
                    : "var(--point)";
                const r = radiusScale(p) * CLUSTER_R_BOOST;
                const hoverDim = hoveredId != null && hoveredId !== p.id;
                const searchDim = state.search.trim() !== "" && !matchesPersonSearch(p, state.search);
                let opacity = 0.88;
                if (hoverDim) opacity *= 0.12;
                else if (searchDim) opacity *= 0.22;
                return (
                  <circle
                    key={p.id}
                    data-person-id={p.id}
                    cx={pos.x}
                    cy={pos.y}
                    r={r / transform.k}
                    fill={fill}
                    fillOpacity={1}
                    opacity={opacity}
                    // no-flight: the force sim owns cx/cy every tick, so the
                    // CSS position transition (used for the ternary flight)
                    // must not fight it here — leaving clusters drops this
                    // class and hands cx/cy back to projectOf + the transition.
                    className={"point no-flight" + (p.id === state.pinnedPersonId ? " pinned" : "")}
                    onMouseEnter={(e) => {
                      setHoveredId(p.id);
                      setHoverScreen({ x: e.clientX, y: e.clientY });
                    }}
                    onMouseMove={(e) => setHoverScreen({ x: e.clientX, y: e.clientY })}
                    onMouseLeave={() => {
                      setHoveredId(null);
                      setHoverScreen(null);
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      pinAndZoom(p);
                    }}
                  />
                );
              })}
            </g>
          )}

          {patentsActive && patentGraph && patentPositions && (
            <g className="agg-patents">
              <g className="patent-nodes">
                {patentGraph.patents.map((pn) => {
                  const pos = patentPositions.get(pn.id);
                  if (!pos) return null;
                  const owners = patentOwners.get(pn.id);
                  // Hovering a holder fades every OTHER patent — hovering a
                  // patent fades holders instead (see pointPeople above) and
                  // leaves every other patent alone, just growing this one.
                  const dim = highlightedHolderId != null && !owners?.has(highlightedHolderId);
                  const isHovered = hoveredPatent?.id === pn.id;
                  const owner = owners ? holderPositions.get(owners.values().next().value ?? "") : undefined;
                  return (
                    <PatentSatellite key={pn.id} active={patentFilterOn} originX={(owner?.cx ?? pos.x)-pos.x} originY={(owner?.cy ?? pos.y)-pos.y}>
                    <circle
                      className={"pat" + (dim ? " dim" : "") + (isHovered ? " hovered" : "")}
                      cx={pos.x}
                      cy={pos.y}
                      r={(isHovered ? 5.5 : 3.5) / transform.k}
                      strokeWidth={1 / transform.k}
                      onMouseEnter={(e) => setHoveredPatent({ id: pn.id, title: pn.title, x: e.clientX, y: e.clientY })}
                      onMouseMove={(e) => setHoveredPatent((h) => (h ? { ...h, x: e.clientX, y: e.clientY } : h))}
                      onMouseLeave={() => setHoveredPatent(null)}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (pn.link) window.open(pn.link, "_blank", "noopener,noreferrer");
                      }}
                    />
                    </PatentSatellite>
                  );
                })}
              </g>
            </g>
          )}

          {/* The converge phase draws ONLY the flying people (below), so the
              bubble layer stays out entirely until revealUnis. */}
          {groupsActive && anim.phase !== "converge" && (
            <g className="agg-universities">
              {scopeBubbles.map((g) => {
                const isTarget = anim.target?.scope === g.scope;
                let opacity: number | undefined;
                let style: CSSProperties | undefined;
                if (anim.phase === "revealUnis") {
                  // The bubble the people just converged onto is already
                  // visually there — it holds at 1 and never fades. Everyone
                  // else starts invisible and fades in on the flip.
                  opacity = isTarget || anim.flipped ? 1 : 0;
                  style = { transition: REVEAL_EASE };
                } else if (anim.phase === "hideUnis") {
                  opacity = anim.flipped ? 0 : 1;
                  style = { transition: HIDE_EASE, pointerEvents: "none" };
                }
                return (
                  <circle
                    key={g.scope}
                    data-scope={g.scope}
                    role="button"
                    tabIndex={0}
                    aria-label={`${g.label} · ${g.count} people. Explore ${g.scope.startsWith("country:") ? "country" : "university"}`}
                    cx={g.cx}
                    cy={g.cy}
                    r={groupRadiusScale(g.count) / transform.k}
                    fill={g.fill}
                    fillOpacity={0.75}
                    opacity={opacity}
                    style={style}
                    className={"point scope-bubble" + (hoveredScope === g.scope ? " inspecting" : "")}
                    strokeWidth={1.5 / transform.k}
                    onFocus={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      hoverScope(g.scope, "view");
                      setHoveredGroup({ scope: g.scope, x: rect.right, y: rect.top });
                    }}
                    onBlur={() => { clearHover("view"); setHoveredGroup(null); }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        e.currentTarget.dispatchEvent(new MouseEvent("click", { bubbles: true }));
                      }
                    }}
                    onMouseEnter={(e) => {
                      hoverScope(g.scope, "view");
                      setHoveredGroup({ scope: g.scope, x: e.clientX, y: e.clientY });
                    }}
                    onMouseMove={(e) => setHoveredGroup((h) => (h ? { ...h, x: e.clientX, y: e.clientY } : h))}
                    onMouseLeave={() => { clearHover("view"); setHoveredGroup(null); }}
                    onClick={(e) => {
                      e.stopPropagation();
                      // Mid-sequence clicks are ignored rather than stacking a
                      // second sequence on top of the running one.
                      if (anim.phase !== "idle") return;
                      setHoveredGroup(null);
                      clearHover("view");
                      if (g.scope.startsWith("country:")) {
                        dispatch({ type: "SET_SCOPE", scope: g.scope });
                        return;
                      }
                      // The scope change itself is deferred until the fade-out
                      // finishes — see the hideUnis branch of the phase driver.
                      setAnim((a) => ({
                        ...IDLE_ANIM,
                        seq: a.seq + 1,
                        phase: "hideUnis",
                        burstOrigin: { cx: g.cx, cy: g.cy },
                        pendingScope: g.scope,
                      }));
                    }}
                  />
                );
              })}
            </g>
          )}

          {/* Converge phase: the people from the university we just zoomed out
              of, flying from their real positions into that university's
              bubble centroid. Nothing else is on screen during this phase. */}
          {anim.phase === "converge" && anim.converging && anim.target && (
            <g className="agg-uni-converge">
              {anim.converging.map((c) => (
                <circle
                  key={c.id}
                  cx={anim.flipped ? anim.target!.cx : c.cx}
                  cy={anim.flipped ? anim.target!.cy : c.cy}
                  r={c.r / transform.k}
                  fill={c.fill}
                  fillOpacity={c.fillOpacity}
                  opacity={0.88}
                  className="point"
                  style={{ transition: CONVERGE_EASE, pointerEvents: "none" }}
                />
              ))}
            </g>
          )}

          {boxGeometries && <g className="agg-boxplot">
            {boxGeometries.map((geometry,index) => <BoxPlotGlyph key={index} geometry={geometry} zoom={transform.k}
              onFlip={() => dispatch({type:"SET_BOX_ORIENT",orient:state.boxOrient === "h" ? "v" : "h"})} />)}
          </g>}

          {hexLayer && (
            <g className="agg-hex">
              {hexLayer.cells.map((c) => {
                const alpha = hexAlpha(c.count, hexLayer.maxCount);
                const fill =
                  state.mapMode === "domains"
                    ? `rgb(${Math.round(c.sumR / c.count)}, ${Math.round(c.sumG / c.count)}, ${Math.round(c.sumB / c.count)})`
                    : "var(--point)";
                return (
                  <path
                    key={c.id}
                    className="hex"
                    d={hexLayer.path}
                    transform={`translate(${c.x},${c.y})`}
                    fill={fill}
                    fillOpacity={alpha * hexFade}
                    strokeWidth={1 / transform.k}
                  />
                );
              })}
            </g>
          )}
        </g>
      </svg>

      {state.mapMode === "cartesian" && (
        <div className="pole-labels">
          <div className="pole pole-top">{ax.y.pos.toUpperCase()}</div>
          <div className="pole pole-bottom">{ax.y.neg.toUpperCase()}</div>
          <div className="pole pole-left">{ax.x.neg.toUpperCase()}</div>
          <div className="pole pole-right">{ax.x.pos.toUpperCase()}</div>
        </div>
      )}
      {state.mapMode === "domains" && (
        <div className="pole-labels">
          {(clustersActive ? groupLabelPos : domainLabelPos).map((p) => (
            <div key={p.label} className={"pole pole-tri" + (clustersActive ? " pole-group" : "")} style={{ left: p.x, top: p.y }}>
              {p.label}
            </div>
          ))}
        </div>
      )}

      {clustersActive && (
        <div className="domain-legend">
          <div className="legend-head">Domains · Primary domain</div>
          <div className="legend-caption">
            emphasis: {EMPHASIS_LABEL[state.glassesMode] ?? state.glassesMode} · colour: Primary domain + boundary
            stripes · representation: Primary domain
          </div>
          <div className="legend-swatches">
            <span className="legend-row">
              <i className="legend-swatch" style={{ background: DOMAIN_COLORS_PRIMARY.sensing }} />
              Sensing
            </span>
            <span className="legend-row">
              <i className="legend-swatch" style={{ background: DOMAIN_COLORS_PRIMARY.communication }} />
              Communication
            </span>
            <span className="legend-row">
              <i className="legend-swatch" style={{ background: DOMAIN_COLORS_PRIMARY.computing }} />
              Computing
            </span>
            <span className="legend-row">
              <i className="legend-swatch legend-swatch-zebra" />
              Boundary
            </span>
          </div>
        </div>
      )}

      <ScatterPanel people={filteredPeople} universityCountries={universityCountries} hoveredId={hoveredId} revealRowId={hoveredGroup?.scope ?? (hoverScreen ? hoveredId : null)}
        onHoverPerson={id => { setHoveredId(id); setHoverScreen(null); }} onPickPerson={pinAndZoom}
        onPickScope={scope => {
          if (anim.phase !== "idle") return;
          const group = scopeBubbles.find(item => item.scope === scope);
          if (!group || scope.startsWith("country:")) { dispatch({ type: "SET_SCOPE", scope }); return; }
          setAnim(a => ({ ...IDLE_ANIM, seq: a.seq + 1, phase: "hideUnis", burstOrigin: { cx: group.cx, cy: group.cy }, pendingScope: scope }));
        }} />

      {displayedTooltipPerson &&
        (pinnedPerson ? (
          <Tooltip
            person={pinnedPerson}
            x={size.width / 2}
            y={size.height / 2 - 100}
            pinned
            onClose={unpin}
            patentLinks={patentLinks}
            collaborations={collaborations}
            knownPersonIds={knownPersonIds}
            onPinPerson={(id) => {
              const p = dataset.people.find((pp) => pp.id === id);
              if (!p) return;
              if (p.university !== state.scope) dispatch({ type: "SET_SCOPE", scope: p.university });
              pinAndZoom(p);
            }}
          />
        ) : (
          hoveredPerson &&
          hoverScreen && (
            <Tooltip
              person={hoveredPerson}
              x={hoverScreen.x}
              y={hoverScreen.y}
              pinned={false}
              patentLinks={patentLinks}
              collaborations={collaborations}
              knownPersonIds={knownPersonIds}
              onPinPerson={(id) => {
                const p = dataset.people.find((pp) => pp.id === id);
                if (!p) return;
                if (p.university !== state.scope) dispatch({ type: "SET_SCOPE", scope: p.university });
                pinAndZoom(p);
              }}
            />
          )
        ))}

      {hoveredPatent && (
        <div className="pat-tooltip" style={{ left: hoveredPatent.x + 14, top: hoveredPatent.y + 14 }}>
          {hoveredPatent.title || "Untitled patent"}
        </div>
      )}

      {groupsActive && inspectedGroup && (
        <div className="pat-tooltip" style={{
          left: (hoveredGroup?.scope === inspectedGroup.scope ? hoveredGroup.x : transform.applyX(inspectedGroup.cx)) + 14,
          top: (hoveredGroup?.scope === inspectedGroup.scope ? hoveredGroup.y : transform.applyY(inspectedGroup.cy)) + 14,
        }}>
          {inspectedGroup.label} · {inspectedGroup.count} {inspectedGroup.count === 1 ? "person" : "people"}
          {inspectedGroup.totalCount !== inspectedGroup.count && ` positioned of ${inspectedGroup.totalCount}`}
        </div>
      )}
    </div>
  );
}
