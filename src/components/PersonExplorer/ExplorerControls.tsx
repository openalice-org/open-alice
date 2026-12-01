import { useEffect, useRef, useState } from "react";
import { Popout } from "../Rail/Rail";
import type { CubeMode, CubeSpace, PaperSizeMetric } from "../PaperCube/PaperCube";
import type { FollowMetric } from "../../lib/highlights";
import "./ExplorerControls.css";

interface ExplorerControlsProps {
  mode: CubeMode;
  onMode: (m: CubeMode) => void;
  space: CubeSpace;
  onSpace: (s: CubeSpace) => void;
  /** False when this person's shard has no UMAP positions (the Topics space is then unavailable). */
  umapAvailable: boolean;
  sizeBy: PaperSizeMetric;
  onSizeBy: (s: PaperSizeMetric) => void;
  ghost: boolean;
  onGhost: (g: boolean) => void;
  /** Trajectory mode: what the line follows in each year. */
  follow: FollowMetric;
  onFollow: (f: FollowMetric) => void;
  /** False when none of this person's papers has an FWCI value. */
  fwciAvailable: boolean;
  onResetView: () => void;
}

const MODES: { key: CubeMode; label: string; icon: string }[] = [
  { key: "papers", label: "Papers", icon: "ph-dots-nine" },
  { key: "trajectory", label: "Trajectory", icon: "ph-path" },
];

const SPACES: { key: CubeSpace; label: string; hint: string }[] = [
  { key: "triangle", label: "Domains", hint: "Position by Sensing / Communication / Computing mix" },
  { key: "umap", label: "Topics", hint: "Position by topic similarity (UMAP of paper embeddings)" },
];

const SIZE: { key: PaperSizeMetric; label: string }[] = [
  { key: "citations", label: "Citations" },
  { key: "coauthors", label: "Coauthors" },
  { key: "constant", label: "Equal" },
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
 * The explorer's own lens + cog, mirroring the app's rail: the eyeglasses
 * button switches between Papers and Trajectory; the gear opens that mode's
 * options plus the camera views. (Popouts are portaled, same as the Rail's.)
 */
export default function ExplorerControls(props: ExplorerControlsProps) {
  const { mode, onMode, onResetView } = props;
  const [open, setOpen] = useState<"lens" | "config" | null>(null);
  const lensRef = useRef<HTMLDivElement>(null);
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

  const lensPresence = usePresence(open === "lens");
  const cfgPresence = usePresence(open === "config");

  const btn = (active: boolean, label: string, onClick: () => void) => (
    <button key={label} type="button" className={"config-btn" + (active ? " active" : "")} onClick={onClick}>
      {label}
    </button>
  );

  return (
    <>
      <div className="pe-rail pe-rail-left glass-panel">
        <div className="rail-row lens" title="View" ref={lensRef}>
          <div
            className="rail-btn"
            onClick={(e) => {
              e.stopPropagation();
              setOpen(open === "lens" ? null : "lens");
            }}
          >
            <i className="ph-light ph-eyeglasses" />
          </div>
          {lensPresence.mounted && (
            <Popout
              anchorRef={lensRef}
              side="right"
              align="top"
              className={"menu pe-pop pe-pop-menu" + (lensPresence.shown ? " in" : "")}
            >
              <div className="menu-head">Mode</div>
              {MODES.map((m) => (
                <div
                  key={m.key}
                  className={"menu-opt" + (m.key === mode ? " active" : "")}
                  onClick={() => {
                    onMode(m.key);
                    setOpen(null);
                  }}
                >
                  <i className={"ph-light " + m.icon} /> {m.label}
                </div>
              ))}
            </Popout>
          )}
        </div>
      </div>

      <div className="pe-rail pe-rail-right glass-panel">
        <div className="rail-row config" title="Config" ref={cfgRef}>
          {cfgPresence.mounted && (
            <Popout
              anchorRef={cfgRef}
              side="left"
              align="center"
              className={"config-buttons pe-pop pe-pop-cfg" + (cfgPresence.shown ? " in" : "")}
            >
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
              <span className="config-sep">|</span>
              <span className="config-label">Size by</span>
              {SIZE.map((o) => btn(o.key === props.sizeBy, o.label, () => props.onSizeBy(o.key)))}
              {mode === "trajectory" && (
                <>
                  <span className="config-sep">|</span>
                  <span className="config-label">Follow</span>
                  {btn(props.follow === "citations", "Most cited", () => props.onFollow("citations"))}
                  <button
                    type="button"
                    title={props.fwciAvailable ? "Field-weighted citation impact: citations corrected for field, year and type" : "No FWCI values for this person"}
                    disabled={!props.fwciAvailable}
                    className={"config-btn" + (props.follow === "fwci" ? " active" : "")}
                    onClick={() => props.onFollow("fwci")}
                  >
                    FWCI
                  </button>
                  <span className="config-sep">|</span>
                  <span className="config-label">Papers</span>
                  {btn(props.ghost, "Show", () => props.onGhost(true))}
                  {btn(!props.ghost, "Hide", () => props.onGhost(false))}
                </>
              )}
              <span className="config-sep">|</span>
              <button type="button" className="config-btn" onClick={onResetView}>
                Reset view
              </button>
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
