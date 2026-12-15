import { useEffect, useMemo, useRef, useState } from "react";
import { useAppState } from "../../state/AppState";
import type { Person, PaperCounts, TimeWindow } from "../../types";
import {
  NORDICS_SCOPE,
  countryOfScope,
  isGeoScope,
  labelForScope,
  peopleForScope,
  universityCountryMap,
} from "../../lib/institutions";
import { AnimatedNumber } from "../AnimatedNumber";
import { filterByTimeWindow, paperCountsForWindow, timeWindowCutoff } from "../../lib/people";
import { drawnPeople, isScatterMode } from "../../lib/representation";
import { isPatentHolder, patentSummary } from "../../lib/patents";
import CountryFlag from "../GeoView/CountryFlag";
import "./Colophon.css";

interface ColophonProps {
  people: Person[];
  paperCounts: PaperCounts | null;
}

export default function Colophon({ people, paperCounts }: ColophonProps) {
  const { state, dispatch } = useAppState();
  const [open, setOpen] = useState(false);
  const [timeOpen, setTimeOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const uniCountry = useMemo(() => universityCountryMap(people), [people]);

  // The path only leads up, one level: from a university to its country, from
  // a country to the New Nordics. Going down (or across) happens in the map and
  // the scope panel.
  const ancestors = useMemo(() => {
    if (state.scope === NORDICS_SCOPE) return [];
    if (state.scope.startsWith("country:")) return [NORDICS_SCOPE];
    const cc = uniCountry.get(state.scope);
    return [cc ? "country:" + cc : NORDICS_SCOPE];
  }, [state.scope, uniCountry]);

  useEffect(() => {
    function onDocClick() {
      setOpen(false);
      setTimeOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onDocClick();
    }
    document.addEventListener("click", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  function pick(scope: string) {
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

  // The footer counts what the view draws, like the panel: holders and their
  // patents with the patent filter on, and in Domains only people the
  // triangle can place. Those it cannot are named, so Axes and Domains
  // disagreeing by a few has a visible reason.
  const filtering = state.patentHolders && isScatterMode(state.mapMode);
  const drawn = useMemo(
    () => drawnPeople(scopedPeople, state.mapMode, state.patentHolders),
    [scopedPeople, state.mapMode, state.patentHolders],
  );
  const patents = useMemo(() => (filtering ? patentSummary(drawn) : null), [filtering, drawn]);
  const unplaced = useMemo(() => {
    if (state.mapMode !== "domains") return 0;
    const considered = filtering ? scopedPeople.filter(isPatentHolder) : scopedPeople;
    return considered.length - drawn.length;
  }, [state.mapMode, filtering, scopedPeople, drawn]);

  return (
    <div className="colophon" ref={rootRef}>
        <div className="brand">
          Quantum <span>/</span>{" "}
          {ancestors.length > 0 ? (
            <span
              className={"inst-pick" + (open ? " open" : "")}
              tabIndex={0}
              role="button"
              aria-haspopup="listbox"
              aria-expanded={open}
              aria-label={`${labelForScope(state.scope)}: go up to ${labelForScope(ancestors[0])}`}
              onClick={(e) => {
                e.stopPropagation();
                setTimeOpen(false);
                setOpen(!open);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  e.stopPropagation();
                  setTimeOpen(false);
                  setOpen(!open);
                }
              }}
            >
              <span>{labelForScope(state.scope)}</span>
            </span>
          ) : (
            <span className="inst-here">{labelForScope(state.scope)}</span>
          )}
          {open && (
            <div className="inst-menu glass-panel" role="listbox" aria-label="Go up to" onClick={(e) => e.stopPropagation()}>
              {ancestors.map((scope) => {
                const cc = countryOfScope(scope);
                return (
                  <div
                    key={scope}
                    className="inst-opt inst-up"
                    role="option"
                    aria-selected={false}
                    tabIndex={0}
                    onClick={() => pick(scope)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        pick(scope);
                      }
                    }}
                  >
                    {cc ? <CountryFlag country={cc} /> : <i className="ph-light ph-globe-hemisphere-east inst-up-icon" aria-hidden="true" />}
                    {labelForScope(scope)}
                  </div>
                );
              })}
            </div>
          )}
          <span> / </span>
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
            <div className="inst-menu glass-panel" role="listbox" onClick={(e) => e.stopPropagation()}>
              {(["all", "last10", "last5"] as TimeWindow[]).map((w) => (
                <div
                  key={w}
                  className={"inst-opt inst-all" + (state.timeWindow === w ? " active" : "")}
                  role="option"
                  aria-selected={state.timeWindow === w}
                  onClick={() => pickTime(w)}
                >
                  <i className={"ph-light inst-check " + (state.timeWindow === w ? "ph-check-square" : "ph-square")} />
                  {timeWindowLabels[w]}
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="nums">
          {patents ? (
            <>
              <span><AnimatedNumber value={patents.holders} /> patent {patents.holders === 1 ? "holder" : "holders"}</span> ·{" "}
              <span>
                <AnimatedNumber value={patents.patents} /> {patents.patents === 1 ? "patent" : "patents"}
              </span>
              {/* Said on the line, not only on hover: the sum can count a shared
                  patent twice, and the period does not filter patents. */}
              {!patents.distinct && (
                <span className="nums-note" title="Each holder's own patent count, added up: a patent shared by two holders counts twice.">
                  {" "}
                  · counted per holder
                </span>
              )}
              {state.timeWindow !== "all" && (
                <span className="nums-note" title="The period selects researchers active in it; their patents are counted from any year.">
                  {" "}
                  · any year
                </span>
              )}
            </>
          ) : (
            <>
              <span><AnimatedNumber value={drawn.length} /> people</span> · <span><AnimatedNumber value={paperCount} /> papers</span>
            </>
          )}
          {unplaced > 0 && (
            <span
              className="nums-note"
              title={`${unplaced === 1 ? "This researcher has" : "These researchers have"} no domain mix in the data, so the triangle cannot place ${unplaced === 1 ? "them" : "them"}. Axes includes them.`}
            >
              {" "}
              · {unplaced} without domain data
            </span>
          )}
        </div>
    </div>
  );
}
