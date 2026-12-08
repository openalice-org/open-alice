import { memo, useId, useMemo, type CSSProperties } from "react";
import type { MosaicIsland } from "../../lib/mosaic";
import { PROFILE_SURFACE_SCALE, profileSurfaceOffset } from "../../lib/profileIsland";
import { paperSquares } from "../../lib/paperSquares";
import type { PersonPaper } from "../../lib/personPapers";

/** A larger white face lifted above a desaturated map. */
export default memo(function ProfileSurface({ island, scale, raised, papers }: {
  island: MosaicIsland; scale: number; raised: boolean;
  /** The researcher's papers: one square each, sized by citations. Plain white until loaded. */
  papers: PersonPaper[] | null;
}) {
  const squares = useMemo(() => (papers ? paperSquares(papers, island.cell) : []), [papers, island]);
  const cameraScale = Math.max(.01, scale);
  const unit = 1 / (cameraScale * PROFILE_SURFACE_SCALE);
  const shadowId = `profile-shadow-${useId().replace(/:/g, "")}`;
  const { x0, y0, x1, y1 } = island.bounds;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const offset = profileSurfaceOffset(island);
  return <g className={"tax-profile-surface" + (raised ? " is-raised" : "")} aria-hidden="true">
    <defs>
      <filter id={shadowId} filterUnits="userSpaceOnUse"
        x={x0 - 40 * unit} y={y0 - 40 * unit}
        width={x1 - x0 + 80 * unit} height={y1 - y0 + 80 * unit} colorInterpolationFilters="sRGB">
        <feDropShadow dx={0} dy={unit * 3} stdDeviation={unit * 2} floodColor="#252b28" floodOpacity={.20} />
        <feDropShadow dx={0} dy={unit * 14} stdDeviation={unit * 9} floodColor="#252b28" floodOpacity={.32} />
      </filter>
    </defs>
    <g transform={`translate(${cx},${cy})`}>
      <g className="tax-profile-raised-face" style={{ "--profile-scale": PROFILE_SURFACE_SCALE, "--profile-x": `${offset.x}px`, "--profile-y": `${offset.y}px` } as CSSProperties}>
        <g transform={`translate(${-cx},${-cy})`}>
          <path d={island.d} fill="#ffffff" filter={`url(#${shadowId})`} />
          <g className="tax-profile-papers">
            {squares.map((square) => (
              <path key={square.id} d={square.d} fill={square.fill} stroke="#ffffff" strokeWidth={unit * 1.2} />
            ))}
          </g>
          <path d={island.d} fill="none" stroke="#77817b" strokeOpacity={.7} strokeWidth={unit} />
        </g>
      </g>
    </g>
  </g>;
});
