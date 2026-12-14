import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useAppState } from "../../state/AppState";
import type { MapMode, Person } from "../../types";
import { isGeoScope, universityCountryMap } from "../../lib/institutions";
import { taxScopeAllowed } from "../../lib/taxonomy";
import { isScatterMode } from "../../lib/representation";
import "./Rail.css";

// Every way of looking at the data, in the order of the geographic story:
// where (Geo), what (Disciplines), how (Axes), which domains (Domains), who (List).
const VIEWS: { key: MapMode; label: string; icon: string }[] = [
  { key: "geo", label: "Geo", icon: "ph-map-trifold" },
  { key: "taxonomy", label: "Disciplines", icon: "ph-tree-structure" },
  { key: "cartesian", label: "Axes", icon: "ph-crosshair" },
  { key: "domains", label: "Domains", icon: "ph-triangle" },
  { key: "list", label: "List", icon: "ph-list" },
];

function viewAllowed(key: MapMode, scope: string): boolean {
  return key === "taxonomy" ? taxScopeAllowed(scope) : true;
}

interface PopoutProps {
  anchorRef: RefObject<HTMLElement | null>;
  placement: "below" | "left";
  className: string;
  children: ReactNode;
  id?: string;
}

// Portaled to document.body and positioned from the anchor's measured rect.
// The rail capsules carry their own backdrop-filter; a descendant with its own
// blur nested inside one samples the capsule instead of the page, so a menu
// rendered in place would show a flat tint instead of a real blur.
function Popout({ anchorRef, placement, className, children, id }: PopoutProps) {
  const [style, setStyle] = useState<CSSProperties | null>(null);
  useLayoutEffect(() => {
    if (!anchorRef.current) return;
    const r = anchorRef.current.getBoundingClientRect();
    setStyle(
      placement === "below"
        ? { position: "fixed", left: r.left + r.width / 2, top: r.bottom + 8, transform: "translateX(-50%)" }
        : { position: "fixed", right: window.innerWidth - r.left + 10, top: r.top + r.height / 2, transform: "translateY(-50%)" },
    );
  }, [anchorRef, placement]);
  if (!style) return null;
  return createPortal(
    <div id={id} className={className} style={style} onClick={(e) => e.stopPropagation()}>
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
  const [openMenu, setOpenMenu] = useState<"view" | "config" | null>(null);
  const uniCountry = useMemo(() => universityCountryMap(people), [people]);
  const viewBtnRef = useRef<HTMLButtonElement>(null);
  const configBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const close = () => setOpenMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenu(null);
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  // Geo draws regions only: from a university it opens on that university's country.
  function geoTargetScope(): string | undefined {
    if (isGeoScope(state.scope)) return undefined;
    const cc = uniCountry.get(state.scope);
    return cc ? "country:" + cc : undefined;
  }

  // The cog only ever holds what applies to the current view.
  const scatter = isScatterMode(state.mapMode);
  const groupingOffered = state.mapMode === "domains" && !isGeoScope(state.scope);
  const hasConfig = scatter || state.mapMode === "taxonomy";
  useEffect(() => {
    if (!hasConfig && openMenu === "config") setOpenMenu(null);
  }, [hasConfig, openMenu]);

  const active = VIEWS.find((v) => v.key === state.mapMode);

  return (
    <>
      <div className="panel panel-rail rail-left glass-panel">
        <button
          ref={viewBtnRef}
          type="button"
          className="rail-btn"
          aria-label={`View: ${active?.label ?? ""}`}
          aria-haspopup="menu"
          aria-expanded={openMenu === "view"}
          aria-controls="rail-views"
          onClick={(e) => {
            e.stopPropagation();
            setOpenMenu(openMenu === "view" ? null : "view");
          }}
        >
          <i className="ph-light ph-eyeglasses" aria-hidden="true" />
        </button>
        {openMenu === "view" && (
          <Popout id="rail-views" anchorRef={viewBtnRef} placement="below" className="view-menu glass-panel">
            <div role="menu" aria-label="Views">
              {VIEWS.map((v) => {
                const allowed = viewAllowed(v.key, state.scope);
                const current = v.key === state.mapMode;
                return (
                  <button
                    key={v.key}
                    type="button"
                    role="menuitemradio"
                    aria-checked={current}
                    aria-disabled={!allowed || undefined}
                    aria-label={allowed ? v.label : `${v.label} (not available for ${state.scope})`}
                    className={"view-opt" + (current ? " active" : "")}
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
            </div>
          </Popout>
        )}
      </div>

      <div className={"panel panel-rail rail-right glass-panel" + (hasConfig ? "" : " locked")}>
        <button
          ref={configBtnRef}
          type="button"
          className="rail-btn"
          aria-label="View options"
          aria-haspopup="dialog"
          aria-expanded={openMenu === "config"}
          aria-disabled={!hasConfig || undefined}
          onClick={(e) => {
            e.stopPropagation();
            if (hasConfig) setOpenMenu(openMenu === "config" ? null : "config");
          }}
        >
          <i className="ph-light ph-gear" aria-hidden="true" />
        </button>
        {openMenu === "config" && hasConfig && (
          <Popout anchorRef={configBtnRef} placement="left" className="config-options">
            {state.mapMode === "taxonomy" && (
              <button
                type="button"
                className="config-btn"
                aria-pressed={state.fieldLabels}
                onClick={() => dispatch({ type: "SET_FIELD_LABELS", on: !state.fieldLabels })}
              >
                {state.fieldLabels ? "Hide labels" : "Show labels"}
              </button>
            )}
            {groupingOffered && (
              <label className="config-check">
                <input
                  type="checkbox"
                  checked={state.groupByPrimary}
                  onChange={(e) => dispatch({ type: "SET_GROUP_BY_PRIMARY", on: e.target.checked })}
                />
                Group by primary domain
              </label>
            )}
            {scatter && (
              <label className="config-check">
                <input
                  type="checkbox"
                  checked={state.patentHolders}
                  onChange={(e) => dispatch({ type: "SET_PATENT_HOLDERS", on: e.target.checked })}
                />
                Patent holders
              </label>
            )}
          </Popout>
        )}
      </div>
    </>
  );
}
