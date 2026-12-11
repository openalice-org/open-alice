import { useGraphPanel } from "../../state/GraphPanel";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useAppState } from "../../state/AppState";
import type { MapMode, Person } from "../../types";
import { isGeoScope, universityCountryMap } from "../../lib/institutions";
import { taxScopeAllowed } from "../../lib/taxonomy";
import "./Rail.css";

// The unified view picker — every way of looking at the data, in one menu.
const VIEWS: { key: MapMode; label: string; icon: string; badge: string }[] = [
  { key: "geo", label: "Geo", icon: "ph-map-trifold", badge: "" },
  { key: "taxonomy", label: "Disciplines", icon: "ph-tree-structure", badge: "44 unis" },
  { key: "cartesian", label: "Axes", icon: "ph-crosshair", badge: "" },
  { key: "domains", label: "Domains", icon: "ph-triangle", badge: "" },
  { key: "list", label: "List", icon: "ph-list", badge: "" },
];

function viewAllowed(key: MapMode, scope: string): boolean {
  if (key === "taxonomy") return taxScopeAllowed(scope);
  return true; // domains, cartesian, geo, list all work at any scope
}

interface PopoutProps {
  anchorRef: RefObject<HTMLElement | null>;
  side: "right" | "left"; // which side of the anchor row this sits on
  align: "top" | "center"; // top-aligned (dropdown menus) or centered (the config pill)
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
}

export default function Rail({ people }: RailProps) {
  const { state, dispatch } = useAppState();
  const { labels } = useGraphPanel();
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
  const viewRowRef = useRef<HTMLDivElement>(null);
  const configRowRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onDocClick() {
      setOpenMenu(null);
    }
    document.addEventListener("click", onDocClick);
    return () => document.removeEventListener("click", onDocClick);
  }, []);

  // Disciplines has its own contextual label toggle.
  const onScatterView = state.mapMode === "cartesian" || state.mapMode === "domains";
  const configLocked = !onScatterView && state.mapMode !== "taxonomy";

  const viewLabel = VIEWS.find((v) => v.key === state.mapMode)?.label ?? "";

  return (
    <>
      <div className="rail-left-stack">
      <div className="panel panel-rail rail-left glass-panel" ref={rootRef}>
        <div className="rail-row lens" title="View" ref={viewRowRef}>
          <span className="mode">{viewLabel}</span>
          <div
            className="rail-btn"
            onClick={(e) => {
              e.stopPropagation();
              setOpenMenu(openMenu === "view" ? null : "view");
            }}
          >
            <i className="ph-light ph-eyeglasses" />
          </div>
          {openMenu === "view" && (
            <Popout anchorRef={viewRowRef} side="right" align="top" className="menu view-icon-menu">
              {VIEWS.map((v) => {
                const allowed = viewAllowed(v.key, state.scope);
                return (
                  <button
                    type="button"
                    key={v.key}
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
                    <i className={"ph-light " + v.icon} aria-hidden="true" />
                  </button>
                );
              })}
            </Popout>
          )}
        </div>

      </div>
      </div>

      <div className="panel panel-rail rail-right glass-panel">
        <div className={"rail-row config" + (configLocked ? " locked" : "")} title="Config" ref={configRowRef}>
          {openMenu === "config" && !configLocked && (
            <Popout anchorRef={configRowRef} side="left" align={onScatterView ? "top" : "center"} className={"config-buttons" + (onScatterView ? " config-popover" : "")}>
              {state.mapMode === "taxonomy" && <button type="button"
                className={"config-btn" + (labels?.visible ? " active" : "")}
                disabled={!labels?.available} aria-pressed={labels?.visible ?? false}
                onClick={() => labels?.toggle()}>
                {labels?.visible ? "Hide labels" : "Show labels"}
              </button>}

              {state.mapMode === "domains" && !isGeoScope(state.scope) && (
                <label className="config-filter">
                  <input type="checkbox" checked={state.aggMode === "clusters"}
                    onChange={event => dispatch({type:"SET_AGG",mode:event.target.checked ? "clusters" : "none"})} />
                  <span>Group by primary domain</span>
                </label>
              )}
              {onScatterView && <label className="config-filter">
                <input type="checkbox" checked={!!state.patentsOnly}
                  onChange={event => dispatch({type:"SET_PATENTS_ONLY",enabled:event.target.checked})} />
                <span>Patent holders</span>
              </label>}
            </Popout>
          )}
          <div
            className="rail-btn"
            onClick={(e) => {
              e.stopPropagation();
              setOpenMenu(openMenu === "config" ? null : "config");
            }}
          >
            <i className="ph-light ph-gear" />
          </div>
        </div>
      </div>
    </>
  );
}
