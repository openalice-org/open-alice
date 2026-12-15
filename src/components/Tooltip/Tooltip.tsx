import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Collaborations, Person, PatentLinks } from "../../types";
import PatentsDialog from "../PatentsDialog/PatentsDialog";
import { useAppState } from "../../state/AppState";
import { studyInstitutionName } from "../../lib/studyInstitutionName";
import { placeCard } from "../../lib/cardPlacement";
import { scopePanelRef, setPanelObscured } from "../ScopePanel/panelBridge";
import openAlexLogo from "../../assets/openalex-logo.png";
import epoLogo from "../../assets/epo-logo.png";
import "./Tooltip.css";

interface TooltipProps {
  person: Person;
  x: number;
  y: number;
  pinned: boolean;
  onClose?: () => void;
  patentLinks?: PatentLinks | null;
  collaborations?: Collaborations | null;
  knownPersonIds?: Set<string>;
  onPinPerson?: (id: string) => void;
  /** Right edge the card must stay left of (a neighbouring panel). */
  rightBoundary?: number;
  /** Fixed position chosen by the parent; the card stays hidden until `ready`. */
  placement?: { x: number; y: number; ready: boolean };
  /** Reports the card's size so the parent can plan its placement. */
  onMeasure?: (size: { width: number; height: number }) => void;
  maxHeight?: number;
  /** Extra profile section shown under the name (the researcher focus view). */
  researchProfile?: ReactNode;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/** Dedupes a list of {id, name} entries by name (case-sensitive exact
 * match), keeping the first occurrence — the same real person sometimes
 * has two different OpenAlex ids in the source data, which otherwise shows
 * up as visually duplicate rows even though the (unique) ids keep React
 * happy. */
function dedupeByName<T extends { name: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    if (seen.has(item.name)) continue;
    seen.add(item.name);
    out.push(item);
  }
  return out;
}

export default function Tooltip({
  person,
  x,
  y,
  pinned,
  onClose,
  patentLinks,
  collaborations,
  knownPersonIds,
  onPinPerson,
  rightBoundary,
  placement,
  onMeasure,
  maxHeight,
  researchProfile,
}: TooltipProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!onMeasure || !cardRef.current) return;
    const card = cardRef.current;
    const measure = () => onMeasure({ width: card.offsetWidth, height: card.offsetHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(card);
    return () => observer.disconnect();
  }, [onMeasure]);
  const { dispatch } = useAppState();

  // Unless the parent plans the position, the card sits beside its point and
  // keeps off the scope panel: on the right when there is room, otherwise on
  // the left. If it cannot avoid the panel, the panel softens underneath.
  // This writes the position straight onto the card before it paints, so a
  // card that follows the pointer does not re-render to move.
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (placement || !card) return;
    let covering = false;
    const place = () => {
      const panel = scopePanelRef.current;
      const panelRect = panel?.getBoundingClientRect();
      const obstacles = panelRect && panelRect.width > 0 ? [panelRect] : [];
      const spot = placeCard({
        x,
        y,
        width: card.offsetWidth,
        height: card.offsetHeight,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        obstacles,
      });
      card.style.left = `${spot.x}px`;
      card.style.top = `${spot.y}px`;
      if (spot.covers !== covering) {
        covering = spot.covers;
        setPanelObscured(covering);
      }
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(card);
    if (scopePanelRef.current) observer.observe(scopePanelRef.current);
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
      if (covering) setPanelObscured(false);
    };
  }, [x, y, placement]);
  const [patentsOpen, setPatentsOpen] = useState(false);
  const right = Math.min(window.innerWidth - 8, rightBoundary ?? window.innerWidth - 8);
  const width = rightBoundary == null ? 280 : Math.min(280, Math.max(1, right - 8));
  const left = clamp(x + 16, 8, right - width);
  const top = clamp(y + 16, 8, window.innerHeight - 260);

  const hIndex = person.quantum_h_index ?? person.h_index ?? "?";
  const globalH = person.global_h_index ?? "Not available";

  const collab = collaborations?.[person.id];
  const topCoauthors = dedupeByName(
    (collab?.top_coauthors ?? []).filter((other) => other.id !== person.id && other.name !== person.name),
  ).slice(0, 4);

  return (
    <div
      ref={cardRef}
      className={"tooltip glass-panel" + (pinned ? " pinned" : "")}
      style={{
        left: placement?.x ?? left,
        top: placement?.y ?? top,
        width,
        maxHeight,
        overflowY: maxHeight ? "auto" : undefined,
        visibility: placement && !placement.ready ? "hidden" : undefined,
        animation: placement && !placement.ready ? "none" : undefined,
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="tip-head">
        <div>
          <h3>{person.name}</h3>
          <div className="inst">
            {studyInstitutionName(person.institution)} · {person.country}
          </div>
          {person.current_institution && person.current_institution.name !== person.institution && (
            <div className="inst">
              Now at {studyInstitutionName(person.current_institution.name)}
              {person.current_institution.country ? ` · ${person.current_institution.country}` : ""}
            </div>
          )}
        </div>
        {pinned && (
          <button className="tip-close" type="button" aria-label="Close tooltip" onClick={onClose}>
            ×
          </button>
        )}
      </div>
      {researchProfile}
      {researchProfile && (
        <div className="row">
          <span>Quantum papers</span>
          <b>{person.quantum_papers}</b>
        </div>
      )}
      <div className="row">
        <span>Quantum h-index</span>
        <b>{hIndex}</b>
      </div>
      <div className="row">
        <span>Global h-index</span>
        <b>{globalH}</b>
      </div>
      <div className="row">
        <span>Total papers</span>
        <b>
          {researchProfile ? person.total_papers : <>{person.total_papers} / {person.quantum_papers} quantum</>}
        </b>
      </div>
      {person.total_patents > 0 && (
        <div className="row">
          <span>Patents</span>
          <b>
            {person.total_patents} / {person.quantum_patents} quantum
          </b>
        </div>
      )}
      <div className="row">
        <span>Active years</span>
        <b>
          {person.first_year ?? "?"}–{person.last_year ?? "?"}
        </b>
      </div>
      {!researchProfile && person.topic && <div className="pill">{person.topic}</div>}
      {topCoauthors.length > 0 && (
        <div className="collab-section">
          <div className="collab-heading">Top collaborators (quantum)</div>
          {topCoauthors.length > 0 && (
            <div className="collab-row">
              {topCoauthors.map((c) =>
                onPinPerson && (!knownPersonIds || knownPersonIds.has(c.id)) ? (
                  <button
                    key={c.id}
                    type="button"
                    className="collab-chip collab-chip-person collab-chip-btn"
                    onClick={() => onPinPerson(c.id)}
                  >
                    {c.name} <span className="collab-count">{c.papers}</span>
                  </button>
                ) : (
                  <span key={c.id} className="collab-chip collab-chip-person">
                    {c.name} <span className="collab-count">{c.papers}</span>
                  </span>
                ),
              )}
            </div>
          )}
        </div>
      )}
      <button
        className="tip-details-btn"
        type="button"
        onClick={() => dispatch({ type: "OPEN_EXPLORER", id: person.id })}
      >
        See details
      </button>
      <div className="tip-sources">
        {person.id && (
          <a
            className="tip-source"
            href={person.id}
            target="_blank"
            rel="noopener noreferrer"
            title="View on OpenAlex"
            aria-label="View on OpenAlex"
          >
            <img src={openAlexLogo} alt="" />
          </a>
        )}
        {person.total_patents > 0 && (
          <button
            className="tip-source tip-source-epo"
            type="button"
            onClick={() => setPatentsOpen(true)}
            title={`Author patents (${person.total_patents}) via EPO`}
            aria-label={`Author patents (${person.total_patents})`}
          >
            <img src={epoLogo} alt="" />
          </button>
        )}
      </div>
      {patentsOpen && (
        <PatentsDialog
          person={person}
          onClose={() => setPatentsOpen(false)}
          patentLinks={patentLinks}
          knownPersonIds={knownPersonIds}
          onPinPerson={onPinPerson}
        />
      )}
    </div>
  );
}
