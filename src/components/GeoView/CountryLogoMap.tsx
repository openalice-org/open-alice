import { useLayoutEffect, useMemo, useRef, type CSSProperties } from "react";
import { geoMercator, geoPath } from "d3-geo";
import { UNI_GEO } from "../../lib/uniGeo";
import { fmtInt } from "../../lib/format";
import { studyInstitutionName } from "../../lib/studyInstitutionName";
import type { GeoAggregate } from "../../lib/geoAggregate";
import type { DomainShares, GeoSizeMetric } from "../../types";


import type { CountryComposition } from "./countryComposition";

type Item = { name: string; agg: GeoAggregate };
export default function CountryLogoMap({ composition, institutions, geometry, metric, domain, activeInstitution, onChoose, onInspect, onLeave }: {
  composition: CountryComposition;
  geometry: { type: string; coordinates: unknown };
  institutions: Item[];
  metric: GeoSizeMetric;
  domain: keyof DomainShares | null;
  activeInstitution: string | null;
  onChoose: (name: string) => void;
  onInspect: (item: Item, anchor: SVGGraphicsElement, preferred: "left" | "right") => void;
  onLeave: () => void;
}) {
  const { marks, artworkBounds, columnLeft, leaderOffsets } = composition;
  const projection = useMemo(() => {
    const projection = geoMercator().fitExtent(composition.extent, geometry as never);
    // fitExtent centres a width-constrained country vertically. Anchor the
    // actual northern edge instead, so CSS can align it with the panel top.
    if (!composition.alignNorth) return projection;
    const top = geoPath(projection).bounds(geometry as never)[0][1];
    const [x, y] = projection.translate();
    return projection.translate([x, y - top]);
  }, [geometry, composition]);
  const outline = useMemo(() => geoPath(projection)(geometry as never) ?? "", [projection, geometry]);
  const unit = metric === "people" ? "people" : metric === "citations" ? "citations" : "papers";
  const value = (agg: GeoAggregate) => domain
    ? (metric === "people" ? agg.peopleSlices : metric === "citations" ? agg.citationSlices : agg.slices)[domain]
    : agg[metric];
  const items = institutions.filter(item => marks[item.name]).sort((a, b) => UNI_GEO[b.name][1] - UNI_GEO[a.name][1]);
  const leadersRef = useRef<SVGGElement>(null);
  const leaderEntrances = useRef<Animation[]>([]);
  useLayoutEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const lines = leadersRef.current?.querySelectorAll("line") ?? [];
    leaderEntrances.current = Array.from(lines, (line, index) => line.animate([
      { strokeDashoffset: "1" },
      { strokeDashoffset: "0" },
    ], { duration: 480, delay: index * 65, easing: "cubic-bezier(.2,.7,.25,1)", fill: "backwards" }));
    return () => { leaderEntrances.current.forEach(animation => animation.cancel()); leaderEntrances.current = []; };
  }, []);
  useLayoutEffect(() => {
    // Interaction takes over immediately if a logo is inspected during the entrance.
    if (activeInstitution) leaderEntrances.current.forEach(animation => animation.cancel());
  }, [activeInstitution]);

  return (
    <div className="country-logo-map" data-inspecting={activeInstitution !== null} role="region" aria-label={`${composition.name} institutions map`} tabIndex={0}>
      <svg className="country-logo-svg" viewBox={composition.viewBox} aria-label={`${composition.name}: explore institutions`}>
        <defs>
          <filter id="institution-greyscale" colorInterpolationFilters="sRGB">
            <feColorMatrix type="saturate" values="0" />
          </filter>
        </defs>
        <path className="logo-map-outline" data-cc={composition.code} d={outline} />
        <g ref={leadersRef} aria-hidden="true" className="logo-map-leaders">
          {items.map(item => {
            const mark = marks[item.name];
            const [x, y] = projection(UNI_GEO[item.name])!;
            const [dx, dy] = leaderOffsets[item.name] ?? [0, 0];
            const endX = mark.side === "left"
              ? columnLeft.left + artworkBounds[mark.file].visibleWidth + 12
              : columnLeft.right - 12;
            return <g key={item.name}><line pathLength={1} data-active={item.name === activeInstitution} x1={x} y1={y} x2={endX + dx} y2={mark.y + dy} /><circle cx={x} cy={y} r={3.5} /></g>;
          })}
        </g>
        {items.map((item, index) => {
          const mark = marks[item.name];
          const count = `${fmtInt(value(item.agg))} ${unit}`;
          return <g key={item.name} className="institution-logo" data-active={item.name === activeInstitution} role="button" tabIndex={0}
            aria-label={`${studyInstitutionName(item.name)}, ${count}. Explore institution`}
            transform={`translate(${columnLeft[mark.side] - artworkBounds[mark.file].offset},${mark.y})`}
            onMouseEnter={e => onInspect(item, e.currentTarget, mark.side)} onMouseLeave={onLeave}
            onFocus={e => onInspect(item, e.currentTarget, mark.side)} onBlur={onLeave}
            onClick={() => { onLeave(); onChoose(item.name); }}
            onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onLeave(); onChoose(item.name); } }}>
            <g className="institution-logo-arrival" style={{ "--logo-delay": `${index * 65}ms` } as CSSProperties}>
            <rect className="logo-hit-area" x={artworkBounds[mark.file].offset - 9} y={-mark.h / 2 - 8} width={artworkBounds[mark.file].visibleWidth + 18} height={mark.h + 16} rx={6} />
            <image className="institution-logo-art" href={`${import.meta.env.BASE_URL}${composition.assetDirectory}/${mark.file}.svg`} x={0} y={-mark.h / 2} width={mark.w} height={mark.h} preserveAspectRatio="xMinYMid meet" />
            {composition.captions?.[item.name] && <text x={0} y={mark.h / 2 + 17} className="institution-caption">{composition.captions[item.name]}</text>}
            </g>
          </g>;
        })}
      </svg>
    </div>
  );
}
