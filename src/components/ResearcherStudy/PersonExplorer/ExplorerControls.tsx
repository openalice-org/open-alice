import { ControlIcon } from "../../ViewControls/ControlIcon";
import { useEffect, useRef, useState } from "react";
import type { CubeMode } from "../PaperCube/PaperCube";
import "./ExplorerControls.css";

interface Props {
  mode: CubeMode; onMode: (m: CubeMode) => void;
  colourByDomain: boolean; onColourByDomain: (value: boolean) => void;
}

export default function ExplorerControls(p: Props) {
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
  return <div className="study-pe-settings" ref={root} onKeyDown={e => {
    if (e.key === "Escape" && open) {
      e.stopPropagation();
      setOpen(false); button.current?.focus();
    }
  }}>
    <button ref={button} className="study-pe-settings-button rail-btn" aria-label="View settings" aria-expanded={open} aria-controls="study-pe-settings-panel" onClick={() => setOpen(!open)}><ControlIcon level="detail" /></button>
    <div id="study-pe-settings-panel" className={`study-pe-settings-panel${open ? " is-open" : ""}`} inert={!open}>
      <label className="study-pe-settings-check"><input type="checkbox" aria-describedby={p.colourByDomain ? "pe-domain-legend" : undefined} checked={p.colourByDomain} onChange={e => p.onColourByDomain(e.target.checked)} />Colour by domain</label>
      <div className="study-pe-trajectory-setting">
        <label className="study-pe-settings-check"><input type="checkbox" aria-describedby="pe-view-description" checked={p.mode === "trajectory"} onChange={e => p.onMode(e.target.checked ? "trajectory" : "papers")} />Show trajectory</label>
      </div>
    </div>
  </div>;
}
