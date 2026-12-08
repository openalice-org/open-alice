import { useEffect, useRef, useState } from "react";
import type { CubeMode } from "../PaperCube/PaperCube";
import "./ExplorerControls.css";

interface ExplorerControlsProps {
  mode: CubeMode;
  onMode: (m: CubeMode) => void;
  /** Tint the papers by domain (on) or show them in plain grey (off). */
  domainColour: boolean;
  onDomainColour: (on: boolean) => void;
}

/**
 * The explorer's settings: a round gear button that opens a small panel with two checkboxes, "Colour by
 * domain" and "Show trajectory". It closes on a click elsewhere, on Escape and on resize.
 */
export default function ExplorerControls({ mode, onMode, domainColour, onDomainColour }: ExplorerControlsProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const close = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);

  useEffect(() => {
    const closeOnResize = () => {
      if (root.current?.contains(document.activeElement) && document.activeElement !== button.current) {
        button.current?.focus({ preventScroll: true });
      }
      setOpen(false);
    };
    window.addEventListener("resize", closeOnResize);
    return () => window.removeEventListener("resize", closeOnResize);
  }, []);

  return (
    <div
      className="pe-settings"
      ref={root}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation(); // closes the panel, not the whole explorer
          setOpen(false);
          button.current?.focus();
        }
      }}
    >
      <button
        ref={button}
        type="button"
        className="pe-settings-button rail-btn glass-panel"
        aria-label="View settings"
        aria-expanded={open}
        aria-controls="pe-settings-panel"
        onClick={() => setOpen(!open)}
      >
        <i className="ph-light ph-gear" />
      </button>
      <div id="pe-settings-panel" className={"pe-settings-panel" + (open ? " is-open" : "")} inert={!open}>
        <label className="pe-settings-check">
          <input
            type="checkbox"
            aria-describedby={domainColour ? "pe-domain-legend" : undefined}
            checked={domainColour}
            onChange={(e) => onDomainColour(e.target.checked)}
          />
          Colour by domain
        </label>
        <label className="pe-settings-check">
          <input
            type="checkbox"
            checked={mode === "trajectory"}
            onChange={(e) => onMode(e.target.checked ? "trajectory" : "papers")}
          />
          Show trajectory
        </label>
      </div>
    </div>
  );
}
