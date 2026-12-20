import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { yearBounds } from "../../lib/people";
import { useAppState } from "../../state/AppState";
import type { TimeWindow } from "../../types";

export type CorpusYears = { first: number; last: number };
type Edge = "start" | "end";
const YEAR_MS = 225;

function interval(period: TimeWindow, years: CorpusYears) {
  const [from, to] = yearBounds(period);
  const start = Math.min(years.last, Math.max(years.first, from));
  const end = Math.max(start, Math.min(years.last, to));
  return { start, end };
}

function timeWindow(start: number, end: number, years: CorpusYears): TimeWindow {
  return start === years.first && end === years.last ? "all" : `${start}-${end}`;
}

type TimeProps = { years: CorpusYears; open: boolean };

export function TimePicker({ years, open, onToggle }: TimeProps & { onToggle: () => void }) {
  const { state } = useAppState();
  const { start, end } = interval(state.timeWindow, years);
  const previous = useRef({ years, start, end });
  const anchor = useRef<HTMLDivElement>(null);
  const outgoing = useRef<HTMLSpanElement>(null);
  const incoming = useRef<HTMLSpanElement>(null);
  const motions = useRef<Animation[]>([]);

  function finish() {
    for (const motion of motions.current) motion.cancel();
    motions.current = [];
  }

  useLayoutEffect(() => {
    const from = previous.current;
    previous.current = { years, start, end };
    if (!open || (from.years.first === years.first && from.years.last === years.last)
      || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const menu = anchor.current?.querySelector(".time-menu");
    const range = menu?.querySelector(".time-selected");
    const head = menu?.querySelector(".time-head");
    if (!menu || !range || !incoming.current || !outgoing.current) return;

    // Both directions pass through the same view of the shorter interval
    // on a shared axis. Only the handles move, never the data window.
    const zoomIn = years.last - years.first < from.years.last - from.years.first;
    const shared = { first: Math.min(from.years.first, years.first), last: Math.max(from.years.last, years.last) };
    const position = (scale: CorpusYears, left: number, right: number) => {
      const span = scale.last - scale.first || 1;
      return { left: 100 * (left - scale.first) / span + "%", right: 100 - 100 * (right - scale.first) / span + "%" };
    };
    const before = position(from.years, from.start, from.end);
    const between = zoomIn ? position(shared, start, end) : position(shared, from.start, from.end);
    const after = position(years, start, end);
    const easing = "cubic-bezier(.36,0,.18,1)";
    const frames: Keyframe[] = [
      { ...before, offset: 0 }, { ...before, offset: .19, easing },
      { ...between, offset: zoomIn ? .59 : .51 }, { ...between, offset: zoomIn ? .68 : .60, easing },
      { ...after, offset: 1 },
    ];
    const duration = 1120;
    const active = motions.current;
    active.push(menu.animate([{ opacity: 0, transform: "translateY(7px)" }, { opacity: 1, transform: "none" }],
      { duration: 210, easing: "ease-out" }), range.animate(frames, duration));
    if (head) active.push(head.animate(frames.map(({ right: _right, ...frame }) => frame), duration));
    if (from.start !== start || from.end !== end) {
      outgoing.current.textContent = from.start + "–" + from.end;
      const travel = zoomIn ? 45 : -45;
      const options: KeyframeAnimationOptions = { delay: zoomIn ? 325 : 680, duration: 325, easing, fill: "backwards" };
      active.push(outgoing.current.animate([{ opacity: 1 }, { opacity: 0, transform: `translateY(${-travel}%)` }], options),
        incoming.current.animate([{ opacity: 0, transform: `translateY(${travel}%)` }, { opacity: 1, transform: "none" }], options));
    }
    return finish;
  }, [open, years, start, end]);

  return <div className="picker-anchor" ref={anchor} onPointerDownCapture={finish} onKeyDownCapture={finish}>
    <button type="button" className={"inst-pick time-trigger" + (open ? " open" : "")}
      aria-haspopup="dialog" aria-expanded={open} title="Change time window" onClick={onToggle}>
      <span ref={incoming}>{start}–{end}</span>
      <span ref={outgoing} className="time-outgoing" aria-hidden="true" />
    </button>
    <TimeMenu key={years.first + "-" + years.last} years={years} open={open} />
  </div>;
}

function TimeMenu({ years, open }: TimeProps) {
  const { state, dispatch } = useAppState();
  const { start, end: current } = interval(state.timeWindow, years);
  const [playing, setPlaying] = useState(false);
  const [stopYear, setStopYear] = useState<number | null>(null);
  const drag = useRef<{ id: number; part: Edge | "head" | null; offset: number } | null>(null);
  // The handles stay fixed while the playhead advances the visible end year.
  const end = stopYear ?? current;
  const position = stopYear === null ? start : current;
  const span = years.last - years.first;
  const percent = (year: number) => 100 * (year - years.first) / (span || 1);
  const left = percent(start) + "%";
  const right = (100 - percent(end)) + "%";
  const head = percent(position) + "%";

  // Closing pauses the animation. Reopening retains both the upper limit
  // and the current frame until the user moves a handle.
  useEffect(() => {
    if (!open) {
      drag.current = null;
      setPlaying(false);
      return;
    }
    if (!playing || position >= end) return;
    const timer = window.setTimeout(() => {
      dispatch({ type: "SET_TIME_WINDOW", window: timeWindow(start, position + 1, years) });
      if (position + 1 >= end) setPlaying(false);
    }, YEAR_MS);
    return () => window.clearTimeout(timer);
  }, [open, playing, start, end, position, years, dispatch]);

  if (!open) return null;

  function toggle() {
    if (!playing && (stopYear === null || position >= end)) {
      setStopYear(end);
      dispatch({ type: "SET_TIME_WINDOW", window: timeWindow(start, start, years) });
    }
    setPlaying(!playing);
  }

  function adjust(edge: Edge, year: number) {
    setPlaying(false);
    setStopYear(null);
    const value = Math.max(years.first, Math.min(years.last, year));
    dispatch({ type: "SET_TIME_WINDOW", window: edge === "start"
      ? timeWindow(Math.min(value, end), end, years)
      : timeWindow(start, Math.max(start, value), years) });
  }

  function scrub(year: number) {
    setPlaying(false);
    const next = Math.max(start, Math.min(end, year));
    if (next === position) return;
    setStopYear(end);
    dispatch({ type: "SET_TIME_WINDOW", window: timeWindow(start, next, years) });
  }

  function pointerYear(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return years.first + span * (event.clientX - rect.left) / rect.width;
  }

  function beginDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    setPlaying(false);
    const head = event.currentTarget.querySelector<HTMLElement>(".time-head");
    if (head && event.target === head) {
      head.setPointerCapture(event.pointerId);
      head.querySelector("input")?.focus({ preventScroll: true });
      drag.current = { id: event.pointerId, part: "head", offset: pointerYear(event) - position };
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, part: null, offset: 0 };
    move(event);
  }

  // Lock the gesture to its initial target, even when crossing a handle.
  // When both handles coincide, the first movement picks the direction.
  function move(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (!active || active.id !== event.pointerId) return;
    const year = pointerYear(event);
    if (active.part === "head") {
      scrub(Math.round(year - active.offset));
      return;
    }
    if (!active.part) {
      if (start === end && Math.round(year) === start) return;
      active.part = year < (start + end) / 2 ? "start" : "end";
      // Grabbing the body of an outward-extending handle must not shift its tip.
      if (event.type === "pointerdown" && (year < start || year > end)) {
        const distance = year - (active.part === "start" ? start : end);
        if (Math.abs(distance) * event.currentTarget.getBoundingClientRect().width <= 8 * span) active.offset = distance;
      }
      event.currentTarget.querySelector<HTMLInputElement>("[data-edge=" + active.part + "]")?.focus({ preventScroll: true });
    }
    adjust(active.part, Math.round(year - active.offset));
  }

  return <div className="inst-menu glass-panel time-menu" role="dialog" aria-label="Time window"
    onClick={event => event.stopPropagation()}>
    <div className="time-rail" data-advancing={playing && position > start || undefined}
      onPointerDown={beginDrag}
      onPointerMove={move}
      onLostPointerCapture={() => { drag.current = null; }}>
      <span className="time-selected" aria-hidden="true" style={{ left, right }} />
      {stopYear !== null && <span className="time-remaining" aria-hidden="true" style={{ left: head, right }} />}
      <input type="range" data-edge="start" min={years.first} max={end} value={start}
        aria-label="Start year"
        onChange={event => adjust("start", event.currentTarget.valueAsNumber)} />
      {start < end && <span className="time-head" style={{ left: head }}>
        <input type="range" min={start} max={end} value={position} aria-label="Playback year"
          onChange={event => scrub(event.currentTarget.valueAsNumber)} />
      </span>}
      <input type="range" data-edge="end" min={start} max={years.last} value={end}
        aria-label="End year"
        onChange={event => adjust("end", event.currentTarget.valueAsNumber)} />
    </div>
    <button type="button" className="time-play" onClick={toggle}
      aria-label={playing ? "Pause" : "Play"} disabled={start === end}>
      <svg width="13" height="13" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
        <path d={playing ? "M2 1h3v10H2z M7 1h3v10H7z" : "M2 1l9 5-9 5z"} />
      </svg>
    </button>
  </div>;
}
