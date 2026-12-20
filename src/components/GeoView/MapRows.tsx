import { useAppState } from "../../state/AppState";
import { useGraphPanel, usePanelSort } from "../../state/GraphPanel";
import { useScopeHover } from "../../state/ScopeHover";
import { COUNTRY_LABELS, COUNTRY_ORDER, NORDICS_SCOPE } from "../../lib/institutions";
import { studyInstitutionName } from "../../lib/studyInstitutionName";
import { fmtInt, metricUnit } from "../../lib/format";
import { useFunding } from "../../funding/FundingContext";
import { FundingChoices } from "../../funding/Funding";
import { money } from "../../funding/fundingData";
import { hasMeasure } from "../../funding/mapMeasures";
import { localSites, rollUp } from "../../funding/mapReadings";
import CountryFlag from "./CountryFlag";
import InstitutionIsotype from "./InstitutionIsotype";

const patentNote = "Researcher links to published international applications (PCT), by publication year. A shared document can have several links. National records are excluded.";
const simulatedNote = "All-time patent links of researchers active in these years. Shared patents may appear more than once.";
const grantNote = "Only mapped institutions. Each recorded amount counts once per project and participant. † Missing amounts.";

export function MapTotals() {
  const { state } = useAppState();
  const { measures } = useGraphPanel();
  const { sites,currency } = useFunding();
  const totals=rollUp(localSites(sites,state.scope),state.scope);
  const patents=hasMeasure(measures,"patents"), grants=hasMeasure(measures,"funding");
  const dated = state.shard === "quantum";
  return <div className="nums map-totals">
    {patents && <span title={dated ? patentNote : simulatedNote}>{measures?.both && <i className="map-key-ring"/>}{fmtInt(totals.patents)} {!dated && state.timeWindow !== "all" && "all-time "}{metricUnit(dated ? "PCT links" : "patent links",totals.patents)}</span>}
    {!patents && <span>{fmtInt(totals.projects.size)} {metricUnit("projects",totals.projects.size)}</span>}
    {grants && <> · <span title={grantNote}>{measures?.both && <i className="map-key-fill"/>}{money(totals.amount,currency)}{totals.unknown>0 && "†"}</span></>}
  </div>;
}

export default function MapRows() {
  const { state,dispatch }=useAppState();
  const { measures }=useGraphPanel();
  const { sort }=usePanelSort();
  const { hoveredScope,hoverScope,clearHover }=useScopeHover();
  const { sites,open,currency,unavailable }=useFunding();
  const region = state.scope===NORDICS_SCOPE;
  const note = state.shard === "quantum" ? patentNote : simulatedNote;
  const grants=hasMeasure(measures,"funding"), patents=hasMeasure(measures,"patents");
  const rows=localSites(sites,state.scope);
  const total=rollUp(rows,state.scope);
  const label=(key:string) => region ? COUNTRY_LABELS[key.slice(8)] : studyInstitutionName(key);
  const ordered=(region ? COUNTRY_ORDER.map(cc=>rollUp(rows.filter(r=>r.country===cc),"country:"+cc,cc)) : rows)
    .filter(r => region || (grants && r.projects.size) || (patents && r.patents))
    .sort((a,b) => (sort==="name" ? 0 : sort==="funding" ? (b.amount ?? -1)-(a.amount ?? -1) : b.patents-a.patents)
      || label(a.name).localeCompare(label(b.name)));
  return <div className="map-reading" data-both={measures?.both || undefined}>
    {grants && !unavailable && <FundingChoices/>}
    {grants && (unavailable || !total.projects.size) && <p className="funding-note" role="status">
      {unavailable ? "Funding available for Quantum only" : currency==="SEK" && state.scope!=="country:SE" && !region ?
        "Swecris covers Sweden only" : "No matching projects"}
    </p>}
    {measures?.both && !!ordered.length && <div className="map-column-key">
      <span title={note}><i className="map-key-ring"/>{state.shard === "quantum" ? "PCT" : "Patents"}</span>
      <span title={grantNote}><i className="map-key-fill"/>Funding</span>
    </div>}
    {ordered.map(r => <button key={r.name} type="button" className={"aid-rank-row"+(hoveredScope===r.name?" inspecting":"")}
      data-row-id={r.name} data-scope={r.name}
      onFocus={()=>hoverScope(r.name,"view")} onBlur={()=>clearHover("view")}
      onMouseEnter={()=>hoverScope(r.name,"view")} onMouseLeave={()=>clearHover("view")}
      onClick={()=>{ clearHover("view"); if (!region && grants && r.projects.size) open(r.name);
        else dispatch({type:"SET_SCOPE",scope:r.name}); }}>
      <span className="name">{region ? <CountryFlag country={r.country}/> : <InstitutionIsotype country={r.country} name={r.name}/>}
        <span className="name-text">{label(r.name)}</span>
      </span>
      {patents && <span className="value map-link-value" title={note}>{fmtInt(r.patents)}</span>}
      {grants && <span className="value map-grant-value" title={(r.amount===null ? "" : money(r.amount,currency,false)+" · ")+grantNote}>
        {money(r.amount,currency)}{r.unknown>0 && <sup>†</sup>}
      </span>}
    </button>)}
    {grants && !!total.projects.size && <button className="funding-browse" type="button" onClick={()=>open(state.scope)}>
      {fmtInt(total.projects.size)} {metricUnit("projects",total.projects.size)} <span aria-hidden="true">↗</span>
    </button>}
  </div>;
}
