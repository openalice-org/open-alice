import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useAppState, type PersonSort, type PlaceSort } from "../../state/AppState";
import { useScopeHover } from "../../state/scopeHoverContext";
import type { PaperCounts, Person } from "../../types";
import { NORDICS_SCOPE, countryOfScope, isGeoScope, labelForScope } from "../../lib/institutions";
import { taxScopeAllowed } from "../../lib/taxonomy";
import { drawnPeople, isScatterMode } from "../../lib/representation";
import { PERSON_SORT_LABELS, PLACE_SORT_LABELS, rosterRows, rowValue, sortRoster, type RosterMetric, type RosterRow } from "../../lib/scopeRoster";
import { AnimatedNumber } from "../AnimatedNumber";
import CountryFlag from "../GeoView/CountryFlag";
import InstitutionIsotype from "../GeoView/InstitutionIsotype";
import AnimatedRosterList from "./AnimatedRosterList";
import { usePanelSlotTarget } from "./panelSlotContext";
import { rememberPanelRect } from "./panelBridge";
import { PANEL_FOLDED_TOP, PANEL_RIGHT, PANEL_WIDTH, panelReserve } from "./layout";
import "./ScopePanel.css";
import { fuzzyScore } from "../../lib/fuzzy";

interface ScopePanelProps {
  /** Everyone in the time window, across every scope. */
  people: Person[];
  paperCounts: PaperCounts | null;
  universityCountries: Map<string, string>;
}

const TITLE_SWAP_MS = 380;

/** Case- and accent-insensitive form, so "lofgren" finds "Löfgren". */

/**
 * The scope's name. When navigation changes the scope, the new name pushes the
 * old one aside instead of replacing it in place.
 */
function ScopeTitle({ label }: { label: string }) {
  const [names, setNames] = useState([{ label, key: 0, leaving: false }]);
  const next = useRef(1);
  const shown = names[names.length - 1];
  if (shown.label !== label) {
    setNames((old) => [...old.filter((n) => !n.leaving).map((n) => ({ ...n, leaving: true })), { label, key: next.current++, leaving: false }]);
  }
  const hasLeaving = names.some((n) => n.leaving);
  useEffect(() => {
    if (!hasLeaving) return;
    const t = window.setTimeout(() => setNames((old) => old.filter((n) => !n.leaving)), TITLE_SWAP_MS);
    return () => window.clearTimeout(t);
  }, [hasLeaving, names.length]);
  return (
    <h2 className="scope-title" aria-live="polite">
      {names.map((n) => (
        <span
          key={n.key}
          className={"scope-title-name" + (n.leaving ? " leaving" : names.length > 1 ? " arriving" : "")}
          aria-hidden={n.leaving || undefined}
        >
          {n.label}
        </span>
      ))}
    </h2>
  );
}

type FoldStage = "open" | "folding" | "folded" | "unfolding";
/** Each of the two fold steps; ScopePanel.css times its transitions to match. */
const STAGE_MS = 300;
const PANEL_FOLDED_WIDTH = 220;

export default function ScopePanel({ people, paperCounts, universityCountries }: ScopePanelProps) {
  const { state, dispatch } = useAppState();
  const { id: inspectedId, source: inspectedFrom, setHover } = useScopeHover();
  const setSlot = usePanelSlotTarget();
  const scope = state.scope;
  // Searching is for researchers, and a search belongs to the scope it was typed in.
  // Leaving the scope clears it (adjusted during render, so the new scope's
  // first frame already shows the unfiltered list).
  // It stays out of sight until the magnifier in the panel's footer opens it.
  const [search, setSearch] = useState({ scope, text: "", open: false });
  if (search.scope !== scope) setSearch({ scope, text: "", open: false });
  const query = search.scope === scope ? search.text : "";
  const searchOpen = search.scope === scope && (search.open || search.text !== "");
  const setQuery = useCallback((text: string) => setSearch((old) => ({ scope, text, open: old.open || text !== "" })), [scope]);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchButtonRef = useRef<HTMLButtonElement>(null);
  const openSearch = () => {
    setSearch({ scope, text: query, open: true });
    // The input is disabled until it opens; focus it once it is enabled.
    requestAnimationFrame(() => searchInputRef.current?.focus());
  };
  const closeSearch = () => {
    setSearch({ scope, text: "", open: false });
    searchButtonRef.current?.focus();
  };
  const folded = state.panelMinimized;
  const personLevel = !isGeoScope(scope);
  const scatter = isScatterMode(state.mapMode);
  const filterHolders = scatter && state.patentHolders;

  // The panel lists what the view behind it draws, at every level, so its
  // counts agree with the canvas and the footer.
  const population = useMemo(
    () => drawnPeople(people, state.mapMode, state.patentHolders),
    [people, state.mapMode, state.patentHolders],
  );

  const rows = useMemo(() => {
    let all = rosterRows(population, scope, universityCountries, paperCounts, state.timeWindow, !filterHolders);
    // The Disciplines wheel covers fewer places than the other views; list only those it can open.
    if (state.mapMode === "taxonomy" && !personLevel) all = all.filter((r) => taxScopeAllowed(r.id));
    return all;
  }, [population, scope, universityCountries, paperCounts, state.timeWindow, filterHolders, state.mapMode, personLevel]);

  const sort = personLevel ? state.personSort : state.placeSort;
  const sortLabels: Record<string, string> = personLevel ? PERSON_SORT_LABELS : PLACE_SORT_LABELS;
  // A domain picked in Geo's pie narrows the places to those active in it and
  // ranks them by their amount in it, in the sort's unit (A–Z stays A–Z).
  const domain = state.mapMode === "geo" && !personLevel ? state.geoDomain : null;
  const metric: RosterMetric | null = sort === "name" ? null : (sort as RosterMetric);

  const shownRows = useMemo(() => {
    let filtered = rows;
    if (domain) filtered = filtered.filter((r) => rowValue(r, metric ?? "people", domain) > 0);
    const sorted = sortRoster(filtered, sort, domain);
    if (!personLevel || !query.trim()) return sorted;
    // Searching: forgiving matches, best first; equal fits keep the panel's order.
    return sorted
      .map((r, i) => ({ r, i, score: fuzzyScore(query, r.label) }))
      .filter((m): m is { r: RosterRow; i: number; score: number } => m.score != null)
      .sort((a, b) => b.score - a.score || a.i - b.i)
      .map((m) => m.r);
  }, [rows, sort, query, personLevel, domain, metric]);
  // Geo's pie heads the panel with its own line (what is compared, and the total).
  const showCount = state.mapMode !== "geo";

  const total = useMemo(() => rows.reduce((sum, r) => sum + r.people, 0), [rows]);

  // A country row is also lit while one of its universities is inspected.
  const inspectedCountry = inspectedId && !inspectedId.startsWith("country:") ? universityCountries.get(inspectedId) : undefined;
  const isActive = (row: RosterRow) =>
    row.id === inspectedId || row.id === state.pinnedPersonId || (row.kind === "country" && inspectedCountry != null && row.id === "country:" + inspectedCountry);

  // Inspecting a node in the view reveals its row. Hovering rows here never
  // scrolls the list under the pointer.
  const rowRefs = useRef(new Map<string, HTMLElement>());
  useEffect(() => {
    if (inspectedFrom !== "view" || !inspectedId || folded) return;
    rowRefs.current.get(inspectedId)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [inspectedId, inspectedFrom, folded]);
  useEffect(() => {
    if (!state.pinnedPersonId || folded) return;
    const row = rowRefs.current.get(state.pinnedPersonId);
    if (!row && query) setQuery(""); // the search was hiding them
    row?.scrollIntoView({ block: "nearest" });
  }, [state.pinnedPersonId, folded, query, setQuery]);

  function activate(row: RosterRow) {
    setHover(null, "panel");
    if (row.kind === "person") dispatch({ type: "REQUEST_FOCUS", id: row.id });
    else dispatch({ type: "SET_SCOPE", scope: row.id });
  }

  // ---- The panel eases to the height of its content, up to what the
  // viewport allows; past that the roster scrolls inside it.
  const panelRef = useRef<HTMLElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const restRef = useRef<HTMLDivElement>(null);
  const listContentRef = useRef<HTMLDivElement>(null);
  // Heights of the title row alone and of everything, measured whether the
  // panel is open or not, so either can be eased to.
  const [heights, setHeightsRaw] = useState<{ head: number; full: number } | null>(null);
  // Sub-pixel rounding makes a measured height flicker by a pixel as the panel
  // resizes to it; ignore changes that small so it settles.
  const setHeights = (head: number, full: number) =>
    setHeightsRaw((old) =>
      old && Math.abs(old.head - head) < 2 && Math.abs(old.full - full) < 2 ? old : { head: Math.round(head), full: Math.round(full) },
    );
  useLayoutEffect(() => {
    const measure = () => {
      const head = headRef.current?.offsetHeight ?? 0;
      // Sum the parts at their natural size: what the squeezed panel shows
      // mid-animation would make the target (and the centred top) wander.
      const rest = restRef.current;
      let body = 0;
      if (rest) {
        const cs = getComputedStyle(rest);
        const parts = [...rest.children] as HTMLElement[];
        const shown = parts.filter((el) => el.offsetParent !== null || el.getClientRects().length > 0);
        body = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + parseFloat(cs.rowGap || "0") * Math.max(0, shown.length - 1);
        shown.forEach((el) => {
          if (!el.classList.contains("scope-roster-list")) {
            body += el.offsetHeight;
            return;
          }
          // The rows' own height, not the list's scrollHeight: that never
          // reports less than the list's current box, so the panel could grow
          // but never shrink back for a shorter list.
          const ls = getComputedStyle(el);
          body += (listContentRef.current?.offsetHeight ?? 0) + parseFloat(ls.paddingTop) + parseFloat(ls.paddingBottom);
        });
      }
      setHeights(head, head + body);
    };
    measure();
    const observer = new ResizeObserver(measure);
    // Every part, so the panel follows a view's header coming or going (Geo's
    // pie), not just the rows.
    [headRef.current, listContentRef.current, ...(restRef.current ? [...restRef.current.children] : [])].forEach(
      (el) => el && observer.observe(el),
    );
    return () => observer.disconnect();
  }, [folded, shownRows.length, scope, state.mapMode]);

  // The list view grows out of wherever the panel stood. A layout-effect
  // cleanup runs before the panel's element leaves the page, so it can still be measured.
  useLayoutEffect(() => {
    const panel = panelRef.current;
    return () => {
      if (panel?.isConnected) rememberPanelRect(panel.getBoundingClientRect());
    };
  }, []);

  // Folding is staged so the panel never moves at both ends at once: the list
  // first closes up into the title, which stays put, then the title slides
  // up into its corner. Opening runs the same two steps backwards.
  const [stage, setStage] = useState<FoldStage>(folded ? "folded" : "open");
  if (folded && (stage === "open" || stage === "unfolding")) setStage("folding");
  if (!folded && (stage === "folded" || stage === "folding")) setStage("unfolding");
  useEffect(() => {
    if (stage !== "folding" && stage !== "unfolding") return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => setStage(stage === "folding" ? "folded" : "open"), reduced ? 0 : STAGE_MS);
    return () => window.clearTimeout(timer);
  }, [stage]);

  // The view behind recentres in step: it slides over while the folding title
  // moves into its corner, and back while the opening title comes out, before
  // the list grows. A CSS variable, because the stage is App's, not ours.
  useLayoutEffect(() => {
    const shift = stage === "folded" ? panelReserve() / 2 : 0;
    document.documentElement.style.setProperty("--scope-view-shift", `${shift}px`);
  }, [stage]);
  useLayoutEffect(
    () => () => {
      document.documentElement.style.removeProperty("--scope-view-shift");
    },
    [],
  );

  const [viewportHeight, setViewportHeight] = useState(() => window.innerHeight);
  useEffect(() => {
    const onResize = () => setViewportHeight(window.innerHeight);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // The panel stays clear of the cog above it. Below, Geo lets it run down to
  // the same margin it keeps on the right: its pie and a country's
  // universities need the room, and nothing else sits at the bottom right.
  // Other views keep it centred with room below (Disciplines has its caption there).
  const bottomMargin = state.mapMode === "geo" ? PANEL_RIGHT : PANEL_FOLDED_TOP;
  const maxHeight = viewportHeight - PANEL_FOLDED_TOP - bottomMargin;
  const openHeight = Math.min(maxHeight, (heights?.full ?? 0) + 2);
  const closedHeight = (heights?.head ?? 0) + 2;
  const atCorner = stage === "folded";
  const style = {
    "--panel-right": `${PANEL_RIGHT}px`,
    // Open, the panel is centred on the right; folded, it waits under the cog.
    top: atCorner ? PANEL_FOLDED_TOP : Math.max(PANEL_FOLDED_TOP, (viewportHeight - openHeight) / 2),
    width: atCorner ? PANEL_FOLDED_WIDTH : PANEL_WIDTH,
    height: heights ? (stage === "open" ? openHeight : closedHeight) : undefined,
    maxHeight,
  } as CSSProperties;

  const flagOf = (row: RosterRow) => {
    if (row.kind === "country") return <CountryFlag country={countryOfScope(row.id)!} />;
    if (row.kind === "university") {
      const cc = universityCountries.get(row.id);
      return cc ? <InstitutionIsotype country={cc} name={row.id} /> : null;
    }
    return null;
  };

  return (
    <aside
      ref={panelRef}
      className="scope-panel glass-panel"
      data-folded={stage !== "open" || undefined}
      data-stage={stage}
      aria-label={`${labelForScope(scope)} panel`}
      style={style}
    >
      <div className="scope-panel-head" ref={headRef}>
        <ScopeTitle label={labelForScope(scope)} />
        <button
          type="button"
          className="scope-fold"
          aria-expanded={!folded}
          aria-label={folded ? "Open the panel" : "Fold the panel"}
          onClick={() => dispatch({ type: "SET_PANEL_MINIMIZED", minimized: !folded })}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            {folded ? <path d="M6 4h6v6M12 4 4 12" /> : <path d="M10 12H4V6M4 12l8-8" />}
          </svg>
        </button>
      </div>

      <div className="scope-panel-rest" ref={restRef} inert={folded || undefined} aria-hidden={folded || undefined}>
        <div className="scope-panel-slot" ref={setSlot} />
        <div className="scope-panel-meta">
          {showCount && (
          <span className="scope-panel-count">
            <AnimatedNumber value={personLevel ? rows.length : total} />{" "}
            {filterHolders ? (total === 1 ? "patent holder" : "patent holders") : total === 1 ? "person" : "people"}
          </span>
          )}
          <label className="scope-sort">
            <span className="visually-hidden">Sort {personLevel ? "researchers" : scope === NORDICS_SCOPE ? "countries" : "universities"} by</span>
            <select
              value={sort}
              onChange={(e) =>
                personLevel
                  ? dispatch({ type: "SET_PERSON_SORT", sort: e.target.value as PersonSort })
                  : dispatch({ type: "SET_PLACE_SORT", sort: e.target.value as PlaceSort })
              }
            >
              {Object.entries(sortLabels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <AnimatedRosterList period={state.timeWindow + (filterHolders ? ":holders" : "") + (domain ? `:${domain}` : "")} sort={sort} contextKey={`${scope}:${query}`}>
          <div ref={listContentRef} className="scope-roster-rows">
            {shownRows.map((row) => (
              <div
                key={row.id}
                data-roster-id={row.id}
                ref={(el) => {
                  if (el) rowRefs.current.set(row.id, el);
                  else rowRefs.current.delete(row.id);
                }}
                className={"scope-row" + (isActive(row) ? " active" : "") + (row.kind === "person" ? " person" : " place")}
                role="button"
                tabIndex={0}
                aria-label={row.kind === "person" ? `Show ${row.label}` : `Go into ${row.label}`}
                onMouseEnter={() => setHover(row.id, "panel")}
                onMouseLeave={() => setHover(null, "panel")}
                onFocus={() => setHover(row.id, "panel")}
                onBlur={() => setHover(null, "panel")}
                onClick={() => activate(row)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    activate(row);
                  }
                }}
              >
                <span className="scope-row-name">
                  {flagOf(row)}
                  <span className="scope-row-label">{row.label}</span>
                </span>
                {metric ? (
                  <span className="scope-row-value">
                    <AnimatedNumber value={rowValue(row, metric, domain)} />
                  </span>
                ) : (
                  row.kind !== "person" && (
                    <svg className="scope-row-enter" viewBox="0 0 16 16" aria-hidden="true">
                      <path d="M3 8h10M9 4l4 4-4 4" />
                    </svg>
                  )
                )}
              </div>
            ))}
            {shownRows.length === 0 && (
              <div className="scope-row-empty">{query ? "No matches" : filterHolders ? "No patent holders here" : "Nobody in this period"}</div>
            )}
          </div>
        </AnimatedRosterList>
        {personLevel && (
          <div className="scope-panel-footer" data-search-open={searchOpen || undefined}>
            <div className="scope-search-line">
              <input
                ref={searchInputRef}
                id="scope-search"
                type="search"
                aria-label="Search researchers"
                placeholder="Search researchers"
                disabled={!searchOpen}
                aria-hidden={!searchOpen}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    closeSearch();
                  }
                }}
              />
            </div>
            <button
              ref={searchButtonRef}
              type="button"
              className="scope-search-toggle"
              aria-label={searchOpen ? "Close search" : "Search researchers"}
              aria-expanded={searchOpen}
              aria-controls="scope-search"
              onClick={() => (searchOpen ? closeSearch() : openSearch())}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                {searchOpen ? <path d="M6 6l12 12M18 6 6 18" /> : (
                  <>
                    <circle cx="10.5" cy="10.5" r="6.5" />
                    <path d="m15.5 15.5 5 5" />
                  </>
                )}
              </svg>
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
