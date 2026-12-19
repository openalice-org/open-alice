import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { type TaxHierarchyNode, type TaxRings } from "../../lib/taxonomy";
import { islandBounds, placeSubjectCard } from "../../lib/taxonomyFocus";
import { fmtInt } from "../../lib/format";

const LEVEL_NAMES = ["", "Field", "Subfield", "Topic"];
const CARD_WIDTH = 240;

interface Props {
  /** The hovered sector and its ancestors, outermost last (root excluded). */
  nodes: TaxHierarchyNode[];
  rings: TaxRings;
  transform: { x: number; y: number; k: number };
  /** Area the card may use, in screen pixels. */
  frame: { x0: number; y0: number; x1: number; y1: number };
  /** A pinned card stays until released and shows who works in the area. */
  pinned?: boolean;
  moving?: boolean;
  onUnpin?: () => void;
  summary?: AreaSummary | null;
  scopeLabel?: string;
}

/** Who works in a subject area, within the current scope. */
export interface AreaSummary {
  researchers: number;
  /** Share of the scope's classified researchers, 0-1. */
  share: number;
  countries: Leaders | null;
  universities: Leaders | null;
}

interface Leaders {
  count: number;
  names: string[];
}

function Leading({ title, leaders }: { title: string; leaders: Leaders }): ReactNode {
  return (
    <div className="discipline-card-lead">
      <p>{title}</p>
      {leaders.count === 0 ? (
        <h3>No researchers in this area</h3>
      ) : (
        <>
          <h3>{leaders.names.join(" · ")}</h3>
          <span>
            <span className="group-count">{fmtInt(leaders.count)}</span> researcher{leaders.count === 1 ? "" : "s"}
            {leaders.names.length > 1 ? " each" : ""}
          </span>
        </>
      )}
    </div>
  );
}

/** Full names for the hovered sector, placed beside the wheel and clear of it. */
export default function DisciplineCard({
  nodes,
  rings,
  transform,
  frame,
  pinned = false,
  moving = false,
  onUnpin,
  summary,
  scopeLabel,
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(100);
  useLayoutEffect(() => {
    if (ref.current) setHeight(ref.current.getBoundingClientRect().height);
  });

  const active = nodes[nodes.length - 1];
  if (!active) return null;

  const b = islandBounds(active.x0, active.x1, rings.ringIn[active.depth], rings.ringOut[active.depth]);
  const screen = {
    x0: (rings.cx + b.x0) * transform.k + transform.x,
    x1: (rings.cx + b.x1) * transform.k + transform.x,
    y0: (rings.cy + b.y0) * transform.k + transform.y,
    y1: (rings.cy + b.y1) * transform.k + transform.y,
  };
  const preferredY = (screen.y0 + screen.y1) / 2 - height / 2;
  const at = placeSubjectCard(screen, frame, CARD_WIDTH, height, {
    x: frame.x1 - CARD_WIDTH,
    y: preferredY,
  });

  return (
    <div
      ref={ref}
      className={"discipline-card" + (pinned ? " pinned" : "")}
      role={pinned ? "region" : "tooltip"}
      aria-label={pinned ? "Pinned research area" : undefined}
      style={{ left: pinned ? frame.x0 : at.x, top: pinned ? "var(--geographic-panel-top,106px)" : at.y, width: CARD_WIDTH }}
    >
      {pinned && (
        <div className="discipline-card-pin">
          <span>Pinned area</span>
          <button type="button" onClick={onUnpin}>
            Unpin ×
          </button>
        </div>
      )}
      {nodes.map((node) => (
        <div
          key={node.depth}
          className="discipline-card-level"
          data-depth={node.depth}
          data-active={node === active}
        >
          <p>{LEVEL_NAMES[node.depth]}</p>
          <h2>{node.data.name}</h2>
        </div>
      ))}
      {summary && (
        <div className="discipline-card-summary" aria-live="polite" aria-busy={moving}>
          {moving ? <p>Reshaping…</p> : <>
          {summary.countries && <Leading title="Country with most researchers in this area" leaders={summary.countries} />}
          {summary.universities && <Leading title="University with most researchers in this area" leaders={summary.universities} />}
          <p className="discipline-card-total">
            <span className="group-count">{fmtInt(summary.researchers)}</span> researcher{summary.researchers === 1 ? "" : "s"} across {scopeLabel} ·{" "}
            <span className="group-count">{summary.share > 0 && summary.share < 0.01 ? "<1" : Math.round(summary.share * 100)}%</span> of its profile
          </p>
          </>}
        </div>
      )}
    </div>
  );
}
