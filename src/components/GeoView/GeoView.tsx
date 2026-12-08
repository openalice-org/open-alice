import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { geoMercator, geoPath as d3GeoPath, geoCentroid } from "d3-geo";
import { scaleSqrt, scalePow } from "d3-scale";
import { mean, sum } from "d3-array";
import { pie as d3Pie, arc as d3Arc } from "d3-shape";
import { useAppState } from "../../state/AppState";
import { timeWindowCutoff } from "../../lib/people";
import CountryFlag from "./CountryFlag";
import CountryLogos from "./CountryLogos";
import InstitutionIsotype from "./InstitutionIsotype";
import { StudyHoverCard } from "./StudyHoverCard";
import { studyInstitutionName } from "../../lib/studyInstitutionName";
import { compositionFit, compositionFor } from "./countryCompositions";
import type { DomainShares, GeoSizeMetric, Person, PaperCounts } from "../../types";
import { COUNTRY_LABELS, COUNTRY_ORDER, NORDICS_SCOPE, labelForScope, universityCountryMap } from "../../lib/institutions";
import { UNI_GEO } from "../../lib/uniGeo";
import { CITY_COUNTRY, CITY_FAN, CITY_UNIS } from "../../lib/cityGeo";
import { DOMAIN_LABELS, DOMAIN_ORDER, DOMAIN_SHADES, aggregateGeo, type GeoAggregate } from "../../lib/geoAggregate";
import { DOMAIN_COLORS_VIVID } from "../../lib/ternary";
import nordicsGeoRaw from "../../data/nordicsGeo.json";
import { fmtInt } from "../../lib/format";
import { AnimatedNumber } from "../AnimatedNumber";
import "./GeoView.css";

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
// the aid panel updates top to bottom: header, then each domain row
const STAGE_BLOCK_MS = 220;
const blockDelay = (d: number) => 120 + d * STAGE_BLOCK_MS;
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

/** Slides the `[data-flip]` children of `ref` to their new place when their order
 * changes (new ones fade in), instead of jumping. Used by the Nordics side panel. */
function useFlip(ref: RefObject<HTMLElement | null>) {
  const previous = useRef<{ order: string; tops: Map<string, number> } | null>(null);
  useLayoutEffect(() => {
    const box = ref.current;
    const els = [...(box?.querySelectorAll<HTMLElement>("[data-flip]") ?? [])];
    const boxTop = box?.getBoundingClientRect().top ?? 0;
    const tops = new Map(
      els.map((el) => {
        const t = getComputedStyle(el).transform;
        const inFlight = t === "none" ? 0 : new DOMMatrixReadOnly(t).m42;
        return [el.dataset.flip!, el.getBoundingClientRect().top - boxTop - inFlight] as const;
      }),
    );
    const order = els.map((el) => el.dataset.flip).join("|");
    const old = previous.current;
    if (old && old.order !== order && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      els.forEach((el) => {
        const key = el.dataset.flip!;
        const before = old.tops.get(key);
        if (before === undefined) {
          el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 350, easing: "ease" });
          return;
        }
        const dy = before - tops.get(key)!;
        if (Math.abs(dy) < 1) return;
        el.animate([{ transform: `translateY(${dy}px)` }, { transform: "translateY(0)" }], {
          duration: 450,
          easing: "cubic-bezier(0.3, 0.7, 0.2, 1)",
        });
      });
    }
    previous.current = { order, tops };
  });
}

// The Nordics intro plays the first time the view opens and never again in this
// session: the dots pop in as a wave from Sweden, then every dot shows its hover
// effect (same wave), and finally all of them let go at the same moment.
let nordicsIntroPlayed = false;
const INTRO_ARRIVE_BASE_MS = 120; // first dot (Sweden) starts popping in
const INTRO_ARRIVE_SPAN_MS = 450; // extra delay for the farthest dot
const INTRO_ON_BASE_MS = 900; // Sweden's hover effect switches on
const INTRO_ON_SPAN_MS = 850; // extra delay for the farthest dot
const INTRO_HOLD_MS = 700; // all effects stay on this long, then release together

interface GeoViewProps {
  people: Person[];
  paperCounts: PaperCounts | null;
}

interface HoverCard {
  x: number;
  y: number;
  title: string;
  agg: GeoAggregate;
  /** set for a hovered logo: the card attaches to this element instead of following the mouse */
  anchor?: SVGGraphicsElement;
  preferred?: "left" | "right";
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
  /** Clicking a slice picks that domain (Nordics overview panel). */
  onSliceSelect?: (k: keyof DomainShares) => void;
}) {
  const slices = agg[slicesKey];
  const total = DOMAIN_ORDER.reduce((s, k) => s + slices[k], 0);
  if (total <= 0) return <circle r={r} className="geo-pie-fallback" />;
  const arcGen = d3Arc<{ value: number }>().innerRadius(0).outerRadius(r);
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
            style={{ fill, cursor: onSliceSelect || onSliceHover ? "pointer" : undefined }}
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
  colorInside = false,
}: {
  r: number;
  displayR: number;
  agg: GeoAggregate;
  showPie: boolean;
  circleFill: string;
  /** On hover show the domain mix in the real domain colours, out to the full radius of the circle. */
  colorInside?: boolean;
}) {
  return (
    <>
      <circle className="geo-domain-circle" r={displayR} style={{ fill: circleFill, opacity: showPie ? 0 : 1 }} />
      <g className="geo-uni-pie-fade" style={{ opacity: showPie ? 1 : 0 }}>
        <PieGlyph r={r} agg={agg} colors={colorInside ? DOMAIN_COLORS_VIVID : undefined} />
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

export default function GeoView({ people, paperCounts }: GeoViewProps) {
  const { state, dispatch } = useAppState();
  const [hover, setHover] = useState<HoverCard | null>(null);
  // Hovering a domain SECTION in the aid panel only — the panel's overview
  // pie never changes size and never swaps to a specific institution's own
  // mix (map hover stays fully separate, driving only its usual tooltip via
  // `hover` above); this just recolors the pie's slices in place.
  const [pointerPanelDomain, setHoveredPanelDomain] = useState<keyof DomainShares | null>(null);
  // A domain picked by clicking it stays highlighted after the mouse leaves.
  // ("all" = the ring: compare everything with all domains combined)
  const [selectedDomain, setSelectedDomain] = useState<keyof DomainShares | "all" | null>(null);
  const countryScope = state.scope.startsWith("country:") ? state.scope.slice(8) : null;
  const hoveredPanelDomain = pointerPanelDomain ?? (selectedDomain === "all" ? null : selectedDomain);
  // pointing at the thin ring around the panel pie (the way back to all domains)
  const [ringHover, setRingHover] = useState(false);

  useEffect(() => {
    setHoveredPanelDomain(null);
    setSelectedDomain(null);
  }, [countryScope]);

  const uniCountry = useMemo(() => universityCountryMap(people), [people]);

  // Real d3-geo Mercator projection, refit to whichever geometry is on
  // screen — the whole Nordics GeometryCollection, or just the drilled-into
  // country — mirroring SPRINT 13's renderGeo (it recomputes the projection
  // per level rather than panning/zooming a fixed one).
  const [hiGeo, setHiGeo] = useState<Record<string, GeoGeometry> | null>(hiGeoCache);
  useEffect(() => {
    // the detailed maps are used on the Nordics view too, so load them as soon as the view opens
    if (hiGeo) return;
    let alive = true;
    loadHiGeo().then((g) => alive && setHiGeo(g));
    return () => {
      alive = false;
    };
  }, [hiGeo]);

  const projection = useMemo(() => {
    const geom = countryScope
      ? NORDICS_GEO[countryScope]
      : { type: "GeometryCollection", geometries: Object.values(NORDICS_GEO) };
    const composition = compositionFor(countryScope);
    if (composition) {
      // Fit the country exactly as its logo composition does, then scale and shift that whole
      // layout into this scene: the hand-placed logos and leader lines then land where they should.
      const base = geoMercator().fitExtent(composition.extent, geom as never);
      if (composition.alignNorth) {
        const top = d3GeoPath(base).bounds(geom as never)[0][1];
        const [x, y] = base.translate();
        base.translate([x, y - top]);
      }
      const { s, tx, ty } = compositionFit(composition, VIEW_W, VIEW_H);
      const [x, y] = base.translate();
      return base.scale(base.scale() * s).translate([tx + s * x, ty + s * y]);
    }
    return geoMercator().fitExtent(
      [
        [MARGIN_X, MARGIN_Y],
        [VIEW_W - MARGIN_X, VIEW_H - MARGIN_Y],
      ],
      geom as never,
    );
  }, [countryScope]);

  // one decimal is plenty at this scale and keeps the detailed outlines light
  const path = useMemo(() => d3GeoPath(projection).digits(1), [projection]);
  // Outlines come from the detailed maps once they are in (the coarse ones until then). The path strings
  // are worked out once per fit, not on every render, since the detailed shapes are large.
  const outlinePaths = useMemo(() => {
    const ccs = countryScope ? [countryScope] : COUNTRY_ORDER;
    return Object.fromEntries(ccs.map((cc) => [cc, path((hiGeo?.[cc] ?? NORDICS_GEO[cc]) as never) ?? undefined])) as Record<string, string | undefined>;
  }, [path, hiGeo, countryScope]);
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
      // Norway's bubble sits just north of Oslo, not on the far-north centre of the country.
      const anchor: [number, number] = c.cc === "NO" ? [10.75, 60.25] : geoCentroid(NORDICS_GEO[c.cc] as never);
      const [x, y] = projection(anchor) ?? [0, 0];
      return { ...c, r: Math.max(6, r(sizeMetricValue(c.agg, state.geoSizeMetric))), x, y };
    });
  }, [people, paperCounts, uniCountry, projection, state.geoSizeMetric, state.timeWindow]);

  // ---- first-visit intro: dots appear in turn, then each shows its hover effect in turn ----------
  const [intro, setIntro] = useState(() => !nordicsIntroPlayed && !countryScope);
  const [introOn, setIntroOn] = useState<ReadonlySet<string>>(() => new Set());
  // Delays radiate outward from Sweden; the far tail (Iceland) is compressed so
  // it belongs to the same gesture instead of arriving as an afterthought.
  const introKey = countryNodes.map((c) => `${c.cc}:${Math.round(c.x)}:${Math.round(c.y)}`).join(",");
  const introDelays = useMemo(() => {
    const nodes = introKey
      ? introKey.split(",").map((s) => {
          const [cc, x, y] = s.split(":");
          return { cc, x: +x, y: +y };
        })
      : [];
    const centre = nodes.find((n) => n.cc === "SE") ?? nodes[0];
    if (!centre) return new Map<string, { arrive: number; on: number }>();
    const dist = nodes.map((n) => ({ cc: n.cc, d: Math.hypot(n.x - centre.x, n.y - centre.y) }));
    const far = Math.max(1, ...dist.map((n) => n.d));
    return new Map(
      dist.map(({ cc, d }) => {
        const t = d / far;
        const travel = Math.min(t, 0.45) + Math.max(0, t - 0.45) * 0.2;
        return [
          cc,
          {
            arrive: Math.round(INTRO_ARRIVE_BASE_MS + INTRO_ARRIVE_SPAN_MS * travel),
            on: Math.round(INTRO_ON_BASE_MS + INTRO_ON_SPAN_MS * travel),
          },
        ] as const;
      }),
    );
  }, [introKey]);
  useEffect(() => {
    if (!intro || introDelays.size === 0) return;
    const timers: number[] = [];
    let lastOn = 0;
    introDelays.forEach(({ on }, cc) => {
      lastOn = Math.max(lastOn, on);
      timers.push(window.setTimeout(() => setIntroOn((prev) => new Set(prev).add(cc)), on));
    });
    timers.push(
      window.setTimeout(() => {
        nordicsIntroPlayed = true;
        setIntroOn(new Set());
        setIntro(false);
      }, lastOn + INTRO_HOLD_MS),
    );
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [intro, introDelays]);
  // Any real interaction ends the intro for good.
  useEffect(() => {
    if (intro && (hover || countryScope)) {
      nordicsIntroPlayed = true;
      setIntroOn(new Set());
      setIntro(false);
    }
  }, [intro, hover, countryScope]);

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

  const panelAllRanking = useMemo(
    () =>
      panelRows
        .map((u) => ({ name: u.name, value: sizeByPeople ? u.agg.people : sizeByCitations ? u.agg.citations : u.agg.papers }))
        .filter((row) => row.value > 0)
        .sort((a, b) => b.value - a.value),
    [panelRows, sizeByPeople, sizeByCitations],
  );

  const panelDomainFull = useMemo(() => {
    const result = {} as Record<keyof DomainShares, { name: string; value: number }[]>;
    PANEL_DOMAIN_ORDER.forEach((k) => {
      result[k] = panelRows
        .map((u) => ({ name: u.name, value: u.agg[panelSlicesKey][k] }))
        .filter((row) => row.value > 0)
        .sort((a, b) => b.value - a.value);
    });
    return result;
  }, [panelRows, panelSlicesKey]);

  const domainsRef = useRef<HTMLDivElement>(null);
  useFlip(domainsRef);

  // ---- cross-zoom between the Nordics and a country --------------------------------------------------
  // The projection is refitted per scope, so the scenes differ only by a scale and a shift. On a scope
  // change the previous scene is kept for a moment: it zooms to where it lands in the new fit while
  // fading out, and the new scene zooms in from where it would have been while fading in.
  const countryComposition = compositionFor(countryScope);
  // the hovered logo's card can cover the side panel; the panel then blurs out of the way
  const studyPanelRef = useRef<HTMLDivElement>(null);
  const [studyPanelObscured, setStudyPanelObscured] = useState(false);
  // The panel's height follows its content with a transition instead of jumping (rows come and go).
  const panelBodyRef = useRef<HTMLDivElement>(null);
  const [panelHeight, setPanelHeight] = useState<number | null>(null);
  const hasPanel = !!panelAgg;
  useLayoutEffect(() => {
    const body = panelBodyRef.current;
    const panel = studyPanelRef.current;
    if (!body || !panel) return;
    const measure = () => setPanelHeight(body.offsetHeight + (panel.offsetHeight - panel.clientHeight));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(body);
    return () => observer.disconnect();
  }, [hasPanel]);
  const scene = (
    <>
        <g className="geo-land" data-intro={intro ? "" : undefined}>
          {!countryScope
            ? COUNTRY_ORDER.map((cc) => {
                const label = COUNTRY_LABELS[cc] ?? cc;
                const node = countryNodes.find((c) => c.cc === cc);
                return (
                  <path
                    key={cc}
                    className="geo-outline"
                    data-cc={cc}
                    data-hovered={hover?.title === label || introOn.has(cc) ? "" : undefined}
                    data-hoverable={node ? "" : undefined}
                    onMouseEnter={node ? (e) => setHover({ x: e.clientX, y: e.clientY, title: label, agg: node.agg }) : undefined}
                    onMouseLeave={node ? () => setHover(null) : undefined}
                    d={outlinePaths[cc]}
                  />
                );
              })
            : <path className="geo-outline" data-cc={countryScope} d={outlinePaths[countryScope]} />}
        </g>

        {!countryScope ? (
          <>
            {countryNodes.map((c) => {
              const label = COUNTRY_LABELS[c.cc] ?? c.cc;
              const showPie = hover?.title === label || introOn.has(c.cc);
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
                    <g
                      className="geo-hover-fx"
                      data-on={showPie ? "" : undefined}
                      data-intro={intro ? "" : undefined}
                      style={{ "--arrive": `${introDelays.get(c.cc)?.arrive ?? 0}ms` } as CSSProperties}
                    >
                      <circle className="geo-hover-halo" r={displayR + 8} />
                      <GeoGlyph r={c.r} displayR={displayR} agg={c.agg} showPie={showPie} circleFill={circleFill} colorInside />
                    </g>
                  </g>
                </g>
              );
            })}
          </>
        ) : countryComposition ? (
          <CountryLogos
            composition={countryComposition}
            fit={compositionFit(countryComposition, VIEW_W, VIEW_H)}
            projection={projection}
            institutions={countryUniAgg}
            activeName={hover?.title ?? null}
            onHover={(item, anchor, preferred) => setHover({ x: 0, y: 0, title: item.name, agg: item.agg, anchor, preferred })}
            onLeave={() => setHover(null)}
            onChoose={(name) => dispatch({ type: "SET_SCOPE", scope: name })}
          />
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
  // leaving a country that shows logos (no bubbles to merge): the logos go at once and the zoom starts at once
  const outOfLogos = transition?.dir === "out" && compositionFor(transition.cc) !== null;
  const leavingLayer = transition && (
    <g key="leaving" className="geo-scene geo-scene-out" data-logos={outOfLogos || undefined} data-skip={transition.dir === "in" ? (transition.cc ?? undefined) : undefined} style={outStyle}>
      {transition.from.scene}
    </g>
  );
  const currentLayer = (
    <g
      key="current"
      className={"geo-scene" + (transition ? " geo-scene-in" : "")}
      data-logos={outOfLogos || undefined}
      data-skip={transition?.dir === "out" ? (transition.cc ?? undefined) : undefined}
      style={inStyle}
    >
      {scene}
    </g>
  );

  return (
    <div className={"geo-view" + (panelAgg ? " has-panel" : "")}>
      <svg
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        className="geo-svg"
        data-dir={transition?.dir}
        style={{ "--geo-ms": `${GEO_ZOOM_MS}ms` } as CSSProperties}
      >
        <defs>
          <filter id="institution-greyscale" colorInterpolationFilters="sRGB">
            <feColorMatrix type="saturate" values="0" />
          </filter>
        </defs>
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

      {panelAgg && (
        <div
          ref={studyPanelRef}
          className="geo-aid-panel glass-panel"
          data-simple=""
          data-obscured={studyPanelObscured || undefined}
          style={panelHeight !== null ? { height: panelHeight } : undefined}
        >
            <div ref={panelBodyRef} className="aid-panel-body">
              <div className={"aid-heading" + (selectedDomain || countryScope ? " has-back" : "")}>
                {(selectedDomain || countryScope) && (
                  // one step back: out of a picked domain / the all-domains view first, then out of a country
                  <button
                    type="button"
                    className="aid-back"
                    aria-label={selectedDomain ? "Back to all domains" : "Back to New Nordics"}
                    title={selectedDomain ? "Back to all domains" : "Back to New Nordics"}
                    onClick={() => {
                      if (selectedDomain) {
                        setSelectedDomain(null);
                        return;
                      }
                      setHover(null);
                      dispatch({ type: "SET_SCOPE", scope: NORDICS_SCOPE });
                    }}
                  >
                    ←
                  </button>
                )}
                <div>
                  <div className="aid-head">
                    {selectedDomain === "all" ? "All domains" : selectedDomain ? DOMAIN_LABELS[selectedDomain] : labelForScope(state.scope)} since{" "}
                    {state.timeWindow === "all" ? 1950 : timeWindowCutoff(state.timeWindow)}
                  </div>
                  <div className="aid-sub" title={panelNote}>
                    <AnimatedNumber
                      value={
                        selectedDomain && selectedDomain !== "all"
                          ? panelAgg[panelSlicesKey][selectedDomain]
                          : sizeByPeople
                            ? panelAgg.people
                            : sizeByCitations
                              ? panelAgg.citations
                              : panelAgg.papers
                      }
                    />{" "}
                    {panelUnit}
                  </div>
                </div>
              </div>
              <div className="aid-overview aid-overview-simple">
                <svg width={320} height={124} viewBox="0 0 320 124" className="aid-pie-svg">
                  <g transform="translate(160,60)">
                    <PieGlyph
                      r={52}
                      agg={panelAgg}
                      highlight={hoveredPanelDomain}
                      colors={DOMAIN_COLORS_VIVID}
                      slicesKey={panelSlicesKey}
                      onSliceHover={setHoveredPanelDomain}
                      onSliceLeave={() => setHoveredPanelDomain(null)}
                      onSliceSelect={setSelectedDomain}
                    />
                    <g
                      className="study-pie-all"
                      role="button"
                      tabIndex={0}
                      aria-label={`All domains: compare all ${countryScope ? "institutions" : "countries"}`}
                      aria-pressed={selectedDomain === "all"}
                      data-active={ringHover || selectedDomain === "all" ? "true" : undefined}
                      onMouseEnter={() => {
                        setRingHover(true);
                        setHoveredPanelDomain(null);
                      }}
                      onMouseLeave={() => setRingHover(false)}
                      onFocus={() => setRingHover(true)}
                      onBlur={() => setRingHover(false)}
                      onClick={() => setSelectedDomain("all")}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSelectedDomain("all");
                        }
                      }}
                    >
                      <circle className="study-pie-all-hit" r={61} />
                      <circle className="study-pie-all-line" r={59} />
                      <circle className="study-pie-all-sweep" r={59} pathLength={100} aria-hidden="true" />
                    </g>
                  </g>
                </svg>
                <div className="aid-caption study-pie-help" role="tooltip" data-visible={ringHover || undefined}>
                  <div>All domains · {panelUnit}</div>
                  <div>Compare all {countryScope ? "institutions" : "countries"}</div>
                </div>
              </div>
              <div className="aid-domains" ref={domainsRef}>
                <div className="aid-unit">{panelUnit}</div>
                {selectedDomain
                  ? (selectedDomain === "all" ? panelAllRanking : panelDomainFull[selectedDomain]).map((row) => {
                    const cc = countryScope ? undefined : COUNTRY_ORDER.find((c) => (COUNTRY_LABELS[c] ?? c) === row.name);
                    return (
                      <button
                        key={row.name}
                        data-flip={row.name}
                        type="button"
                        className="aid-rank-row"
                        onClick={() => {
                          setHover(null);
                          if (countryScope) dispatch({ type: "SET_SCOPE", scope: row.name });
                          else if (cc) dispatch({ type: "SET_SCOPE", scope: "country:" + cc });
                        }}
                      >
                        <span className="name">
                          {cc && <CountryFlag country={cc} />}
                          {countryScope && <InstitutionIsotype country={countryScope} name={row.name} />}
                          <span className="name-text">{row.name}</span>
                        </span>
                        <span className="value">
                          <AnimatedNumber value={row.value} />
                        </span>
                      </button>
                    );
                  })
                  : [...PANEL_DOMAIN_ORDER]
                      .sort((a, b) => panelAgg[panelSlicesKey][b] - panelAgg[panelSlicesKey][a])
                      .map((k, d) => (
                        <div
                          key={k}
                          data-flip={k}
                          className="aid-domain"
                          style={hoveredPanelDomain === k ? { backgroundColor: hexToRgba(DOMAIN_COLORS_VIVID[k], 0.1) } : undefined}
                          onMouseEnter={() => setHoveredPanelDomain(k)}
                          onMouseLeave={() => setHoveredPanelDomain(null)}
                          onClick={() => setSelectedDomain(k)}
                        >
                          <div className="aid-domain-head">
                            <span className="aid-domain-label">
                              <i className="aid-domain-dot" style={{ background: DOMAIN_COLORS_VIVID[k] }} />
                              {DOMAIN_LABELS[k]}
                            </span>
                            <span className="aid-domain-count">
                              <AnimatedNumber value={panelAgg[panelSlicesKey][k]} delay={blockDelay(d)} />
                            </span>
                          </div>
                        </div>
                      ))}
              </div>
            </div>
        </div>
      )}

      {hover && countryScope && (
        hover.anchor ? (
          <StudyHoverCard
            key={hover.title}
            anchor={hover.anchor}
            preferred={hover.preferred ?? "right"}
            panelRef={studyPanelRef}
            onOverlap={setStudyPanelObscured}
          >
            <div className="title">{hover.anchor ? studyInstitutionName(hover.title) : hover.title}</div>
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
                  <i className="domain-dot" style={{ background: hover.anchor ? DOMAIN_COLORS_VIVID[k] : DOMAIN_SHADES[k] }} />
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
          </StudyHoverCard>
        ) : (
          <div className="geo-hover-card glass-panel" style={{ left: hover.x + 18, top: hover.y + 18 }}>
            <div className="title">{hover.anchor ? studyInstitutionName(hover.title) : hover.title}</div>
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
                  <i className="domain-dot" style={{ background: hover.anchor ? DOMAIN_COLORS_VIVID[k] : DOMAIN_SHADES[k] }} />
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
          </div>
        )
      )}
    </div>
  );
}
