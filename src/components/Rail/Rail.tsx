import { supportsPatentFilter } from "../../lib/patentFilter";
import { hasMeasure, toggleMeasure } from "../../funding/mapMeasures";
import { ControlIcon } from "../ViewControls/ControlIcon";
import { useGraphPanel } from "../../state/GraphPanel";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useAppState } from "../../state/AppState";
import type { MapMode, Person } from "../../types";
import { isGeoScope, universityCountryMap } from "../../lib/institutions";
import { taxScopeAllowed } from "../../lib/taxonomy";
import "./Rail.css";

// The unified view picker — every way of looking at the data, in one menu.
const VIEWS: { key: MapMode; label: string }[] = [
  { key: "geo", label: "Geo" },
  { key: "taxonomy", label: "Disciplines" },
  { key: "cartesian", label: "Axes" },
  { key: "domains", label: "Clusters" },
  { key: "projects", label: "Projects" },
  { key: "list", label: "List" },
];

function ViewIcon({ mode }: { mode: MapMode }) {
  if (mode === "geo" || mode === "list") {
    return <i className={mode === "geo" ? "ph-light ph-map-trifold" : "ph-light ph-list"} aria-hidden="true" />;
  }
  return <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
    strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {mode === "projects" && <>
      <rect x="2.5" y="6.5" width="19" height="14" rx="1.6" />
      <path d="M8.5 6.5V4.8A1.3 1.3 0 0 1 9.8 3.5h4.4a1.3 1.3 0 0 1 1.3 1.3v1.7M2.5 11q9.5 4 19 0M12 12.5v2" />
    </>}
    {mode === "taxonomy" && <>
      <circle cx="12" cy="12" r="9.5" />
      <circle cx="12" cy="12" r="5" />
      <path d="M12 2.5V7M16.33 14.5l3.9 2.25M8.46 15.54l-3.18 3.18M7 12H2.5M15.54 8.46l3.18-3.18" />
    </>}
    {mode === "cartesian" && <>
      <path d="M2 12h20M12 2v20" />
      <g fill="currentColor" stroke="none">
        <circle cx="6" cy="7.5" r="1.4" /><circle cx="17" cy="5" r="1.4" />
        <circle cx="20" cy="8.5" r="1.4" /><circle cx="8" cy="18.5" r="1.4" />
        <circle cx="17.5" cy="16" r="1.4" />
      </g>
    </>}
    {mode === "domains" && <path d="M12 2.25l5 2.88v5.77l5 2.89v5.77l-5 2.89-5-2.89-5 2.89-5-2.89v-5.77l5-2.89V5.13zM7 10.9l5 2.89 5-2.89M12 13.79v5.77" />}
  </svg>;
}

function viewAllowed(key: MapMode, scope: string): boolean {
  if (key === "taxonomy") return taxScopeAllowed(scope);
  return true; // domains, cartesian, geo, list all work at any scope
}

interface PopoutProps {
  anchorRef: RefObject<HTMLElement | null>;
  side: "right" | "left" | "bottom";
  align?: "top" | "center";
  className: string;
  children: ReactNode;
}

// Portaled to document.body, positioned via the anchor row's own measured
// rect — NOT a plain CSS-relative dropdown. Both rail panels have their own
// backdrop-filter (the frosted rail capsule itself), and a descendant with
// its OWN backdrop-filter nested inside that ends up sampling the wrong
// backdrop root (its blurred, boxed-in ancestor) instead of the real page
// content behind it — it renders as a flat translucent tint with crisp,
// unblurred content showing through, instead of an actual blur. Portaling
// out from under that ancestor is what lets this element's own blur work.
export function Popout({ anchorRef, side, align, className, children }: PopoutProps) {
  const [style, setStyle] = useState<CSSProperties | null>(null);

  useLayoutEffect(() => {
    if (!anchorRef.current) return;
    const r = anchorRef.current.getBoundingClientRect();
    if (side === "bottom") {
      setStyle({
        position: "fixed", left: r.left + r.width / 2, top: r.bottom + 8,
        transform: "translateX(-50%)",
      });
      return;
    }
    setStyle({
      position: "fixed",
      ...(side === "right" ? { left: r.right + 12 } : { right: window.innerWidth - r.left + 12 }),
      ...(align === "top" ? { top: r.top } : { top: r.top + r.height / 2, transform: "translateY(-50%)" }),
    });
  }, [anchorRef, side, align]);

  if (!style) return null;
  return createPortal(
    <div className={className} style={style} onClick={(e) => e.stopPropagation()}>
      {children}
    </div>,
    document.body,
  );
}

interface RailProps {
  people: Person[];
  children?: ReactNode;
  showProjectLeads?: boolean;
}

export default function Rail({ people, children, showProjectLeads = true }: RailProps) {
  const { state, dispatch } = useAppState();
  const { labels, minimized, setMinimized, measures, setMeasures } = useGraphPanel();
  const detailOpen = people.some(person => person.id === state.explorerPersonId);
  const [openMenu, setOpenMenu] = useState<"view" | "config" | null>(null);
  const uniCountry = useMemo(() => universityCountryMap(people), [people]);

  // Geo has no per-university zoom of its own — landing on it from a
  // university scope has to resolve down to that university's own country
  // (not always the whole Nordics map), while Nordics/country scopes are
  // already valid Geo scopes and stay put.
  function geoTargetScope(): string | undefined {
    if (isGeoScope(state.scope)) return undefined;
    const cc = uniCountry.get(state.scope);
    return cc ? "country:" + cc : undefined;
  }
  const rootRef = useRef<HTMLDivElement>(null);
  const configRowRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onDocClick() {
      setOpenMenu(null);
    }
    document.addEventListener("click", onDocClick);
    return () => document.removeEventListener("click", onDocClick);
  }, []);

  const menuContext = `${state.shard}:${state.mapMode}:${state.scope}:${state.explorerPersonId ?? ""}`;
  const [previousMenuContext, setPreviousMenuContext] = useState(menuContext);
  if (menuContext !== previousMenuContext) {
    setPreviousMenuContext(menuContext);
    setOpenMenu(null);
  }

  // Disciplines has its own contextual label toggle.
  const hasPatentFilter = supportsPatentFilter(state.mapMode);
  const displayOptions = (state.mapMode === "taxonomy" && labels?.available) || (state.shard === "quantum" && state.mapMode === "domains" && !isGeoScope(state.scope));
  const hasConfigOptions = hasPatentFilter || displayOptions || !!children;

  const viewLabel = VIEWS.find((v) => v.key === state.mapMode)?.label ?? "";

  return (
    <>
      <div className="rail-left-stack">
      <div className="panel panel-rail rail-left glass-panel" ref={rootRef}>
        <div className="rail-row lens" onKeyDown={event => {
          if (event.key === "Escape") { setOpenMenu(null); rootRef.current?.querySelector("button")?.focus(); }
        }}>
          <span className="mode">{viewLabel}</span>
          <button type="button" className="rail-btn" aria-label="Change view"
            aria-expanded={openMenu === "view"}
            onClick={(e) => {
              e.stopPropagation();
              setOpenMenu(openMenu === "view" ? null : "view");
            }}
          >
            <i className="ph-light ph-eyeglasses" />
          </button>
          {openMenu === "view" && !detailOpen && (
            <Popout anchorRef={rootRef} side="bottom" className="menu view-icon-menu">
              {VIEWS.map((v) => {
                const allowed = viewAllowed(v.key, state.scope);
                return (
                  <button
                    type="button"
                    key={v.key}
                    title={v.label}
                    aria-label={v.label}
                    aria-pressed={v.key === state.mapMode}
                    disabled={!allowed}
                    className={"menu-opt" + (v.key === state.mapMode ? " active" : "") + (allowed ? "" : " disabled")}
                    onClick={() => {
                      if (!allowed) return;
                      dispatch({ type: "SET_MAP", mode: v.key, scope: v.key === "geo" ? geoTargetScope() : undefined });
                      setOpenMenu(null);
                    }}
                  >
                    <ViewIcon mode={v.key} />
                  </button>
                );
              })}
            </Popout>
          )}
        </div>

      </div>
      </div>

      <div className="panel panel-rail rail-right glass-panel">
        <div className="rail-row config" ref={configRowRef}>
          {openMenu === "config" && hasConfigOptions && !detailOpen && (
            <Popout anchorRef={configRowRef} side="left" align="top" className="config-buttons config-popover">
              {children}
              {state.mapMode === "geo" ? <fieldset className="config-section" aria-label="Map layers">
                {(["patents", "funding"] as const).map(key =>
                  <label key={key} className="config-filter config-selection">
                    <input type="checkbox" checked={hasMeasure(measures, key)}
                      onChange={() => setMeasures(value => toggleMeasure(value, key))} />
                    <span>{key === "patents" ? "Patents" : "Funding"}</span>
                  </label>)}
              </fieldset> : hasPatentFilter && <fieldset className="config-section" aria-label="Selection">
                <label className="config-filter config-selection">
                  <input type="checkbox" checked={state.patentsOnly}
                    onChange={event => dispatch({type:"SET_PATENTS_ONLY", enabled:event.target.checked})} />
                  <span>Patent holders</span>
                </label>
                {showProjectLeads && <label className="config-filter config-selection">
                  <input type="checkbox" checked={state.projectLeadsOnly} title="Swecris PIs · verified ORCID · projects active in the selected years"
                    onChange={event => dispatch({type:"SET_PROJECT_LEADS_ONLY", enabled:event.target.checked})} />
                  <span>Project leads</span>
                </label>}
              </fieldset>}
              {displayOptions && <fieldset className="config-section" aria-label="Display">
                {state.mapMode === "taxonomy" && labels?.available &&
                  <label className="config-filter">
                    <input type="checkbox" checked={labels.visible}
                      onChange={() => labels.toggle()} />
                    <span>Labels</span>
                  </label>}
                {state.shard === "quantum" && state.mapMode === "domains" && !isGeoScope(state.scope) && (
                  <label className="config-filter">
                    <input type="checkbox" checked={state.aggMode === "clusters"}
                      onChange={event => dispatch({type:"SET_AGG",mode:event.target.checked ? "clusters" : "none"})} />
                    <span>Group by primary domain</span>
                  </label>
                )}
              </fieldset>}
            </Popout>
          )}
          <button type="button" className="rail-btn context-control" aria-label="View options" disabled={!hasConfigOptions}
            aria-expanded={!!hasConfigOptions && openMenu === "config"} onKeyDown={event => { if (event.key === "Escape") setOpenMenu(null); }}
            onClick={(event) => { event.stopPropagation(); setOpenMenu(openMenu === "config" ? null : "config"); }}>
            <ControlIcon level="base" />
          </button>
        </div>
        {minimized && state.mapMode !== "list" && state.mapMode !== "projects" && !detailOpen && <button type="button"
          className="rail-btn panel-return-eye" aria-label="Show information panel"
          onClick={() => {
            setMinimized(false);
            requestAnimationFrame(() => configRowRef.current?.querySelector<HTMLButtonElement>(".context-control")?.focus({preventScroll:true}));
          }}>
          <i className="ph-light ph-eye-closed" aria-hidden="true" />
          <i className="ph-light ph-eye" aria-hidden="true" />
        </button>}
      </div>
    </>
  );
}
