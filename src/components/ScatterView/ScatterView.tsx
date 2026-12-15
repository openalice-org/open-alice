import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useCallback,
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
  type SimulationNodeDatum,
  type SimulationLinkDatum,
} from "d3-force";
import { useAppState } from "../../state/AppState";
import { representationFor, isScatterMode } from "../../lib/representation";
import { useScopeHover } from "../../state/scopeHoverContext";
import { isPatentHolder } from "../../lib/patents";
import { panelReserve } from "../ScopePanel/layout";
import { matchesPersonSearch } from "../../lib/people";
import type { Collaborations, Dataset, Person, PatentLinks } from "../../types";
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

// The three unordered domain pairs, each already in the same canonical
// DOMAIN_ORDER boundaryPairOf returns — so `${a}-${b}` is a stable id both
// here (building the zebra <pattern> defs) and at each point's fill lookup.
const BOUNDARY_PAIRS: [DomainKey, DomainKey][] = [
  ["sensing", "communication"],
  ["sensing", "computing"],
  ["communication", "computing"],
];

// Time-window preset swap, staged so each movement can be read on its own:
// 1) leaving dots fade out, 2) the rest glide to their new spots, 3) joining
// dots grow in. Keep in step with the .staged rules in ScatterView.css; the
// total is how long leaving circles stay mounted.
const WINDOW_SWAP_MS = 1750;

/** A point's size and shade follow the researcher's corpus h-index (their influence within this corpus). */
function influenceOf(p: Person): number {
  return p.quantum_h_index ?? p.h_index ?? 0;
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

// The patent filter is staged so each movement reads on its own. Turning it
// on: everyone without a patent fades out, then the patents grow out of their
// holders. Turning it off: the patents fold back into their holders, then the
// others return. Each stage lasts this long.
const PATENT_STAGE_MS = 420;
type PatentStage = "off" | "hiding" | "on" | "retracting";

// Ungrouping (primary-domain clusters back to the triangle) flies each dot
// from its place in its group to its triangle position; this covers the flight.
const UNGROUP_MS = 750;

// Cluster foci sit partway from the triangle's centroid to each corner
// (0 = all three at the centroid, 1 = at the corner), so the three groups
// gather nearer the middle of the plot instead of hugging its edges.
const CLUSTER_FOCUS_T = 0.4;


export default function ScatterView({ dataset, people, patentLinks, collaborations, knownPersonIds }: ScatterViewProps) {
  const { state, dispatch } = useAppState();
  const { id: inspectedId, source: inspectedFrom, setHover } = useScopeHover();
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);

  const [size, setSize] = useState({ width: 1200, height: 800 });
  const [transform, setTransform] = useState<ZoomTransform>(zoomIdentity);
  const [hoverScreen, setHoverScreen] = useState<{ x: number; y: number } | null>(null);
  const [hoveredPatent, setHoveredPatent] = useState<{ id: string; text: string; x: number; y: number } | null>(null);

  // A person is inspected from here (hovering their node) or from the scope
  // panel (hovering their row). Either way their node is highlighted; only a
  // hover that started here gets a tooltip at the pointer.
  const hoveredId = inspectedId;
  const hoverFromHere = inspectedFrom === "view";
  const inspectPerson = useCallback(
    (id: string | null, screen: { x: number; y: number } | null) => {
      setHover(id, "view");
      setHoverScreen(screen);
    },
    [setHover],
  );

  const representation = representationFor(state.mapMode, state.scope, state.groupByPrimary);
  const filterHolders = state.patentHolders && isScatterMode(state.mapMode);
  // The population every representation is drawn from. The coordinate frame
  // (xScale/yScale below) stays on the full cohort, so filtering never moves
  // the people who remain.
  const population = useMemo(() => (filterHolders ? people.filter(isPatentHolder) : people), [filterHolders, people]);

  // ---- Time-window enter/exit. Changing the preset narrows or widens
  // `people`; without this, circles for people who drop out unmount in the
  // same commit that the axes rescale, so only the survivors glide and the
  // rest vanish. Diffed DURING render (not in an effect) so the leaving
  // circles are never unmounted: they stay in the tree under the same key,
  // glide with the rescale while fading/shrinking, then are dropped by the
  // timer below. Scope changes are excluded.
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
    if (animate && hoveredId != null && hoverFromHere && !nextIds.has(hoveredId)) inspectPerson(null, null);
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
    // change size from things other than the browser window resizing, and a
    // stale `size` desyncs the domains triangle/labels from the viewport.
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width, height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The plot keeps clear of the scope panel, open or folded, so folding never
  // moves anything behind it.
  const plotRight = size.width - panelReserve();

  const { xScale, yScale } = useMemo(() => {
    const xDom = Math.max(0.2, max(people, (d) => Math.abs(d.x)) ?? 1) * 1.12;
    const yDom = Math.max(0.2, max(people, (d) => Math.abs(d.y)) ?? 1) * 1.12;
    return {
      xScale: scaleLinear().domain([-xDom, xDom]).range([MARGIN, plotRight - MARGIN]),
      yScale: scaleLinear().domain([-yDom, yDom]).range([size.height - MARGIN, MARGIN]),
    };
  }, [people, size.height, plotRight]);

  const triX = useCallback((u: number) => MARGIN + u * (plotRight - 2 * MARGIN), [plotRight]);
  const triY = useCallback((v: number) => MARGIN + v * (size.height - 2 * MARGIN), [size.height]);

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
      // point — cartesian only, and only the plotted position.
      if (state.mapMode === "cartesian" && isQuantumOnly(p)) {
        const { dx, dy } = jitterOffsetsOf(p.id);
        return { cx: xScale(p.x + dx), cy: yScale(p.y + dy) };
      }
      return { cx: xScale(p.x), cy: yScale(p.y) };
    },
    [state.mapMode, xScale, yScale, triX, triY],
  );

  const { radiusScale, intensityScale } = useMemo(() => {
    const domainMax = max(people, influenceOf) || 1;
    const radius = scaleSqrt().domain([0, domainMax]).range([3, 15]);
    const intensity = scaleLinear().domain([0, domainMax]).range([0.35, 1]);
    return {
      radiusScale: (p: Person) => radius(influenceOf(p)),
      intensityScale: (p: Person) => intensity(influenceOf(p)),
    };
  }, [people]);

  // ---- Box plots: Axes over a whole region.
  const boxplotActive = representation === "boxplot";
  const boxBins = useMemo(() => {
    if (!boxplotActive) return null;
    const horiz = state.boxOrient === "h";
    const binCount = horiz ? BOX_ROWS : BOX_COLS;
    const scale = horiz ? yScale : xScale;
    const dom = scale.domain();
    const binDomain: [number, number] = [dom[0], dom[1]];
    const binValueOf = horiz ? (p: Person) => p.y : (p: Person) => p.x;
    const summaryValueOf = horiz ? (p: Person) => p.x : (p: Person) => p.y;
    return computeBoxBins(population, binValueOf, summaryValueOf, binDomain, binCount);
  }, [boxplotActive, state.boxOrient, population, xScale, yScale]);

  // ---- Hex density: Domains over a whole region. Bins every person's
  // projected position, so it follows the ternary projection.
  const hexActive = representation === "hexdensity";
  const hexLayer = useMemo(() => {
    if (!hexActive) return null;
    const r = hexRadius(plotRight - 2 * MARGIN);
    const items = population.filter(hasShares).map((p) => {
      const { cx, cy } = projectOf(p);
      return { cx, cy, colorRgb: cssRgbToTuple(domainColorOf(p)) as [number, number, number] };
    });
    const cells = hexbinCells(items, r);
    const maxCount = max(cells, (c) => c.count) ?? 1;
    return { cells, maxCount, path: hexagonPath(r) };
  }, [hexActive, population, projectOf, plotRight]);

  // ---- Primary-domain groups: Domains at a university, when grouped. Each
  // person takes their primary domain's solid colour and is force-packed into
  // one of three loose groups, one per triangle corner.
  const clustersActive = representation === "clusters";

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

  const clusterFoci = useMemo<Record<DomainKey, { x: number; y: number }>>(() => {
    const toward = (c: { x: number; y: number }) => ({
      x: vennCentroid.x + (c.x - vennCentroid.x) * CLUSTER_FOCUS_T,
      y: vennCentroid.y + (c.y - vennCentroid.y) * CLUSTER_FOCUS_T,
    });
    return {
      sensing: toward(vennCenters.sensing),
      communication: toward(vennCenters.communication),
      computing: toward(vennCenters.computing),
    };
  }, [vennCenters, vennCentroid]);

  // Domain names sit just outside their triangle corner; once people are
  // grouped by primary domain they move onto their group instead.
  const domainLabelPos = useMemo(() => {
    const OFFSET = 20;
    return (["sensing", "communication", "computing"] as const).map((key) => {
      if (clustersActive) return { key, label: key.toUpperCase(), x: clusterFoci[key].x, y: clusterFoci[key].y };
      const c = vennCenters[key];
      const dx = c.x - vennCentroid.x;
      const dy = c.y - vennCentroid.y;
      const len = Math.hypot(dx, dy) || 1;
      return { key, label: key.toUpperCase(), x: c.x + (dx / len) * OFFSET, y: c.y + (dy / len) * OFFSET };
    });
  }, [clustersActive, clusterFoci, vennCenters, vennCentroid]);

  // The sim-start effect below is keyed narrowly; it reads the current
  // projection and radius scale through this ref.
  interface ClusterSeed {
    people: Person[];
    projectOf: (p: Person) => { cx: number; cy: number };
    radiusScale: (p: Person) => number;
    foci: Record<DomainKey, { x: number; y: number }>;
    centroid: { x: number; y: number };
  }
  const clusterSeedRef = useRef<ClusterSeed>({ people: population, projectOf, radiusScale, foci: clusterFoci, centroid: vennCentroid });
  useEffect(() => {
    clusterSeedRef.current = { people: population, projectOf, radiusScale, foci: clusterFoci, centroid: vennCentroid };
  });

  interface ClusterNode extends SimulationNodeDatum {
    id: string;
    r: number;
    dominantDomain: DomainKey;
    // Someone straddling two domains (see boundaryPairOf) settles between both groups.
    boundaryPair: [DomainKey, DomainKey] | null;
  }

  const [clusterPositions, setClusterPositions] = useState<Map<string, { x: number; y: number }> | null>(null);

  useEffect(() => {
    if (!clustersActive) {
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
    const { foci, centroid } = seed;
    const focusOf = (n: ClusterNode): { x: number; y: number } => {
      if (n.boundaryPair) {
        const [a, b] = n.boundaryPair;
        return { x: (foci[a].x + foci[b].x) / 2, y: (foci[a].y + foci[b].y) / 2 };
      }
      return foci[n.dominantDomain];
    };
    const publishPositions = () => {
      setClusterPositions(new Map(nodes.map((n) => [n.id, { x: n.x ?? 0, y: n.y ?? 0 }])));
    };
    const sim = forceSimulation<ClusterNode>(nodes)
      .alpha(0.7)
      .alphaDecay(0.05)
      .velocityDecay(0.62)
      .force("x", forceX<ClusterNode>((n) => focusOf(n).x).strength(0.12))
      .force("y", forceY<ClusterNode>((n) => focusOf(n).y).strength(0.12))
      // centring pull kept weaker than the domain foci so the three groups survive
      .force("cx", forceX<ClusterNode>(() => centroid.x).strength(0.03))
      .force("cy", forceY<ClusterNode>(() => centroid.y).strength(0.03))
      .force("charge", forceManyBody<ClusterNode>().strength(-3))
      .force("collide", forceCollide<ClusterNode>((n) => n.r + 1.5).strength(0.85).iterations(2))
      .stop();
    if (prefersReducedMotion()) {
      sim.tick(300);
      publishPositions();
      return;
    }
    // A few silent ticks so the first frame is not a jumbled overlap.
    for (let i = 0; i < 12; i++) sim.tick();
    publishPositions();
    sim.on("tick", publishPositions);
    sim.restart();
    return () => {
      sim.stop();
    };
    // size: the foci are baked into the forces, so a resize restarts the sim.
  }, [clustersActive, population, plotRight, size.height]);

  // ---- Ungrouping: when the groups dissolve back into the triangle, each dot
  // starts from where it stood in its group and flies to its triangle spot.
  const lastClusterPositions = useRef<Map<string, { x: number; y: number }> | null>(null);
  useEffect(() => {
    if (clusterPositions) lastClusterPositions.current = clusterPositions;
  });
  const [ungroup, setUngroup] = useState<{ from: Map<string, { x: number; y: number }>; flipped: boolean } | null>(null);
  const previousRepresentation = useRef(representation);
  useLayoutEffect(() => {
    const before = previousRepresentation.current;
    previousRepresentation.current = representation;
    if (before === "clusters" && representation === "points" && lastClusterPositions.current && !prefersReducedMotion()) {
      setUngroup({ from: lastClusterPositions.current, flipped: false });
    }
  }, [representation]);
  useEffect(() => {
    if (!ungroup) return;
    if (!ungroup.flipped) {
      // Paint the start positions first, then hand over the end positions on
      // the next frame so the CSS transition has something to run from.
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setUngroup((u) => (u ? { ...u, flipped: true } : u)));
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    }
    const t = window.setTimeout(() => setUngroup(null), UNGROUP_MS);
    return () => window.clearTimeout(t);
  }, [ungroup]);

  // ---- Patent satellites: with the patent filter on and people drawn one dot
  // each, every holder keeps their spot and their patents orbit them. A
  // patent shared by two holders on screen is one node linked to both. A
  // holder with a patent count but no matched records gets that many unlinked
  // nodes instead (the current export has counts only; see Person.patents).
  const wantSatellites = filterHolders && representation === "points";
  const [patentStage, setPatentStage] = useState<PatentStage>(wantSatellites ? "on" : "off");
  useEffect(() => {
    if (wantSatellites && (patentStage === "off" || patentStage === "retracting")) setPatentStage("hiding");
    else if (!wantSatellites && (patentStage === "on" || patentStage === "hiding")) {
      // Leaving the per-person representation altogether (e.g. out to a
      // region's box plots): nothing to retract into, so stop at once.
      setPatentStage(representation === "points" ? "retracting" : "off");
    }
  }, [wantSatellites, patentStage, representation]);
  useEffect(() => {
    if (patentStage !== "hiding" && patentStage !== "retracting") return;
    const t = window.setTimeout(
      () => setPatentStage((s) => (s === "hiding" ? "on" : s === "retracting" ? "off" : s)),
      prefersReducedMotion() ? 0 : PATENT_STAGE_MS,
    );
    return () => window.clearTimeout(t);
  }, [patentStage]);
  // Everyone without a patent is out of the picture from the first stage on
  // to the last stage off.
  const holdersOnly = patentStage !== "off";

  const holders = useMemo(
    () =>
      patentStage === "on" || patentStage === "retracting"
        ? people.filter((p) => isPatentHolder(p) && (state.mapMode !== "domains" || hasShares(p)))
        : [],
    [patentStage, people, state.mapMode],
  );
  const holderPositions = useMemo(() => new Map(holders.map((p) => [p.id, projectOf(p)])), [holders, projectOf]);
  const holderNames = useMemo(() => new Map(holders.map((p) => [p.id, p.name])), [holders]);

  interface PatentSimNode extends SimulationNodeDatum {
    id: string;
    kind: "person" | "patent";
    owner?: string;
    title?: string;
    link?: string;
    /** Counted patents only: this dot's place among its holder's count. */
    tally?: { index: number; of: number };
  }
  interface PatentGraphMeta {
    /** `record` patents come from the export's patent records; the others only
     * stand for a holder's patent count and carry no title, number or date. */
    patents: { id: string; owner: string; record: boolean; title?: string; link?: string; tally?: { index: number; of: number } }[];
    links: { source: string; target: string }[];
  }

  const patentSeedRef = useRef({ holders, projectOf });
  useEffect(() => {
    patentSeedRef.current = { holders, projectOf };
  });

  const [patentPositions, setPatentPositions] = useState<Map<string, { x: number; y: number }> | null>(null);
  const [patentGraph, setPatentGraph] = useState<PatentGraphMeta | null>(null);
  const satellitesRunning = patentStage === "on";

  useEffect(() => {
    if (patentStage === "off") {
      setPatentPositions(null);
      setPatentGraph(null);
    }
  }, [patentStage]);

  useEffect(() => {
    if (!satellitesRunning) return;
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
            patentById.set(nodeId, { id: nodeId, kind: "patent", owner: p.id, title: pt.title, link: pt.link, x: anchor.x, y: anchor.y });
          }
          links.push({ source: nodeId, target: p.id });
        });
      } else {
        const count = p.total_patents || 0;
        for (let i = 0; i < count; i++) {
          const nodeId = `pat-${p.id}-${i}`;
          patentById.set(nodeId, { id: nodeId, kind: "patent", owner: p.id, tally: { index: i + 1, of: count }, x: anchor.x, y: anchor.y });
          links.push({ source: nodeId, target: p.id });
        }
      }
    });
    const patentNodes = Array.from(patentById.values());
    const publish = () => setPatentPositions(new Map(patentNodes.map((n) => [n.id, { x: n.x ?? 0, y: n.y ?? 0 }])));
    setPatentGraph({
      patents: patentNodes.map((n) => ({ id: n.id, owner: n.owner!, record: !n.tally, title: n.title, link: n.link, tally: n.tally })),
      links,
    });
    // forceLink replaces each link's string ends with node objects in place;
    // it gets its own copies so `links` above keeps plain ids for lookups.
    const simLinks = links.map((l) => ({ ...l }));
    const sim = forceSimulation<PatentSimNode>(peopleNodes.concat(patentNodes))
      .force("link", forceLink<PatentSimNode, SimulationLinkDatum<PatentSimNode>>(simLinks).id((n) => n.id).distance(24).strength(0.6))
      .force("charge", forceManyBody<PatentSimNode>().strength(-16))
      .force("collide", forceCollide<PatentSimNode>((n) => (n.kind === "patent" ? 5 : 2)).strength(0.9))
      .stop();
    if (prefersReducedMotion()) {
      sim.tick(300);
      publish();
      return;
    }
    // No silent warm-up here: the satellites are meant to be seen moving out of their holders.
    publish();
    sim.on("tick", publish);
    sim.restart();
    return () => {
      sim.stop();
    };
    // size: holders' pinned fx/fy are baked in at creation, so a resize restarts the sim.
  }, [satellitesRunning, holders, plotRight, size.height]);

  // Pinning a person (a click) keeps their satellites highlighted, exactly
  // when you would want to inspect them at leisure.
  const highlightedHolderId = state.pinnedPersonId ?? hoveredId;

  // Which holders a given patent is linked to — hovering a person greys out
  // every patent not in their own set.
  const patentOwners = useMemo(() => {
    const m = new Map<string, Set<string>>();
    patentGraph?.links.forEach((l) => {
      const set = m.get(l.source) ?? new Set<string>();
      set.add(l.target);
      m.set(l.source, set);
    });
    return m;
  }, [patentGraph]);

  // While grouped, the sim owns each position; interaction targets (pin and
  // zoom) read from it too so they match what is on screen.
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

  const showPoints = representation === "points";
  // Leaving dots must keep their place in the DOM: React moves a keyed node that
  // changes position, and moving an SVG node cancels its running CSS transition,
  // so a leaving dot appended at the end would vanish instead of fading. Merge
  // them back in dataset order (the order `people` already has).
  const datasetOrder = useMemo(() => new Map(dataset.people.map((p, i) => [p.id, i])), [dataset.people]);
  const pointLayer = useMemo(
    () =>
      leavingPeople.length === 0
        ? people
        : [...people, ...leavingPeople].sort((a, b) => (datasetOrder.get(a.id) ?? 0) - (datasetOrder.get(b.id) ?? 0)),
    [people, leavingPeople, datasetOrder],
  );

  // ---- Box orientation: hovering or focusing a box offers a control that
  // turns the bins the other way (rows <-> columns).
  const [boxControl, setBoxControl] = useState<number | null>(null);
  const boxControlTimer = useRef(0);
  const showBoxControl = (index: number) => {
    window.clearTimeout(boxControlTimer.current);
    setBoxControl(index);
  };
  const hideBoxControlSoon = () => {
    window.clearTimeout(boxControlTimer.current);
    boxControlTimer.current = window.setTimeout(() => setBoxControl(null), 220);
  };
  useEffect(() => () => window.clearTimeout(boxControlTimer.current), []);
  const toggleBoxOrient = () => dispatch({ type: "SET_BOX_ORIENT", orient: state.boxOrient === "h" ? "v" : "h" });
  useEffect(() => {
    if (!boxplotActive) setBoxControl(null);
  }, [boxplotActive]);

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
    () => (hoveredId && hoverFromHere ? people.find((p) => p.id === hoveredId) : null),
    [people, hoveredId, hoverFromHere],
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
    // Centre on the space left of the scope panel, not on the whole canvas.
    const tx = Math.max(320, plotRight) / 2 - cx * k;
    const ty = size.height / 2 - cy * k;
    select(svgRef.current)
      .transition()
      .duration(prefersReducedMotion() ? 0 : 500)
      .call(zoomRef.current.transform, zoomIdentity.translate(tx, ty).scale(k));
  }

  // The scope panel (a row click) or a collaborator link asks the view to pin
  // and zoom to a person, once they are in view.
  useEffect(() => {
    if (!state.focusPersonId) return;
    const p = population.find((pp) => pp.id === state.focusPersonId);
    if (!p) return;
    pinAndZoom(p);
    dispatch({ type: "REQUEST_FOCUS", id: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.focusPersonId, population]);

  const ax = dataset.meta.axes;
  const searchActive = state.search.trim() !== "";

  const pointHandlers = (p: Person) => ({
    onMouseEnter: (e: React.MouseEvent) => inspectPerson(p.id, { x: e.clientX, y: e.clientY }),
    onMouseMove: (e: React.MouseEvent) => setHoverScreen({ x: e.clientX, y: e.clientY }),
    onMouseLeave: () => inspectPerson(null, null),
    onClick: (e: React.MouseEvent) => {
      e.stopPropagation();
      pinAndZoom(p);
    },
  });

  const boxControlGeom = (() => {
    if (boxControl == null || !boxBins) return null;
    const bin = boxBins[boxControl];
    if (!bin) return null;
    const g = boxGeom(bin, state.boxOrient === "h", xScale, yScale);
    const [x, y] = transform.apply([g.rectX + g.rectW, g.rectY]);
    return { x, y };
  })();

  return (
    <div className="scatter-view" ref={containerRef} data-representation={representation}>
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
              <line className="axis-cross" x1={MARGIN} x2={plotRight - MARGIN} y1={yScale(0)} y2={yScale(0)} />
              <line className="axis-cross" x1={xScale(0)} x2={xScale(0)} y1={MARGIN} y2={size.height - MARGIN} />
            </g>
          ) : (
            // The triangle fades away while people are grouped by primary domain.
            <g className="chrome tri-chrome" data-hidden={clustersActive || undefined}>
              <polygon
                className="tri-edge"
                points={`${vennCenters.sensing.x},${vennCenters.sensing.y} ${vennCenters.communication.x},${vennCenters.communication.y} ${vennCenters.computing.x},${vennCenters.computing.y}`}
              />
              <line className="axis-cross" x1={vennCentroid.x} y1={vennCentroid.y} x2={vennCenters.sensing.x} y2={vennCenters.sensing.y} />
              <line className="axis-cross" x1={vennCentroid.x} y1={vennCentroid.y} x2={vennCenters.communication.x} y2={vennCenters.communication.y} />
              <line className="axis-cross" x1={vennCentroid.x} y1={vennCentroid.y} x2={vennCenters.computing.x} y2={vennCenters.computing.y} />
            </g>
          )}

          {/* Behind every circle, so the lines never draw over a person. */}
          {patentGraph && patentPositions && (
            <g className="patent-links" data-retracting={patentStage === "retracting" || undefined}>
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

          {showPoints &&
            pointLayer.map((p) => {
              const leaving = leavingPeople.includes(p);
              const { cx: realCx, cy: realCy } = projectOf(p);
              const groupedAt = ungroup && !ungroup.flipped ? ungroup.from.get(p.id) : undefined;
              const cx = groupedAt?.x ?? realCx;
              const cy = groupedAt?.y ?? realCy;
              const r = radiusScale(p) * (leaving ? 0.35 : 1);
              // In Domains, someone without domain shares has nowhere to sit:
              // they stay mounted at their Axes spot but faded out, so switching
              // views reads as a flight and fade rather than a jump cut.
              const hiddenInDomains = state.mapMode === "domains" && !hasShares(p);
              const filteredOut = holdersOnly && !isPatentHolder(p);
              const patentHoverDim = hoveredPatent != null && !patentOwners.get(hoveredPatent.id)?.has(p.id);
              const hoverDim = (hoveredId != null && hoveredId !== p.id) || patentHoverDim;
              const searchDim = searchActive && !matchesPersonSearch(p, state.search);
              let opacity = 0.88;
              if (hiddenInDomains || leaving || filteredOut) opacity = 0;
              else if (hoverDim) opacity *= 0.12;
              else if (searchDim) opacity *= 0.22;
              const fill = state.mapMode === "domains" ? domainColorOf(p) : "var(--point)";
              const fillOpacity = state.mapMode === "domains" ? 1 : intensityScale(p);
              const inert = hiddenInDomains || leaving || filteredOut;
              return (
                <circle
                  key={p.id}
                  cx={cx}
                  cy={cy}
                  r={r / transform.k}
                  fill={fill}
                  fillOpacity={fillOpacity}
                  opacity={opacity}
                  style={{ pointerEvents: inert ? "none" : "auto" }}
                  className={
                    "point" +
                    (p.id === state.pinnedPersonId ? " pinned" : "") +
                    (p.id === hoveredId ? " inspected" : "") +
                    (swapActive ? " staged" : "") +
                    (leaving ? " leaving" : "") +
                    (filteredOut ? " filtered" : "") +
                    (groupedAt ? " no-flight" : "") +
                    (enteringIds.has(p.id) ? " entering" : "")
                  }
                  {...pointHandlers(p)}
                />
              );
            })}

          {clustersActive && clusterPositions && (
            <g className="agg-clusters">
              {population.filter(hasShares).map((p) => {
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
                const searchDim = searchActive && !matchesPersonSearch(p, state.search);
                let opacity = 0.88;
                if (hoverDim) opacity *= 0.12;
                else if (searchDim) opacity *= 0.22;
                return (
                  <circle
                    key={p.id}
                    cx={pos.x}
                    cy={pos.y}
                    r={r / transform.k}
                    fill={fill}
                    fillOpacity={1}
                    opacity={opacity}
                    // the sim writes cx/cy every tick, so no CSS position transition here
                    className={"point no-flight" + (p.id === state.pinnedPersonId ? " pinned" : "") + (p.id === hoveredId ? " inspected" : "")}
                    {...pointHandlers(p)}
                  />
                );
              })}
            </g>
          )}

          {patentGraph && patentPositions && (
            <g className="agg-patents" data-retracting={patentStage === "retracting" || undefined}>
              {patentGraph.patents.map((pn) => {
                const owner = holderPositions.get(pn.owner);
                const live = patentPositions.get(pn.id);
                // Retracting: every patent folds back into its holder.
                const pos = patentStage === "retracting" && owner ? { x: owner.cx, y: owner.cy } : live;
                if (!pos) return null;
                const owners = patentOwners.get(pn.id);
                const dim = highlightedHolderId != null && !owners?.has(highlightedHolderId);
                const isHovered = hoveredPatent?.id === pn.id;
                const ownerName = holderNames.get(pn.owner) ?? "this researcher";
                // A record says what it is; a counted dot says it is only a count.
                const text = pn.record
                  ? (pn.title || "Patent record (no title in this export)")
                  : `${pn.tally!.of === 1 ? "The one patent" : `${pn.tally!.index} of ${pn.tally!.of} patents`} counted for ${ownerName}. No record in this export, so no title, number or date.`;
                return (
                  <circle
                    key={pn.id}
                    className={"pat" + (pn.record ? " record" : " counted") + (dim ? " dim" : "") + (isHovered ? " hovered" : "")}
                    cx={pos.x}
                    cy={pos.y}
                    r={(isHovered ? 5.5 : 3.5) / transform.k}
                    strokeWidth={(pn.record ? 1 : 1.2) / transform.k}
                    onMouseEnter={(e) => setHoveredPatent({ id: pn.id, text, x: e.clientX, y: e.clientY })}
                    onMouseMove={(e) => setHoveredPatent((h) => (h ? { ...h, x: e.clientX, y: e.clientY } : h))}
                    onMouseLeave={() => setHoveredPatent(null)}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (pn.link) window.open(pn.link, "_blank", "noopener,noreferrer");
                    }}
                  />
                );
              })}
            </g>
          )}

          {boxBins && (
            <g className="agg-boxplot">
              {boxBins.map((bin) => {
                if (!bin) return null;
                const g = boxGeom(bin, state.boxOrient === "h", xScale, yScale);
                return (
                  <g
                    key={`${state.boxOrient}-${bin.index}`}
                    className="box"
                    data-active={boxControl === bin.index || undefined}
                    tabIndex={0}
                    role="group"
                    aria-label={`Box ${bin.index + 1}. Press Enter to turn the boxes ${state.boxOrient === "h" ? "into columns" : "into rows"}.`}
                    onMouseEnter={() => showBoxControl(bin.index)}
                    onMouseLeave={hideBoxControlSoon}
                    onFocus={() => showBoxControl(bin.index)}
                    onBlur={hideBoxControlSoon}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        toggleBoxOrient();
                      }
                    }}
                  >
                    <line className="box-whisker" x1={g.whiskerLoX1} y1={g.whiskerLoY1} x2={g.whiskerLoX2} y2={g.whiskerLoY2} strokeWidth={1 / transform.k} />
                    <line className="box-whisker" x1={g.whiskerHiX1} y1={g.whiskerHiY1} x2={g.whiskerHiX2} y2={g.whiskerHiY2} strokeWidth={1 / transform.k} />
                    <line className="box-whisker" x1={g.capLoX1} y1={g.capLoY1} x2={g.capLoX2} y2={g.capLoY2} strokeWidth={1 / transform.k} />
                    <line className="box-whisker" x1={g.capHiX1} y1={g.capHiY1} x2={g.capHiX2} y2={g.capHiY2} strokeWidth={1 / transform.k} />
                    <rect className="box-rect" x={g.rectX} y={g.rectY} width={g.rectW} height={g.rectH} rx={3} strokeWidth={1 / transform.k} />
                    <line className="box-median" x1={g.medianX1} y1={g.medianY1} x2={g.medianX2} y2={g.medianY2} strokeWidth={2 / transform.k} />
                    {g.outliers.map((o, i) => (
                      <circle key={i} className="box-outlier" cx={o.x} cy={o.y} r={2.2 / transform.k} />
                    ))}
                  </g>
                );
              })}
            </g>
          )}

          {hexLayer && (
            <g className="agg-hex">
              {hexLayer.cells.map((c) => (
                <path
                  key={c.id}
                  className="hex"
                  d={hexLayer.path}
                  transform={`translate(${c.x},${c.y})`}
                  fill={`rgb(${Math.round(c.sumR / c.count)}, ${Math.round(c.sumG / c.count)}, ${Math.round(c.sumB / c.count)})`}
                  fillOpacity={hexAlpha(c.count, hexLayer.maxCount)}
                  strokeWidth={1 / transform.k}
                />
              ))}
            </g>
          )}
        </g>
      </svg>

      {boxControlGeom && (
        <button
          type="button"
          className="box-orient"
          style={{ left: boxControlGeom.x, top: boxControlGeom.y }}
          onMouseEnter={() => window.clearTimeout(boxControlTimer.current)}
          onMouseLeave={hideBoxControlSoon}
          onClick={toggleBoxOrient}
          tabIndex={-1}
        >
          {state.boxOrient === "h" ? "Turn into columns" : "Turn into rows"}
        </button>
      )}

      {state.mapMode === "cartesian" && (
        <div className="pole-labels" style={{ right: size.width - plotRight }}>
          <div className="pole pole-top">{ax.y.pos.toUpperCase()}</div>
          <div className="pole pole-bottom">{ax.y.neg.toUpperCase()}</div>
          <div className="pole pole-left">{ax.x.neg.toUpperCase()}</div>
          <div className="pole pole-right">{ax.x.pos.toUpperCase()}</div>
        </div>
      )}
      {state.mapMode === "domains" && (
        <div className="pole-labels">
          {domainLabelPos.map((p) => (
            <div
              key={p.key}
              className={"pole pole-tri" + (clustersActive ? " grouped" : "")}
              style={{ left: p.x, top: p.y }}
            >
              {p.label}
            </div>
          ))}
        </div>
      )}

      {clustersActive && (
        <div className="domain-legend">
          <div className="legend-head">Grouped by primary domain</div>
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
              Near tie
            </span>
          </div>
        </div>
      )}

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

      {patentGraph && patentStage === "on" && (
        <PatentKey
          records={patentGraph.patents.some((pn) => pn.record)}
          counted={patentGraph.patents.some((pn) => !pn.record)}
          windowed={state.timeWindow !== "all"}
        />
      )}

      {hoveredPatent && (
        <div className="pat-tooltip" style={{ left: hoveredPatent.x + 14, top: hoveredPatent.y + 14 }}>
          {hoveredPatent.text}
        </div>
      )}
    </div>
  );
}

/**
 * What the patent dots are, said where they are seen: a filled dot is a patent
 * record, a ring only one patent of a holder's count (the current export has
 * counts, not records). The period picks researchers; patents of any year count.
 */
function PatentKey({ records, counted, windowed }: { records: boolean; counted: boolean; windowed: boolean }) {
  return (
    <div className="domain-legend patent-key" role="note">
      <div className="legend-head">Patents</div>
      <div className="legend-swatches">
        {records && (
          <span className="legend-row">
            <i className="legend-swatch patent-swatch record" />
            One patent record
          </span>
        )}
        {counted && (
          <span className="legend-row">
            <i className="legend-swatch patent-swatch counted" />
            One patent of a holder&rsquo;s count, no record
          </span>
        )}
      </div>
      {windowed && <div className="patent-key-note">The period selects researchers; their patents from any year count.</div>}
    </div>
  );
}
