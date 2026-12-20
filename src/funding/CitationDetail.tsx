import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { fmtInt, metricUnit } from "../lib/format";
import { loadSnapshot } from "./citationSnapshot";
import { citationsByYear, type CitationSnapshot } from "./projectCitations";
import { axisYear, type Scale, type TimeAxis } from "./projectTimeline";
import "./citationDetail.css";

export interface CitationSelection {
  anchor: HTMLButtonElement;
  project: string;
  year: number;
  keys: number[];
}

interface AxisLayout { scale: Scale; axis: TimeAxis; start: number }
const HeightScale = createContext<{ max: number; register: (peak: number) => () => void } | null>(null);

// Only open rows share heights. A standalone project card has its own scale.
export function CitationScale({ children }: { children: ReactNode }) {
  const [peaks, setPeaks] = useState<Map<symbol, number>>(() => new Map());
  const register = useCallback((peak: number) => {
    const id = Symbol();
    setPeaks(old => new Map(old).set(id, peak));
    return () => setPeaks(old => {
      const next = new Map(old);
      next.delete(id);
      return next;
    });
  }, []);
  return <HeightScale.Provider value={{ max: Math.max(1, ...peaks.values()), register }}>{children}</HeightScale.Provider>;
}

interface Group {
  keys: number[];
  first: number;
  year: number | null;
  layout?: AxisLayout;
}

function Chart({ data, keys, year, first, layout }: Group & { data: CitationSnapshot }) {
  const [picked, setPicked] = useState<number | null>(keys.length === 1 ? keys[0] : null);
  const paper = picked === null ? null : data.items[picked];
  const ids = picked === null ? keys : [picked];
  const published = paper?.year ?? year;
  const { years, dated, recorded, covered, peak } = citationsByYear(data, ids, published ?? first);
  const shared = useContext(HeightScale);
  const register = shared?.register;
  useLayoutEffect(() => register?.(peak), [register, peak]);
  const max = Math.max(peak, shared?.max ?? 1);
  const partial = covered > 0 && covered < ids.length;
  const ranked = keys.map(key => ({ key, paper: data.items[key], series: citationsByYear(data, [key], first) }))
    .sort((a,b) => b.series.covered - a.series.covered || b.series.dated - a.series.dated || a.paper.title.localeCompare(b.paper.title));
  const source = paper?.wid ? "https://openalex.org/" + paper.wid : "https://help.openalex.org/data/works/attributes/#counts_by_year";
  const label = (year && layout ? year + " · " : "") + (partial ? covered + " of " : "") + keys.length + " papers";
  const group = picked === null ? <span>{label}</span> : keys.length > 1 ?
    <button type="button" onClick={() => setPicked(null)}>← {label}</button> : null;
  return <>
    <div className="pc-heading">
      <strong aria-live="polite">{covered ? fmtInt(dated) + " " + (recorded !== dated ? "dated " : "") + metricUnit("citations", dated) : "Citations unavailable"}</strong>
      {!layout && group}
    </div>
    {years.length > 0 && <div className="pc-plot" role="group" aria-label="Citations received per year" key={picked ?? "all"}
      data-dense={years.length > 9 || undefined}>
      {years.map(y => {
        const label = y.year + " · " + fmtInt(y.count) + " " + metricUnit("citations", y.count);
        const x = layout && axisYear(y.year, layout.start, layout.axis);
        return <div key={y.year} className="pc-year" data-published={y.year === published || undefined}
          style={layout && x !== undefined ? {left: layout.scale.position(x) + "%", width: 100/layout.scale.length + "%"} : undefined}
          aria-label={label} title={label}>
          <span className="pc-bar" style={{ height: (y.count * 100 / max) + "%" }}>
            <span>{fmtInt(y.count)}</span>
          </span>
          <span className="pc-date">{y.year}</span>
        </div>;
      })}
    </div>}
    <div className="pc-selection">
      {layout && <div className="pc-group">{group ?? (published ? published + " · 1 paper" : "1 paper")}</div>}
      {paper ? <a href={"https://doi.org/" + paper.doi} target="_blank" rel="noopener noreferrer" className="pc-title">{paper.title} ↗</a> :
        <div className="pc-papers" aria-label="Linked papers">
          {ranked.map(({key, paper: p, series}) => <button key={key} type="button" onClick={() => setPicked(key)} title={p.title}>
            <span>{p.title}</span><span>{series.covered ? fmtInt(series.dated) : "—"}</span>
          </button>)}
        </div>}
    </div>
    <div className="pc-source">
      <a href={source} target="_blank" rel="noopener noreferrer">OpenAlex ↗</a>
      {!layout && year && years[0]?.year < year && <span>Published {year}</span>}
      <span>{new Date(data.date + "T00:00:00Z").toLocaleDateString("en-GB", {day:"numeric",month:"short",year:"numeric",timeZone:"UTC"})}</span>
    </div>
  </>;
}

export function CitationReading(props: Group) {
  const [data, setData] = useState<CitationSnapshot>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    loadSnapshot().then(value => { if (active) setData(value); }, () => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [retry]);
  return data ? <Chart key={props.keys.join(",") + ":" + props.year} data={data} {...props} /> : failed ?
    <button type="button" onClick={() => { setFailed(false); setRetry(n => n+1); }}>Retry loading citations</button> :
    <span role="status">Loading citations…</span>;
}

export default function CitationDetail({ selection, dismiss }: { selection: CitationSelection; dismiss: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const { anchor, project, year } = selection;
  useLayoutEffect(() => {
    const card = ref.current!;
    function place() {
      const rect = anchor.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom - 22;
      const above = rect.top - 74;
      const up = below < 350 && above > below;
      card.style.maxHeight = Math.max(130, up ? above : below) + "px";
      card.style.bottom = up ? window.innerHeight - rect.top + 10 + "px" : "auto";
      card.style.top = up ? "auto" : rect.bottom + 10 + "px";
      card.style.left = Math.max(10, Math.min(window.innerWidth - card.offsetWidth - 10,
        rect.left + rect.width / 2 - card.offsetWidth / 2)) + "px";
    }
    card.showPopover();
    place();
    const observer = new ResizeObserver(place);
    observer.observe(card);
    card.querySelector("button")?.focus({ preventScroll: true });
    const close = () => card.hidePopover();
    const list = anchor.closest(".project-dialog");
    list?.addEventListener("scroll", close);
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
      list?.removeEventListener("scroll", close);
      if (card.matches(":popover-open")) card.hidePopover();
    };
  }, [anchor]);

  return <div ref={ref} popover="auto" className="pc-card glass-panel" role="dialog"
    aria-label={project + " · " + year + " · Citations"}
    onToggle={e => { if (e.newState === "closed") dismiss(); }}
    onKeyDown={e => { if (e.key === "Escape") anchor.focus({ preventScroll: true }); }}>
    <div className="pc-top">
      <span>{project} · {year}</span>
      <button type="button" aria-label="Close citations" onClick={() => {
        ref.current?.hidePopover();
        anchor.focus({ preventScroll: true });
      }}>×</button>
    </div>
    <CitationReading keys={selection.keys} first={year} year={year} />
  </div>;
}
