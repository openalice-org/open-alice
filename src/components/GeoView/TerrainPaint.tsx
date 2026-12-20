import { useMemo } from "react";
import { GEO_COLOURS } from "../../lib/geoAggregate";
import { cell, segments, summits } from "./terrain";
import type { HeatNode } from "./universityHeat";

const neutral = "#94a4ac";

// A single density field sets every isoline. The pattern changes its ink
// without moving peaks, displacing campuses or stacking three heat scales.
export function TerrainPaint({ id, nodes, order, preview }: {
  id:string; nodes:HeatNode[]; order:string[]; preview?:string|null;
}) {
  const cells = useMemo(() => {
    const peaks = summits(nodes);
    return peaks.map(site => ({ ...site, bounds:cell(site,peaks), parts:segments(site.mix,order) }));
  },[nodes,order]);
  return <defs>
    <filter id={id+"-soft"} colorInterpolationFilters="sRGB" x="-4%" y="-4%" width="108%" height="108%">
      <feGaussianBlur stdDeviation="1.2" />
    </filter>
    <radialGradient id={id+"-edge"} gradientUnits="userSpaceOnUse" cx="0" cy="0" r="38">
      <stop offset="24%" stopColor={neutral} stopOpacity="0" />
      <stop offset="61%" stopColor={neutral} stopOpacity=".52" />
      <stop offset="100%" stopColor={neutral} />
    </radialGradient>
    <pattern id={id} patternUnits="userSpaceOnUse" width="1000" height="700">
      <rect width="1000" height="700" fill={neutral}/>
      <g filter={"url(#"+id+"-soft)"}>
        {cells.map(({name,bounds,parts,x,y},i) => {
          const clip=id+"-site-"+i;
          return <g key={name}>
            <clipPath id={clip}><polygon points={bounds}/></clipPath>
            <g clipPath={"url(#"+clip+")"}>
              {parts.map(({key,start,end}) => {
                const props = { fill:GEO_COLOURS[key] ?? neutral, opacity:preview && key!==preview ? .12 : 1 };
                const pt = (a:number) => (x+112*Math.cos(a)).toFixed(2)+","+(y+112*Math.sin(a)).toFixed(2);
                return parts.length===1 ? <circle key={key} cx={x} cy={y} r={112} {...props} /> :
                  <path key={key} d={"M"+x+","+y+"L"+pt(start)+"A112 112 0 "+(end-start>Math.PI?1:0)+" 1 "+pt(end)+"Z"} {...props} />;
              })}
              <circle transform={"translate("+x+","+y+")"} r={112} fill={"url(#"+id+"-edge)"}/>
            </g>
          </g>;
        })}
      </g>
    </pattern>
  </defs>;
}

export function PatentRings({ nodes, baseline, hovered }: {
  nodes:HeatNode[]; baseline:HeatNode[]; hovered:string|null;
}) {
  const peak=Math.max(1,...summits(baseline).map(g=>g.value));
  return <g className="map-patent-rings" role="img" aria-label="Ring area shows researcher–patent links">
    {summits(nodes).map(g => <circle key={g.name} cx={g.x} cy={g.y} r={Math.max(1.3,14*Math.sqrt(g.value/peak))}
      data-highlight={hovered && g.members.includes(hovered) || undefined} />)}
  </g>;
}
