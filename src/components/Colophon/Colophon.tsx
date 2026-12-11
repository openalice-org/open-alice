import { useScopeHover } from "../../state/ScopeHover";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAppState } from "../../state/AppState";
import type { Person, PaperCounts, TimeWindow } from "../../types";
import {
  COUNTRY_LABELS,
  COUNTRY_ORDER,
  NORDICS_SCOPE,
  institutionsByCountry,
  isGeoScope,
  labelForScope,
  peopleForScope,
  universityCountryMap,
} from "../../lib/institutions";
import { AnimatedNumber } from "../AnimatedNumber";
import CountryFlag from "../GeoView/CountryFlag";
import { filterByTimeWindow, paperCountsForWindow, timeWindowCutoff } from "../../lib/people";
import "./Colophon.css";
import ScopeLabel from "./ScopeLabel";

interface ColophonProps {
  people: Person[];
  paperCounts: PaperCounts | null;
  shownPatents?: {people:number;patents:number} | null;
}

export default function Colophon({ people, paperCounts, shownPatents }: ColophonProps) {
  const { state, dispatch } = useAppState();
  const { hoveredScope, hoverScope, clearHover } = useScopeHover();
  const [open, setOpen] = useState(false);
  const [timeOpen, setTimeOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const byCountry = useMemo(() => institutionsByCountry(people), [people]);
  const uniCountry = useMemo(() => universityCountryMap(people), [people]);
  const countries = COUNTRY_ORDER.filter((cc) => (byCountry.get(cc)?.length ?? 0) > 0)
    .sort((a, b) => COUNTRY_LABELS[a].localeCompare(COUNTRY_LABELS[b], "en"));

  const scopeCountry = state.scope.startsWith("country:")
    ? state.scope.slice("country:".length)
    : uniCountry.get(state.scope);

  const countryChoices = isGeoScope(state.scope)
    ? countries.filter(cc => state.scope !== `country:${cc}`)
    : scopeCountry ? [scopeCountry] : [];

  useEffect(() => {
    function onDocClick() {
      setOpen(false);
      setTimeOpen(false);
      clearHover("picker");
    }
    document.addEventListener("click", onDocClick);
    return () => document.removeEventListener("click", onDocClick);
  }, [clearHover]);

  function openMenu() {
    setTimeOpen(false);
    setOpen(true);
  }

  function pick(scope: string) {
    clearHover("picker");
    dispatch({ type: "SET_SCOPE", scope });
    setOpen(false);
  }

  function openTimeMenu() {
    setOpen(false);
    setTimeOpen(true);
  }

  function pickTime(window: TimeWindow) {
    dispatch({ type: "SET_TIME_WINDOW", window });
    setTimeOpen(false);
  }

  // "All corpus" reads as "Since <oldest year>" — the earliest first_year
  // across the WHOLE dataset (people is unscoped, the full corpus App.tsx
  // passes in), not just the current scope, so the label doesn't shift as
  // you change university/country. last5/last10 reuse the exact cutoff
  // year filterByTimeWindow itself filters on, so the label never drifts
  // out of sync with what's actually included.
  const timeWindowLabels = useMemo<Record<TimeWindow, string>>(() => {
    let oldestYear: number | null = null;
    for (const p of people) {
      if (p.first_year != null && (oldestYear == null || p.first_year < oldestYear)) oldestYear = p.first_year;
    }
    return {
      all: oldestYear != null ? `Since ${oldestYear}` : "All corpus",
      last5: `Since ${timeWindowCutoff("last5")}`,
      last10: `Since ${timeWindowCutoff("last10")}`,
    };
  }, [people]);

  const scopedPeople = useMemo(() => {
    return filterByTimeWindow(peopleForScope(people, state.scope, uniCountry), state.timeWindow);
  }, [people, state.scope, uniCountry, state.timeWindow]);

  const paperCount = useMemo(() => {
    // the distinct counts have to follow the time window too, or the papers figure stays at the all-time value
    const counts = paperCountsForWindow(paperCounts, state.timeWindow);
    if (isGeoScope(state.scope) && counts) {
      if (state.scope === NORDICS_SCOPE) return counts.total;
      const cc = state.scope.slice("country:".length);
      const distinct = counts.by_country[cc];
      if (distinct != null) return distinct;
    }
    return scopedPeople.reduce((sum, p) => sum + (p.quantum_papers || 0), 0);
  }, [scopedPeople, paperCounts, state.scope, state.timeWindow]);

  return (
    <div className="colophon" ref={rootRef}>
        <div className="brand">
          Quantum <span>/</span>{" "}
          <div className="picker-anchor">
          <span
            className={"inst-pick" + (open ? " open" : "")}
            tabIndex={0}
            role="button"
            aria-haspopup="listbox"
            aria-expanded={open}
            title="Change scope"
            aria-label={labelForScope(state.scope)}
            onKeyDown={e => { if(e.key === "Enter" || e.key === " ") { e.preventDefault(); e.currentTarget.click(); } }}
            onClick={(e) => {
              e.stopPropagation();
              if (open) setOpen(false);
              else openMenu();
            }}
          >
            <ScopeLabel label={labelForScope(state.scope)} />
          </span>
          {open && (
            <div className="inst-menu glass-panel scope-menu" role="navigation" aria-label="Choose scope"
              onClick={e=>e.stopPropagation()} onMouseLeave={()=>clearHover("picker")}
              onKeyDown={e=>{if(e.key==="Escape"){setOpen(false);clearHover("picker");}}}>
              {state.scope.startsWith("country:") && (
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
          <span> / </span>
          <div className="picker-anchor">
          <span
            className={"inst-pick" + (timeOpen ? " open" : "")}
            tabIndex={0}
            role="button"
            aria-haspopup="listbox"
            aria-expanded={timeOpen}
            title="Change time window"
            onClick={(e) => {
              e.stopPropagation();
              if (timeOpen) setTimeOpen(false);
              else openTimeMenu();
            }}
          >
            <span>{timeWindowLabels[state.timeWindow]}</span>
          </span>
          {timeOpen && (
            <div className="inst-menu glass-panel time-menu" role="listbox" onClick={(e) => e.stopPropagation()}>
              {(["all", "last10", "last5"] as TimeWindow[]).map((w) => (
                <button
                  type="button"
                  key={w}
                  className={"inst-opt scope-option" + (state.timeWindow === w ? " active" : "")}
                  role="option"
                  aria-selected={state.timeWindow === w}
                  onClick={() => pickTime(w)}
                >
                  {timeWindowLabels[w]}
                </button>
              ))}
            </div>
          )}
          </div>
        </div>
        <div className="nums">
          {shownPatents ? <>
            <span><AnimatedNumber value={shownPatents.people} /> patent holders</span> · <span><AnimatedNumber value={shownPatents.patents} /> patents</span>
          </> : <>
            <span><AnimatedNumber value={scopedPeople.length} /> people</span> · <span><AnimatedNumber value={paperCount} /> papers</span>
          </>}
        </div>
    </div>
  );
}
