import { useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { shardIds, shardNames, type Shard } from "../../fields/mockShards";
import { sensingAreas } from "../../fields/sensingAreas";
import { DOMAIN_LABELS, domainOrder } from "../../lib/geoAggregate";
import { useAppState } from "../../state/AppState";
import ScopeLabel from "./ScopeLabel";
import "./ResearchPath.css";

function Turn() {
  return <svg className="research-turn" width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true"
    stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round">
    <path d="M2 1.5v5a2 2 0 0 0 2 2h8" />
    <path d="M12 8.5 8.5 5.1M12 8.5 8.5 12" />
  </svg>;
}

type ResearchLevel = "shard" | "domain" | "area";
interface PickerProps {
  open: boolean;
  onOpen: (open: boolean) => void;
  switchShard: (shard: Shard) => void;
}

interface PathRow {
  level: ResearchLevel;
  label: string;
  position?: number;
}

function usePathRows(): PathRow[] {
  const { state: { shard, domainFilter, sensingArea } } = useAppState();
  const rows: PathRow[] = [{ level:"shard", label:shardNames[shard] }];
  if (domainFilter) rows.push({
    level:"domain", label:DOMAIN_LABELS[domainFilter],
    position:domainOrder[shard].findIndex(id => id === domainFilter),
  });
  const position = sensingAreas.findIndex(area => area.id === sensingArea);
  if (position >= 0) rows.push({ level:"area", label:sensingAreas[position].label, position });
  return rows;
}

function rowClass(level: ResearchLevel) {
  return level === "shard" ? "path-root" : "path-" + level;
}

// The new leaf occupies the previous leaf's exact origin. Invert that one step
// before paint so the existing path can rise, then slide, as a single unit.
function animateDescent(picker: HTMLElement) {
  const rows = Array.from(picker.querySelectorAll<HTMLElement>(".research-path > span"));
  const leaf = rows.pop();
  const label = leaf?.querySelector<HTMLElement>(".path-name");
  const previousLeaf = rows.at(-1);
  const parent = previousLeaf?.querySelector<HTMLElement>(".path-name");
  const suffix = picker.parentElement?.querySelector<HTMLElement>(".place-period");
  if (!leaf || !label || !previousLeaf || !parent || !suffix) return;
  // A previously hidden ancestor and the new parent button must both be
  // visible before the delayed CSS fade can start on this step.
  picker.dataset.descending = "";
  const from = parent.getBoundingClientRect();
  const to = label.getBoundingClientRect();
  const x = to.left - from.left;
  const y = to.top - from.top;
  const shift = from.width - to.width;
  const ease = "cubic-bezier(.36,0,.2,1)";
  const settle = "cubic-bezier(.22,.7,.25,1)";
  const animations = rows.map(row => row.animate([
    { transform:`translate(${x}px, ${y}px)`, easing:ease },
    { transform:`translate(${x}px, 0)`, offset:0.54, easing:ease },
    { transform:"translate(0, 0)" },
  ], { duration:460 }));

  const rise = animations[0];
  const endRise = () => { delete picker.dataset.descending; };
  rise.onfinish = endRise;

  // Make space for the new label without moving the counts or filter.
  animations.push(suffix.animate([
    { transform:`translateX(${shift}px)` }, { transform:"translateX(0)" },
  ], { delay:200, duration:380, easing:ease, fill:"backwards" }));

  // Draw the bend first, then the two sides of the arrowhead from their tip.
  previousLeaf.querySelectorAll<SVGPathElement>(".research-turn path").forEach((path, i) => {
    const dash = Math.ceil(path.getTotalLength()) + 1 + "px";
    animations.push(path.animate([
      { strokeDasharray:dash, strokeDashoffset:dash, opacity:0 },
      { opacity:1, offset:0.12 },
      { strokeDasharray:dash, strokeDashoffset:"0px", opacity:1 },
    ], { delay:i ? 605 : 460, duration:i ? 90 : 160, easing:"ease-out", fill:"backwards" }));
  });
  animations.push(label.animate([
    { opacity:0, transform:"translateX(-4px)" },
    { opacity:1, transform:"translateX(0)" },
  ], { delay:610, duration:220, easing:settle, fill:"backwards" }));

  return () => {
    rise.onfinish = null;
    endRise();
    animations.forEach(animation => animation.cancel());
  };
}

/** Only the root switches shards. Deeper levels are chosen in the Geo bar. */
export function ResearchPicker({ open, onOpen, switchShard }: PickerProps) {
  const { state: { shard, domainFilter, sensingArea }, dispatch } = useAppState();
  const rows = usePathRows();
  const root = useRef<HTMLDivElement>(null);
  const menuOpen = open && !domainFilter;
  const branch = [shard, domainFilter, sensingArea].filter(Boolean).join("/");
  const previous = useRef(branch);
  const closeTimer = useRef<number | undefined>(undefined);
  useLayoutEffect(() => () => window.clearTimeout(closeTimer.current), [menuOpen]);

  useLayoutEffect(() => {
    const last = previous.current;
    previous.current = branch;
    if (branch.substring(0, branch.lastIndexOf("/")) !== last || !root.current ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    return animateDescent(root.current);
  }, [branch]);

  function focusLevel(target: ResearchLevel) {
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(
      '[data-level="' + target + '"]'
    )?.focus({ preventScroll:true }));
  }

  function goUp(parent: ResearchLevel) {
    onOpen(false);
    dispatch({ type:"SET_DOMAIN_FILTER", domain:parent === "shard" ? null : domainFilter });
    focusLevel(parent);
  }

  function browse(e: KeyboardEvent<HTMLDivElement>) {
    if (domainFilter) return;
    if (e.key === "Escape" && menuOpen) {
      onOpen(false);
      focusLevel("shard");
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    onOpen(true);
    const origin = e.target;
    const down = e.key === "ArrowDown";
    requestAnimationFrame(() => {
      const items = Array.from(root.current?.querySelectorAll<HTMLButtonElement>(".branch-name") ?? []);
      const index = items.findIndex(item => item === origin);
      const start = down ? 0 : items.length - 1;
      items[index < 0 ? start : (index + (down ? 1 : -1) + items.length) % items.length]?.focus();
    });
  }

  return <div ref={root} className="picker-anchor topic-picker" data-menu={menuOpen ? "shard" : undefined} onKeyDown={browse}
    onPointerEnter={event => {
      window.clearTimeout(closeTimer.current);
      if (event.pointerType === "mouse" && !domainFilter && !menuOpen) onOpen(true);
    }}
    onPointerLeave={event => {
      if (event.pointerType !== "mouse" || !menuOpen) return;
      window.clearTimeout(closeTimer.current);
      closeTimer.current = window.setTimeout(() => {
        if (!root.current?.querySelector(":focus-visible")) onOpen(false);
      }, 180);
    }}
    onBlur={event => {
      if (menuOpen && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) onOpen(false);
    }}>
    <span className="research-path">
      {rows.map(({ level, label, position }, i) => {
        const active = i === rows.length - 1;
        return <span key={level} className={rowClass(level)}>
          {active && level !== "shard" ? (
            <span className="path-name" data-level={level} aria-current="true" tabIndex={-1}>
              <ScopeLabel label={label} position={position} />
            </span>
          ) : (
            <button type="button" className="path-name" data-level={level} aria-label={label}
              title={active ? undefined : "Show all " + label}
              aria-description={active ? "Change research area" : undefined}
              aria-expanded={active ? menuOpen : undefined}
              onClick={event => {
                if (!active) return goUp(level);
                // A mouse click must not dismiss the menu it just revealed.
                if (event.detail === 0 || !window.matchMedia("(hover: hover)").matches) onOpen(!menuOpen);
              }}>
              {label}
            </button>
          )}
          {!active && <Turn/>}
        </span>;
      })}
    </span>
    {menuOpen && <div className="inst-menu glass-panel scope-menu research-menu" role="group"
      aria-label="Change research area">
      {shardIds.filter(id => id !== shard).map(id => (
        <button key={id} type="button" className="inst-opt scope-option branch-name"
          onClick={() => { onOpen(false); switchShard(id); }}>
          {shardNames[id]}
        </button>
      ))}
    </div>}
  </div>;
}
