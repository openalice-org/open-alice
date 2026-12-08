import { studyInstitutionName } from "../../lib/studyInstitutionName";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Person } from "../../types";
import { doiUrl, fetchPersonPapers, hasUmap, openAlexWorkUrl, type PersonPaper } from "../../lib/personPapers";
import { pickHighlights } from "../../lib/highlights";
import { DOMAIN_COLORS_VIVID } from "../../lib/ternary";
import ExplorerControls from "./ExplorerControls";
import PaperCube, { type CubeMode, type CubeSpace, type PaperSizeMetric, type UmapFrame } from "../PaperCube/PaperCube";
import "../PaperCube/PaperCube.css";
import "./PersonExplorer.css";
import { RichTitle } from "../RichTitle/RichTitle";
import { YearWindowContext, type YearWindow } from "../YearlyChart/YearWindowContext";
import { PaperFocusContext, type PaperFocus } from "./PaperFocusContext";

interface PersonExplorerProps {
  person: Person;
  /** Left-hand pane: the same detail panel the table row expands to. */
  detail: ReactNode;
  onClose: () => void;
  /** Rendered inline (inside the expanded table row) instead of as a full-screen modal: no backdrop, no close
   * button, a fixed-height region. Esc still calls `onClose`. */
  embedded?: boolean;
}

// Topics space: a person's papers are scaled to roughly this many world units across (within these bounds).
const UMAP_FIT_WIDTH = 6;
const UMAP_SCALE_MIN = 3;
const UMAP_SCALE_MAX = 80;

const pct = (v: number) => `${Math.round(v * 100)}%`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export default function PersonExplorer({ person, detail, onClose, embedded = false }: PersonExplorerProps) {
  const [papers, setPapers] = useState<PersonPaper[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<CubeMode>("papers");
  const space: CubeSpace = "umap"; // papers are placed by topic similarity (the Domains triangle space is retired)
  const sizeBy: PaperSizeMetric = "citations"; // paper icons are sized by citations
  // Papers open in quiet grey; the domain colours (and their legend) are opt-in.
  const [domainColour, setDomainColour] = useState(false);
  // The legend follows the colours by a beat, once they have settled.
  const [legendOn, setLegendOn] = useState(false);
  useEffect(() => {
    if (!domainColour) {
      setLegendOn(false);
      return;
    }
    const timer = window.setTimeout(() => setLegendOn(true), 700);
    return () => window.clearTimeout(timer);
  }, [domainColour]);
  const ghost = true; // in the trajectory, the other papers stay visible as faint context
  const [range, setRange] = useState<[number, number] | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  // Comic-style callout: sits beside the selected paper (right of it, or left when there is no room), its tail pointing
  // at the paper. Positioned straight on the element so following the camera doesn't re-render the explorer.
  const placeCard = useCallback((a: { x: number; y: number } | null) => {
    const card = cardRef.current;
    const stage = stageRef.current;
    if (!card || !stage) return;
    if (!a) {
      card.style.visibility = "hidden";
      return;
    }
    const W = stage.clientWidth;
    const H = stage.clientHeight;
    const cw = card.offsetWidth;
    const ch = card.offsetHeight;
    const gap = 28;
    // keep the side it is on while it still fits (no flip-flopping at the edge); switch only when it no longer does
    const fitsRight = a.x + gap + cw <= W - 10;
    const fitsLeft = a.x - gap - cw >= 10;
    const current = card.dataset.side === "left" ? "left" : "right";
    const side = current === "right" ? (fitsRight || !fitsLeft ? "right" : "left") : fitsLeft || !fitsRight ? "left" : "right";
    // whole pixels, via transform: no sub-pixel text shimmer and no layout work while the view moves
    const left = Math.round(Math.max(10, Math.min(W - cw - 10, side === "right" ? a.x + gap : a.x - gap - cw)));
    const top = Math.round(Math.max(10, Math.min(H - ch - 10, a.y - ch / 2)));
    card.style.transform = `translate(${left}px, ${top}px)`;
    const tail = `${Math.round(Math.max(24, Math.min(ch - 24, a.y - top)))}px`;
    if (card.style.getPropertyValue("--tail-y") !== tail) card.style.setProperty("--tail-y", tail);
    if (card.dataset.side !== side) card.dataset.side = side;
    card.style.visibility = "visible";
  }, []);
  const [hoverWid, setHoverWid] = useState<number | null>(null); // paper hovered in the left panel
  const paperFocus = useMemo<PaperFocus>(() => ({ hover: setHoverWid, select: setSelected }), []);
  const [view, setView] = useState({ n: 0 }); // bump n to send the camera back to the default view
  const resetView = () => setView((v) => ({ n: v.n + 1 }));
  const changeMode = (m: CubeMode) => {
    setMode(m);
    setSelected(null);
  };

  useEffect(() => {
    let alive = true;
    fetchPersonPapers(person.id)
      .then((p) => alive && setPapers(p))
      .catch((e) => alive && setError(String(e.message ?? e)));
    return () => {
      alive = false;
    };
  }, [person.id]); // remounted per person (key in App), so state starts fresh

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const bounds = useMemo<[number, number] | null>(() => {
    const ys = (papers ?? []).map((p) => p.year).filter((y) => y > 0);
    return ys.length ? [Math.min(...ys), Math.max(...ys)] : null;
  }, [papers]);

  const [lo, hi] = range ?? bounds ?? [0, 0];

  // the camera fits the papers on screen: refit when they load or the year window changes (a space switch refits itself)
  useEffect(() => {
    if (papers) resetView();
  }, [papers, lo, hi]); // eslint-disable-line react-hooks/exhaustive-deps
  const filtered = !!bounds && (lo !== bounds[0] || hi !== bounds[1]);
  const umapAvailable = useMemo(() => (papers ?? []).some(hasUmap), [papers]);
  // Topics space: the vertical axis passes through the middle of this person's papers and the papers are
  // scaled to fill the stage (both from the central 96 % of each coordinate, so a stray paper does not
  // dominate). Fixed over the year window so scrubbing does not move or rescale the cloud. The scale is
  // per person, so distances are not comparable between people.
  const frame = useMemo<UmapFrame>(() => {
    const range = (vals: number[]): [number, number] => {
      if (!vals.length) return [0.5, 0.5];
      vals.sort((a, b) => a - b);
      return [vals[Math.floor(0.02 * (vals.length - 1))], vals[Math.ceil(0.98 * (vals.length - 1))]];
    };
    const ps = (papers ?? []).filter(hasUmap);
    const [x0, x1] = range(ps.map((p) => p.ux));
    const [y0, y1] = range(ps.map((p) => p.uy));
    const extent = Math.max(x1 - x0, y1 - y0, 1e-3);
    return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, scale: Math.min(UMAP_SCALE_MAX, Math.max(UMAP_SCALE_MIN, UMAP_FIT_WIDTH / extent)) };
  }, [papers]);
  // Only papers with a UMAP position can be placed.
  const visible = useMemo(
    () => (papers ?? []).filter((p) => p.year >= lo && p.year <= hi && hasUmap(p)),
    [papers, lo, hi],
  );
  const highlights = useMemo(() => pickHighlights(visible), [visible]); // the line follows each year's most cited paper
  const setWindow = (r: [number, number]) => (bounds && r[0] === bounds[0] && r[1] === bounds[1] ? setRange(null) : setRange(r));
  const yearWindow: YearWindow | null = bounds
    ? { min: bounds[0], max: bounds[1], lo, hi, filtered, onChange: setWindow, onReset: () => setRange(null) }
    : null;
  // A one-year window would collapse the Z axis; keep at least a 1-year span.
  const axisMax = hi === lo ? hi + 1 : hi;
  const sel = selected == null ? null : (visible.find((p) => p.wid === selected) ?? null);

  return (
    <div
      className={embedded ? "pe-embedded" : "person-explorer"}
      onMouseDown={embedded ? undefined : (e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className={"pe-modal" + (embedded ? " embedded" : "")}
        role={embedded ? "region" : "dialog"}
        aria-modal={embedded ? undefined : true}
        aria-label={`Details for ${person.name}`}
      >
        {!embedded && (
          <button type="button" className="pe-close rail-btn glass-panel" onClick={onClose} aria-label="Close" title="Close (Esc)">
            <i className="ph-light ph-x" />
          </button>
        )}
        <div className="pe-left">
          <div className="pe-head">
            <div className="pe-name">{person.name}</div>
            <div className="pe-inst">{studyInstitutionName(person.institution)}</div>
          </div>
          <PaperFocusContext.Provider value={paperFocus}>
            <YearWindowContext.Provider value={yearWindow}>{detail}</YearWindowContext.Provider>
          </PaperFocusContext.Provider>
        </div>

        <div className="pe-right">
          <div className="pe-stage" ref={stageRef}>
            <PaperCube
              papers={visible}
              yearMin={lo}
              yearMax={axisMax}
              sizeBy={sizeBy}
              selectedWid={selected}
              hoverWid={hoverWid ?? selected} // the hover lift stays on the selected paper while its callout is open
              onAnchor={placeCard}
              onSelect={setSelected}
              mode={mode}
              space={space}
              frame={frame}
              ghost={ghost}
              colorByDomain={domainColour}
              highlights={highlights}
              view={view}
            />
            <ExplorerControls
              mode={mode}
              onMode={changeMode}
              domainColour={domainColour}
              onDomainColour={setDomainColour}
            />
            {!papers && !error && <div className="pe-msg">Loading papers…</div>}
            {error && <div className="pe-msg">Couldn't load papers ({error})</div>}
            {papers && papers.length === 0 && <div className="pe-msg">No papers in the corpus for this person.</div>}
            {papers && papers.length > 0 && !umapAvailable && (
              <div className="pe-msg">No topic positions for this person in this data build.</div>
            )}
            {papers && papers.length > 0 && (
              // stays mounted so it can animate out as well as in; hidden from assistive tech while off
              <div
                id="pe-domain-legend"
                className="pe-legend glass-panel"
                aria-label="Domain colours"
                aria-hidden={!legendOn}
                data-on={legendOn || undefined}
              >
                <div className="pe-legend-keys">
                  {(
                    [
                      ["sensing", "Sensing"],
                      ["communication", "Communication"],
                      ["computing", "Computing"],
                    ] as const
                  ).map(([k, label]) => (
                    <span key={k} className="pe-legend-key">
                      <i style={{ background: DOMAIN_COLORS_VIVID[k] }} />
                      {label}
                    </span>
                  ))}
                </div>
                <div className="pe-legend-note">Alice&rsquo;s interpretation · blended colours show domain shares</div>
              </div>
            )}
            <div className="pe-count">
              <div>Each leaf is a paper. Height shows year;</div>
              <div>horizontal proximity suggests topic</div>
              <div>similarity.</div>
            </div>

            {mode === "trajectory" && (
              <div className="pe-help">
                <button type="button" className="pe-help-btn" aria-label="How the trajectory is drawn" aria-describedby="pe-help-tip">
                  ?
                </button>
                <div className="pe-help-tip" role="tooltip" id="pe-help-tip">
                  <b>How the trajectory is drawn</b>
                  <p>
                    One smooth line climbs the time axis through a single paper from each year: the most cited paper of that
                    year.
                  </p>
                  <p>
                    The line passes through the chosen papers in the topic map and takes
                    the colour of the paper it is nearest to. Change the years and it is redrawn for the new window. The line
                    shows a person&rsquo;s path over time, not citations between papers.
                  </p>
                </div>
              </div>
            )}

            {sel && (
              <div className="pe-card" ref={cardRef} data-side="right">
                <button type="button" className="pe-card-x" onClick={() => setSelected(null)} aria-label="Dismiss">
                  ✕
                </button>
                <div className="pe-card-title">{sel.title ? <RichTitle text={sel.title} /> : "(untitled)"}</div>
                <div className="pe-card-meta">
                  {sel.year} · {plural(sel.citations, "citation")} · {plural(sel.authors, "author")}
                </div>
                <div className="pe-card-interp">Alex&rsquo;s interpretation</div>
                <div className="pe-card-domains">
                  {(
                    [
                      ["sensing", "Sensing", sel.sensing],
                      ["communication", "Communication", sel.communication],
                      ["computing", "Computing", sel.computing],
                    ] as const
                  ).map(([k, label, v]) => (
                    <span key={k} className="pe-card-domain" style={{ borderBottomColor: DOMAIN_COLORS_VIVID[k] }}>
                      {label}{" "}
                      <b style={{ color: `color-mix(in srgb, ${DOMAIN_COLORS_VIVID[k]} ${Math.round(25 + 75 * Math.min(1, v * 1.6))}%, #2a2a27)` }}>
                        {pct(v)}
                      </b>
                    </span>
                  ))}
                </div>
                <div className="pe-card-links">
                  {sel.doi && (
                    <a href={doiUrl(sel.doi)} target="_blank" rel="noopener noreferrer">
                      DOI ↗
                    </a>
                  )}
                  <a href={openAlexWorkUrl(sel.wid)} target="_blank" rel="noopener noreferrer">
                    OpenAlex ↗
                  </a>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
