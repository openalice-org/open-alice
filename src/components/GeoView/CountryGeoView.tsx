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
import { taxScopeAllowed } from "../../lib/taxonomy";
import { AnimatedNumber } from "../AnimatedNumber";
import "./GeoView.css";
import { useStudyView } from "../../useStudyView";
import CountryLogoMap from "./CountryLogoMap";
import { compositionSE } from "./countryCompositionSE";
import { compositionFI } from "./countryCompositionFI";
import { compositionNO } from "./countryCompositionNO";
import { compositionDK } from "./countryCompositionDK";
import { compositionIS } from "./countryCompositionIS";
import { compositionEE } from "./countryCompositionEE";
import { compositionLV } from "./countryCompositionLV";
import { compositionLT } from "./countryCompositionLT";
import { studyInstitutionName } from "../../lib/studyInstitutionName";
import { StudyHoverCard } from "./StudyHoverCard";
import { StudyYear } from "./StudyYear";
import { StudyLeaderboard } from "./StudyLeaderboard";
import { useAnimatedPieShares } from "./useAnimatedPieShares";

// Reading order for the aid panel's per-domain sections — independent of
// DOMAIN_ORDER above (which only fixes the pie slices' internal order).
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

// Finer coastlines (Natural Earth 10m, ~430 KB) used only for the drilled-into country's outline. The Nordics-wide
// view keeps the light outlines above — it draws every country at once — and the projection is always fitted to
// them, so node positions don't depend on which set is loaded.
let hiGeoCache: Record<string, GeoGeometry> | null = null;
function loadHiGeo(): Promise<Record<string, GeoGeometry>> {
  return import("../../data/nordicsGeoHi.json").then((m) => (hiGeoCache = m.default as Record<string, GeoGeometry>));
}

const VIEW_W = 1000;
const VIEW_H = 700;
const MARGIN_X = 90;
const MARGIN_Y = 60;
// Zooming between the Nordics and a country: how long the whole choreography takes. It is handed to the
// stylesheet as --geo-ms, so GeoView.css follows it.
// height of one ranked row in the aid panel (px); keep in sync with .aid-domain-row
const AID_ROW_H = 22;
// the aid panel updates top to bottom: header, then each domain block, then its rows in rank order
const STAGE_BLOCK_MS = 220;
const STAGE_ROW_MS = 90;
const blockDelay = (d: number) => 120 + d * STAGE_BLOCK_MS;
const rowDelay = (d: number, i: number) => blockDelay(d) + 120 + i * STAGE_ROW_MS;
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
  anchor?: SVGGraphicsElement;
  preferred?: "left" | "right";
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
  onSliceHover,
  onSliceLeave,
  onSliceSelect,
  selectedDomain,
}: {
  r: number;
  agg: GeoAggregate;
  highlight?: keyof DomainShares | null;
  colors?: Record<keyof DomainShares, string>;
  /** Which per-domain breakdown to draw from — `slices` (papers, the map's
   * own default) or `citationSlices` (aid-panel overview when Geo is sized
   * by citations). */
  slicesKey?: "slices" | "citationSlices" | "peopleSlices";
  /** Only wired up for the aid panel's own overview pie — hovering a slice
   * there should trigger the exact same highlight as hovering its row below
   * (see the aid-domain list). The map's per-country/university glyphs never
   * pass these, so their slices stay non-interactive. */
  onSliceHover?: (k: keyof DomainShares) => void;
  onSliceLeave?: () => void;
  onSliceSelect?: (k: keyof DomainShares) => void;
  selectedDomain?: keyof DomainShares | null;
}) {
  const slices = agg[slicesKey];
  const displayedShares = useAnimatedPieShares(slices, !!onSliceSelect);
  const total = DOMAIN_ORDER.reduce((s, k) => s + slices[k], 0);
  if (total <= 0) return <circle r={r} className="geo-pie-fallback" />;
  const arcGen = d3Arc<{ value: number }>().innerRadius(0).outerRadius(r);
  const arcs = pie(displayedShares);
  return (
    <>
      {arcs.map((a, i) => {
        const k = DOMAIN_ORDER[i];
        const dimmedBySelection = !!onSliceSelect && selectedDomain != null && selectedDomain !== k && highlight !== k;
        const fill = onSliceSelect || highlight == null ? colors[k] : highlight === k ? DOMAIN_COLORS_VIVID[k] : PANEL_DIM_FILL;
        const opacity = dimmedBySelection ? 0.25 : onSliceSelect && selectedDomain == null && highlight != null && highlight !== k ? 0.2 : 1;
        return (
          <path
            key={k}
            d={arcGen(a) ?? undefined}
            className={onSliceSelect ? "study-pie-slice" : highlight !== undefined ? "pie-slice-transition" : undefined}
            style={{ fill, opacity, cursor: onSliceSelect || onSliceHover ? "pointer" : undefined }}
            role={onSliceSelect ? "button" : undefined}
            tabIndex={onSliceSelect ? 0 : undefined}
            aria-label={onSliceSelect ? `${DOMAIN_LABELS[k]}: show institution ranking` : undefined}
            aria-pressed={onSliceSelect ? selectedDomain === k : undefined}
            onClick={onSliceSelect ? () => onSliceSelect(k) : undefined}
            onKeyDown={onSliceSelect ? e => {
              if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSliceSelect(k); }
            } : undefined}
            onFocus={onSliceSelect && onSliceHover ? () => onSliceHover(k) : undefined}
            onBlur={onSliceSelect ? onSliceLeave : undefined}
            onMouseEnter={onSliceHover ? () => onSliceHover(k) : undefined}
            onMouseLeave={onSliceLeave}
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
}: {
  r: number;
  displayR: number;
  agg: GeoAggregate;
  showPie: boolean;
  circleFill: string;
}) {
  return (
    <>
      <circle className="geo-domain-circle" r={displayR} style={{ fill: circleFill, opacity: showPie ? 0 : 1 }} />
      <g className="geo-uni-pie-fade" style={{ opacity: showPie ? 1 : 0 }}>
        <PieGlyph r={r} agg={agg} />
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

export default function CountryGeoView({ people, paperCounts }: GeoViewProps) {
  const { state, dispatch } = useAppState();
  const [hover, setHover] = useState<HoverCard | null>(null);
  // Hovering a domain SECTION in the aid panel only — the panel's overview
  // pie never changes size and never swaps to a specific institution's own
  // mix (map hover stays fully separate, driving only its usual tooltip via
  // `hover` above); this just recolors the pie's slices in place.
  const [hoveredPanelDomain, setHoveredPanelDomain] = useState<keyof DomainShares | null>(null);
  const countryScope = state.scope.startsWith("country:") ? state.scope.slice(8) : null;

  const sketch = useStudyView();
  const composition = countryScope === "SE" ? compositionSE : countryScope === "FI" ? compositionFI : countryScope === "NO" ? compositionNO : countryScope === "DK" ? compositionDK : countryScope === "IS" ? compositionIS : countryScope === "EE" ? compositionEE : countryScope === "LV" ? compositionLV : countryScope === "LT" ? compositionLT : null;
  const logoSketch = sketch && composition !== null;
  const chooseInstitution = (name: string) => {
    setHover(null);
    dispatch({ type: "SET_SCOPE", scope: name });
    if (sketch && taxScopeAllowed(name)) dispatch({ type: "SET_MAP", mode: "taxonomy" });
  };
  const studyPeriodYear = useMemo(() => {
    if (state.timeWindow !== "all") return timeWindowCutoff(state.timeWindow);
    const years = people.flatMap(person => person.first_year == null ? [] : [person.first_year]);
    return years.length ? Math.min(...years) : null;
  }, [people, state.timeWindow]);
  const [selectedStudyDomain, setSelectedStudyDomain] = useState<keyof DomainShares | "all" | null>(null);
  const [hoveredAllDomains, setHoveredAllDomains] = useState(false);
  useEffect(() => {
    setHoveredPanelDomain(null);
    setSelectedStudyDomain(null);
    setHoveredAllDomains(false);
    setHover(null);
  }, [countryScope, sketch]);

  const uniCountry = useMemo(() => universityCountryMap(people), [people]);

  // Real d3-geo Mercator projection, refit to whichever geometry is on
  // screen — the whole Nordics GeometryCollection, or just the drilled-into
  // country — mirroring SPRINT 13's renderGeo (it recomputes the projection
  // per level rather than panning/zooming a fixed one).
  const [hiGeo, setHiGeo] = useState<Record<string, GeoGeometry> | null>(hiGeoCache);
  useEffect(() => {
    if ((!countryScope && !sketch) || hiGeo) return;
    let alive = true;
    loadHiGeo().then((g) => alive && setHiGeo(g));
    return () => {
      alive = false;
    };
  }, [countryScope, hiGeo, sketch]);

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
    // Widened output range (was [11, 30]) so the gap between small and large
    // values reads more clearly — area still scales linearly with the value
    // (scaleSqrt), just over a bigger spread.
    const r = scaleSqrt().domain([0, maxVal]).range([8, 38]);
    return withAgg.map((c) => {
      const [x, y] = projection(geoCentroid(NORDICS_GEO[c.cc] as never)) ?? [0, 0];
      return { ...c, r: Math.max(6, r(sizeMetricValue(c.agg, state.geoSizeMetric))), x, y };
    });
  }, [people, paperCounts, uniCountry, projection, state.geoSizeMetric, state.timeWindow]);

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
      citationSlices: {
        computing: sum(countryNodes, (c) => c.agg.citationSlices.computing),
        communication: sum(countryNodes, (c) => c.agg.citationSlices.communication),
        sensing: sum(countryNodes, (c) => c.agg.citationSlices.sensing),
      },
      peopleSlices: {
        computing: sum(countryNodes, (c) => c.agg.peopleSlices.computing),
        communication: sum(countryNodes, (c) => c.agg.peopleSlices.communication),
        sensing: sum(countryNodes, (c) => c.agg.peopleSlices.sensing),
      },
    }),
    [countryNodes, paperCounts],
  );

  const panelAgg = countryScope ? countryAgg : nordicsAgg;
  const studyPanelRef = useRef<HTMLDivElement>(null);
  const [studyPanelObscured, setStudyPanelObscured] = useState(false);
  const countryUniAgg = useMemo(() => {
    if (!countryScope) return [] as { name: string; agg: GeoAggregate }[];
    const byUni = new Map<string, Person[]>();
    people.forEach((p) => {
      if (uniCountry.get(p.university) !== countryScope) return;
      if (!byUni.has(p.university)) byUni.set(p.university, []);
      byUni.get(p.university)!.push(p);
    });
    return [...byUni.entries()].map(([name, members]) => ({
      name,
      agg: aggregateGeo(members, paperCounts?.by_institution?.[name], paperCounts?.domain_by_institution?.[name], state.timeWindow),
    }));
  }, [people, countryScope, uniCountry, paperCounts, state.timeWindow]);

  const panelRows = useMemo(() => {
    if (countryScope) return countryUniAgg;
    return countryNodes.map((c) => ({ name: COUNTRY_LABELS[c.cc] ?? c.cc, agg: c.agg }));
  }, [countryScope, countryUniAgg, countryNodes]);

  // Whichever count reads as the map's own headline number right now — when
  // Geo is sized by citations, the aid panel/hover card switch to citations
  // too (both the head total and the per-domain breakdown below) so the
  // displayed figures match what's actually driving node size.
  const sizeByCitations = state.geoSizeMetric === "citations";
  const sizeByPeople = state.geoSizeMetric === "people";
  // which per-domain breakdown / unit word the aid panel shows for the current "Size by"
  const panelSlicesKey = sizeByCitations ? "citationSlices" : sizeByPeople ? "peopleSlices" : "slices";
  const panelUnit = sizeByCitations ? "citations" : sizeByPeople ? "authors" : "papers";
  const panelNote = sizeByCitations
    ? "Citations summed per author, so a co-authored work can count once for each co-author."
    : sizeByPeople
      ? "Each author is counted once, under their dominant domain, so the domains add up to the total."
      : "Distinct papers where available; otherwise summed per author, so co-authored work can count more than once.";

  const panelDomainRanking = useMemo(() => {
    const result = {} as Record<keyof DomainShares, { name: string; value: number }[]>;
    PANEL_DOMAIN_ORDER.forEach((k) => {
      result[k] = panelRows
        .map((u) => ({ name: u.name, value: u.agg[panelSlicesKey][k] }))
        .filter((row) => logoSketch || row.value > 0)
        .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name))
        .slice(0, logoSketch ? undefined : 3);
    });
    return result;
  }, [panelRows, panelSlicesKey, logoSketch]);

  // Use the aggregate total, never the sum of overlapping domain counts.
  const panelTotalRanking = useMemo(() => panelRows
    .map(row => ({ name: row.name, value: row.agg[sizeByCitations ? "citations" : sizeByPeople ? "people" : "papers"] }))
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name)),
  [panelRows, sizeByCitations, sizeByPeople]);

  const panelDomainPeople = useMemo(() => {
    const counts = { computing: 0, communication: 0, sensing: 0 } as Record<keyof DomainShares, number>;
    people.forEach((p) => {
      if (countryScope && uniCountry.get(p.university) !== countryScope) return;
      const dom = dominantDomainOf(p);
      if (dom) counts[dom]++;
    });
    return counts;
  }, [people, countryScope, uniCountry]);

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
                <path key={cc} className="geo-outline" data-cc={cc} d={path((sketch ? hiGeo?.[cc] ?? NORDICS_GEO[cc] : NORDICS_GEO[cc]) as never) ?? undefined} />
              ))
            : <path className="geo-outline" data-cc={countryScope} d={path((hiGeo?.[countryScope] ?? NORDICS_GEO[countryScope]) as never) ?? undefined} />}
        </g>

        {!countryScope ? (
          <>
            {countryNodes.map((c) => {
              const label = COUNTRY_LABELS[c.cc] ?? c.cc;
              const showPie = hover?.title === label;
              const displayR = hoveredPanelDomain && hoverDomainScale ? hoverDomainScale(c.agg.slices[hoveredPanelDomain]) : c.r;
              const circleFill = hoveredPanelDomain
                ? rankFadeColor(DOMAIN_COLORS_VIVID[hoveredPanelDomain], hoverDomainRank.rankOf.get(c.cc) ?? 0, hoverDomainRank.total)
                : GEO_UNI_GRAY;
              return (
                <g
                  key={c.cc}
                  className="geo-node"
                  data-cc={c.cc}
                  transform={`translate(${c.x},${c.y})`}
                  onMouseEnter={(e) => setHover({ x: e.clientX, y: e.clientY, title: label, agg: c.agg })}
                  onMouseLeave={() => setHover(null)}
                  onClick={() => {
                    // the clicked country node unmounts once cityNodes replaces
                    // countryNodes, so no mouseleave ever fires to clear this —
                    // clear it explicitly or the tooltip is stuck floating.
                    setHover(null);
                    dispatch({ type: "SET_SCOPE", scope: "country:" + c.cc });
                  }}
                >
                  {/* inner wrapper: the zoom transition animates this, not the positioned .geo-node */}
                  <g className="geo-node-body">
                    <GeoGlyph r={c.r} displayR={displayR} agg={c.agg} showPie={showPie} circleFill={circleFill} />
                  </g>
                </g>
              );
            })}
            <g className="geo-labels">
              {countryNodes.map((c) => {
                const displayR =
                  hoveredPanelDomain && hoverDomainScale ? hoverDomainScale(c.agg.slices[hoveredPanelDomain]) : c.r;
                return (
                  <text key={c.cc} className="country-label" x={c.x} y={c.y + displayR + 18}>
                    {(COUNTRY_LABELS[c.cc] ?? c.cc).toUpperCase()}
                  </text>
                );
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
                onClickMember={chooseInstitution}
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
    if (sketch) return;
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
    <g className="geo-scene geo-scene-out" data-skip={transition.dir === "in" ? (transition.cc ?? undefined) : undefined} style={outStyle}>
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


  const hoverCardContent = hover && <>
          <div className="title">{logoSketch ? studyInstitutionName(hover.title) : hover.title}</div>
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
                  <i className="domain-dot" style={{ background: logoSketch ? DOMAIN_COLORS_VIVID[k] : DOMAIN_SHADES[k] }} />
                  {DOMAIN_LABELS[k]}
                </span>
                <b>{Math.round((100 * hover.agg.slices[k]) / total)}%</b>
              </div>
            );
          })}
          <div className="geo-caveat">
            {sizeByPeople
              ? "Authors in the corpus, each counted once."
              : sizeByCitations
              ? hover.agg.citationsWindowed
                ? "Citations from papers published in the selected window, summed per author — co-authored work may count more than once."
                : "Summed corpus h-index across authors — an influence proxy, not a raw citation count."
              : hover.agg.papersDistinct
                ? "Distinct papers — a co-authored work is counted once here."
                : "Papers per person — co-authored work may count more than once."}
          </div>
  </>;

  return (
    <div data-country={countryScope} className={"geo-view" + (panelAgg ? " has-panel" : "") + (logoSketch ? " logo-country-sketch" : "")}>
      {logoSketch && composition ? <CountryLogoMap key={composition.code} composition={composition} geometry={hiGeo?.[composition.code] ?? NORDICS_GEO[composition.code]} institutions={countryUniAgg} metric={state.geoSizeMetric} domain={hoveredPanelDomain} activeInstitution={hover?.title ?? null}
        onChoose={chooseInstitution}
        onInspect={(item, anchor, preferred) => setHover({ title: item.name, agg: item.agg, anchor, preferred, x: 0, y: 0 })}
        onLeave={() => setHover(null)} /> : <svg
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
      </svg>}

      {countryScope && !logoSketch && (
        <div className="country-heading-study">
        <h1 className="country-study-title">{labelForScope(state.scope)}</h1>
        <button
          type="button"
          className="geo-back"
          aria-label="Back to New Nordics"
          onClick={() => {
            setHover(null);
            dispatch({ type: "SET_SCOPE", scope: NORDICS_SCOPE });
          }}
        >
          <span className="geo-back-arrow" aria-hidden="true">
            ←
          </span>{" "}
          <span className="geo-back-prefix">Back to</span>
          <br />
          <span className="geo-back-region">New Nordics</span>
        </button>
        </div>
      )}

      {panelAgg && (
        <div ref={studyPanelRef} className="geo-aid-panel glass-panel" data-obscured={logoSketch && studyPanelObscured}>
          {logoSketch ? (
            <header className="country-panel-header">
              <button type="button" className="country-panel-back" onClick={() => {
                setHover(null);
                dispatch({ type: "SET_SCOPE", scope: NORDICS_SCOPE });
              }}>← New Nordics</button>
              <h1>{labelForScope(state.scope)}</h1>
              <div className="country-panel-context">Quantum papers · {studyPeriodYear !== null
                ? <>Since <StudyYear year={studyPeriodYear} /></>
                : "All years"}</div>
            </header>
          ) : <div className="aid-head">{labelForScope(state.scope)}</div>}
          <div className="aid-sub" title={panelNote}>
            {sizeByPeople ? (
              <>
                <AnimatedNumber value={panelAgg.people} /> authors
              </>
            ) : (
              <>
                <AnimatedNumber value={panelAgg.people} /> people ·{" "}
                <AnimatedNumber value={sizeByCitations ? panelAgg.citations : panelAgg.papers} />{" "}
                {sizeByCitations ? "citations" : "papers"}
              </>
            )}
          </div>

          <div className="aid-overview">
            <svg width={panelR * 2 + 4} height={panelR * 2 + 4} viewBox={logoSketch ? `0 0 ${panelR * 2 + 4} ${panelR * 2 + 4}` : undefined} className="aid-pie-svg">
              <g transform={`translate(${panelR + 2},${panelR + 2})`}>
                <PieGlyph
                  r={panelR}
                  agg={panelAgg}
                  highlight={hoveredPanelDomain}
                  colors={logoSketch ? DOMAIN_COLORS_VIVID : DOMAIN_SHADES}
                  slicesKey={panelSlicesKey}
                  onSliceHover={setHoveredPanelDomain}
                  onSliceLeave={() => setHoveredPanelDomain(null)}
                  onSliceSelect={logoSketch ? setSelectedStudyDomain : undefined}
                  selectedDomain={logoSketch && selectedStudyDomain !== "all" ? selectedStudyDomain : undefined}
                />
                {logoSketch && <g className="study-pie-all" role="button" tabIndex={0}
                  aria-label="All domains: show institution ranking"
                  aria-pressed={selectedStudyDomain === "all"}
                  data-active={hoveredAllDomains || selectedStudyDomain === "all"}
                  onMouseEnter={() => { setHoveredAllDomains(true); setHoveredPanelDomain(null); }}
                  onMouseLeave={() => setHoveredAllDomains(false)}
                  onFocus={() => { setHoveredAllDomains(true); setHoveredPanelDomain(null); }}
                  onBlur={() => setHoveredAllDomains(false)}
                  onClick={() => setSelectedStudyDomain("all")}
                  onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelectedStudyDomain("all"); } }}>
                  <circle className="study-pie-all-hit" r={panelR + 9} />
                  <circle className="study-pie-all-line" r={panelR + 7} />
                  <circle className="study-pie-all-sweep" r={panelR + 7} pathLength={100} aria-hidden="true" />
                </g>}
              </g>
            </svg>
            {logoSketch ? <div className="aid-caption study-pie-help" role="tooltip">
              <div>{hoveredAllDomains || !hoveredPanelDomain ? "All domains" : DOMAIN_LABELS[hoveredPanelDomain]} · {panelUnit}</div>
              <div>Rank all institutions</div>
            </div> : <div className="aid-caption">
              <div>{`Grey wedges show each domain's share of the ${panelUnit} here`}</div>
              <div>Hover a domain below to pick it out in colour</div>
            </div>}
          </div>
          <div className="aid-domains">
            {logoSketch && (
            <button type="button" className="study-all-domains" data-visible={selectedStudyDomain !== null}
              disabled={selectedStudyDomain === null} aria-hidden={selectedStudyDomain === null}
              aria-label="Back to domain overview" title="Back to domain overview" onClick={() => {
              setSelectedStudyDomain(null);
              setHoveredPanelDomain(null);
            }}>
              <svg className="study-back-icon" viewBox="0 0 22 20" aria-hidden="true">
                <path className="study-back-tail" d="M2 10H19" />
                <path d="M7 5L2 10L7 15" />
              </svg>
            </button>
            )}
            {logoSketch && selectedStudyDomain !== null && <div className="aid-domain"
              onMouseEnter={() => setHoveredPanelDomain(selectedStudyDomain === "all" ? null : selectedStudyDomain)}
              onMouseLeave={() => setHoveredPanelDomain(null)}>
              <div className="aid-domain-head study-total-heading">
                <span className="aid-domain-label">{selectedStudyDomain === "all" ? "All domains" : DOMAIN_LABELS[selectedStudyDomain]}</span>
              </div>
              {/* Keep the same list mounted: rows move between ranks while the
                  panel retains its natural height throughout domain changes. */}
              <StudyLeaderboard id={`study-ranking-${selectedStudyDomain}`}
                rows={selectedStudyDomain === "all" ? panelTotalRanking : panelDomainRanking[selectedStudyDomain]}
                onChoose={chooseInstitution} />
            </div>}
            {PANEL_DOMAIN_ORDER.map((k, d) => (
              <div
                key={k}
                hidden={logoSketch && selectedStudyDomain !== null}
                className="aid-domain"
                style={!logoSketch && hoveredPanelDomain === k ? { backgroundColor: hexToRgba(DOMAIN_COLORS_VIVID[k], 0.1) } : undefined}
                onMouseEnter={() => setHoveredPanelDomain(k)}
                onMouseLeave={() => setHoveredPanelDomain(null)}
              >
                <div className="aid-domain-head"
                  data-selected={logoSketch && selectedStudyDomain === k}
                  role={logoSketch && selectedStudyDomain !== k ? "button" : undefined}
                  tabIndex={logoSketch && selectedStudyDomain !== k ? 0 : undefined}
                  aria-expanded={logoSketch && selectedStudyDomain !== k ? false : undefined}
                  aria-controls={logoSketch && selectedStudyDomain !== k ? `study-ranking-${k}` : undefined}
                  onClick={logoSketch && selectedStudyDomain !== k ? () => setSelectedStudyDomain(k) : undefined}
                  onKeyDown={logoSketch && selectedStudyDomain !== k ? e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelectedStudyDomain(k); } } : undefined}
                  onFocus={logoSketch && selectedStudyDomain !== k ? () => setHoveredPanelDomain(k) : undefined}
                  onBlur={logoSketch && selectedStudyDomain !== k ? () => setHoveredPanelDomain(null) : undefined}>
                  <span className="aid-domain-label">
                    {(!logoSketch || selectedStudyDomain !== k) && <i className="aid-domain-dot" style={{ background: DOMAIN_COLORS_VIVID[k] }} />}
                    {DOMAIN_LABELS[k]}
                  </span>
                  {(!logoSketch || selectedStudyDomain !== k) && <span className="aid-domain-count">
                    {sizeByPeople ? (
                      <AnimatedNumber value={panelAgg.peopleSlices[k]} delay={blockDelay(d)} />
                    ) : (
                      <>
                        <AnimatedNumber value={panelDomainPeople[k]} delay={blockDelay(d)} /> people ·{" "}
                        <AnimatedNumber value={panelAgg[panelSlicesKey][k]} delay={blockDelay(d)} />
                      </>
                    )}{" "}
                    {sizeByPeople ? "authors" : sizeByCitations ? "citations" : "papers"}
                  </span>}
                </div>
                {/* rows are positioned by rank and keyed by name, so a re-rank slides them to their new slot */}
                {!logoSketch && <div className="aid-domain-list" style={{ height: panelDomainRanking[k].length * AID_ROW_H }}>
                  {panelDomainRanking[k].map((row, i) => (
                    <div className="aid-domain-row" key={row.name} style={{
                        transform: `translateY(${i * AID_ROW_H}px)`,
                        transitionDelay: `${rowDelay(d, i)}ms`,
                        animationDelay: `${rowDelay(d, i)}ms`,
                      }}
                    >
                      <span className="rank">{i + 1}</span>
                      <span className="name">{logoSketch ? studyInstitutionName(row.name) : row.name}</span>
                      <span className="value">
                        <AnimatedNumber value={row.value} delay={rowDelay(d, i)} />
                      </span>
                    </div>
                  ))}
                </div>}
              </div>
            ))}
          </div>
        </div>
      )}

      {hover && (logoSketch && hover.anchor ? (
        <StudyHoverCard key={hover.title} anchor={hover.anchor} preferred={hover.preferred ?? "right"}
          panelRef={studyPanelRef} onOverlap={setStudyPanelObscured}>
          {hoverCardContent}
        </StudyHoverCard>
      ) : <div className="geo-hover-card glass-panel" style={{ left: hover.x + 18, top: hover.y + 18 }}>{hoverCardContent}</div>)}
    </div>
  );
}
