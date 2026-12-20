import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useAppState } from "../../state/AppState";
import { useGraphPanel } from "../../state/GraphPanel";
import { useFunding } from "../../funding/FundingContext";
import { hasMeasure } from "../../funding/mapMeasures";
import { rollUp } from "../../funding/mapReadings";
import { money } from "../../funding/fundingData";
import { fmtInt } from "../../lib/format";
import { studyInstitutionName } from "../../lib/studyInstitutionName";
import { DOMAIN_LABELS, GEO_COLOURS } from "../../lib/geoAggregate";
import { StudyHoverCard } from "./StudyHoverCard";
import { summits } from "./terrain";
import type { HeatNode } from "./universityHeat";

// Keep the map quiet at rest. A peak reveals its actual institutions and
// the basis of its colour, even when several share a single coordinate.
export default function MapPeaks({ heat, rings, order }: {
  heat:HeatNode[]; rings:HeatNode[]; order:string[];
}) {
  const { state,dispatch }=useAppState();
  const { measures }=useGraphPanel();
  const { sites,currency,open }=useFunding();
  const [focus,setFocus]=useState<{name:string;anchor:SVGCircleElement}|null>(null);
  const peaks=useMemo(()=>{
    const points = new Map(heat.map(n=>[n.name,n]));
    for (const n of rings) if (!points.has(n.name)) points.set(n.name,n);
    // Geometry only. Never combine amounts and counts into a single weight.
    return summits([...points.values()].map(point=>({...point,value:1})));
  },[heat,rings]);
  const active=peaks.find(p=>p.name===focus?.name);
  const grants=hasMeasure(measures,"funding"), patents=hasMeasure(measures,"patents");
  const rows=active ? active.members.flatMap(k=>sites.get(k)??[]) : [];
  const group=rollUp(rows,"");
  const mix=grants ? group.researchMix : group.patentMix;
  const keys=[...order,"unknown"].filter(k=>mix[k]>0);
  return <g className="map-peaks">
    {peaks.map(g=>{
      const first=sites.get(g.members[0]);
      const enter=()=>{
        if (!first) return;
        setFocus(null);
        if (state.scope==="Nordics") dispatch({type:"SET_SCOPE",scope:"country:"+first.country});
        else if (grants && first.projects.size) open(first.name);
        else dispatch({type:"SET_SCOPE",scope:first.name});
      };
      const target = state.scope==="Nordics" || g.members.length===1;
      return <circle key={g.name} cx={g.x} cy={g.y} r={9} tabIndex={0} role={target?"button":"img"}
        aria-label={g.name+" · "+g.members.map(studyInstitutionName).join(", ")}
        onMouseEnter={e=>setFocus({name:g.name,anchor:e.currentTarget})} onMouseLeave={()=>setFocus(null)}
        onFocus={e=>setFocus({name:g.name,anchor:e.currentTarget})} onBlur={()=>setFocus(null)}
        onClick={target ? enter : undefined}
        onKeyDown={e=>{ if(e.key==="Escape") setFocus(null); if (target && (e.key==="Enter" || e.key===" ")) { e.preventDefault(); enter(); } }}/>
    })}
    {active && focus && rows.length>0 && createPortal(
      <StudyHoverCard anchor={focus.anchor} preferred="left">
        <div className="title">{active.name}</div>
        {rows.map(r=><div key={r.name} className="row map-site-row">
          <span>{studyInstitutionName(r.name)}</span>
          {patents && <b><i className="map-key-ring"/>{fmtInt(r.patents)}</b>}
          {grants && <b>{money(r.amount,currency)}{r.unknown>0 && "†"}</b>}
        </div>)}
        {!state.domainFilter && keys.length>0 && <>
          <div className="map-profile-key">{grants?"Linked researcher profiles":state.shard==="quantum"?"PCT links":"Patent links"}</div>
          <div className="map-profile-strip">{keys.map(k=><i key={k} style={{flex:mix[k],background:GEO_COLOURS[k]??"#94a4ac"}}/>)}</div>
          {keys.map(k=><div key={k} className="row"><span><i className="domain-dot" style={{background:GEO_COLOURS[k]??"#94a4ac"}}/>{DOMAIN_LABELS[k]??"Unclassified"}</span><b>{fmtInt(mix[k])}</b></div>)}
        </>}
      </StudyHoverCard>,document.body)}
  </g>;
}
