import { useShards } from "../../state/ShardContext";
import type { CSSProperties } from "react";
import type { GeoProjection } from "d3-geo";
import { UNI_GEO } from "../../lib/uniGeo";
import type { GeoAggregate } from "../../lib/geoAggregate";
import type { CountryComposition } from "./countryComposition";

type Item = { name: string; agg: GeoAggregate };

/** Drawn inside the country scene: a grey dot on each campus, a thin leader line to
 * the institution's logo, and the logo itself, placed as in the country's composition. */
export default function CountryLogos({
  composition,
  fit,
  projection,
  institutions,
  activeName,
  onHover,
  onLeave,
  onChoose,
}: {
  composition: CountryComposition;
  /** scene = (tx, ty) + s * composition */
  fit: { s: number; tx: number; ty: number };
  projection: GeoProjection;
  institutions: Item[];
  activeName: string | null;
  /** `anchor` is the logo itself: a card can attach to it, on the side `preferred`. */
  onHover: (item: Item, anchor: SVGGraphicsElement, preferred: "left" | "right") => void;
  onLeave: () => void;
  onChoose: (name: string) => void;
}) {
  const { layer } = useShards();
  const { marks, artworkBounds, columnLeft, leaderOffsets, captions } = composition;
  const { s, tx, ty } = fit;
  // northern campuses first, so the entrance runs top to bottom
  const items = institutions
    .filter((item) => marks[item.name] && UNI_GEO[item.name])
    .sort((a, b) => UNI_GEO[b.name][1] - UNI_GEO[a.name][1]);

  return (
    <g className="geo-logos" data-inspecting={activeName !== null}>
      <g className="logo-map-leaders" aria-hidden="true">
        {items.map((item, i) => {
          const mark = marks[item.name];
          const [x, y] = projection(UNI_GEO[item.name]) ?? [0, 0];
          const [dx, dy] = leaderOffsets[item.name] ?? [0, 0];
          const endX =
            mark.side === "left"
              ? columnLeft.left + artworkBounds[mark.file].visibleWidth + 12
              : columnLeft.right - 12;
          return (
            <g key={item.name} data-layer-muted={!!layer && !layer.counts.has(item.name) || undefined} style={{ "--logo-delay": `${i * 65}ms` } as CSSProperties}>
              <line
                pathLength={1}
                data-active={item.name === activeName}
                x1={x}
                y1={y}
                x2={tx + s * (endX + dx)}
                y2={ty + s * (mark.y + dy)}
              />
              <circle cx={x} cy={y} r={3.5} />
            </g>
          );
        })}
      </g>
      {items.map((item, i) => {
        const mark = marks[item.name];
        const bounds = artworkBounds[mark.file];
        return (
          <g
            key={item.name}
            className="institution-logo"
            data-layer-muted={!!layer && !layer.counts.has(item.name) || undefined}
            data-active={item.name === activeName}
            role="button"
            tabIndex={0}
            aria-label={`${item.name}. Explore institution`}
            transform={`translate(${tx + s * (columnLeft[mark.side] - bounds.offset)},${ty + s * mark.y})`}
            onMouseEnter={(e) => onHover(item, e.currentTarget, mark.side)}
            onMouseLeave={onLeave}
            onFocus={(e) => onHover(item, e.currentTarget, mark.side)}
            onBlur={onLeave}
            onClick={() => {
              onLeave();
              onChoose(item.name);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onLeave();
                onChoose(item.name);
              }
            }}
          >
            <g className="institution-logo-arrival" style={{ "--logo-delay": `${i * 65}ms` } as CSSProperties}>
              <rect
                className="logo-hit-area"
                x={s * (bounds.offset - 9)}
                y={s * (-mark.h / 2 - 8)}
                width={s * (bounds.visibleWidth + 18)}
                height={s * (mark.h + 16)}
                rx={6}
              />
              <image
                className="institution-logo-art"
                href={`${import.meta.env.BASE_URL}${composition.assetDirectory}/${mark.file}.svg`}
                x={0}
                y={(-s * mark.h) / 2}
                width={s * mark.w}
                height={s * mark.h}
                preserveAspectRatio="xMinYMid meet"
              />
              {captions?.[item.name] && (
                <text x={0} y={(s * mark.h) / 2 + 17 * s} className="institution-caption">
                  {captions[item.name]}
                </text>
              )}
            </g>
          </g>
        );
      })}
    </g>
  );
}
