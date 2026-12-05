import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { geoMercator, geoPath as d3GeoPath, geoCentroid } from "d3-geo";
import { scaleSqrt, scalePow } from "d3-scale";
import { mean, sum } from "d3-array";
import { pie as d3Pie, arc as d3Arc } from "d3-shape";
import { useAppState } from "../../state/AppState";
import type { DomainShares, GeoSizeMetric, Person, PaperCounts } from "../../types";
import { COUNTRY_LABELS, COUNTRY_ORDER, NORDICS_SCOPE, labelForScope, universityCountryMap } from "../../lib/institutions";
import { UNI_GEO } from "../../lib/uniGeo";
import { CITY_COUNTRY, CITY_FAN, CITY_UNIS } from "../../lib/cityGeo";
import { DOMAIN_LABELS, DOMAIN_ORDER, DOMAIN_SHADES, aggregateGeo, type GeoAggregate } from "../../lib/geoAggregate";
import { dominantDomainOf, DOMAIN_COLORS_VIVID } from "../../lib/ternary";
import nordicsGeoRaw from "../../data/nordicsGeo.json";
import { fmtInt } from "../../lib/format";
import { timeWindowCutoff } from "../../lib/people";
import { AnimatedCount, DOMAIN_CHANGE_MS, DOMAIN_CHANGE_EASING } from "./AnimatedCount";
import { LandingCountryRanking } from "./LandingCountryRanking";
import { usePieGeometry } from "./usePieGeometry";
import { TIME_PIE_MS, useTimeWindowReveal } from "./useTimeWindowReveal";
import "./GeoView.css";
import "./LandingSketch.css";

// Stable tie order and country-detail order; landing sections rank by the
// selected measure. DOMAIN_ORDER independently fixes the pie slice order.
const PANEL_DOMAIN_ORDER: (keyof DomainShares)[] = ["sensing", "communication", "computing"];

function hexToRgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function hexToHsl(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return [h, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  let r: number, g: number, b: number;
  if (s === 0) {
    r = g = b = l;
  } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }
  const toHex = (v: number) =>
    Math.round(v * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/** Rank-fades a domain colour toward paler/lighter as `rank` (0 = top) grows,
 * a very slight secondary cue alongside size: rank 0 stays the full vivid
 * colour, the last-ranked node reads slightly desaturated and brighter.
 * Deliberately subtle — capped at a 30% saturation cut / 18% lightness lift. */
function rankFadeColor(hex: string, rank: number, total: number): string {
  if (total <= 1) return hex;
  const t = Math.min(1, Math.max(0, rank / (total - 1)));
  const [h, s, l] = hexToHsl(hex);
  const newS = s * (1 - t * 0.3);
  const newL = l + (1 - l) * t * 0.18;
  return hslToHex(h, newS, newL);
}

// Real Nordic country outlines (Natural Earth 1:50m, simplified), ported
// verbatim from SPRINT 13's NORDICS_GEO. One GeoJSON Polygon/MultiPolygon per
// country code.
type GeoGeometry = { type: string; coordinates: unknown };
const NORDICS_GEO = nordicsGeoRaw as Record<string, GeoGeometry>;

const VIEW_W = 1000;
const VIEW_H = 700;
const MARGIN_X = 90;
const MARGIN_Y = 60;
// Zooming between the Nordics and a country: how long the whole choreography takes. It is handed to the
// stylesheet as --geo-ms, so GeoView.css follows it.
const GEO_ZOOM_MS = 1200;

/** A Mercator fit as plain numbers: screen = translate + scale * unitProjection(point). */
interface ViewXform {
  k: number;
  tx: number;
  ty: number;
}
interface SceneSnapshot {
  key: string;
  scene: ReactNode;
  view: ViewXform;
}

const pie = d3Pie<number>().sort(null);

interface GeoViewProps {
  people: Person[];
  paperCounts: PaperCounts | null;
}

interface HoverCard {
  x: number;
  y: number;
  title: string;
  agg: GeoAggregate;
}

interface UniNode {
  name: string;
  agg: GeoAggregate;
  r: number;
  tx: number;
  ty: number;
}

interface CityGroup {
  city: string;
  x: number;
  y: number;
  r: number;
  members: UniNode[];
}

// Near-white "faded out" fill for a pie slice's non-hovered siblings in the
// aid panel — close to --paper-deep so it reads as receding into the page
// rather than just dimming.
const PANEL_DIM_FILL = "#e6e5de";

// A map university's resting glyph colour — plain grey, matching
// PieGlyph's own zero-data fallback (.geo-pie-fallback) — until a domain
// section is hovered in the aid panel, when it takes that domain's colour.
const GEO_UNI_GRAY = "#5f5f58";

/** Reads whichever magnitude the Geo config's "size by" option currently
 * picks (Papers/Authors/Citations) off a node's aggregate — the single
 * accessor every radius scale below sizes its nodes from, so switching the
 * config restyles the whole map instead of one level of it. */
function primaryDomainCounts(members: Person[]): DomainShares {
  const counts: DomainShares = { sensing: 0, communication: 0, computing: 0 };
  members.forEach(person => {
    const domain = dominantDomainOf(person);
    if (domain) counts[domain]++;
  });
  return counts;
}

function sizeMetricValue(agg: GeoAggregate, metric: GeoSizeMetric): number {
  switch (metric) {
    case "people":
      return agg.people;
    case "citations":
      return agg.citations;
    default:
      return agg.papers;
  }
}

/** One node's glyph: a domain-share pie (computing/communication/sensing),
 * or a flat grey circle when none of its members have domain shares yet.
 * Two distinct modes, switched on whether `highlight` is passed at all:
 * - `highlight` omitted (map usage): plain `colors[k]` fill always — the
 *   map's own achromatic GEO_SHADES by default (deliberately quiet, see
 *   DOMAIN_SHADES's own comment).
 * - `highlight` passed, even as null (aid-panel usage): every slice stays
 *   `colors[k]` (grayscale via DOMAIN_SHADES) at rest and when it's itself
 *   the hovered one; once a domain section is hovered, only the OTHER
 *   slices crossfade to PANEL_DIM_FILL — set via `style` (not the `fill`
 *   attribute) so the CSS transition below actually animates it instead of
 *   snapping. */
function PieGlyph({
  r,
  agg,
  highlight,
  colors = DOMAIN_SHADES,
  slicesKey = "slices",
  animateGeometry = false,
  geometryDuration = DOMAIN_CHANGE_MS,
  onSliceHover,
  onSliceLeave,
  onSliceSelect,
}: {
  r: number;
  agg: GeoAggregate;
  highlight?: keyof DomainShares | null;
  colors?: Record<keyof DomainShares, string>;
  /** Which per-domain breakdown to draw from — `slices` (papers, the map's
   * own default) or `citationSlices` (aid-panel overview when Geo is sized
   * by citations). */
  slicesKey?: "slices" | "citationSlices";
  animateGeometry?: boolean;
  geometryDuration?: number;
  /** Only wired up for the aid panel's own overview pie — hovering a slice
   * there should trigger the exact same highlight as hovering its row below
   * (see the aid-domain list). The map's per-country/university glyphs never
   * pass these, so their slices stay non-interactive. */
  onSliceHover?: (k: keyof DomainShares) => void;
  onSliceLeave?: () => void;
  onSliceSelect?: (k: keyof DomainShares) => void;
}) {
  const { r: drawnR, slices } = usePieGeometry(r, agg[slicesKey], animateGeometry, geometryDuration);
  const total = DOMAIN_ORDER.reduce((s, k) => s + slices[k], 0);
  if (total <= 0) return <circle r={drawnR} className="geo-pie-fallback" />;
  const arcGen = d3Arc<{ value: number }>().innerRadius(0).outerRadius(drawnR);
  const arcs = pie(DOMAIN_ORDER.map((k) => slices[k]));
  return (
    <>
      {arcs.map((a, i) => {
        const k = DOMAIN_ORDER[i];
        const fill = highlight == null ? colors[k] : highlight === k ? DOMAIN_COLORS_VIVID[k] : PANEL_DIM_FILL;
        return (
          <path
            key={k}
            d={arcGen(a) ?? undefined}
            className={highlight !== undefined ? "pie-slice-transition" : undefined}
            style={{ fill, cursor: onSliceHover ? "pointer" : undefined }}
            onMouseEnter={onSliceHover ? () => onSliceHover(k) : undefined}
            onMouseLeave={onSliceLeave}
            onClick={onSliceSelect ? () => onSliceSelect(k) : undefined}
          />
        );
      })}

    </>
  );
}

/** A resting grey circle that crossfades to `PieGlyph`'s domain-mix pie when
 * `showPie` is true — both stay mounted at once (opacity-only crossfade),
 * shared between CityNode's universities and the Nordics-wide country
 * nodes below so both levels get the same hover behaviour. */
function GeoGlyph({
  r,
  displayR,
  agg,
  showPie,
  circleFill,
  colors = DOMAIN_SHADES,
  animateGeometry = false,
  timeTurning = false,
}: {
  r: number;
  displayR: number;
  agg: GeoAggregate;
  showPie: boolean;
  circleFill: string;
  colors?: Record<keyof DomainShares, string>;
  animateGeometry?: boolean;
  timeTurning?: boolean;
}) {
  return (
    <>
      <circle className="geo-domain-circle" r={displayR} style={{ fill: circleFill, opacity: showPie ? 0 : 1 }} />
      <g className="geo-uni-pie-fade" style={{ opacity: showPie ? 1 : 0 }}>
        <g className={"landing-time-turn" + (timeTurning ? " is-turning" : "")} style={{ "--time-pie-ms": `${TIME_PIE_MS}ms` } as CSSProperties}>
          <PieGlyph r={r} agg={agg} colors={colors} animateGeometry={animateGeometry} geometryDuration={timeTurning ? TIME_PIE_MS : DOMAIN_CHANGE_MS} />
        </g>
      </g>
    </>
  );
}

/**
 * A city node: every member university's pie sits permanently at its own
 * fanned-out spot (CITY_FAN's angle × the radial spacing computed in
 * cityNodes below, sized off each member's own radius so neighbours never
 * touch) — no hover-triggered reveal. Multi-university cities keep a small
 * anchor dot plus dotted leader lines back to it for spatial context;
 * single-university cities have nothing to fan out (tx/ty are 0) so the pie
 * just sits at the city's own point.
 */
function CityNode({
  city,
  hoveredName,
  onHoverMember,
  onLeaveMember,
  onClickMember,
  hoveredDomain,
  domainScale,
  domainRank,
  labelsOnly,
  split,
}: {
  city: CityGroup;
  // The one university currently under the mouse (drives the floating
  // tooltip up in GeoView) — that glyph alone crossfades to its domain-mix
  // pie; every other glyph stays a plain circle.
  hoveredName: string | null;
  onHoverMember: (e: React.MouseEvent, node: UniNode) => void;
  onLeaveMember: () => void;
  onClickMember: (name: string) => void;
  // While a domain section is hovered in the aid panel, every university's
  // resting circle recolours to that domain's own colour and resizes off
  // `domainScale` (that university's magnitude in just this domain) instead
  // of its usual fixed size.
  hoveredDomain: keyof DomainShares | null;
  domainScale: ((value: number) => number) | null;
  // Rank of each university's own value in the hovered domain (0 = biggest)
  // — fades the resting colour slightly paler/brighter further down the
  // ranking, alongside the size difference above.
  domainRank: { rankOf: Map<string, number>; total: number };
  // Labels are drawn in a separate pass above every glyph, so a later
  // bubble never paints over an earlier label.
  labelsOnly?: boolean;
  // Offset from this city to the centre of its country, where the country's own circle sits. The
  // zoom transition slides the city out of (or back into) that point.
  split?: [number, number];
}) {
  const n = city.members.length;
  const radiusOf = (m: (typeof city.members)[number]) =>
    hoveredDomain && domainScale ? domainScale(m.agg.slices[hoveredDomain]) : m.r;

  if (labelsOnly) {
    return (
      <g className="geo-city" transform={`translate(${city.x},${city.y})`}>
        {city.members.map((m) => {
          const displayR = radiusOf(m);
          return (
            displayR > 8 && (
              <g key={m.name} transform={`translate(${m.tx},${m.ty})`}>
                <text className="inst-label" y={displayR + 12}>
                  {m.name.length > 24 ? m.name.slice(0, 22) + "…" : m.name}
                </text>
              </g>
            )
          );
        })}
      </g>
    );
  }

  return (
    <g className="geo-city" transform={`translate(${city.x},${city.y})`}>
      <g className="geo-split" style={split ? ({ "--dx": `${split[0]}px`, "--dy": `${split[1]}px` } as CSSProperties) : undefined}>
      {n > 1 && (
        <>
          <g className="geo-leaders">
            {city.members.map((m) => (
              <line key={m.name} className="geo-leader" x1={0} y1={0} x2={m.tx} y2={m.ty} />
            ))}
          </g>
          <circle className="geo-core" r={4.5} />
        </>
      )}
      {city.members.map((m) => {
        const showPie = hoveredName === m.name;
        const displayR = hoveredDomain && domainScale ? domainScale(m.agg.slices[hoveredDomain]) : m.r;
        const circleFill = hoveredDomain
          ? rankFadeColor(DOMAIN_COLORS_VIVID[hoveredDomain], domainRank.rankOf.get(m.name) ?? 0, domainRank.total)
          : GEO_UNI_GRAY;
        return (
          <g
            key={m.name}
            className="geo-uni"
            transform={`translate(${m.tx},${m.ty})`}
            onMouseEnter={(e) => onHoverMember(e, m)}
            onMouseLeave={onLeaveMember}
            onClick={(e) => {
              e.stopPropagation();
              onClickMember(m.name);
            }}
          >
            <GeoGlyph r={m.r} displayR={displayR} agg={m.agg} showPie={showPie} circleFill={circleFill} />
          </g>
        );
      })}
      </g>
    </g>
  );
}

export default function CleanerLandingView({ people, paperCounts, playArrival }: GeoViewProps & { playArrival: boolean }) {
  const { state, dispatch } = useAppState();
  useEffect(() => {
    // Also migrate a running local preview that retained state through HMR.
    if (state.geoSizeMetric === "citations") dispatch({ type: "SET_GEO_SIZE_METRIC", metric: "papers" });
  }, [state.geoSizeMetric, dispatch]);
  const [hover, setHover] = useState<HoverCard | null>(null);
  const [arrival, setArrival] = useState(playArrival);
  const [pointerCountry, setPointerCountry] = useState<string | null>(null);
  const [focusCountry, setFocusCountry] = useState<string | null>(null);
  const [touchCountry, setTouchCountry] = useState<string | null>(null);
  const pointerType = useRef("mouse");
  const rootRef = useRef<HTMLDivElement>(null);
  const focusAfterNavigation = useRef<string | null>(null);
  const lastCountry = useRef<string | null>(null);
  const activeCountry = touchCountry ?? focusCountry ?? pointerCountry;
  useEffect(() => {
    const timer = window.setTimeout(() => setArrival(false), 2200);
    return () => window.clearTimeout(timer);
  }, []);
  function enterCountry(cc: string) {
    setArrival(false);
    setHover(null);
    setTouchCountry(null);
    setPointerCountry(null);
    setFocusCountry(null);
    lastCountry.current = cc;
    focusAfterNavigation.current = "back";
    dispatch({ type: "SET_SCOPE", scope: "country:" + cc });
  }
  // The landing view combines temporary preview with a persistent choice.
  // The overview pie stays fixed-size; country drill-down keeps hover only.
  const [pointerPanelDomain, setPointerPanelDomain] = useState<keyof DomainShares | null>(null);
  const [focusedPanelDomain, setFocusedPanelDomain] = useState<keyof DomainShares | null>(null);
  const [selectedDomain, setSelectedDomain] = useState<keyof DomainShares | null>(null);
  const domainOverviewHeight = useRef(0);
  const countryScope = state.scope.startsWith("country:") ? state.scope.slice(8) : null;

  const hoveredPanelDomain = countryScope ? pointerPanelDomain : pointerPanelDomain ?? focusedPanelDomain ?? selectedDomain;
  function previewDomain(domain: keyof DomainShares | null) {
    if (domain) { setArrival(false); timeReveal.cancel(); }
    setPointerPanelDomain(domain);
  }
  function choosePanelDomain(domain: keyof DomainShares) {
    if (!selectedDomain) domainOverviewHeight.current = domainListRef.current?.offsetHeight ?? 0;
    setArrival(false);
    timeReveal.cancel();
    setPointerPanelDomain(null);
    setFocusedPanelDomain(null);
    setSelectedDomain(domain);
  }
  function clearDomain() {
    timeReveal.cancel();
    setArrival(false);
    setPointerPanelDomain(null);
    setFocusedPanelDomain(null);
    setSelectedDomain(null);
  }
  useEffect(() => {
    setPointerPanelDomain(null);
    setFocusedPanelDomain(null);
    setSelectedDomain(null);
  }, [countryScope]);
  useEffect(() => {
    const target = focusAfterNavigation.current;
    focusAfterNavigation.current = null;
    if (!target) return;
    // Scope transitions can move the live SVG layer during the layout effect.
    // Focus the committed live node after that move, never the outgoing snapshot.
    const frame = window.requestAnimationFrame(() => {
      if (target === "back") rootRef.current?.querySelector<HTMLButtonElement>(".geo-back")?.focus({ preventScroll: true });
      else rootRef.current?.querySelector<SVGElement>(`.geo-scene:not(.geo-scene-out) .geo-node[data-cc="${target}"]`)?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [countryScope]);

  const uniCountry = useMemo(() => universityCountryMap(people), [people]);

  // Real d3-geo Mercator projection, refit to whichever geometry is on
  // screen — the whole Nordics GeometryCollection, or just the drilled-into
  // country — mirroring SPRINT 13's renderGeo (it recomputes the projection
  // per level rather than panning/zooming a fixed one).
  const projection = useMemo(() => {
    const geom = countryScope
      ? NORDICS_GEO[countryScope]
      : { type: "GeometryCollection", geometries: Object.values(NORDICS_GEO) };
    return geoMercator().fitExtent(
      [
        [MARGIN_X, MARGIN_Y],
        [VIEW_W - MARGIN_X, VIEW_H - MARGIN_Y],
      ],
      geom as never,
    );
  }, [countryScope]);

  const path = useMemo(() => d3GeoPath(projection), [projection]);
  const countryCentre = useMemo(
    () => (countryScope ? projection(geoCentroid(NORDICS_GEO[countryScope] as never)) : null),
    [countryScope, projection],
  );

  const countryNodes = useMemo(() => {
    const byCountry = new Map<string, Person[]>();
    people.forEach((p) => {
      const cc = uniCountry.get(p.university);
      if (!cc) return;
      if (!byCountry.has(cc)) byCountry.set(cc, []);
      byCountry.get(cc)!.push(p);
    });
    const withAgg = COUNTRY_ORDER.map((cc) => ({
      cc,
      agg: aggregateGeo(
        byCountry.get(cc) ?? [],
        paperCounts?.by_country?.[cc],
        paperCounts?.domain_by_country?.[cc],
        state.timeWindow,
      ),
    }));
    const maxVal = Math.max(1, ...withAgg.map((c) => sizeMetricValue(c.agg, state.geoSizeMetric)));
    // Preserve the baseline radius scale, including its visibility floor.
    // The nonzero floor means circle area is not strictly proportional to count.
    const r = scaleSqrt().domain([0, maxVal]).range([8, 38]);
    return withAgg.map((c) => {
      // Anchor Norway just north of Oslo in the landing overview, rather
      // than offsetting its much more northerly geographic centroid.
      const anchor: [number, number] = !countryScope && c.cc === "NO"
        ? [10.75, 60.25]
        : geoCentroid(NORDICS_GEO[c.cc] as never);
      const [x, y] = projection(anchor) ?? [0, 0];
      const domainPeople = primaryDomainCounts(byCountry.get(c.cc) ?? []);
      const domainValues = state.geoSizeMetric === "people" ? domainPeople
        : state.geoSizeMetric === "citations" ? c.agg.citationSlices : c.agg.slices;
      return { ...c, domainValues, peopleSlices: domainPeople, r: Math.max(6, r(sizeMetricValue(c.agg, state.geoSizeMetric))), x, y };
    });
  }, [people, paperCounts, uniCountry, projection, countryScope, state.geoSizeMetric, state.timeWindow]);

  const pieGeometryKey = countryNodes.map(c => [c.r, ...DOMAIN_ORDER.map(k => c.domainValues[k])].join(":" )).join(";");
  const timeReveal = useTimeWindowReveal(state.timeWindow, state.geoSizeMetric, countryScope, pieGeometryKey);
  const arrivalWindow = useRef(state.timeWindow);
  useLayoutEffect(() => {
    if (arrivalWindow.current !== state.timeWindow) setArrival(false);
    arrivalWindow.current = state.timeWindow;
  }, [state.timeWindow]);

  // One shared scale for all-country totals and every domain. Choosing a
  // domain never renormalizes the largest country back to full size.
  const landingDomainScale = useMemo(() => scaleSqrt()
    .domain([0, Math.max(1, ...countryNodes.map(c => sizeMetricValue(c.agg, state.geoSizeMetric)))])
    .range([8, 38]), [countryNodes, state.geoSizeMetric]);
  const countryRadius = (c: (typeof countryNodes)[number]) => hoveredPanelDomain
    ? (c.domainValues[hoveredPanelDomain] > 0 ? landingDomainScale(c.domainValues[hoveredPanelDomain]) : 0)
    : c.r;

  // Two distinct phases: grey markers settle by 752ms; colour starts at 900ms.
  const landingDelays = useMemo(() => {
    const centre = countryNodes.find(c => c.cc === "SE");
    if (!centre) return new Map<string, { arrival: number; colour: number }>();
    const distances = countryNodes.map(c => ({ cc: c.cc, d: Math.hypot(c.x - centre.x, c.y - centre.y) }));
    const farthest = Math.max(1, ...distances.map(c => c.d));
    return new Map(distances.map(c => {
      const distance = c.d / farthest;
      // Keep the outward order, but compress the remote tail so Iceland
      // belongs to the same gesture instead of arriving as an afterthought.
      const travel = Math.min(distance, .45) + Math.max(0, distance - .45) * .2;
      return [c.cc, {
        arrival: Math.round(120 + 450 * travel),
        colour: Math.round(900 + 850 * travel),
      }];
    }));
  }, [countryNodes]);

  // Universities present in the drilled-into country, rolled up by city
  // (CITY_UNIS) so a multi-university city can collapse to one node and
  // burst open on hover instead of showing overlapping same-city pies.
  const cityNodes = useMemo(() => {
    if (!countryScope) return [];
    const byUni = new Map<string, Person[]>();
    people.forEach((p) => {
      if (uniCountry.get(p.university) !== countryScope) return;
      if (!UNI_GEO[p.university]) return;
      if (!byUni.has(p.university)) byUni.set(p.university, []);
      byUni.get(p.university)!.push(p);
    });
    const uniAgg = new Map<string, GeoAggregate>();
    byUni.forEach((members, name) => {
      uniAgg.set(
        name,
        aggregateGeo(members, paperCounts?.by_institution?.[name], paperCounts?.domain_by_institution?.[name], state.timeWindow),
      );
    });
    if (!uniAgg.size) return [];

    const maxUniVal = Math.max(1, ...[...uniAgg.values()].map((a) => sizeMetricValue(a, state.geoSizeMetric)));
    // Widened (was [6, 20]) for the same increased-contrast reason as
    // countryNodes' scale above.
    const rUni = scaleSqrt().domain([0, maxUniVal]).range([4, 26]);

    const raw = Object.entries(CITY_UNIS)
      .filter(([city]) => CITY_COUNTRY[city] === countryScope)
      .map(([city, unis]) => {
        const members = unis.filter((u) => uniAgg.has(u));
        if (!members.length) return null;
        const pts = unis.map((u) => projection(UNI_GEO[u]) ?? [0, 0]);
        const x = mean(pts, (p) => p[0]) ?? 0;
        const y = mean(pts, (p) => p[1]) ?? 0;
        const cityVal = sum(members, (u) => sizeMetricValue(uniAgg.get(u)!, state.geoSizeMetric));
        return { city, x, y, members, cityVal };
      })
      .filter((g): g is NonNullable<typeof g> => g !== null);

    const maxCityVal = Math.max(1, ...raw.map((g) => g.cityVal));
    // Widened (was [10, 26]) for the same increased-contrast reason above.
    const rCity = scaleSqrt().domain([0, maxCityVal]).range([8, 32]);

    return raw.map((g): CityGroup => {
      const n = g.members.length;
      const cr = Math.max(6, rCity(g.cityVal));
      const memberR = g.members.map((u) => Math.max(3, rUni(sizeMetricValue(uniAgg.get(u)!, state.geoSizeMetric))));
      const maxMR = Math.max(...memberR);
      const expandR = n > 1 ? cr + 40 + maxMR : 0;
      const fan = CITY_FAN[g.city] ?? { center: 0, spread: 2.0 };
      const members: UniNode[] = g.members.map((name, i) => {
        const t = n > 1 ? i / (n - 1) - 0.5 : 0;
        const angle = fan.center + t * fan.spread;
        return {
          name,
          agg: uniAgg.get(name)!,
          r: memberR[i],
          tx: n > 1 ? Math.cos(angle) * expandR : 0,
          ty: n > 1 ? Math.sin(angle) * expandR : 0,
        };
      });
      return { city: g.city, x: g.x, y: g.y, r: cr, members };
    });
  }, [people, countryScope, uniCountry, paperCounts, projection, state.geoSizeMetric, state.timeWindow]);

  // While a domain section is hovered in the aid panel, every map node's
  // circle resizes off ITS OWN magnitude in just that domain (not its usual
  // overall size) — scaled against the biggest domain value among whichever
  // level is actually plotted (universities when drilled into a country,
  // countries at the Nordics-wide view). The domain max is taken across ALL
  // THREE domains, not just the hovered one: whichever unit is biggest
  // overall (e.g. Sweden) would otherwise get renormalized to the range
  // ceiling on every hover, pinning it to the same visual size no matter
  // which domain is picked and hiding that its computing/communication/
  // sensing totals actually differ.
  const hoverDomainMax = useMemo(() => {
    const nodeAggs = countryScope ? cityNodes.flatMap((c) => c.members.map((m) => m.agg)) : countryNodes.map((c) => c.agg);
    const values = nodeAggs.flatMap((agg) => DOMAIN_ORDER.map((k) => agg.slices[k]));
    return Math.max(1, ...values);
  }, [cityNodes, countryNodes, countryScope]);

  const hoverDomainScale = useMemo(() => {
    if (!hoveredPanelDomain) return null;
    // Close to the resting size ranges (country/uni [8,38]/[4,26]) so the
    // hover swap doesn't blow past the map's own scale. scalePow's exponent
    // works on the normalized (value/max) fraction, so an exponent BELOW 1
    // (an earlier 0.18, then a mistaken 0.1) actually pushes small fractions
    // UP toward the top of the range — e.g. exponent 0.1 puts even 1% of
    // max at ~63% of full size — which compresses everything together
    // instead of spreading it out. Real "more contrast than the resting
    // scaleSqrt (exponent 0.5)" needs an exponent above 1 — but 1.4 pushed
    // small values down too hard (most balls read as tiny). 0.7 spreads the
    // middle out a little more than the resting scale without shrinking
    // everything that isn't the biggest.
    const range: [number, number] = countryScope ? [2, 26] : [4, 36];
    return scalePow().exponent(0.7).domain([0, hoverDomainMax]).range(range);
  }, [hoveredPanelDomain, hoverDomainMax, countryScope]);

  // Rank of each plotted node's OWN value in the hovered domain, biggest
  // first (rank 0) — feeds rankFadeColor so nodes fade slightly toward
  // paler/brighter the further down the ranking they sit, on top of the
  // size difference above.
  const hoverDomainRank = useMemo(() => {
    if (!hoveredPanelDomain) return { rankOf: new Map<string, number>(), total: 0 };
    const key = (agg: GeoAggregate) => agg.slices[hoveredPanelDomain];
    if (countryScope) {
      const flat = cityNodes.flatMap((c) => c.members);
      const sorted = [...flat].sort((a, b) => key(b.agg) - key(a.agg));
      const rankOf = new Map<string, number>();
      sorted.forEach((m, i) => rankOf.set(m.name, i));
      return { rankOf, total: sorted.length };
    }
    const sorted = [...countryNodes].sort((a, b) => key(b.agg) - key(a.agg));
    const rankOf = new Map<string, number>();
    sorted.forEach((c, i) => rankOf.set(c.cc, i));
    return { rankOf, total: sorted.length };
  }, [hoveredPanelDomain, countryScope, cityNodes, countryNodes]);

  // Aid panel data — same shape at both levels: an overview aggregate, a
  // {name, agg} row per unit for the top-3-by-domain lists, and each
  // domain's primary-domain people count. Drilled into a country, the units
  // are its institutions; at the Nordics-wide view, the units are countries
  // and the overview aggregate sums across all of them (paper total from
  // paperCounts when available, since no precomputed Nordics-wide distinct
  // domain breakdown exists — summing each country's own is the same
  // fallback the app already uses when a distinct count is missing).
  const countryAgg = useMemo(() => countryNodes.find((c) => c.cc === countryScope)?.agg ?? null, [countryNodes, countryScope]);

  const nordicsAgg = useMemo(
    (): GeoAggregate => ({
      people: sum(countryNodes, (c) => c.agg.people),
      papers: paperCounts?.total ?? sum(countryNodes, (c) => c.agg.papers),
      papersDistinct: paperCounts != null,
      citations: sum(countryNodes, (c) => c.agg.citations),
      citationsWindowed: countryNodes.some((c) => c.agg.citationsWindowed),
      slices: {
        computing: sum(countryNodes, (c) => c.agg.slices.computing),
        communication: sum(countryNodes, (c) => c.agg.slices.communication),
        sensing: sum(countryNodes, (c) => c.agg.slices.sensing),
      },
      peopleSlices: {
        computing: sum(countryNodes, c => c.agg.peopleSlices.computing),
        communication: sum(countryNodes, c => c.agg.peopleSlices.communication),
        sensing: sum(countryNodes, c => c.agg.peopleSlices.sensing),
      },
      citationSlices: {
        computing: sum(countryNodes, (c) => c.agg.citationSlices.computing),
        communication: sum(countryNodes, (c) => c.agg.citationSlices.communication),
        sensing: sum(countryNodes, (c) => c.agg.citationSlices.sensing),
      },
    }),
    [countryNodes, paperCounts],
  );

  const panelAgg = countryScope ? countryAgg : nordicsAgg;

  const countryUniAgg = useMemo(() => {
    if (!countryScope) return [] as { name: string; agg: GeoAggregate; peopleSlices: DomainShares }[];
    const byUni = new Map<string, Person[]>();
    people.forEach((p) => {
      if (uniCountry.get(p.university) !== countryScope) return;
      if (!byUni.has(p.university)) byUni.set(p.university, []);
      byUni.get(p.university)!.push(p);
    });
    return [...byUni.entries()].map(([name, members]) => ({
      name,
      agg: aggregateGeo(members, paperCounts?.by_institution?.[name], paperCounts?.domain_by_institution?.[name], state.timeWindow),
      peopleSlices: primaryDomainCounts(members),
    }));
  }, [people, countryScope, uniCountry, paperCounts, state.timeWindow]);

  const panelRows = useMemo(() => {
    if (countryScope) return countryUniAgg;
    return countryNodes.map((c) => ({ name: COUNTRY_LABELS[c.cc] ?? c.cc, agg: c.agg, peopleSlices: c.peopleSlices }));
  }, [countryScope, countryUniAgg, countryNodes]);

  // Whichever count reads as the map's own headline number right now — when
  // Geo is sized by citations, the aid panel/hover card switch to citations
  // too (both the head total and the per-domain breakdown below) so the
  // displayed figures match what's actually driving node size.
  const sizeByCitations = state.geoSizeMetric === "citations";

  const panelDomainRankings = useMemo(() => {
    const result = {} as Record<keyof DomainShares, { name: string; value: number }[]>;
    PANEL_DOMAIN_ORDER.forEach((k) => {
      result[k] = panelRows
        .map((u) => ({ name: u.name, value: state.geoSizeMetric === "people"
          ? u.peopleSlices[k]
          : sizeByCitations ? u.agg.citationSlices[k] : u.agg.slices[k] }))
        .sort((a, b) => b.value - a.value);
    });
    return result;
  }, [panelRows, sizeByCitations, countryScope, state.geoSizeMetric, countryNodes]);

  const panelDomainTop3 = useMemo(() => Object.fromEntries(PANEL_DOMAIN_ORDER.map(k =>
    [k, panelDomainRankings[k].filter(row => row.value > 0).slice(0, 3)]
  )) as typeof panelDomainRankings, [panelDomainRankings]);
  const visibleDomainRows = (domain: keyof DomainShares) => !countryScope && selectedDomain
    ? panelDomainRankings[domain] : panelDomainTop3[domain];

  const panelDomainPeople = useMemo(() => {
    const counts = { computing: 0, communication: 0, sensing: 0 } as Record<keyof DomainShares, number>;
    people.forEach((p) => {
      if (countryScope && uniCountry.get(p.university) !== countryScope) return;
      const dom = dominantDomainOf(p);
      if (dom) counts[dom]++;
    });
    return counts;
  }, [people, countryScope, uniCountry]);

  const rankedDomains = useMemo(() => {
    if (countryScope || !panelAgg) return PANEL_DOMAIN_ORDER;
    const values = state.geoSizeMetric === "people" ? panelDomainPeople
      : sizeByCitations ? panelAgg.citationSlices : panelAgg.slices;
    return [...PANEL_DOMAIN_ORDER].sort((a, b) => values[b] - values[a]);
  }, [countryScope, panelAgg, panelDomainPeople, state.geoSizeMetric, sizeByCitations]);
  const visibleDomains = !countryScope && selectedDomain ? [selectedDomain] : rankedDomains;
  const domainListRef = useRef<HTMLDivElement>(null);
  const previousDomainLayout = useRef<{ order: string; selection: string | null; tops: Map<string, number> } | null>(null);
  const domainAnimations = useRef(new Map<string, Animation>());
  const risingDomains = useRef(new Set<string>());
  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const stop = () => {
      domainAnimations.current.forEach(animation => animation.cancel());
      domainAnimations.current.clear();
      risingDomains.current.clear();
    };
    const onChange = () => { if (motion.matches) stop(); };
    motion.addEventListener("change", onChange);
    return () => { motion.removeEventListener("change", onChange); stop(); };
  }, []);
  useLayoutEffect(() => {
    const blocks = [...(domainListRef.current?.querySelectorAll<HTMLElement>("[data-domain]") ?? [])];
    const order = countryScope ? "detail" : visibleDomains.join(",");
    const previous = previousDomainLayout.current;
    const tops = new Map(blocks.map(block => [block.dataset.domain!, block.offsetTop]));
    if (previous && previous.order !== order) {
      const animate = !countryScope && previous.order !== "detail" && previous.selection === selectedDomain
        && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      blocks.forEach(block => {
        const domain = block.dataset.domain!;
        // Continue smoothly if a second change arrives during the first move.
        const currentStyle = getComputedStyle(block);
        const transform = currentStyle.transform;
        const matrix = transform === "none" ? null : new DOMMatrixReadOnly(transform);
        const inFlightY = matrix?.m42 ?? 0;
        const inFlightScale = matrix?.m11 ?? 1;
        const inFlightShadow = currentStyle.boxShadow;
        const wasRising = risingDomains.current.has(domain);
        domainAnimations.current.get(domain)?.cancel();
        domainAnimations.current.delete(domain);
        risingDomains.current.delete(domain);
        const oldTop = previous.tops.get(domain);
        const dy = oldTop === undefined ? 0 : oldTop + inFlightY - block.offsetTop;
        if (!animate || Math.abs(dy) < 1) return;
        // A rising rank passes in front of falling and stationary blocks.
        // Derive direction from rank, not displacement (wrapping can change height).
        const oldRank = previous.order.split(",").indexOf(domain);
        const newRank = visibleDomains.indexOf(domain as keyof DomainShares);
        // Window data can arrive in stages: keep a climbing block in front
        // when a later update moves other ranks before it has landed.
        const rising = oldRank > newRank || (oldRank === newRank && wasRising);
        const layer = rising ? blocks.length + 2 - newRank : 1;
        const baseShadow = getComputedStyle(block).boxShadow;
        const restingShadow = baseShadow === "none" ? "0 0 0 rgba(0,0,0,0)" : baseShadow;
        const liftedShadow = `${restingShadow}, 0 16px 28px rgba(24,24,22,.22), 0 3px 8px rgba(24,24,22,.10)`;
        const liftScale = rising ? 1.025 : 1;
        const startShadow = inFlightShadow === "none" ? restingShadow : inFlightShadow;
        // Lift for 180ms, glide for 840ms, then settle for 180ms.
        // Each phase starts and ends gently; interrupted moves retain their
        // visible position, scale and shadow instead of snapping back flat.
        const animation = block.animate([
          { offset: 0, transform: `translateY(${dy}px) scale(${inFlightScale})`, boxShadow: startShadow, zIndex: layer, easing: DOMAIN_CHANGE_EASING },
          { offset: .15, transform: `translateY(${dy}px) scale(${liftScale})`, boxShadow: rising ? liftedShadow : restingShadow, zIndex: layer, easing: DOMAIN_CHANGE_EASING },
          { offset: .85, transform: `translateY(0) scale(${liftScale})`, boxShadow: rising ? liftedShadow : restingShadow, zIndex: layer, easing: DOMAIN_CHANGE_EASING },
          { offset: 1, transform: "translateY(0) scale(1)", boxShadow: restingShadow, zIndex: layer },
        ], { duration: DOMAIN_CHANGE_MS });
        domainAnimations.current.set(domain, animation);
        if (rising) risingDomains.current.add(domain);
        animation.onfinish = () => {
          domainAnimations.current.delete(domain);
          risingDomains.current.delete(domain);
        };
      });
    }
    // Measure actual layout on each render, including wrapping after a resize.
    previousDomainLayout.current = { order, selection: selectedDomain, tops };
  });

  // Overview pie is always fixed-size — it never resizes or swaps to a
  // single unit's own mix on hover, in the panel or on the map.
  const panelR = 44;

  // ---- cross-zoom between the Nordics and a country --------------------------------------------------
  // The projection is refitted per scope, so the scenes differ only by a scale and a shift. On a scope
  // change the previous scene is kept for a moment: it zooms to where it lands in the new fit while
  // fading out, and the new scene zooms in from where it would have been while fading in.
  const scene = (
    <>
        <g className="geo-land">
          {!countryScope
            ? COUNTRY_ORDER.map((cc) => (
                <path key={cc}
                  className={"geo-outline landing-country-outline" + (activeCountry === cc ? " is-active" : "")}
                  data-cc={cc} d={path(NORDICS_GEO[cc] as never) ?? undefined}
                  aria-hidden="true"
                  onPointerEnter={(e) => { if (e.pointerType === "mouse") { setArrival(false); setPointerCountry(cc); } }}
                  onPointerLeave={() => setPointerCountry(null)}
                  onPointerDown={(e) => {
                    pointerType.current = e.pointerType;
                    setArrival(false);
                    if (e.pointerType !== "mouse") setTouchCountry(cc);
                  }}
                  onClick={(e) => {
                    if (pointerType.current !== "mouse" && e.detail !== 0) setTouchCountry(cc);
                    else enterCountry(cc);
                  }} />
              ))
            : <path className="geo-outline" data-cc={countryScope} d={path(NORDICS_GEO[countryScope] as never) ?? undefined} />}
        </g>

        {!countryScope ? (
          <>
            {countryNodes.map((c) => {
              const label = COUNTRY_LABELS[c.cc] ?? c.cc;
              const active = activeCountry === c.cc;
              const showPie = timeReveal.active || (active && !hoveredPanelDomain);
              const displayR = timeReveal.active ? c.r : countryRadius(c);
              const circleFill = hoveredPanelDomain
                ? DOMAIN_COLORS_VIVID[hoveredPanelDomain]
                : GEO_UNI_GRAY;
              return (
                <g
                  key={c.cc}
                  className={"geo-node landing-country" + (active ? " is-active" : "") + (timeReveal.active ? " is-time-reveal" : "")}
                  style={{
                    "--landing-arrival-delay": `${landingDelays.get(c.cc)?.arrival ?? 120}ms`,
                    "--landing-wave-delay": `${landingDelays.get(c.cc)?.colour ?? 900}ms`,
                  } as CSSProperties}
                  data-cc={c.cc}
                  role="button"
                  tabIndex={0}
                  aria-label={`Explore ${label}${hoveredPanelDomain ? `, ${DOMAIN_LABELS[hoveredPanelDomain]}: ${fmtInt(c.domainValues[hoveredPanelDomain])} ${state.geoSizeMetric}` : ""}`}
                  transform={`translate(${c.x},${c.y})`}
                  onPointerEnter={(e) => { if (e.pointerType === "mouse") { setArrival(false); setPointerCountry(c.cc); } }}
                  onPointerLeave={() => setPointerCountry(null)}
                  onPointerDown={(e) => {
                    pointerType.current = e.pointerType;
                    setArrival(false);
                    if (e.pointerType !== "mouse") setTouchCountry(c.cc);
                  }}
                  onFocus={() => { setFocusCountry(c.cc); setArrival(false); }}
                  onBlur={() => setFocusCountry(null)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); enterCountry(c.cc); }
                    if (e.key === "Escape") setTouchCountry(null);
                  }}
                  onClick={(e) => {
                    if (pointerType.current !== "mouse" && e.detail !== 0) setTouchCountry(c.cc);
                    else enterCountry(c.cc);
                  }}
                >
                  {/* Hit area stays still; arrival, emphasis and existing zoom each own a wrapper. */}
                  <circle r={Math.max(25, c.r + 8)} fill="transparent" className="landing-hit" />
                  <g className="geo-node-body" pointerEvents="none">
                    <g className="landing-arrival-glyph">
                      <g className="landing-emphasis">
                        <g className="landing-ripple">
                          <circle className="landing-halo" r={displayR + 5} />
                          <GeoGlyph r={c.r} displayR={displayR} agg={state.geoSizeMetric === "people" ? { ...c.agg, slices: c.domainValues } : c.agg} showPie={showPie} circleFill={circleFill} colors={DOMAIN_COLORS_VIVID} animateGeometry timeTurning={timeReveal.active} />
                        </g>
                      </g>
                    </g>
                    <circle className="landing-focus-ring" r={displayR * 1.14 + 6} />
                  </g>
                </g>
              );
            })}
            <g className="geo-labels" aria-hidden="true">
              {countryNodes.filter(c => c.cc === (touchCountry ?? focusCountry)).map((c) => {
                const displayR = timeReveal.active ? c.r : countryRadius(c);
                return <text key={c.cc} className="country-label landing-country-label" x={c.x} y={c.y + displayR * 1.14 + 23}>
                  <tspan x={c.x}>{COUNTRY_LABELS[c.cc] ?? c.cc}</tspan>
                  {hoveredPanelDomain && <tspan x={c.x} dy="1.35em" className="landing-country-value">{fmtInt(c.domainValues[hoveredPanelDomain])} {state.geoSizeMetric}</tspan>}
                </text>;
              })}
            </g>
          </>
        ) : (
          <>
            {cityNodes.map((city) => (
              <CityNode
                key={city.city}
                city={city}
                split={countryCentre ? [countryCentre[0] - city.x, countryCentre[1] - city.y] : undefined}
                hoveredName={hover?.title ?? null}
                onHoverMember={(e, node) => setHover({ x: e.clientX, y: e.clientY, title: node.name, agg: node.agg })}
                onLeaveMember={() => setHover(null)}
                onClickMember={(name) => dispatch({ type: "SET_SCOPE", scope: name })}
                hoveredDomain={hoveredPanelDomain}
                domainScale={hoverDomainScale}
                domainRank={hoverDomainRank}
              />
            ))}
            <g className="geo-labels">
              {cityNodes.map((city) => (
                <CityNode
                  key={city.city}
                  city={city}
                  hoveredName={null}
                  onHoverMember={() => {}}
                  onLeaveMember={() => {}}
                  onClickMember={() => {}}
                  hoveredDomain={hoveredPanelDomain}
                  domainScale={hoverDomainScale}
                  domainRank={hoverDomainRank}
                  labelsOnly
                />
              ))}
            </g>
          </>
        )}
    </>
  );
  const sceneKey = countryScope ?? "all";
  const view = useMemo<ViewXform>(() => {
    const [tx, ty] = projection.translate();
    return { k: projection.scale(), tx, ty };
  }, [projection]);
  const lastScene = useRef<SceneSnapshot | null>(null);
  const zoomTimer = useRef(0);
  // dir: "in" = Nordics -> a country, "out" = a country -> Nordics, "swap" = anything else (a plain cross-zoom).
  const [transition, setTransition] = useState<{ from: SceneSnapshot; dir: "in" | "out" | "swap"; cc: string | null } | null>(null);
  // On a scope change `lastScene` still holds the previous scene (the recording effect below runs after).
  useLayoutEffect(() => {
    const prev = lastScene.current;
    if (!prev || prev.key === sceneKey) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const fromCountry = prev.key === "all" ? null : prev.key;
    const dir = !fromCountry && countryScope ? "in" : fromCountry && !countryScope ? "out" : "swap";
    setTransition({ from: prev, dir, cc: dir === "in" ? countryScope : dir === "out" ? fromCountry : null });
    window.clearTimeout(zoomTimer.current);
    zoomTimer.current = window.setTimeout(() => setTransition(null), GEO_ZOOM_MS + 60);
  }, [sceneKey]);
  useLayoutEffect(() => {
    lastScene.current = { key: sceneKey, scene, view };
  });
  useEffect(() => () => window.clearTimeout(zoomTimer.current), []);
  // new scene -> where it sits in the old fit (its starting pose); old scene -> where it sits in the new fit
  const zoomVars = (s: number, tx: number, ty: number): CSSProperties =>
    ({ "--s": s, "--bx": `${tx}px`, "--by": `${ty}px` }) as CSSProperties;
  const inStyle = transition
    ? zoomVars(transition.from.view.k / view.k, transition.from.view.tx - (transition.from.view.k / view.k) * view.tx, transition.from.view.ty - (transition.from.view.k / view.k) * view.ty)
    : undefined;
  const outStyle = transition
    ? zoomVars(view.k / transition.from.view.k, view.tx - (view.k / transition.from.view.k) * transition.from.view.tx, view.ty - (view.k / transition.from.view.k) * transition.from.view.ty)
    : undefined;

  // Drilling in, the leaving Nordics scene is drawn ON TOP, so the country's circle stays visible above the
  // new map's land until it splits; the other way round, the arriving Nordics scene is on top.
  // The country's own outline is drawn by the zooming scene only: the leaving Nordics scene skips it when
  // drilling in, and the arriving one waits when drilling out.
  const leavingLayer = transition && (
    <g aria-hidden="true" ref={node => { node?.querySelectorAll("[tabindex]").forEach(el => el.setAttribute("tabindex", "-1")); }} className="geo-scene geo-scene-out" data-skip={transition.dir === "in" ? (transition.cc ?? undefined) : undefined} style={outStyle}>
      {transition.from.scene}
    </g>
  );
  const currentLayer = (
    <g
      className={"geo-scene" + (transition ? " geo-scene-in" : "")}
      data-skip={transition?.dir === "out" ? (transition.cc ?? undefined) : undefined}
      style={inStyle}
    >
      {scene}
    </g>
  );

  // Align the card to the rendered coastline, including SVG letterboxing.
  // Domain selection changes card height, never this map-derived anchor.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || countryScope) return;
    const svg = root.querySelector<SVGSVGElement>(".geo-svg");
    const align = () => {
      const coast = root.querySelector<SVGPathElement>('.geo-scene:not(.geo-scene-out) .geo-outline[data-cc="NO"]');
      if (coast) root.style.setProperty("--landing-panel-top", `${Math.round(coast.getBoundingClientRect().top)}px`);
    };
    align();
    const observer = new ResizeObserver(align);
    observer.observe(root);
    if (svg) observer.observe(svg);
    return () => { observer.disconnect(); root.style.removeProperty("--landing-panel-top"); };
  }, [countryScope, transition]);

  return (
    <div ref={rootRef} className={"geo-view geo-sketch" + (panelAgg ? " has-panel" : "") + (!countryScope ? " geo-landing" : "") + (arrival && !countryScope ? " is-arriving" : "")}
      onKeyDown={e => { if (e.key === "Escape") { setTouchCountry(null); if (!countryScope) clearDomain(); } }}>
      {!countryScope && <header className="landing-invitation">
        <select className="landing-country-picker" aria-label="Choose a country" value={touchCountry ?? ""}
          onChange={e => { setArrival(false); setTouchCountry(e.target.value || null); }}>
          <option value="">Choose a country…</option>
          {COUNTRY_ORDER.map(cc => <option key={cc} value={cc}>{COUNTRY_LABELS[cc] ?? cc}</option>)}
        </select>
        {touchCountry && <div className="landing-touch-choice">
          <button className="landing-explore" onClick={() => enterCountry(touchCountry)}>Explore {COUNTRY_LABELS[touchCountry]} <span aria-hidden="true">→</span></button>
          <button className="landing-dismiss" aria-label="Dismiss country choice" onClick={() => setTouchCountry(null)}>×</button>
        </div>}
      </header>}
      <svg
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        className="geo-svg"
        data-dir={transition?.dir}
        style={{ "--geo-ms": `${GEO_ZOOM_MS}ms` } as CSSProperties}
      >
        {transition?.dir === "in" ? (
          <>
            {currentLayer}
            {leavingLayer}
          </>
        ) : (
          <>
            {leavingLayer}
            {currentLayer}
          </>
        )}
      </svg>

      {countryScope && (
        // in the sea beside the country: a way back to the whole region without the bottom navigation
        <button
          type="button"
          className="geo-back"
          onClick={() => {
            setHover(null);
            setTouchCountry(null);
            setFocusCountry(null);
            setPointerCountry(null);
            focusAfterNavigation.current = lastCountry.current;
            dispatch({ type: "SET_SCOPE", scope: NORDICS_SCOPE });
          }}
        >
          <span className="geo-back-arrow" aria-hidden="true">
            ←
          </span>{" "}
          Back to all Nordics
        </button>
      )}

      {panelAgg && (
        <div className="geo-aid-panel glass-panel">
          {countryScope ? <>
            <div className="aid-head">{labelForScope(state.scope)}</div>
            <div className="aid-sub"><AnimatedCount value={state.geoSizeMetric === "people" ? panelAgg.people : panelAgg.papers} measure={state.geoSizeMetric} enabled={false} /> {state.geoSizeMetric === "people" ? "people" : "papers"}</div>
          </> : <div className={"landing-panel-heading" + (selectedDomain ? " has-back" : "")}>
            {selectedDomain && <button type="button" className="landing-panel-back" aria-label="Back to all domains" title="Back to all domains" onClick={clearDomain}>←</button>}
            <div className="aid-head">{selectedDomain ? DOMAIN_LABELS[selectedDomain] : "New Nordics"} since {state.timeWindow === "all" ? 1950 : timeWindowCutoff(state.timeWindow)}</div>
            <div className="aid-sub">
              <AnimatedCount value={selectedDomain
                ? state.geoSizeMetric === "people" ? panelDomainPeople[selectedDomain] : panelAgg.slices[selectedDomain]
                : state.geoSizeMetric === "people" ? panelAgg.people : panelAgg.papers}
                measure={state.geoSizeMetric} enabled /> {state.geoSizeMetric === "people" ? "people" : "papers"}
            </div>
          </div>}

          <div className={"aid-overview" + (!countryScope ? " landing-pie-overview" : "")}>
            <svg width={countryScope ? panelR * 2 + 4 : 320} height={countryScope ? panelR * 2 + 4 : 124}
              viewBox={countryScope ? undefined : "0 0 320 124"} className="aid-pie-svg">
              <g transform={countryScope ? `translate(${panelR + 2},${panelR + 2})` : "translate(160,60)"}>
                <PieGlyph
                  r={countryScope ? panelR : 52}
                  agg={state.geoSizeMetric === "people" ? { ...panelAgg, slices: panelDomainPeople } : panelAgg}
                  highlight={timeReveal.active ? null : hoveredPanelDomain}
                  animateGeometry={!countryScope}
                  geometryDuration={timeReveal.active ? TIME_PIE_MS : DOMAIN_CHANGE_MS}
                  colors={countryScope ? DOMAIN_SHADES : DOMAIN_COLORS_VIVID}
                  slicesKey={sizeByCitations ? "citationSlices" : "slices"}
                  onSliceHover={previewDomain}
                  onSliceLeave={() => previewDomain(null)}
                  onSliceSelect={countryScope ? undefined : choosePanelDomain}
                />
              </g>
            </svg>
            {countryScope && <div className="aid-caption">
              <>
                <div>{state.geoSizeMetric === "people" ? "People by primary domain." : <>Grey wedges show each domain’s share of the {sizeByCitations ? "citations" : "papers"} here.</>}</div>
                <div>Hover a domain below to pick it out in colour.</div>
              </>
            </div>}
          </div>

          <div className="aid-domains" ref={domainListRef}
            style={!countryScope && selectedDomain ? { minHeight: domainOverviewHeight.current } : undefined}
            aria-label={!countryScope ? `${selectedDomain ? "Countries" : "Domains"} ranked by ${state.geoSizeMetric}` : undefined}>
            {visibleDomains.map((k) => (
              <div
                key={!countryScope && selectedDomain ? "selected-domain" : k}
                data-domain={k}
                className={"aid-domain" + (!countryScope && selectedDomain === k ? " is-selected" : "")}
                style={countryScope && hoveredPanelDomain === k ? { backgroundColor: hexToRgba(DOMAIN_COLORS_VIVID[k], 0.1) } : undefined}
                onPointerEnter={e => { if (e.pointerType === "mouse") previewDomain(k); }}
                onPointerLeave={() => previewDomain(null)}
                onClick={countryScope ? undefined : () => choosePanelDomain(k)}
              >
                {(countryScope || !selectedDomain) && <div className="aid-domain-head">
                  {countryScope ? <span className="aid-domain-label">
                    <i className="aid-domain-dot" style={{ background: DOMAIN_COLORS_VIVID[k] }} />
                    {DOMAIN_LABELS[k]}
                  </span> : <button type="button" className="aid-domain-label landing-domain-choice"
                    aria-pressed={selectedDomain === k}
                    onFocus={() => { setArrival(false); timeReveal.cancel(); setPointerPanelDomain(null); setFocusedPanelDomain(k); }}
                    onBlur={() => setFocusedPanelDomain(null)}>
                    <i className="aid-domain-dot" style={{ background: DOMAIN_COLORS_VIVID[k] }} />
                    {DOMAIN_LABELS[k]}
                  </button>}
                  {(countryScope || !selectedDomain) && <span className="aid-domain-count">
                    <AnimatedCount value={state.geoSizeMetric === "people" ? panelDomainPeople[k] : panelAgg.slices[k]} measure={state.geoSizeMetric} enabled={!countryScope} />
                    {countryScope && <> {state.geoSizeMetric === "people" ? "people" : "papers"}</>}
                  </span>}
                </div>}
                {!countryScope ? (selectedDomain && <LandingCountryRanking rows={visibleDomainRows(k)} measure={state.geoSizeMetric} full onChoose={name => { const cc = COUNTRY_ORDER.find(cc => COUNTRY_LABELS[cc] === name); if (cc) enterCountry(cc); }} />) : <div className="aid-domain-list">
                  {visibleDomainRows(k).map((row, i) => (
                    <div className="aid-domain-row" key={row.name}>
                      <span className="rank">{i + 1}</span>
                      <span className="name">{row.name}</span>
                      <span className="value"><AnimatedCount value={row.value} measure={state.geoSizeMetric} enabled={!countryScope} /></span>
                    </div>
                  ))}
                </div>}
              </div>
            ))}
          </div>
        </div>
      )}

      {hover && (
        <div className="geo-hover-card glass-panel" style={{ left: hover.x + 18, top: hover.y + 18 }}>
          <div className="title">{hover.title}</div>
          <div className="row">
            <span>People</span>
            <b>{fmtInt(hover.agg.people)}</b>
          </div>
          <div className="row">
            <span>{sizeByCitations ? "Citations" : "Quantum papers"}</span>
            <b>{fmtInt(sizeByCitations ? hover.agg.citations : hover.agg.papers)}</b>
          </div>
          {DOMAIN_ORDER.map((k) => {
            const total = DOMAIN_ORDER.reduce((s, kk) => s + hover.agg.slices[kk], 0) || 1;
            return (
              <div className="row" key={k}>
                <span>
                  <i className="domain-dot" style={{ background: DOMAIN_SHADES[k] }} />
                  {DOMAIN_LABELS[k]}
                </span>
                <b>{Math.round((100 * hover.agg.slices[k]) / total)}%</b>
              </div>
            );
          })}
          <div className="geo-caveat">
            {sizeByCitations
              ? hover.agg.citationsWindowed
                ? "Citations from papers published in the selected window, summed per author — co-authored work may count more than once."
                : "Summed corpus h-index across authors — an influence proxy, not a raw citation count."
              : hover.agg.papersDistinct
                ? "Distinct papers — a co-authored work is counted once here."
                : "Papers per person — co-authored work may count more than once."}
          </div>
        </div>
      )}
    </div>
  );
}
