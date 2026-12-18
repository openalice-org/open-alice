import PanelTitle from "./PanelTitle";
import HoverRowReveal from "./HoverRowReveal";
import { usePanelMetrics } from "../../state/PanelMetrics";
import { useMemo, useRef } from "react";
import { useAppState } from "../../state/AppState";
import { useScopeHover } from "../../state/ScopeHover";
import { isGeoScope, labelForScope, NORDICS_SCOPE } from "../../lib/institutions";
import type { Person } from "../../types";
import InstitutionIsotype from "../GeoView/InstitutionIsotype";
import { fmtInt } from "../../lib/format";
import CountryFlag from "../GeoView/CountryFlag";
import PanelSlot from "./PanelSlot";
import { useGraphPanel, usePanelSort, type PanelSort } from "../../state/GraphPanel";

export default function ScatterPanel({ people, universityCountries, hoveredId, revealRowId, onHoverPerson, onPickPerson, onPickScope }: {
  people: Person[]; universityCountries: Map<string, string>; hoveredId: string | null; revealRowId: string | null;
  onHoverPerson: (id: string | null) => void; onPickPerson: (person: Person) => void; onPickScope: (scope: string) => void;
}) {
  const { minimized } = useGraphPanel();
  const { sort, setSort } = usePanelSort();
  const panelMetrics = usePanelMetrics();
  const { state } = useAppState();
  const { hoveredScope, hoverScope, clearHover } = useScopeHover();
  const broad = isGeoScope(state.scope);
  const listRef = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => {
    if (!broad) return people.map(person => ({ id: person.id, label: person.name, count: 1, person }));
    const grouped = new Map<string, number>();
    for (const person of people) {
      const country = universityCountries.get(person.university);
      if (state.scope === NORDICS_SCOPE && !country) continue;
      const id = state.scope === NORDICS_SCOPE ? `country:${country}` : person.university;
      grouped.set(id, (grouped.get(id) ?? 0) + 1);
    }
    return [...grouped].map(([id, count]) => ({ id, label: labelForScope(id), count, person: null }));
  }, [people, broad, state.scope, universityCountries]);
  const ordered = [...rows].sort((a,b) => (sort === "name" ? 0 : (panelMetrics.get(b.id)?.[sort] ?? 0) - (panelMetrics.get(a.id)?.[sort] ?? 0)) || a.label.localeCompare(b.label));
  function clearInspection() { clearHover("view"); onHoverPerson(null); }
  return <PanelSlot viewKey={state.mapMode} className="scatter-panel glass-panel" ariaLabel="Scope panel" contentSelector=".scatter-panel-list"
    populationKey={String(state.patentsOnly)} enabled={!minimized} scope={state.scope} depth={state.scope === NORDICS_SCOPE ? 0 : broad ? 1 : 2}>
    <div className="scatter-panel-heading"><h2><PanelTitle label={labelForScope(state.scope)} /></h2></div>
    <div className="scatter-panel-sort"><select aria-label="Sort panel" value={sort} onChange={event => setSort(event.target.value as PanelSort)}><option value="name">A–Z</option>{broad && <option value="people">People</option>}<option value="papers">Papers</option><option value="citations">Citations</option><option value="patents">Patents</option></select></div>
    <div className="scatter-panel-list" ref={listRef}><HoverRowReveal listRef={listRef} rowId={revealRowId} enabled={!minimized} orderKey={`${state.scope}:${state.timeWindow}:${sort}`} />{ordered.map(row => <button key={row.id} data-row-id={row.id}
      className={`scatter-panel-row${(broad ? hoveredScope === row.id : hoveredId === row.id) ? " inspecting" : ""}${state.pinnedPersonId === row.id ? " active" : ""}`}
      onMouseEnter={() => broad ? hoverScope(row.id,"view") : onHoverPerson(row.id)}
      onFocus={() => broad ? hoverScope(row.id,"view") : onHoverPerson(row.id)} onMouseLeave={clearInspection} onBlur={clearInspection}
      onClick={() => { clearInspection(); if (row.person) onPickPerson(row.person); else onPickScope(row.id); }}>
      {row.id.startsWith("country:") && <CountryFlag country={row.id.slice(8)} />}{broad && !row.id.startsWith("country:") && state.scope.startsWith("country:") && <InstitutionIsotype country={state.scope.slice(8)} name={row.id} />}<span>{row.label}</span>
      {broad && sort === "name" && <svg className="tax-row-enter" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4" /></svg>}
      {sort !== "name" && <span className="count">{fmtInt(panelMetrics.get(row.id)?.[sort] ?? 0)}</span>}
    </button>)}{!ordered.length && <p className="scatter-panel-empty">No researchers in this period.</p>}</div>
  </PanelSlot>;
}
