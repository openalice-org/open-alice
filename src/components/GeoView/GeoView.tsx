import MapRows from "./MapRows";
import MapPeaks from "./MapPeaks";
import { PatentRings } from "./TerrainPaint";
import { hasMeasure } from "../../funding/mapMeasures";
import { localSites, type Reading } from "../../funding/mapReadings";
import { useFunding } from "../../funding/FundingContext";
import { useShards } from "../../state/ShardContext";
import PanelSlot from "../GraphPanel/PanelSlot";
import { useSubjectPanel } from "../GraphPanel/useSubjectPanel";
import { useGraphPanel, usePanelSort, type PanelSort } from "../../state/GraphPanel";
import { useScopeHover } from "../../state/ScopeHover";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { geoMercator, geoPath as d3GeoPath, geoCentroid } from "d3-geo";
import { scaleSqrt, scalePow } from "d3-scale";
import { mean, sum } from "d3-array";
import { pie as d3Pie, arc as d3Arc } from "d3-shape";
import { useAppState } from "../../state/AppState";
import CountryFlag from "./CountryFlag";
import UniversityHeatmap from "./UniversityHeatmap";
import { heatReference, overviewShift, projectInstitutions } from "./universityHeat";
import CountryLogos from "./CountryLogos";
import InstitutionIsotype from "./InstitutionIsotype";
import { StudyHoverCard } from "./StudyHoverCard";
import { studyInstitutionName } from "../../lib/studyInstitutionName";
import { compositionFit, compositionFor } from "./countryCompositions";
import { isYearRange } from "../../lib/people";
import type { GeoSizeMetric, Person, PaperCounts, TimeWindow } from "../../types";
import { COUNTRY_LABELS, COUNTRY_ORDER, labelForScope } from "../../lib/institutions";
import { UNI_GEO } from "../../lib/uniGeo";
import { CITY_COUNTRY, CITY_FAN, CITY_UNIS } from "../../lib/cityGeo";
import { shardNames } from "../../fields/mockShards";
import { DOMAIN_LABELS, DOMAIN_SHADES, GEO_COLOURS as DOMAIN_COLORS_VIVID, aggregateGeo, primaryDomainTotals, type GeoAggregate } from "../../lib/geoAggregate";

import nordicsGeoRaw from "../../data/nordicsGeo.json";
import { fmtInt } from "../../lib/format";
import { AnimatedNumber } from "../AnimatedNumber";
import "./GeoView.css";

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
function slicesFor(metric:PanelSort) {
  return metric === "citations" ? "citationSlices" : metric === "papers" ? "slices" : "peopleSlices";
}

function institutionWeights(people: Person[], paperCounts: PaperCounts | null, period: TimeWindow,
  shard: keyof typeof shardNames, metric: Exclude<PanelSort, "name" | "funding">, domain: string | null, insideSensing: boolean) {
  const groups = new Map<string, Person[]>();
  for (const p of people) {
    const group = groups.get(p.university) ?? [];
    group.push(p);
    groups.set(p.university, group);
  }
  return Array.from(groups, ([name, members]) => {
    if (domain) return { name, value:primaryDomainTotals(members, shard, period, metric, insideSensing)[domain] };
    const agg = aggregateGeo(members, paperCounts?.by_institution?.[name], paperCounts?.domain_by_institution?.[name],
      period, shard, insideSensing);
    const mix = { ...agg[slicesFor(metric)] };
    const unknown = agg[metric] - Object.values(mix).reduce((a,b) => a+b,0);
    if (unknown > .001) mix.unknown = unknown;
    return { name, value: agg[metric], mix };
  });
}

interface GeoViewProps {
  heatBaseline?: { people: Person[]; matching?: Person[]; paperCounts: PaperCounts | null };
  universityCountries: Map<string, string>;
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

/** Country and university markers show each domain's share on the map. */
function PieGlyph({ r, slices, colors = DOMAIN_SHADES }: {
  r: number;
  slices: Record<string, number>;
  colors?: Record<string, string>;
}) {
  const keys = Object.keys(slices);
  const values = keys.map(k => slices[k]);
  if (sum(values) <= 0) return <circle r={r} className="geo-pie-fallback" />;
  const arc = d3Arc<{ value: number }>().innerRadius(0).outerRadius(r);
  return (
    <>
      {pie(values).map((slice, i) => slice.value > 0 && (
        <path key={keys[i]} d={arc(slice) ?? undefined} style={{ fill: colors[keys[i]] }} />
      ))}
    </>
  );
}

/** Fallback for country maps without a logo composition. */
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
  const {comparisonMetric} = usePanelSort();
  const hasMix = comparisonMetric !== "patents" && agg.people>0;
  showPie = showPie && hasMix;
  return (
    <>
      <circle className="geo-domain-circle" r={displayR} style={{ fill: circleFill, opacity: showPie ? 0 : 1 }} />
      <g className="geo-uni-pie-fade" style={{ opacity: showPie ? 1 : 0 }}>
        <PieGlyph r={r} slices={agg[slicesFor(comparisonMetric)]} />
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
  hoveredDomain: string | null;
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
  const { layer } = useShards();
  const panelSlicesKey = slicesFor(usePanelSort().comparisonMetric);
  const n = city.members.length;
  const radiusOf = (m: (typeof city.members)[number]) =>
    hoveredDomain && domainScale ? domainScale(m.agg[panelSlicesKey][hoveredDomain]) : m.r;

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
        const displayR = hoveredDomain && domainScale ? domainScale(m.agg[panelSlicesKey][hoveredDomain]) : m.r;
        const circleFill = hoveredDomain
          ? rankFadeColor(DOMAIN_COLORS_VIVID[hoveredDomain], domainRank.rankOf.get(m.name) ?? 0, domainRank.total)
          : GEO_UNI_GRAY;
        return (
          <g
            key={m.name}
            className="geo-uni"
            data-layer-muted={!!layer && !layer.counts.has(m.name) || undefined}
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

export default function GeoView({ people, universityCountries: uniCountry, paperCounts, heatBaseline }: GeoViewProps) {
  const { state, dispatch } = useAppState();
  const { layer } = useShards();
  const simulated = state.shard !== "quantum";
  const { minimized, measures } = useGraphPanel();
  const { header, subject, subjectKey, insideSensing, selectedDomain, pointerPanelDomain,
    order: DOMAIN_ORDER, sort: geoPanelSort, metric: geoPanelMetric, summedWorks, comparingPatents } = useSubjectPanel();
  const showFunding = hasMeasure(measures,"funding");
  const funding = useFunding();
  const panelSlicesKey = slicesFor(geoPanelMetric);
  const {hoveredScope,hoverScope,clearHover}=useScopeHover();
  const [hover, setHover] = useState<HoverCard | null>(null);
  useEffect(() => setHover(null), [people]);
  const countryScope = state.scope.startsWith("country:") ? state.scope.slice(8) : null;
  const hoveredPanelDomain = countryScope ? pointerPanelDomain ?? selectedDomain : null;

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

  const measuredNodes = useMemo(() => {
    if (!measures) return null;
    function project(rows: Map<string,Reading>, grants: boolean) {
      const values = localSites(rows,state.scope).map(r => ({
        name:r.name, value:grants ? r.amount ?? 0 : r.patents, mix:grants ? r.researchMix : r.patentMix,
      }));
      const nodes = projectInstitutions(values,uniCountry,projection);
      return countryScope ? nodes.map(n => ({...n,x:n.x-overviewShift(n.cc)})) : nodes;
    }
    return {
      heat:project(funding.sites,showFunding), baseline:project(funding.baseline,showFunding),
      rings:measures.both ? project(funding.sites,false) : [],
      ringBase:measures.both ? project(funding.baseline,false) : [],
    };
  },[measures, showFunding, funding.sites, funding.baseline, state.scope, countryScope, uniCountry, projection]);
  const reference = useMemo(() => {
    if (measuredNodes) return heatReference(measuredNodes.baseline);
    if (countryScope || !heatBaseline) return;
    const values = institutionWeights(heatBaseline.people, heatBaseline.paperCounts, "all",
      state.shard, geoPanelMetric, subjectKey, insideSensing);
    return heatReference(projectInstitutions(values, uniCountry, projection));
  }, [countryScope, heatBaseline, state.shard, geoPanelMetric, subjectKey, insideSensing, uniCountry, projection, measuredNodes]);

  const heatNodes = useMemo(() => {
    if (measuredNodes) return measuredNodes.heat;
    if (countryScope) return [];
    const values = institutionWeights(people, paperCounts,
      state.timeWindow, state.shard, geoPanelMetric, null, insideSensing);
    return projectInstitutions(values, uniCountry, projection);
  }, [countryScope, people, uniCountry, projection, paperCounts,
    state.timeWindow, state.shard, insideSensing, geoPanelMetric, measuredNodes]);

  const layerNodes = useMemo(() => {
    if (!layer || countryScope || measures) return null;
    const values = institutionWeights(people.filter(p=>layer.works.has(p.id)),null,state.timeWindow,state.shard,"people",null,insideSensing);
    return projectInstitutions(values, uniCountry, projection);
  }, [layer, countryScope, uniCountry, projection, measures, people, state.timeWindow, state.shard, insideSensing]);
  const layerReference = useMemo(() => {
    if (countryScope || !heatBaseline?.matching) return;
    const values = institutionWeights(heatBaseline.matching, null, "all",
      state.shard, "people", subjectKey, insideSensing);
    return heatReference(projectInstitutions(values, uniCountry, projection));
  }, [countryScope, heatBaseline, state.shard, subjectKey, insideSensing, uniCountry, projection]);

  const countryTotals = useMemo(() => {
    const byCountry = new Map<string, Person[]>();
    people.forEach((p) => {
      const cc = uniCountry.get(p.university);
      if (!cc) return;
      if (!byCountry.has(cc)) byCountry.set(cc, []);
      byCountry.get(cc)!.push(p);
    });
    return COUNTRY_ORDER.map((cc) => ({
      cc,
      agg: aggregateGeo(
        byCountry.get(cc) ?? [],
        paperCounts?.by_country?.[cc],
        paperCounts?.domain_by_country?.[cc],
        state.timeWindow, state.shard, insideSensing,
      ),
    }));
  }, [people, paperCounts, uniCountry, state.timeWindow, state.shard, insideSensing]);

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
        aggregateGeo(members, paperCounts?.by_institution?.[name], paperCounts?.domain_by_institution?.[name], state.timeWindow, state.shard, insideSensing),
      );
    });
    if (!uniAgg.size) return [];

    const maxUniVal = Math.max(1, ...[...uniAgg.values()].map((a) => sizeMetricValue(a, "people")));
    const rUni = scaleSqrt().domain([0, maxUniVal]).range([4, 26]);

    const raw = Object.entries(CITY_UNIS)
      .filter(([city]) => CITY_COUNTRY[city] === countryScope)
      .map(([city, unis]) => {
        const members = unis.filter((u) => uniAgg.has(u));
        if (!members.length) return null;
        const pts = unis.map((u) => projection(UNI_GEO[u]) ?? [0, 0]);
        const x = mean(pts, (p) => p[0]) ?? 0;
        const y = mean(pts, (p) => p[1]) ?? 0;
        const cityVal = sum(members, (u) => sizeMetricValue(uniAgg.get(u)!, "people"));
        return { city, x, y, members, cityVal };
      })
      .filter((g): g is NonNullable<typeof g> => g !== null);

    const maxCityVal = Math.max(1, ...raw.map((g) => g.cityVal));
    // Widened (was [10, 26]) for the same increased-contrast reason above.
    const rCity = scaleSqrt().domain([0, maxCityVal]).range([8, 32]);

    return raw.map((g): CityGroup => {
      const n = g.members.length;
      const cr = Math.max(6, rCity(g.cityVal));
      const memberR = g.members.map((u) => Math.max(3, rUni(sizeMetricValue(uniAgg.get(u)!, "people"))));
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
  }, [people, countryScope, uniCountry, paperCounts, projection, state.timeWindow, state.shard, insideSensing]);

  // Only the fallback city view sizes glyphs and ranks them by domain.
  const hoverDomainScale = useMemo(() => {
    if (!hoveredPanelDomain || !cityNodes.length) return null;
    const values = cityNodes.flatMap(c => c.members.flatMap(m => Object.values(m.agg[panelSlicesKey])));
    return scalePow().exponent(0.7).domain([0, Math.max(1, ...values)]).range([2, 26]);
  }, [cityNodes, panelSlicesKey, hoveredPanelDomain]);

  const hoverDomainRank = useMemo(() => {
    const rankOf = new Map<string, number>();
    if (hoveredPanelDomain) {
      const value = (m: UniNode) => m.agg[panelSlicesKey][hoveredPanelDomain];
      cityNodes.flatMap(c => c.members).sort((a, b) => value(b) - value(a))
        .forEach((m, i) => rankOf.set(m.name, i));
    }
    return { rankOf, total: rankOf.size };
  }, [hoveredPanelDomain, cityNodes, panelSlicesKey]);

  const hasPanel = !countryScope || countryTotals.some(c => c.cc === countryScope);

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
      agg: aggregateGeo(members, paperCounts?.by_institution?.[name], paperCounts?.domain_by_institution?.[name], state.timeWindow, state.shard, insideSensing),
    }));
  }, [people, countryScope, uniCountry, paperCounts, state.timeWindow, state.shard, insideSensing]);

  const panelRows = useMemo(() => {
    if (countryScope) return countryUniAgg;
    return countryTotals.map((c) => ({ name: COUNTRY_LABELS[c.cc] ?? c.cc, agg: c.agg }));
  }, [countryScope, countryUniAgg, countryTotals]);

  const sizeByCitations = geoPanelMetric === "citations";
  const sizeByPeople = geoPanelMetric === "people";
  const panelRanking = useMemo(() => panelRows.map(row => ({
    name: row.name,
    label: countryScope ? studyInstitutionName(row.name) : row.name,
    value: row.agg[geoPanelMetric],
  })).sort((a, b) => (geoPanelSort === "name" ? 0 : b.value - a.value) || a.label.localeCompare(b.label)),
  [panelRows, countryScope, geoPanelMetric, geoPanelSort]);

  // ---- cross-zoom between the Nordics and a country --------------------------------------------------
  // The projection is refitted per scope, so the scenes differ only by a scale and a shift. On a scope
  // change the previous scene is kept for a moment: it zooms to where it lands in the new fit while
  // fading out, and the new scene zooms in from where it would have been while fading in.
  const countryComposition = compositionFor(countryScope);
  // the hovered logo's card can cover the side panel; the panel then blurs out of the way
  const studyPanelRef = useRef<HTMLDivElement>(null);
  const [studyPanelObscured, setStudyPanelObscured] = useState(false);
  const panelBodyRef = useRef<HTMLDivElement>(null);

  const scene = (
    <>
        <g className="geo-land">
          {!countryScope
            ? COUNTRY_ORDER.map((cc) => {
                const label = COUNTRY_LABELS[cc] ?? cc;
                return (
                  <path
                    key={cc}
                    className="geo-outline"
                    data-cc={cc}
                    transform={`translate(${overviewShift(cc)},0)`}
                    data-hovered={hoveredScope === `country:${cc}` ? "" : undefined}
                    data-hoverable=""
                    role="button"
                    tabIndex={0}
                    aria-label={`Explore ${label}`}
                    onClick={() => { setHover(null); clearHover("view"); dispatch({ type: "SET_SCOPE", scope: `country:${cc}` }); }}
                    onKeyDown={event => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setHover(null); clearHover("view");
                        dispatch({ type: "SET_SCOPE", scope: `country:${cc}` });
                      }
                    }}
                    onFocus={() => hoverScope(`country:${cc}`, "view")}
                    onBlur={() => clearHover("view")}
                    onMouseEnter={() => hoverScope("country:" + cc, "view")}
                    onMouseLeave={() => clearHover("view")}
                    d={outlinePaths[cc]}
                  />
                );
              })
            : <path className="geo-outline" data-cc={countryScope} d={outlinePaths[countryScope]} />}
        </g>

        {measures || !countryScope ? (
          <>
            {layerNodes && <g aria-hidden="true" opacity={0.29} pointerEvents="none">
              <UniversityHeatmap nodes={heatNodes} reference={reference}
                cumulative={isYearRange(state.timeWindow)} colour="#898b87" unit={geoPanelMetric} />
            </g>}
            <UniversityHeatmap
              nodes={layerNodes ?? heatNodes}
              reference={layerNodes ? layerReference : reference}
              order={DOMAIN_ORDER} preview={pointerPanelDomain}
              cumulative={isYearRange(state.timeWindow)}
              colour={subjectKey ? DOMAIN_COLORS_VIVID[subjectKey] : undefined}
              unit={showFunding ? "recorded funding in " + funding.currency : measures ? (simulated ? "patent links" : "PCT links") :
                layer ? "matching people" : geoPanelMetric === "papers" && !simulated && !paperCounts ? "authorships" : geoPanelMetric}
            />
            {measures?.both && measuredNodes && <PatentRings nodes={measuredNodes.rings} baseline={measuredNodes.ringBase} hovered={hoveredScope} />}
            {measures && measuredNodes && <MapPeaks key={state.scope} heat={measuredNodes.heat} rings={measuredNodes.rings} order={DOMAIN_ORDER} />}
          </>
        ) : countryComposition ? (
          <CountryLogos
            composition={countryComposition}
            fit={compositionFit(countryComposition, VIEW_W, VIEW_H)}
            projection={projection}
            institutions={countryUniAgg}
            activeName={hover?.title ?? (hoveredScope && !hoveredScope.startsWith("country:") ? hoveredScope : null)}
            onHover={(item, anchor, preferred) => {hoverScope(item.name,"view");setHover({ x: 0, y: 0, title: item.name, agg: item.agg, anchor, preferred });}}
            onLeave={() => {setHover(null);clearHover("view");}}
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
  // Match the camera to the selected country's displayed position in either direction.
  const shift = transition?.cc ? overviewShift(transition.cc) : 0;
  const from = transition?.from.view;
  const fromX = (from?.tx ?? 0) + (transition?.dir === "in" ? shift : 0);
  const toX = view.tx + (transition?.dir === "out" ? shift : 0);
  const ratio = from ? from.k / view.k : 1;
  const inStyle = from ? zoomVars(ratio, fromX - ratio * toX, from.ty - ratio * view.ty) : undefined;
  const outStyle = from ? zoomVars(1 / ratio, toX - fromX / ratio, view.ty - from.ty / ratio) : undefined;

  // Keep the overview above the detail while the heat fades. Draw the
  // zooming country's own outline only once during the transition.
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
    <div className={"geo-view" + (hasPanel && !minimized ? " has-panel" : "")}
      data-country={countryScope ?? undefined}>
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

      {hasPanel && (
        <PanelSlot viewKey={state.mapMode} populationKey={[state.shard,state.domainFilter,state.sensingArea,...state.sharedWith,measures?.both,showFunding && funding.currency,showFunding && funding.includeCandidates,isYearRange(state.timeWindow) ? "range" : state.timeWindow,geoPanelSort].join("/")}
          panelRef={studyPanelRef}
          className="geo-aid-panel glass-panel"
          ariaLabel={subject + ", " + labelForScope(state.scope)}
          contentSelector=".aid-domains" bodySelector=".aid-panel-body"
          enabled={!minimized} simple
          scope={state.scope}
          depth={countryScope ? 1 : 0}
          obscured={studyPanelObscured}
        >
            <div ref={panelBodyRef} className="aid-panel-body">
              {header}
              <div className="aid-domains">
                {measures ? <MapRows /> : panelRanking.map((row) => {
                    const cc = countryScope ? undefined : COUNTRY_ORDER.find((c) => (COUNTRY_LABELS[c] ?? c) === row.name);
                    const matchCount = layer?.counts.get(cc ? "country:" + cc : row.name) ?? 0;
                    return (
                      <button
                        key={row.name}
                        data-row-id={row.name}
                        data-layer-muted={!!layer && !matchCount || undefined}
                        type="button"
                        className={"aid-rank-row"+(hoveredScope===(countryScope?row.name:`country:${cc}`)?" inspecting":"")}
                        data-scope={countryScope?row.name:`country:${cc}`}
                        onMouseEnter={()=>hoverScope(countryScope?row.name:`country:${cc}`,"view")}
                        onMouseLeave={()=>clearHover("view")}
                        onFocus={()=>hoverScope(countryScope?row.name:`country:${cc}`,"view")}
                        onBlur={()=>clearHover("view")}
                        onClick={() => {
                          setHover(null);
                          if (countryScope) dispatch({ type: "SET_SCOPE", scope: row.name });
                          else if (cc) dispatch({ type: "SET_SCOPE", scope: "country:" + cc });
                        }}
                      >
                        <span className="name">
                          {cc && <CountryFlag country={cc} />}
                          {countryScope && <InstitutionIsotype country={countryScope} name={row.name} />}
                          <span className="name-text">{row.label}</span>
                        </span>
                        {geoPanelSort === "name" && <svg className="tax-row-enter" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4" /></svg>}
                        {geoPanelSort !== "name" && <span className="value">{layer && geoPanelSort === "people" && <span className="layer-fraction"><AnimatedNumber value={matchCount} duration={180} /> / </span>}<AnimatedNumber value={row.value} duration={layer || isYearRange(state.timeWindow) ? 180 : undefined} /></span>}
                      </button>
                    );
                  })}
              </div>
            </div>
        </PanelSlot>
      )}

      {hover && countryScope && !measures && (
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
            <span>{comparingPatents ? "Patents" : sizeByCitations ? "Citations" : summedWorks ? "Authorships" : shardNames[state.shard]+" papers"}</span>
            <b>{fmtInt(comparingPatents ? hover.agg.patents : sizeByCitations ? hover.agg.citations : hover.agg.papers)}</b>
          </div>
          {!comparingPatents && DOMAIN_ORDER.map((k) => {
            const total = DOMAIN_ORDER.reduce((s, kk) => s + hover.agg[panelSlicesKey][kk], 0) || 1;
            return (
              <div className="row" key={k}>
                <span>
                  <i className="domain-dot" style={{ background: hover.anchor ? DOMAIN_COLORS_VIVID[k] : DOMAIN_SHADES[k] }} />
                  {DOMAIN_LABELS[k]}
                </span>
                <b>{Math.round((100 * hover.agg[panelSlicesKey][k]) / total)}%</b>
              </div>
            );
          })}
          <div className="geo-caveat">
            {comparingPatents ? "Patents are counted per institution using available record IDs. The period applies to researchers’ activity." : insideSensing
              ? "Shares of subdomain memberships. Researchers may belong to more than one subdomain."
              : sizeByPeople
              ? "Each researcher is counted under their primary domain."
              : sizeByCitations
              ? simulated ? "Citations to papers in the selected publication period."
                : "Citations summed by author. Shared papers can count more than once."
              : simulated || hover.agg.papersDistinct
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
            <span>{comparingPatents ? "Patents" : sizeByCitations ? "Citations" : summedWorks ? "Authorships" : shardNames[state.shard]+" papers"}</span>
            <b>{fmtInt(comparingPatents ? hover.agg.patents : sizeByCitations ? hover.agg.citations : hover.agg.papers)}</b>
          </div>
          {!comparingPatents && DOMAIN_ORDER.map((k) => {
            const total = DOMAIN_ORDER.reduce((s, kk) => s + hover.agg[panelSlicesKey][kk], 0) || 1;
            return (
              <div className="row" key={k}>
                <span>
                  <i className="domain-dot" style={{ background: hover.anchor ? DOMAIN_COLORS_VIVID[k] : DOMAIN_SHADES[k] }} />
                  {DOMAIN_LABELS[k]}
                </span>
                <b>{Math.round((100 * hover.agg[panelSlicesKey][k]) / total)}%</b>
              </div>
            );
          })}
          <div className="geo-caveat">
            {comparingPatents ? "Patents are counted per institution using available record IDs. The period applies to researchers’ activity." : insideSensing
              ? "Shares of subdomain memberships. Researchers may belong to more than one subdomain."
              : sizeByPeople
              ? "Each researcher is counted under their primary domain."
              : sizeByCitations
              ? simulated ? "Citations to papers in the selected publication period."
                : "Citations summed by author. Shared papers can count more than once."
              : simulated || hover.agg.papersDistinct
                ? "Distinct papers — a co-authored work is counted once here."
                : "Papers per person — co-authored work may count more than once."}
          </div>
          </div>
        )
      )}
    </div>
  );
}
