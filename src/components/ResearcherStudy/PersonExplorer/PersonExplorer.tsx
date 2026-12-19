import { studyInstitutionName } from "../../../lib/studyInstitutionName";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Person } from "../../../types";
import { domains, shardNames, simulatedDomains } from "../../../fields/mockShards";
import { doiUrl, fetchPersonPapers, hasUmap, openAlexWorkUrl, type PersonPaper } from "../../../lib/personPapers";
import { topicFrame } from "../../../lib/researcherStudy/topicLayout";
import { pickHighlights } from "../../../lib/researcherStudy/highlights";
import PaperCard, { CardPresence } from "./PaperCard";
import { useYearRangeDemo } from "./useYearRangeDemo";
import ExplorerControls from "./ExplorerControls";
import PaperCube, { type CubeMode, type PaperAnchor, type BranchSelection } from "../PaperCube/PaperCube";
import "../PaperCube/PaperCube.css";
import "./PersonExplorer.css";
import { RichTitle } from "../../RichTitle/RichTitle";
import { YearWindowContext, type YearWindow } from "../YearlyChart/YearWindowContext";
import { PaperHoverContext } from "./PaperHoverContext";
import { displayPersonName } from "../../../lib/researcherStudy/displayPersonName";

interface PersonExplorerProps {
  person: Person;
  /** Left-hand pane: the same detail panel the table row expands to. */
  detail: ReactNode;
  onClose: () => void;
  inline?: boolean;
  /** Start the map only after the enclosing list row has finished opening. */
  introAllowed?: boolean;
  footer?: ReactNode;
}

const INITIAL_VIEW = { n: 0 };

const pct = (v: number) => `${Math.round(v * 100)}%`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export default function PersonExplorer({ person, detail, onClose, inline = false, introAllowed = true, footer }: PersonExplorerProps) {
  const modalRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (inline) return;
    const prior = document.activeElement as HTMLElement | null;
    modalRef.current?.querySelector<HTMLButtonElement>(".study-pe-close")?.focus({preventScroll:true});
    const trap = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const nodes = [...(modalRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input,select,[tabindex="0"]') ?? [])]
        .filter(node => !node.closest('[inert]') && node.getClientRects().length && getComputedStyle(node).visibility !== "hidden");
      const first=nodes[0], last=nodes[nodes.length-1];
      if (!first) return;
      if (event.shiftKey && (document.activeElement===first || !modalRef.current?.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement===last || !modalRef.current?.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown",trap);
    return () => { document.removeEventListener("keydown",trap); if(prior?.isConnected) prior.focus({preventScroll:true}); };
  },[inline]);
  const [papers, setPapers] = useState<PersonPaper[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<CubeMode>("papers");
  const ghost = true;
  const [colourByDomain, setColourByDomain] = useState(false);
  const [colourSettled, setColourSettled] = useState(false);
  const onColourSettled = useCallback(() => setColourSettled(true), []);
  const [anchor, setAnchor] = useState<PaperAnchor | null>(null);
  const [revealYear, setRevealYear] = useState<number | null>(null);
  const [ready, setReady] = useState(false);
  const [hoveredYear, setHoveredYear] = useState<number | null>(null);
  const [hoveredPaper, setHoveredPaper] = useState<number | null>(null);
  const onReveal = useCallback((year: number, done: boolean) => { setRevealYear(year); setReady(done); }, []);
  const onAnchor = useCallback((next: PaperAnchor | null) => setAnchor(old => old && next && Math.abs(old.x-next.x) < 0.5 && Math.abs(old.y-next.y) < 0.5 && Math.abs(old.radius-next.radius) < 0.5 && old.width === next.width && old.height === next.height ? old : next), []);
  const [range, setRange] = useState<[number, number] | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [branch, setBranch] = useState<BranchSelection | null>(null);
  const changeMode = (m: CubeMode) => {
    setBranch(null);
    setMode(m);
    setSelected(null);
  };

  useEffect(() => {
    let alive = true;
    (person.shardProfile ? Promise.resolve(person.shardProfile.papers) : fetchPersonPapers(person.id))
      .then((p) => alive && setPapers(p))
      .catch((e) => alive && setError(String(e.message ?? e)));
    return () => {
      alive = false;
    };
  }, [person.id,person.shardProfile]); // remounted per person (key in App), so state starts fresh

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (selected !== null) setSelected(null);
      else if (branch) setBranch(null);
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, selected, branch]);

  const bounds = useMemo<[number, number] | null>(() => {
    const ys = (papers ?? []).map((p) => p.year).filter((y) => y > 0);
    return ys.length ? [Math.min(...ys), Math.max(...ys)] : null;
  }, [papers]);

  const { handleYear: demoHandleYear, rotation: demoRotation, complete: introComplete } = useYearRangeDemo(ready, bounds, setRange);
  const [lo, hi] = range ?? bounds ?? [0, 0];
  const filtered = !!bounds && (lo !== bounds[0] || hi !== bounds[1]);
  const umapAvailable = useMemo(() => (papers ?? []).some(hasUmap), [papers]);
  // Keep the first year's centre as the origin, independently of the visible year window.
  const frame = useMemo(() => topicFrame(papers ?? []), [papers]);
  // In the Topics space only papers with a UMAP position can be placed.
  const visible = useMemo(
    () => (papers ?? []).filter((p) => p.year >= lo && p.year <= hi && hasUmap(p)),
    [papers, lo, hi],
  );
  const highlights = useMemo(() => pickHighlights(visible, 1), [visible]);
  const setWindow = (r: [number, number]) => {
    setBranch(null);
    setRange(bounds && r[0] === bounds[0] && r[1] === bounds[1] ? null : r);
  };
  const yearWindow: YearWindow | null = bounds
    ? { min: bounds[0], max: bounds[1], lo, hi, filtered, revealYear, ready, demoHandleYear, onHoverYear: setHoveredYear, onChange: setWindow, onReset: () => setWindow(bounds) }
    : null;
  const sel = selected == null ? null : (visible.find((p) => p.wid === selected) ?? null);

  return (
    <div className={inline ? "study-person-explorer study-person-explorer-inline" : "study-person-explorer"} onMouseDown={(e) => !inline && e.target === e.currentTarget && onClose()} onClickCapture={e => {
      const target = e.target as Element;
      // Canvas picking handles blank space, the same paper, and switching papers.
      if (!target.closest(".study-pe-card, .study-pe-stage canvas")) { setSelected(null); setBranch(null); }
    }}>
      <div className="study-pe-modal" ref={modalRef} role={inline ? "region" : "dialog"} aria-modal={inline ? undefined : true} aria-label={`Details for ${displayPersonName(person.name)}`}>
        {!inline && <button type="button" className="study-pe-close rail-btn glass-panel" onClick={onClose} aria-label="Close" title="Close (Esc)">
          <i className="ph-light ph-x" />
        </button>}
        <div className="study-pe-left">
          {!inline && <div className="study-pe-head">
            <div className="study-pe-name">{displayPersonName(person.name)}</div>
            <div className="study-pe-inst">{studyInstitutionName(person.institution)}</div>
          </div>}
          <div className="study-pe-details"><YearWindowContext.Provider value={yearWindow}>
            <PaperHoverContext.Provider value={setHoveredPaper}>{detail}</PaperHoverContext.Provider>
          </YearWindowContext.Provider></div>
        </div>

        <div className="study-pe-right">
          <div className="study-pe-stage">
            {introAllowed && <PaperCube
              wheelZoom={!inline}
              papers={visible}
              yearMin={lo}
              yearMax={hi}
              sizeBy="constant"
              selectedWid={selected}
              onSelect={wid => { setBranch(null); setSelected(current => current === wid ? null : wid); }}
              selectedBranch={branch}
              onSelectBranch={next => {
                setSelected(null);
                setBranch(old => old && next && old.from.wid === next.from.wid && old.to.wid === next.to.wid ? null : next);
              }}
              mode={mode}
              space="umap"
              frame={frame}
              ghost={ghost}
              colourByDomain={colourByDomain}
              onAnchor={onAnchor}
              onReveal={onReveal}
              onColourSettled={onColourSettled}
              highlights={highlights}
              view={INITIAL_VIEW}
              demoRotation={demoRotation}
              hoveredYear={hoveredYear}
              hoveredWid={hoveredPaper}
            />}
            <ExplorerControls
              mode={mode}
              onMode={changeMode}
              colourByDomain={colourByDomain}
              onColourByDomain={value => { setColourSettled(false); setColourByDomain(value); }}
            />
            {!papers && !error && <div className="study-pe-msg">Loading papers…</div>}
            {error && <div className="study-pe-msg">Couldn't load papers ({error})</div>}
            {papers && papers.length > 0 && !umapAvailable && <div className="study-pe-msg">Topic positions are not yet available for these papers.</div>}
            {papers && papers.length === 0 && <div className="study-pe-msg">No papers in the corpus for this person.</div>}
            <div className="study-pe-metadata">
            {introComplete && <div key={mode} id="pe-view-description" className="study-pe-context-help">
              <p>{mode === "trajectory" ? "Connects each year’s most-cited paper in time order. The line marks annual highlights, not citation links."
                : "Each leaf is a paper. Height shows year; horizontal proximity suggests topic similarity."}</p>
            </div>}
            {colourByDomain && colourSettled && ready && person.shardProfile && <div id="pe-domain-legend" className="study-pe-domain-key"><div>{domains[person.shardProfile.shard].map(d=><span key={d.id}><i style={{background:d.colour}}/>{d.label}</span>)}</div><small>{shardNames[person.shardProfile.shard]}</small></div>}
            {colourByDomain && colourSettled && ready && !person.shardProfile && <div id="pe-domain-legend" className="study-pe-domain-key" aria-label="Domain colours"><div><span><i style={{background: "#2763bd"}} />Sensing</span><span><i style={{background: "#35bb77"}} />Communication</span><span><i style={{background: "#c63a2c"}} />Computing</span></div><small>Alice’s interpretation · blended colours show domain shares</small></div>}
            </div>
            <CardPresence>{branch && anchor && (
              <PaperCard key={`${branch.from.wid}-${branch.to.wid}`} anchor={anchor} label="Yearly path segment" variant="branch">
                <strong>{branch.from.year} → {branch.to.year}</strong>
                <p>Connects the most-cited paper from {branch.from.year} ({plural(branch.from.citations, "citation")}) to the most-cited paper from {branch.to.year} ({plural(branch.to.citations, "citation")}).</p>
                <p>One paper per publication year, joined in time order. Ties use a stable work-ID order; a year with no citations still contributes one paper.</p>
              </PaperCard>
            )}</CardPresence>
            <CardPresence>{sel && anchor && (
              <PaperCard key={sel.wid} anchor={anchor}>
                <div className="study-pe-card-title">{sel.title ? <RichTitle text={sel.title} /> : "(untitled)"}</div>
                <div className="study-pe-card-meta">
                  {sel.year} · {plural(sel.citations, "citation")} · {plural(sel.authors, "author")}
                </div>
                {mode === "trajectory" && !highlights.some(p => p.wid === sel.wid) && <p className="study-pe-card-meta">Not selected as this year’s most-cited paper.</p>}
                <section className="study-pe-card-interpretation" aria-label="Alice’s interpretation">
                  <div className="study-pe-card-section-label">Alice’s interpretation</div>
                  {sel.mockDomain ? <span>{simulatedDomains.find(d=>d.id===sel.mockDomain)?.label}</span> : <dl className="study-pe-card-domains">
                    <div><dt><i style={{background: "#2763bd"}} />Sensing</dt><dd>{pct(sel.sensing)}</dd></div>
                    <div><dt><i style={{background: "#35bb77"}} />Communication</dt><dd>{pct(sel.communication)}</dd></div>
                    <div><dt><i style={{background: "#c63a2c"}} />Computing</dt><dd>{pct(sel.computing)}</dd></div>
                  </dl>}
                </section>
                {!sel.mockDomain && <div className="study-pe-card-links">
                  {sel.doi && (
                    <a href={doiUrl(sel.doi)} target="_blank" rel="noopener noreferrer">
                      DOI ↗
                    </a>
                  )}
                  <a href={openAlexWorkUrl(sel.wid)} target="_blank" rel="noopener noreferrer">
                    OpenAlex ↗
                  </a>
                </div>}
              </PaperCard>
            )}</CardPresence>
          </div>
        </div>
        {inline && footer && <div className="study-pe-inline-footer">{footer}</div>}
      </div>
    </div>
  );
}
