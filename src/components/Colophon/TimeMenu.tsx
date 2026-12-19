import { useEffect, useRef, useState, type PointerEvent } from "react";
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

export function timeLabel(period: TimeWindow, years: CorpusYears) {
  const { start, end } = interval(period, years);
  return start + "–" + end;
}

function timeWindow(start: number, end: number, years: CorpusYears): TimeWindow {
  return start === years.first && end === years.last ? "all" : `${start}-${end}`;
}

export function TimeMenu({ years, open }: { years: CorpusYears; open: boolean }) {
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
