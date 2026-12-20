import { FundingTotals } from "../../funding/Funding";
import { useFunding } from "../../funding/FundingContext";
import { hasMeasure } from "../../funding/mapMeasures";
import { MapTotals } from "../GeoView/MapRows";
import { ALL_PROJECTS } from "../../funding/fundingData";
import { useGraphPanel } from "../../state/GraphPanel";
import { shardIds, shardNames, type Shard } from "../../fields/mockShards";
import { useScopeHover } from "../../state/ScopeHover";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAppState } from "../../state/AppState";
import type { Person, PaperCounts } from "../../types";
import { TimePicker, type CorpusYears } from "./TimeMenu";
import {
  COUNTRY_LABELS,
  COUNTRY_ORDER,
  NORDICS_SCOPE,
  institutionsByCountry,
  isGeoScope,
  labelForScope,
  universityCountryMap,
} from "../../lib/institutions";
import { metricUnit } from "../../lib/format";
import { AnimatedNumber } from "../AnimatedNumber";
import { ResearchPicker } from "./ResearchPath";
import CountryFlag from "../GeoView/CountryFlag";
import { isYearRange, personPaperCountForWindow } from "../../lib/people";
import "./Colophon.css";
import ScopeLabel from "./ScopeLabel";
import { LayerPicker, LayerReading } from "./LayerPicker";

const OVERLAP_COLLAPSE_MS = 1000;

interface ColophonProps {
  overlapClearedOnEntry: boolean;
  years: CorpusYears;
  switchShard: (shard: Shard) => void;
  people: Person[];
  totals: ReactNode;
  projectFilters?: { controls: ReactNode; active: boolean; description: string };
}

interface SelectionTotalsProps {
  people: Person[];
  counts: PaperCounts | null;
  shownPatents: { people: number; patents: number } | null;
}

/** Comparing patents keeps all people. The patent holder filter narrows the population. */
export function SelectionTotals({ people, counts, shownPatents }: SelectionTotalsProps) {
  const { state: { scope, timeWindow, shard, patentsOnly } } = useAppState();
  const paperCount = useMemo(() => {
    if (shownPatents) return 0;
    if (counts && isGeoScope(scope)) {
      const distinct = scope === NORDICS_SCOPE ? counts.total : counts.by_country[scope.slice("country:".length)];
      if (distinct != null) return distinct;
    }
    return people.reduce((sum, p) => sum + (personPaperCountForWindow(p, timeWindow) ?? 0), 0);
  }, [people, counts, scope, timeWindow, shownPatents]);
  const unit = shard === "quantum" && (!counts || !isGeoScope(scope)) ? "authorships" : "papers";
  const duration = isYearRange(timeWindow) ? 180 : undefined;
  return <div className="nums">
    {shownPatents ? <>
      <span title={patentsOnly ? "People with at least one patent recorded in Alice" : undefined}>
        <AnimatedNumber duration={duration} value={shownPatents.people} /> {metricUnit(patentsOnly ? "patent holders" : "people", shownPatents.people)}
      </span> · <span title="Patents across all years for the researchers in this selection. Shared patents may count more than once.">
        <AnimatedNumber duration={duration} value={shownPatents.patents} /> {metricUnit("patents", shownPatents.patents)}
      </span>
    </> : <>
      <span><AnimatedNumber duration={duration} value={people.length} /> {metricUnit("people", people.length)}</span> · <span><AnimatedNumber duration={duration} value={paperCount} /> {metricUnit(unit, paperCount)}</span>
    </>}
  </div>;
}

export default function Colophon({
  people, totals, years, switchShard, overlapClearedOnEntry, projectFilters,
}: ColophonProps) {
  const { state, dispatch } = useAppState();
  const { comparisonMetric, researcherSort, measures } = useGraphPanel();
  const funding = isGeoScope(state.scope) ? comparisonMetric === "funding" : researcherSort === "funding" || researcherSort === "name" && comparisonMetric === "funding";
  const { hoveredScope, hoverScope, clearHover } = useScopeHover();
  const [picker, setPicker] = useState<"shard" | "scope" | "time" | "layers" | "comparison" | "overlaps" | "overlaps-cleared" | null>(
    overlapClearedOnEntry ? "overlaps-cleared" : null,
  );
  // Follow changes to the dated layers in either direction. A change of
  // sort order or a return from another view must not steal the picker.
  const { unavailable } = useFunding();
  const grants = !unavailable && hasMeasure(measures, "funding");
  const patents = state.shard === "quantum" && hasMeasure(measures, "patents");
  const mapLayer = state.mapMode !== "geo" ? null : grants && patents ? "both" : grants ? "funding" : patents ? "patents" : "papers";
  const [previousLayer, setPreviousLayer] = useState(mapLayer);
  if (previousLayer !== mapLayer) {
    setPreviousLayer(mapLayer);
    if (previousLayer && mapLayer) setPicker("time");
  }
  const open = picker === "scope";
  const timeOpen = picker === "time";
  const overlapsOpen = picker === "overlaps";
  const overlapButton = useRef<HTMLButtonElement>(null);
  const overlapTimer = useRef<number | undefined>(undefined);
  const overlapEdited = useRef(false);
  const otherShards = shardIds.filter(id => id !== state.shard);
  const sharedNames = otherShards.filter(id => state.sharedWith.includes(id)).map(id => shardNames[id]);
  const overlapLine = sharedNames.length ? `Also in ${sharedNames.join(" & ")}` : "";
  const rootRef = useRef<HTMLDivElement>(null);

  const byCountry = useMemo(() => institutionsByCountry(people), [people]);
  const uniCountry = useMemo(() => universityCountryMap(people), [people]);
  const countries = COUNTRY_ORDER.filter((cc) => (byCountry.get(cc)?.length ?? 0) > 0)
    .sort((a, b) => COUNTRY_LABELS[a].localeCompare(COUNTRY_LABELS[b], "en"));

  const scopeCountry = state.scope.startsWith("country:")
    ? state.scope.slice("country:".length)
    : uniCountry.get(state.scope);

  const projectView = state.mapMode === "projects";
  const scopeLabel = state.scope === ALL_PROJECTS ? "All countries" : labelForScope(state.scope);
  const countryChoices = isGeoScope(state.scope) || state.scope === ALL_PROJECTS
    ? countries.filter(cc => state.scope !== `country:${cc}`)
    : scopeCountry ? [scopeCountry] : [];

  useEffect(() => {
    function onDocClick() {
      setPicker(current => current === "overlaps-cleared" ? current : null);
      clearHover("picker");
    }
    const outside = (e: Event) => {
      // A click can still be bubbling from the previous shard's unmounted menu.
      if (e.target instanceof Node && e.target.isConnected && !rootRef.current?.contains(e.target)) onDocClick();
    };
    document.addEventListener("pointerdown",outside,true);
    const onKey = (e:KeyboardEvent) => {if (e.key==="Escape") onDocClick();};
    document.addEventListener("keydown",onKey);
    document.addEventListener("click", outside);
    return () => { document.removeEventListener("pointerdown",outside,true); document.removeEventListener("keydown",onKey); document.removeEventListener("click", outside); };
  }, [clearHover]);

  useEffect(() => {
    overlapEdited.current = false;
    return () => window.clearTimeout(overlapTimer.current);
  }, [overlapsOpen]);

  // Only slide the tools if the overlap choices need more room than the caption.
  const overflow = useRef(0);
  useLayoutEffect(() => {
    const tools = overlapButton.current?.parentElement;
    const row = tools?.parentElement;
    if (!tools || !row) return;
    const extra = Math.max(0, tools.getBoundingClientRect().width - row.getBoundingClientRect().width);
    const dx = overflow.current - extra;
    overflow.current = extra;
    if (!dx || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const motions = Array.from(tools.querySelectorAll(".selection-tool"), tool => tool.animate([
      { transform: `translateX(${dx}px)` }, { transform: "translateX(0)" },
    ], { duration: 210, easing: "cubic-bezier(.4,0,.2,1)" }));
    return () => motions.forEach(motion => motion.cancel());
  }, [overlapsOpen, !!overlapLine]);

  function changeOverlap(shard: Shard, enabled: boolean) {
    window.clearTimeout(overlapTimer.current);
    overlapEdited.current = true;
    dispatch({ type: "SET_SHARED_ONLY", shard, enabled });
  }

  function clearOverlaps() {
    for (const id of state.sharedWith) changeOverlap(id, false);
    overlapButton.current?.focus({ preventScroll:true });
    setPicker("overlaps-cleared");
  }

  function closeOverlaps() {
    setPicker(current => current === "overlaps" && overlapEdited.current && !state.sharedWith.length
      ? "overlaps-cleared" : null);
  }

  // Crossing from one checkbox to the other should never start a countdown.
  function leaveOverlaps() {
    if (!overlapsOpen || !overlapEdited.current) return;
    window.clearTimeout(overlapTimer.current);
    overlapTimer.current = window.setTimeout(() => {
      const trigger = overlapButton.current;
      if (trigger?.parentElement?.querySelector(":focus-visible")) return;
      if (trigger?.parentElement?.contains(document.activeElement)) trigger.focus({ preventScroll:true });
      closeOverlaps();
    }, OVERLAP_COLLAPSE_MS);
  }

  function pick(scope: string) {
    clearHover("picker");
    dispatch({ type: "SET_SCOPE", scope });
    setPicker(null);
  }

  return (
    <div className="colophon" ref={rootRef}>
        <div className="brand">
          <ResearchPicker open={picker === "shard"} switchShard={switchShard} onOpen={show => {
            setPicker(current => show ? "shard" : current === "shard" ? null : current);
            clearHover("picker");
          }} />
          <div className="place-period">
          <span aria-hidden="true">/</span>
          <div className="picker-anchor">
          <span
            className={"inst-pick" + (open ? " open" : "")}
            tabIndex={0}
            role="button"
            aria-haspopup="listbox"
            aria-expanded={open}
            title="Change scope"
            aria-label={scopeLabel}
            onKeyDown={e => { if(e.key === "Enter" || e.key === " ") { e.preventDefault(); e.currentTarget.click(); } }}
            onClick={(e) => {
              e.stopPropagation();
              setPicker(open ? null : "scope");
            }}
          >
            <ScopeLabel label={scopeLabel} />
          </span>
          {open && (
            <div className="inst-menu glass-panel scope-menu" role="navigation" aria-label="Choose scope"
              onClick={e=>e.stopPropagation()} onMouseLeave={()=>clearHover("picker")}
              onKeyDown={e=>{if(e.key==="Escape"){setPicker(null);clearHover("picker");}}}>
              {projectView && state.scope === NORDICS_SCOPE && (
                <button type="button" className="inst-opt scope-option" onClick={()=>pick(ALL_PROJECTS)}>
                  <span className="scope-parent-icon" aria-hidden="true">↑</span>
                  <span className="scope-option-name">All countries</span>
                </button>
              )}
              {(state.scope.startsWith("country:") || state.scope === ALL_PROJECTS) && (
                <button type="button" className="inst-opt scope-option" onClick={()=>pick(NORDICS_SCOPE)}>
                  <span className="scope-parent-icon" aria-hidden="true">↑</span>
                  <span className="scope-option-name">New Nordics</span>
                </button>
              )}
              {countryChoices.map(cc=><button type="button" key={cc} data-scope={`country:${cc}`}
                className={"inst-opt scope-option"+(hoveredScope===`country:${cc}`?" inspecting":"")}
                onMouseEnter={()=>hoverScope(`country:${cc}`,"picker")} onMouseLeave={()=>clearHover("picker")}
                onFocus={()=>hoverScope(`country:${cc}`,"picker")} onBlur={()=>clearHover("picker")}
                onClick={()=>pick(`country:${cc}`)}>
                <CountryFlag country={cc} />
                <span className="scope-option-name">{COUNTRY_LABELS[cc]??cc}</span>
              </button>)}
            </div>
          )}
          </div>
          <span aria-hidden="true">/</span>
          <TimePicker years={years} open={timeOpen}
            onToggle={() => setPicker(timeOpen ? null : "time")} />
          </div>
        </div>
        <div className="colophon-filters"
          onPointerEnter={() => window.clearTimeout(overlapTimer.current)}
          onPointerLeave={leaveOverlaps}
          onBlur={event => {
            if (overlapsOpen && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) closeOverlaps();
          }}
          onKeyDown={event => {
            window.clearTimeout(overlapTimer.current);
            if (event.key === "Escape" && overlapsOpen) overlapButton.current?.focus();
          }}>
          {measures ? <MapTotals/> : funding && !projectView && state.mapMode !== "list" ? <FundingTotals /> : totals}
          <div className="selection-tools">
            <button type="button" className="overlap-trigger selection-tool" ref={overlapButton}
              aria-label="Filters" aria-description={projectFilters?.description ?? (overlapLine || "No filter")}
              title={overlapsOpen || overlapLine ? undefined : projectFilters ? "Filters · " + projectFilters.description : "Filters"}
              aria-expanded={overlapsOpen} data-active={projectFilters?.active ?? sharedNames.length > 0}
              onClick={() => {
                clearHover("picker");
                if (overlapsOpen) closeOverlaps();
                else setPicker("overlaps");
              }}>
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none"
                stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" strokeLinejoin="round">
                <path d="M1.5 3h13L9.6 8.6V13L6.4 14V8.6Z"/>
              </svg>
            </button>
            {overlapsOpen && overlapLine && (
              <button type="button" className="overlap-clear" title="Clear overlap filters"
                aria-label="Clear all Also in filters" onClick={clearOverlaps}>
                <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" fill="none"
                  stroke="currentColor" strokeWidth="1.2" strokeLinecap="round">
                  <path d="M3 3l6 6M9 3l-6 6"/>
                </svg>
              </button>
            )}
            <LayerPicker open={picker === "layers"}
              onOpen={show => { clearHover("picker"); setPicker(show ? "layers" : null); }} />
            {overlapLine && (
              <span className="overlap-preview" aria-hidden="true">{overlapLine}</span>
            )}
            <div className="overlap-options" role="group" aria-label={projectFilters ? "Project filters" : "Also in"} inert={!overlapsOpen}
              onPointerDown={() => window.clearTimeout(overlapTimer.current)}>
              {projectFilters ? projectFilters.controls : <>
                <span aria-hidden="true">Also in</span>
                {otherShards.map(id => <label key={id} className="config-filter">
                  <input type="checkbox" checked={state.sharedWith.includes(id)}
                    aria-label={`Also in ${shardNames[id]}`}
                    onChange={event => changeOverlap(id, event.target.checked)} />
                  {shardNames[id]}
                </label>)}
              </>}
            </div>
            {picker === "overlaps-cleared" && (
              <span className="overlap-cleared" role="status"
                onAnimationEnd={() => setPicker(current => current === "overlaps-cleared" ? null : current)}>
                no filter
              </span>
            )}
          </div>
        </div>
        {(state.shard !== "quantum" || state.sensingArea || sharedNames.length > 0 || (overlapsOpen && !projectFilters)) && (
          <div className="demo-caption" role="note">
            {state.shard !== "quantum" ? "Simulated field data" :
              state.sensingArea && projectFilters ? "Sensing · text matches" :
              state.sensingArea ? "Simulated Sensing subdomains" : "Simulated field overlaps"}
          </div>
        )}
        <LayerReading comparing={picker === "comparison"}
          onCompare={show => { clearHover("picker"); setPicker(show ? "comparison" : null); }} />
    </div>
  );
}
