import { useEffect, useRef, useState } from "react";
import { Popout } from "../Rail/Rail";
import type { CubeMode, CubeSpace } from "../PaperCube/PaperCube";
import "./ExplorerControls.css";

interface ExplorerControlsProps {
  mode: CubeMode;
  onMode: (m: CubeMode) => void;
  space: CubeSpace;
  onSpace: (s: CubeSpace) => void;
  /** False when this person's shard has no UMAP positions (the Topics space is then unavailable). */
  umapAvailable: boolean;
  /** Topics space: tint the papers by domain (on) or show them in plain grey (off). */
  domainColour: boolean;
  onDomainColour: (on: boolean) => void;
}

const MODES: { key: CubeMode; label: string; icon: string }[] = [
  { key: "papers", label: "Papers", icon: "ph-dots-nine" },
  { key: "trajectory", label: "Trajectory", icon: "ph-path" },
];

const SPACES: { key: CubeSpace; label: string; hint: string }[] = [
  { key: "triangle", label: "Domains", hint: "Position by Sensing / Communication / Computing mix" },
  { key: "umap", label: "Topics", hint: "Position by topic similarity (UMAP of paper embeddings)" },
];

/**
 * Keep a popout mounted long enough to play its exit animation. `mounted` gates rendering;
 * `shown` flips the CSS class one beat after mount (so the enter transition has a start
 * state) and back off at the start of the exit. All state changes happen in timers.
 */
function usePresence(open: boolean, exitMs = 200) {
  const [mounted, setMounted] = useState(false);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timers: number[] = [];
    if (open) {
      timers.push(window.setTimeout(() => setMounted(true), 0));
      timers.push(window.setTimeout(() => setShown(true), 40));
    } else {
      timers.push(window.setTimeout(() => setShown(false), 0));
      timers.push(window.setTimeout(() => setMounted(false), exitMs));
    }
    return () => timers.forEach(window.clearTimeout);
  }, [open, exitMs]);
  return { mounted, shown };
}

/**
 * The explorer's own cog, mirroring the app's rail: it opens the view (Papers or Trajectory), the space (Domains or
 * Topics). (Popouts are portaled, same as the Rail's.)
 */
export default function ExplorerControls(props: ExplorerControlsProps) {
  const { mode, onMode } = props;
  const [open, setOpen] = useState<"config" | null>(null);
  const cfgRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = () => setOpen(null);
    // Deferred past mount, for two reasons: (1) the click that opened this modal is still
    // bubbling to `document` and would close the menu at once; (2) a Popout measures its
    // anchor in a layout effect, which on the very first commit runs before the anchor's ref
    // is attached. The cog starts open, like the app's own rail.
    const t = window.setTimeout(() => {
      setOpen("config");
      document.addEventListener("click", close);
    }, 0);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener("click", close);
    };
  }, []);

  const cfgPresence = usePresence(open === "config");

  const btn = (active: boolean, label: string, onClick: () => void) => (
    <button key={label} type="button" className={"config-btn" + (active ? " active" : "")} onClick={onClick}>
      {label}
    </button>
  );

  return (
    <>
      <div className="pe-rail pe-rail-right glass-panel">
        <div className="rail-row config" title="Config" ref={cfgRef}>
          {cfgPresence.mounted && (
            <Popout
              anchorRef={cfgRef}
              side="left"
              align="top"
              className={"config-buttons pe-pop pe-pop-cfg" + (cfgPresence.shown ? " in" : "")}
            >
              <span className="config-label">View</span>
              {MODES.map((m) => btn(m.key === mode, m.label, () => onMode(m.key)))}
              <span className="config-sep">|</span>
              <span className="config-label">Space</span>
              {SPACES.map((o) => (
                <button
                  key={o.key}
                  type="button"
                  title={o.key === "umap" && !props.umapAvailable ? "No topic positions in this data build" : o.hint}
                  disabled={o.key === "umap" && !props.umapAvailable}
                  className={"config-btn" + (o.key === props.space ? " active" : "")}
                  onClick={() => props.onSpace(o.key)}
                >
                  {o.label}
                </button>
              ))}
              {props.space === "umap" && (
                <>
                  <span className="config-sep">|</span>
                  <span className="config-label">Domain colour</span>
                  {btn(props.domainColour, "On", () => props.onDomainColour(true))}
                  {btn(!props.domainColour, "Off", () => props.onDomainColour(false))}
                </>
              )}
            </Popout>
          )}
          <div
            className="rail-btn"
            onClick={(e) => {
              e.stopPropagation();
              setOpen(open === "config" ? null : "config");
            }}
          >
            <i className="ph-light ph-gear" />
          </div>
        </div>
      </div>
    </>
  );
}
