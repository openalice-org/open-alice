import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { useAppState } from "../../state/AppState";
import { usePanelSort, type PanelSort } from "../../state/GraphPanel";
import { useShards } from "../../state/ShardContext";
import { DOMAIN_LABELS, domainOrder, GEO_COLOURS, primaryDomainTotals } from "../../lib/geoAggregate";
import { fmtInt, metricUnit } from "../../lib/format";
import { isGeoScope } from "../../lib/institutions";
import { shardNames } from "../../fields/mockShards";
import { sensingAreas, sensingKey, sensingOrder } from "../../fields/sensingAreas";
import PanelTitle from "./PanelTitle";
import { useFunding } from "../../funding/FundingContext";

// Break compound titles at a phrase boundary. Let plain titles use the available width.
function subjectHeading(subject: string) {
  if (subject.length < 19) return subject;
  if (subject.includes(",")) return subject.replace(", ", ",\n");
  return subject.replace(" & ", "\n& ");
}

// Anchor to the rendered button, including the minimum width of small segments.
function positionDomainName(label: HTMLSpanElement | null) {
  const bar = label?.parentElement;
  const index = label?.dataset.segment;
  const segment = index === undefined ? bar?.querySelector<HTMLElement>(".shard-domain[data-preview]")
    : bar?.querySelectorAll<HTMLElement>(".shard-domain")[Number(index)];
  if (!label || !bar || !segment) return;

  const place = () => {
    const center = segment.offsetLeft + segment.offsetWidth / 2;
    const width = label.offsetWidth;
    label.style.left = Math.max(0, Math.min(center - width / 2, bar.clientWidth - width)) + "px";
  };
  place();
  const observer = new ResizeObserver(place);
  observer.observe(bar);
  observer.observe(segment);
  observer.observe(label);
  return () => observer.disconnect();
}

// The comparison base includes sibling domains even after a selection.
// Hover previews the name. Only a committed choice changes the population.
export function useSubjectPanel(projectCounts?: Record<string, number>) {
  const { state, dispatch } = useAppState();
  const { mapMix } = useFunding();
  const { domainPeople, distinctPapers, layer } = useShards();
  const { sort, choice, setSort, comparisonMetric } = usePanelSort();
  const broad = isGeoScope(state.scope);
  const list = state.mapMode === "list" || !!projectCounts;
  const comparingFunding = !list && (sort === "funding" || sort === "name" && comparisonMetric === "funding");
  const selectedMetric = list ? "people" : !broad && sort !== "name" ? sort : comparisonMetric;
  const metric = selectedMetric === "funding" ? "people" : selectedMetric;
  const summedWorks = state.shard === "quantum" && (!broad || !distinctPapers);
  const insideSensing = state.shard === "quantum" && state.domainFilter === "sensing";
  const order: string[] = insideSensing ? sensingOrder : domainOrder[state.shard];
  const [preview, setHoveredPanelDomain] = useState<string | null>(null);
  const selectedDomain = insideSensing
    ? state.sensingArea && sensingKey(state.sensingArea)
    : state.domainFilter;
  // A solid divider has just one target. Keep the sibling counts for its share.
  const barOrder = list && selectedDomain ? [selectedDomain] : order;
  const pointerPanelDomain = preview && barOrder.includes(preview) ? preview : null;
  const subjectKey = selectedDomain ?? state.domainFilter;
  const subject = subjectKey ? DOMAIN_LABELS[subjectKey] : shardNames[state.shard];
  const heading = subjectHeading(subject);
  const comparingPatents = metric === "patents";
  const barRef = useRef<HTMLDivElement>(null);
  const pulseOrigin = useRef<number | null>(null);

  // Returning to the parent replays the hint even when the same buttons stay mounted.
  useLayoutEffect(() => {
    const bar = barRef.current;
    bar?.toggleAttribute("data-explored", !!selectedDomain);
    const origin = pulseOrigin.current;
    pulseOrigin.current = null;
    if (origin === null || !bar || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    // The two fronts travel at the same speed, even when the click is near an edge.
    const ink = bar.querySelector<HTMLElement>(".study-domain-ink");
    if (!ink) return;
    const reach = Math.max(origin, 100 - origin);
    const spread = (radius: number) => `inset(0 ${100 - origin - radius}% 0 ${origin - radius}%)`;
    const wave = ink.animate([
      { clipPath: spread(0), transform: "scaleY(1)", opacity: 1 },
      { clipPath: spread(reach * .55), transform: "scaleY(3)", opacity: 1, offset: .36 },
      { clipPath: spread(reach), transform: "scaleY(1.7)", opacity: 1, offset: .7 },
      { clipPath: spread(reach), transform: "scaleY(1)", opacity: selectedDomain ? 1 : 0 },
    ], { duration: 570, easing: "cubic-bezier(.27,.12,.32,1)" });
    return () => wave.cancel();
  }, [state.shard, insideSensing, selectedDomain]);

  function previewDomain(key: string) {
    // Let the first real interaction retire the hint for this set of buttons.
    if (barRef.current && !barRef.current.hasAttribute("data-explored")) {
      barRef.current.dataset.explored = "";
    }
    setHoveredPanelDomain(key);
  }

  function chooseDomain(key: string, event: MouseEvent<HTMLButtonElement>) {
    const keyboard = event.detail === 0;
    const bar = barRef.current;
    if (list && bar && key !== selectedDomain) {
      const rect = bar.getBoundingClientRect();
      const segment = event.currentTarget;
      const x = keyboard ? segment.offsetLeft + segment.offsetWidth / 2 : event.clientX - rect.left;
      pulseOrigin.current = Math.max(0, Math.min(100, 100 * x / (rect.width || 1)));
    }
    setHoveredPanelDomain(null);
    if (insideSensing) {
      const area = sensingAreas.find(a => sensingKey(a.id) === key);
      if (area) dispatch({ type:"SET_DOMAIN_FILTER", domain:"sensing", area:selectedDomain === key ? undefined : area.id });
      return;
    }
    dispatch({ type: "SET_DOMAIN_FILTER", domain: key === selectedDomain ? null : key });
    if (keyboard && key === "sensing") {
      requestAnimationFrame(() => barRef.current?.querySelector("button")?.focus({preventScroll:true}));
    }
  }

  useEffect(() => {
    setHoveredPanelDomain(null);
  }, [state.shard, state.scope, selectedDomain, insideSensing]);

  const baseValues = useMemo(() => primaryDomainTotals(
    domainPeople, state.shard, state.timeWindow, metric, insideSensing,
  ), [domainPeople, state.shard, state.timeWindow, metric, insideSensing]);
  const domainValues = projectCounts ?? (mapMix && !insideSensing ? Object.fromEntries(order.map(k=>[k,mapMix[k]??0])) : baseValues);
  const domainTotal = order.reduce((total, key) => total + domainValues[key], 0);
  const barLabel = pointerPanelDomain && (list || pointerPanelDomain !== subjectKey) ? DOMAIN_LABELS[pointerPanelDomain] : null;
  const panelUnit = projectCounts ? "projects" : mapMix && !insideSensing ? "linked researcher profiles" : metric === "patents" && state.mapMode === "geo"
    ? (state.shard === "quantum" ? "PCT links" : "patent links") : metric === "papers" && state.shard === "quantum" ? "authorships" : metric;
  const panelNote = projectCounts ? insideSensing
    ? "Text matches can overlap. Select the same segment again to return to all Sensing."
    : "Share of classified projects. Sensing opens its subdomains." : insideSensing
    ? "Researchers can belong to several Sensing subdomains. Select the same segment again to return to all Sensing."
    : state.shard === "quantum" ? "Select a domain. Sensing opens its subdomains." : "Select the same domain again to clear.";
  const bar = (
    <div ref={barRef} className="aid-overview shard-overview" role="group"
      key={insideSensing ? "sensing" : state.shard}
      aria-label={insideSensing ? "Choose a Sensing subdomain" : "Choose a domain"} aria-description={panelNote}
      data-level={insideSensing ? "subdomain" : "domain"}>
      {barOrder.map((k, index) => {
        const value = domainValues[k];
        const selected = selectedDomain === k;
        const share = !insideSensing && (!comparingPatents || !!mapMix) && domainTotal ? Math.round(100 * value / domainTotal) : null;
        const description = fmtInt(value) + " " + metricUnit(panelUnit, value) + (share == null ? "" : ` (${share}%)`);
        return (
          <button type="button" key={k} className="shard-domain" aria-pressed={selected}
            aria-label={`${DOMAIN_LABELS[k]}, ${description}`}
            style={{ flexGrow: domainTotal && barOrder.length > 1 ? value : 1, color: GEO_COLOURS[k], "--wave-index": index } as CSSProperties}
            data-muted={(!list && selectedDomain && !selected) || !value ? "" : undefined}
            data-preview={pointerPanelDomain === k ? "" : undefined}
            onMouseMove={() => previewDomain(k)} onMouseLeave={() => setHoveredPanelDomain(null)}
            onFocus={() => previewDomain(k)} onBlur={() => setHoveredPanelDomain(null)}
            onClick={event => chooseDomain(k, event)} />
        );
      })}
      {list && <span className="study-domain-ink" aria-hidden="true"
        data-filled={selectedDomain || undefined}
        style={{ backgroundColor: subjectKey ? GEO_COLOURS[subjectKey] : "transparent" }} />}
      {projectCounts && !selectedDomain && order.map((k,index) =>
        <span key={"hint-"+k} ref={positionDomainName} data-segment={index}
          className="shard-domain-name pv-wave-name" aria-hidden="true"
          style={{"--wave-index":index} as CSSProperties}>{DOMAIN_LABELS[k]}</span>
      )}
      <span key={pointerPanelDomain} ref={positionDomainName} className="shard-domain-name" aria-hidden="true">{barLabel}</span>
    </div>
  );
  const header = <>
    <div className="aid-heading">
      <h2 className="aid-head"><PanelTitle label={heading} /></h2>
    </div>
    {bar}
    <div className="scatter-panel-sort aid-sort">
      <label className="aid-sort-menu" data-chosen={choice ?? undefined}>
        <select aria-label="Compare and sort" title={sort === "name" ? "Sorted A–Z" : `Sorted by ${sort}`}
          value={choice ?? ""} onChange={event => setSort(event.target.value as PanelSort)}>
          <option value="" disabled hidden />
          <option value="name">A–Z</option>
          <option value="papers">{summedWorks ? "Authorships" : "Papers"}</option>
          {broad && <option value="people">People</option>}
          <option value="citations">Citations</option>
          <option value="patents">Patents</option>
          {!list && <option value="funding">Funding</option>}
        </select>
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M1.5 3.25 5 6.75l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      </label>
    </div>
  </>;
  return { layer, header, bar, subject, subjectKey, insideSensing, selectedDomain, pointerPanelDomain,
    order, sort, metric, summedWorks, comparingPatents, comparingFunding };
}
