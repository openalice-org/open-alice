import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import Colophon from "../components/Colophon/Colophon";
import Rail from "../components/Rail/Rail";
import { useSubjectPanel } from "../components/GraphPanel/useSubjectPanel";
import { COUNTRY_LABELS, countryOfScope, universityCountryMap, labelForScope } from "../lib/institutions";
import { useAppState } from "../state/AppState";
import { fmtInt, metricUnit } from "../lib/format";
import { useFunding } from "./FundingContext";
import { CitationReading, CitationScale } from "./CitationDetail";
import { PortfolioTreemap } from "./PortfolioTreemap";
import { outputSelection, classifyProjects, domainCounts, listYears, matchesProjectDomain, projectContribution,
  projectSensingCounts, sensingTerm, treeYears, type Area } from "./portfolioTree";
import { loadSnapshot } from "./citationSnapshot";
import type { CitationSnapshot } from "./projectCitations";
import { ALL_PROJECTS, evidenceLabel, money, projectsInScope, type Currency } from "./fundingData";
import { activeProjectCounts, axisScale, axisYear, hasProjectLink, orderBy, projectSeries, scopedTimelineRow, yearLabel,
  type Reading, type Scale, type SortField, type TimeAxis } from "./projectTimeline";
import "./projects.css";

type Picker = Omit<ComponentProps<typeof Colophon>, "totals" | "projectFilters">;
const PAGE = 80;
const quantity = (n: number, unit: string) => fmtInt(n) + " " + metricUnit(unit, n);

function ProjectDomainBar({ counts }: { counts: Record<string,number> }) {
  const { bar } = useSubjectPanel(counts);
  return <div className="study-table-toolbar pv-domains">{bar}</div>;
}

function sinceStart(year: number) {
  if (year === 0) return "Start year";
  return quantity(Math.abs(year), "years") + (year < 0 ? " before start" : " after start");
}

function ProjectMarks({ row, axis, scale, from, to, select, current }: {
  row: Reading; axis: TimeAxis; scale: Scale; from: number; to: number;
  select: (year: number) => void; current: number | null;
}) {
  const { span, grant, years } = row;
  if (!span) return <span className="pv-invalid">Dates unavailable or inconsistent</span>;
  const pos = (year: number) => scale.position(axisYear(year, span[0], axis));
  const band = ([lo, hi]: [number, number], kind: string) => {
    const left = pos(lo - .45);
    const right = pos(hi + .45);
    const start = pos(Math.max(lo, from) - .45);
    const end = pos(Math.min(hi, to) + .45);
    return <span className={"pv-band " + kind} style={{ left: left + "%", width: (right - left) + "%" }}>
      {start < end && <i style={{ left: (start - left) * 100 / (right - left) + "%", width: (end - start) * 100 / (right - left) + "%" }} />}
    </span>;
  };
  return <>
    {band(span, "pv-span")}
    {grant && (grant[0] !== span[0] || grant[1] !== span[1]) && band(grant, "pv-grant")}
    {[...years].map(([year, n]) => {
      if (year < from || year > to) return null;
      const label = year + " · " + sinceStart(year - span[0]) + " · " + quantity(n, "papers");
      return <button key={year} type="button" className="pv-dot"
        style={{ left: pos(year) + "%", width: Math.min(17, 3.5 + 2.65 * Math.sqrt(n)) }}
        aria-label={row.project.title + " · " + label + " · View citations"}
        aria-pressed={current === year}
        data-tip={label + " · Citations"}
        onClick={() => select(year)} />;
    })}
  </>;
}

function ProjectEntry({ row, scale, guides, relative, axis, hovered, from, to, swecris }: {
  row: Reading; scale: Scale | null; guides: number[]; relative: boolean; axis: TimeAxis;
  hovered: number | null; from: number; to: number; swecris: boolean;
}) {
  const { state } = useAppState();
  const { open } = useFunding();
  const { project: p, count, span, organisation, partners, members } = row;
  const { currency } = p;
  const eu = currency === "EUR";
  const source = eu ? "CORDIS" : "Swecris";
  // A row can stay open while other projects are inspected on the same axis.
  const [year, setYear] = useState<number | null | undefined>(undefined);
  const [leaving, setLeaving] = useState<number | null | undefined>(undefined);
  const start = p.start?.slice(0,4) ?? "—";
  const end = p.end?.slice(0,4) ?? "—";
  const match = state.sensingArea && sensingTerm(p.id, state.sensingArea);
  const title = [p.fullTitle, eu ? p.funder : "Swecris · " + p.funder, start + "–" + end,
    money(p.award, currency, false), evidenceLabel(p), match && "Matched “" + match + "”"].filter(Boolean).join(" · ");
  const description = [...row.years].filter(([year]) => year >= from && year <= to)
    .sort(([a],[b]) => a-b).map(([year,n]) => year + " (" + yearLabel(year - Number(start), "relative") + ") " + quantity(n,"papers")).join(", ");
  const expanded = year !== undefined;
  const shown = expanded ? year : leaving;
  const activeYear = shown != null && shown >= from && shown <= to ? shown : null;
  const selected = shown === undefined ? [] : row.papers.filter(([, y]) => activeYear !== null ? y === activeYear :
    y === null ? state.timeWindow === "all" : y >= from && y <= to);
  const datedYears = selected.flatMap(([, y]) => y === null ? [] : [y]);
  const first = datedYears.length ? Math.min(...datedYears) : span?.[0] ?? 2012;
  const content = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  function reveal() {
    content.current?.scrollIntoView({block:"nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"});
  }
  useLayoutEffect(() => {
    if (expanded && window.matchMedia("(prefers-reduced-motion: reduce)").matches) reveal();
  }, [expanded]);
  function collapse() {
    setLeaving(window.matchMedia("(prefers-reduced-motion: reduce)").matches ? undefined : year);
    setYear(undefined);
  }
  return <div ref={content} className="pv-entry" data-expanded={expanded || undefined}
    onKeyDown={event => {
      if (event.key === "Escape" && expanded) {
        event.stopPropagation();
        collapse();
        button.current?.focus({preventScroll:true});
      }
    }}>
    <div className="pv-grid pv-row">
      <button type="button" className="pv-identify pv-open" title={title} ref={button} aria-expanded={expanded}
        onClick={() => expanded ? collapse() : setYear(null)}
        aria-label={p.title + " · " + start + "–" + end + " · " + (organisation?.label ?? "—") + " · " + money(p.award, currency) + " · " + (swecris ? [row.lead, p.funder].filter(Boolean).join(" · ") : count == null ? "No paper links established" : quantity(count, "papers")) + " · " + source + (partners.length ? " · " + partners.join(", ") : "")}
        aria-description={description || evidenceLabel(p)}>
        <span className="pv-labels">
          <span className="pv-title">{p.title}</span>
          {p.evidence === "candidate" && <span className="pv-badge">Candidate</span>}
        </span>
        <span className="pv-organisation" title={organisation ? [eu ? "Coordinator" : "Administered by", organisation.full, organisation.country].join(" · ") : undefined}>{organisation?.label ?? "—"}</span>
        {swecris ? <span className="pv-partners" title={row.lead}><span>{row.lead ?? "—"}</span></span> :
        <span className="pv-partners" title={partners.join(", ") || undefined}>
          <span>{partners.slice(0,2).join(", ")}</span>
          {partners.length > 2 && <span>+{partners.length - 2}</span>}
        </span>}
        <span className="pv-start">{start}</span>
      </button>
      <span className="pv-track" data-planned={p.planned || undefined}>
        {scale && guides.map(x => <i className="pv-guide" key={x} data-zero={relative && x === 0 || undefined} style={{ left: scale.position(x) + "%" }} />)}
        {scale && hovered != null && <i className="pv-guide pv-mark" style={{left: scale.position(hovered) + "%"}} />}
        {scale && span ? <ProjectMarks row={row} scale={scale} axis={axis} from={from} to={to}
          select={value => setYear(expanded && value === activeYear ? null : value)} current={activeYear} />
          : <span className="pv-invalid">Dates unavailable or inconsistent</span>}
      </span>
      <span className="pv-labels pv-numbers">
        <span className="pv-award" title={source + " · Whole project grant · " + money(p.award, currency, false)}>{money(p.award, currency)}</span>
        {swecris ? <span className="pv-funder" title={p.funder}>{row.funder}</span> :
        <span className="pv-papers" data-unknown={count == null || undefined} title={count == null ? "No publication link established" : description}>
          {count ?? "—"}{state.timeWindow === "all" && row.papers.some(([, y]) => y === null) && <sup title="Conflicting publication years">†</sup>}
        </span>}
      </span>
    </div>
    <div className="pv-fold" inert={!expanded}
      onTransitionEnd={event => {
        if (event.target !== event.currentTarget || event.propertyName !== "grid-template-rows") return;
        if (expanded) reveal();
        setLeaving(undefined);
      }}>
      <div className="pv-clip">
        {shown !== undefined && <div className="pv-extra" role="region" aria-label={p.title + " details"}>
          <div className="pv-extra-title">
            <span>{p.fullTitle}<small>{source} · {p.sourceId}{match && " · Matched “"+match+"”"}</small></span>
            <button type="button" onClick={() => open(state.scope, p.id)}>Project details ↗</button>
          </div>
          {members.length > 0 && <dl className="pv-allocations" aria-label="Participating organisations and contributions">
            {members.map(m => <div key={m.id + m.country}>
              <dt title={[m.name, m.country, m.role].join(" · ")}>{m.label}
                {m.coordinator && <small>Coordinator</small>}
                {m.ended && <small>Ended</small>}
              </dt>
              <dd title={m.conflicting ? "Conflicting amounts" : m.amount === null ? "Amount unavailable" :
                m.basis === "net" ? "Net EU contribution" : "Recorded EU contribution"}>{money(m.amount, currency, false)}</dd>
            </div>)}
          </dl>}
          {selected.length && scale && span ? <div className="pv-grid pc-inline">
            <CitationReading keys={selected.map(([key]) => key)} first={first} year={activeYear}
              layout={{axis, scale, start:span[0]}} />
          </div> : <div className="pv-facts">
            <span>{eu ? "Coordinator" : "Administered by"} · {organisation?.label ?? "—"}</span>
            <span>{p.start && p.end ? p.start + " – " + p.end : "Dates unavailable"}</span>
            <span>{eu ? count === 0 ? "No papers in this period" : "No dated paper links" : p.funder + " · " + money(p.award, currency, false)}</span>
          </div>}
        </div>}
      </div>
    </div>
  </div>;
}

function AboutProjects({ tree, axis, undatedLinks, links, papers, linkedProjects, total }: {
  tree: boolean; axis: TimeAxis; undatedLinks: number; links: number; papers: number; linkedProjects: number; total: number;
}) {
  const { restricted } = useFunding();
  const popover = useRef<HTMLDivElement>(null);
  return (
    <div ref={popover} className="pv-help glass-panel" id="pv-info" popover="auto">
      <button type="button" onClick={() => popover.current?.hidePopover()} aria-label="Close guide">×</button>
      {tree ? <>
        <p>Choose an organisation to see its projects. Click a project to open its record.</p>
        <p>CORDIS reports participant contributions in euros. Swecris reports grants managed by Swedish organisations in SEK. Each active project's amount counts once. Zero and unknown amounts have no area.</p>
        <p>For projects with a participant in the selection, Papers and Citations use author affiliations on the publication. Each DOI counts once, split equally across matching institutions and linked projects. Unmatched papers remain in the list. Years select publications. Citations include dated counts through 2026.</p>
      </> : <>
      <div className="pv-key">
        <span className="pv-example-band" />Project
        <span className="pv-example-grant" />Grant period
        <span className="pv-example-dot" />Linked papers
      </div>
      <p>{axis === "calendar" ? "Each band runs from the project’s first to last calendar year." :
        "Start marks each project’s first calendar year. −1 is the year before it, +1 the year after."} Faint sections fall outside the selected period.</p>
      {linkedProjects > 0 && <>
        <p><strong>{quantity(links, "links")} · {quantity(papers, "distinct papers")}</strong><br/>
          {linkedProjects < total && <>{fmtInt(linkedProjects)} of {quantity(total,"projects")} have paper links. </>}
          Each bar counts distinct papers. Larger dots mean more papers per project. {axis === "relative" && "A shared paper can appear at different offsets when projects start in different years. "}The total counts each DOI once.</p>
        {!!undatedLinks && <p>† {quantity(undatedLinks, "links")} with conflicting years count towards totals but have no position on the timeline.</p>}
      </>}
      <p>CORDIS links projects to papers by DOI. Swecris links researchers by ORCID. A dash means no known paper link. Zero means known papers fall outside the period.</p>
      <p>Grant covers the whole project. Open a row for regional contributions. In Swecris, green bars count active projects. The lead is shown for a verified ORCID match. A thin line on the expanded row marks a different grant period. {restricted && "Active filters select projects through linked researchers."}</p>
      <p>20 Dec 2026 · Later starts are planned. Unknown or inconsistent dates appear only at full range.</p>
      </>}
      <p>The colour line filters projects by their leading domain, based on linked papers in CORDIS and researcher profiles in Swecris. Grey projects have no clear domain.</p>
      <p>Within Sensing, filters match terms in project titles, abstracts and linked paper titles. A project can match several filters or none. Each match includes the full contribution.</p>
    </div>
  );
}

export default function ProjectsView({ picker }: { picker: Picker }) {
  const { state, dispatch } = useAppState();
  const { allYears, leadProjects, unavailable } = useFunding();
  const [sourceChoice, setSource] = useState<Currency | "all">("EUR");
  const [tree,setTree] = useState(true);
  const [targetTree,setTargetTree] = useState(true);
  const stage = useRef<HTMLDivElement>(null);
  const outgoing = useRef<Animation | null>(null);
  useLayoutEffect(() => () => outgoing.current?.cancel(), []);
  const [area,setArea] = useState<Area>("Funding");
  const [snapshot, setSnapshot] = useState<CitationSnapshot>();
  const [failed,setFailed] = useState(false);
  const [attempt,setAttempt] = useState(0);
  // Warm the local snapshot while the overview is open so the first
  // transition to Citations can use the same canvas as the other metrics.
  useEffect(() => {
    let active = true;
    loadSnapshot().then(data => {if (active) setSnapshot(data);}, () => {if (active) setFailed(true);});
    return () => {active=false;};
  }, [attempt]);
  const [linkedOnly, setLinkedOnly] = useState(true);
  const [axis, setAxis] = useState<TimeAxis>("calendar");
  const [query, setQuery] = useState("");
  const [sortBy, setSort] = useState<{ field: SortField; down: boolean }>({ field: "name", down: false });
  const [page, setPage] = useState({ key: "", limit: PAGE });
  const [hovered, setHovered] = useState<number | null>(null);
  function chooseLayout(next: boolean) {
    if (next === targetTree) return;
    outgoing.current?.cancel();
    outgoing.current = null;
    setTargetTree(next);
    setHovered(null);
    if (next === tree) return;
    const body = stage.current;
    if (!body?.animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setTree(next);
      return;
    }
    // Keep the shared controls live while the old layout recedes.
    const exit = body.animate([
      {opacity: getComputedStyle(body).opacity, transform: getComputedStyle(body).transform},
      {opacity: 0, transform: next ? "translateX(16px)" : "translateX(-16px) scale(.985)"},
    ], {duration: 155, easing: "ease-in", fill: "forwards"});
    outgoing.current = exit;
    exit.onfinish = () => {
      if (outgoing.current !== exit) return;
      outgoing.current = null;
      setTree(next);
    };
  }
  const people = picker.people;
  const countries = useMemo(() => universityCountryMap(people), [people]);
  const country = countryOfScope(state.scope) ?? countries.get(state.scope);
  const institution = countries.has(state.scope);
  const sweden = country === "SE";
  if (!sweden && sourceChoice !== "EUR") setSource("EUR");
  // Only the list can display both currencies without combining their scales.
  const source = !sweden || (tree && sourceChoice === "all") ? "EUR" : sourceChoice;
  const swecris = source === "SEK";
  function chooseSource(next: Currency | "all") {
    setSource(next);
    if (next !== "EUR") setArea("Funding");
    setHovered(null);
  }
  const search = query.trim().toLocaleLowerCase();
  const names = useMemo(() => new Map(people.map(p => [p.id, p.name])), [people]);
  const cohort = useMemo(() => {
    return projectsInScope(allYears, state.scope)
      .filter(p => (!linkedOnly || hasProjectLink(p)) && (!search ||
        [p.title, p.fullTitle, p.sourceId, p.funder, ...p.members.map(m => m.name + " " + m.institution),
          ...p.roles.map(r => names.get(r.person)), ...p.authors.map(id => names.get(id))].join(" ").toLocaleLowerCase().includes(search)))
      .map(p => scopedTimelineRow(p, state.scope, names));
  }, [allYears, linkedOnly, state.scope, search, names]);
  // Use one classification for the line, the rows and each project tile.
  const base = useMemo(() => source === "all" ? cohort : cohort.filter(r =>
    r.project.currency === source && (!swecris || !leadProjects || leadProjects.has(r.project.id))), [cohort, source, swecris, leadProjects]);
  const domains = useMemo(() => classifyProjects(base,people), [base,people]);
  const selected = useMemo(() => state.domainFilter ? base.filter(r =>
    matchesProjectDomain(r.project.id, domains, state.domainFilter, state.sensingArea)) : base,
    [base, domains, state.domainFilter, state.sensingArea]);
  const ruler = sweden ? cohort : selected;
  const scale = useMemo(() => tree ? null : axisScale(selected, axis, ruler), [tree, selected, axis, ruler]);
  const output = useMemo(() => projectSeries(selected, state.timeWindow, axis), [selected, state.timeWindow, axis]);
  const { paperCounts, visible, papers, from, to, linkedProjects, undatedLinks } = output;
  const bars = useMemo(() => {
    if (tree || !scale) return null;
    if (!swecris) return linkedProjects ? {values:paperCounts, peak:scale.peak, unit:"papers"} : null;
    const all = activeProjectCounts(selected, axis);
    return all.size ? {values:activeProjectCounts(selected,axis,from,to), peak:Math.max(...all.values()), unit:"active projects"} : null;
  }, [tree,scale,swecris,linkedProjects,paperCounts,selected,axis,from,to]);
  const sort = (swecris ? ["partners","papers"] : ["lead","funder"]).includes(sortBy.field)
    ? {field:"name" as const,down:false} : sortBy;
  const ranked = useMemo(() => tree ? visible : [...visible].sort(orderBy(sort.field, sort.down)), [tree, visible, sort.field, sort.down]);
  const coverage = useMemo(() => tree ? treeYears(base,state.scope,area) : listYears(sweden ? cohort : base),[tree,base,state.scope,area,sweden,cohort]);
  const first = coverage ? Math.min(coverage.first,Number.isFinite(from) ? from : Infinity) : picker.years.first;
  const last = coverage ? Math.max(coverage.last,Number.isFinite(to) ? to : -Infinity) : picker.years.last;
  const years = useMemo(()=>({first,last}),[first,last]);
  const listKey = [source, linkedOnly, state.scope, state.domainFilter, state.sensingArea, state.layerKey, state.patentsOnly,
    state.projectLeadsOnly, search, sortBy.field, sortBy.down].join("|");
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { list.current?.scrollTo(0, 0); }, [source]);
  const limit = page.key === listKey ? page.limit : PAGE;
  const links = visible.reduce((n, r) => n + (r.count ?? 0), 0);
  const relative = axis === "relative";
  const tickStep = !scale || scale.length < 16 ? 1 : scale.length < 28 ? 2 : 5;
  const ticks = scale?.years.filter(x => x % tickStep === 0) ?? [];
  const guides = ticks.filter(x => x % (tickStep * 2) === 0);
  function column(field: SortField, label: string, title?: string) {
    const active = sort.field === field;
    return <button type="button" className={"pv-sort pv-" + field} title={title} aria-label={"Sort by " + label}
      aria-pressed={active} onClick={() => setSort({ field, down: active ? !sort.down : ["start","award","papers"].includes(field) })}>
      {label}<span aria-hidden="true">{active ? sort.down ? "↓" : "↑" : ""}</span>
    </button>;
  }
  const sourceLabel = source === "all" ? "All sources" : source === "EUR" ? "CORDIS" : "Swecris";
  const guide = tree ? "Reading the treemap" : "Reading the timeline";
  const evidence = source === "all" ? "Linked only" : source === "EUR" ? "With papers" : "ORCID linked";
  const filters = {
    active: !linkedOnly,
    description: sourceLabel + " · " + (linkedOnly ? evidence : "All matches"),
    controls: <>
      <label className="config-filter pv-link-filter" title="CORDIS · Linked papers by DOI. Swecris · Linked researchers by ORCID.">
        <input type="checkbox" checked={linkedOnly} onChange={event => { setLinkedOnly(event.target.checked); setHovered(null); }} />
        {evidence}
      </label>
      <button type="button" className="pv-info" popoverTarget="pv-info" title={guide} aria-label={guide}>
        <i className="ph-light ph-info" aria-hidden="true" />
      </button>
    </>,
  };
  const citations = tree && area === "Citations" ? snapshot : undefined;
  const {counts, projectCount, outputTotal} = useMemo(() => {
    const siblings = selected === base ? visible : projectSeries(base,state.timeWindow,axis).visible;
    const outputs = tree && area !== "Funding" ? outputSelection(siblings,state.scope,state.timeWindow,area,citations) : null;
    const contributing = !tree ? siblings : area === "Funding" ? siblings.filter(r =>
      projectContribution(r,state.scope,state.timeWindow) > 0) : siblings.filter(r=>outputs?.projects.has(r.project.id));
    const counts = state.domainFilter === "sensing" ? projectSensingCounts(contributing,domains) : domainCounts(contributing,domains);
    const matches = state.domainFilter ? contributing.filter(r =>
      matchesProjectDomain(r.project.id, domains, state.domainFilter, state.sensingArea)) : contributing;
    const outputTotal = outputs && area !== "Funding" && (matches === contributing ? outputs.total :
      outputSelection(matches,state.scope,state.timeWindow,area,citations).total);
    return { counts, projectCount: matches.length, outputTotal };
  }, [selected,base,visible,state.timeWindow,axis,tree,area,state.scope,state.domainFilter,state.sensingArea,domains,citations]);
  const amount = tree && area === "Funding" && source !== "all" && projectCount
    ? money(visible.reduce((sum,row) => sum + projectContribution(row,state.scope,state.timeWindow), 0),source) : null;
  const summary = tree && area === "Citations" && !citations ? "" : quantity(projectCount, "projects") + (typeof outputTotal === "number" ? " · " + quantity(outputTotal,area.toLowerCase()) : amount ? " · " + amount :
    linkedProjects && !(tree && area === "Funding") ? " · " + quantity(papers, "papers") : "");
  const grouping = source === "SEK" ? "By administering organisation" : "By participant";
  return <>
    <section className={tree ? "pv pv-tree" : "pv pv-list-mode"} aria-label="Projects" data-axis={axis}>
      <header className="pv-head">
        <div className="pv-tools">
          <div className="pv-modes" role="group" aria-label="Project layout" data-list={!targetTree || undefined}>
            <button type="button" title="Treemap" aria-label="Treemap" aria-pressed={targetTree} onClick={()=>chooseLayout(true)}>
              <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2" y="3" width="16" height="14" rx="1"/><path d="M11 3v14m0-8h7M2 13h9"/></svg>
            </button>
            <button type="button" title="List" aria-label="List" aria-pressed={!targetTree} onClick={()=>chooseLayout(false)}>
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 4.5h1m3 0h10M3 10h1m3 0h10M3 15.5h1m3 0h10"/></svg>
            </button>
          </div>
          <label className="pv-search" data-query={query.length > 0 || undefined}>
            <i className="ph-light ph-magnifying-glass" aria-hidden="true" />
            <input type="search" aria-label="Search projects" value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={e => { if (e.key === "Escape") { setQuery(""); e.currentTarget.blur(); } }} />
          </label>
        </div>
        <div className="pv-origin">
          {sweden ? <label className="pv-switch">
            <select className="pv-source" aria-label="Project sources" value={source}
              onChange={event=>chooseSource(event.target.value as Currency | "all")}>
              <option value="EUR">CORDIS</option>
              <option value="SEK">Swecris</option>
              {!tree && <option value="all">All sources</option>}
            </select>
            <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" aria-hidden="true"><path d="m2 4 4 4 4-4"/></svg>
          </label> : <span>CORDIS</span>}
          {institution && country && <button className="pv-parent" type="button" onClick={()=>dispatch({type:"SET_SCOPE",scope:"country:" + country})}
            title={"Back to " + COUNTRY_LABELS[country]}>
            {labelForScope(state.scope)}
          </button>}
        </div>
        {tree ? <div className="pt-metrics" role="group" aria-label="Size projects by" data-area={area}>
          {(["Funding","Papers","Citations"] as const).map(metric =>
            <button key={metric} type="button" aria-pressed={area === metric} onClick={()=>setArea(metric)}
              disabled={source === "SEK" && metric !== "Funding"}
              title={metric === "Funding" ? grouping : source === "SEK" ? "No linked papers in the Swecris extract" : "By author affiliation at publication"}>{metric}</button>)}
        </div> : <div className="pv-options">
          <label className="config-filter pv-align">
            <input type="checkbox" checked={relative}
              onChange={event => { setHovered(null); setAxis(event.target.checked ? "relative" : "calendar"); }} />
            <span>Align project starts</span>
          </label>
        </div>}
      </header>
      {!unavailable && <ProjectDomainBar counts={counts} />}
      <div ref={stage} className="pv-stage" key={tree ? "treemap" : "list"}>
      {bars && scale && <div className="pv-grid pv-chart">
        <div className="pv-hist" data-projects={swecris || undefined} onMouseLeave={() => setHovered(null)} key={axis}
          aria-label={swecris ? relative ? "Active projects by year from project start" : "Active projects by year"
            : relative ? "Papers by year from project start" : "Papers by publication year"}>
          {scale.years.map(x => {
            const n = bars.values.get(x);
            const label = quantity(n ?? 0, bars.unit);
            return <span key={x} className="pv-bin" data-zero={relative && x === 0 || undefined}
              onMouseEnter={() => setHovered(x)} aria-label={(relative ? sinceStart(x) : x) + " · " + label}>
              <i style={{ height: n ? Math.max(2, 100 * n / bars.peak) + "%" : "0%" }} />
              {hovered === x && <span className="pv-bin-label">{label}</span>}
            </span>;
          })}
        </div>
      </div>}
      {(tree ? selected : ranked).length === 0 ? <div className="pv-empty">
        <h2>{unavailable ? "Project data is available for Quantum" : "No matching projects"}</h2>
        {unavailable ? <p>Choose Quantum and clear simulated areas and overlaps.</p> :
          state.sensingArea ? <p><button onClick={()=>dispatch({type:"SET_DOMAIN_FILTER",domain:"sensing"})}>Show all Sensing</button></p> :
          state.domainFilter ? <p><button onClick={()=>dispatch({type:"SET_DOMAIN_FILTER",domain:null})}>Show all domains</button></p> :
          search ? <p><button onClick={() => setQuery("")}>Clear search</button> or change the selection.</p> :
          linkedOnly ? <p><button onClick={() => setLinkedOnly(false)}>Include all matches</button> or change the selection.</p> :
          <p>Try a wider period or a different location.</p>}
      </div> : tree && area === "Citations" && !citations ? <div className="pv-empty" role="status">{failed ?
        <button onClick={()=>{setFailed(false);setAttempt(n=>n+1);}}>Retry loading citations</button> : "Loading citations…"}</div>
      : tree ? <PortfolioTreemap rows={selected} area={area} snapshot={citations} people={people} domains={domains}
        countries={countries} selectionKey={[state.scope,source,search,linkedOnly,area==="Funding"].join("|")}/> : <>
        <div className="pv-grid pv-columns">
          <div className="pv-identify">
            {column("name", "Project")}
            {column("organisation", swecris ? "Administrator" : "Coordinator", "CORDIS coordinator or Swecris administering organisation")}
            {swecris ? column("lead", "Project lead", "Swecris · verified ORCID") :
              column("partners", state.scope === ALL_PROJECTS ? "Partners" : "Regional partners", "Other participating organisations in the region")}
            {column("start", "Start year")}
          </div>
          <div className="pv-years" key={axis}>
            {scale && scale.years.filter(x => x === hovered || (ticks.includes(x) && (hovered === null || Math.abs(x - hovered) >= tickStep)))
              .map(x => <span className={x % (tickStep * 2) === 0 || hovered === x ? "major" : ""} data-active={hovered === x || undefined} key={x}
              data-zero={relative && x === 0 || undefined} style={{ left: scale.position(x) + "%" }}>{relative && x === 0 ? "Start" : yearLabel(x, axis)}</span>)}
          </div>
          <div className="pv-labels pv-numbers">{column("award", "Grant", "Whole project grant · sorted within each currency")}{swecris ? column("funder","Funder") : column("papers","Papers", "Linked publications · a dash means no link is known")}</div>
        </div>
        <div key={listKey} ref={list} className="pv-list" role="region" aria-label="Project timelines" tabIndex={0}>
          <CitationScale>
            {ranked.slice(0, limit).map(row => <ProjectEntry key={row.project.id} row={row}
              {...{ scale, guides, relative, axis, hovered, from, to, swecris }} />)}
          </CitationScale>
          {ranked.length > limit && <button className="pv-more" type="button"
            onClick={() => setPage({ key: listKey, limit: limit + PAGE })}>Show more projects · {fmtInt(ranked.length - limit)} remaining</button>}
        </div>
      </>}
      </div>
      <AboutProjects {...{tree, axis, undatedLinks, links, papers, linkedProjects}} total={ranked.length} />
    </section>
    <Rail people={people} showProjectLeads={swecris && !unavailable} />
    <Colophon key={"picker-" + state.shard} {...picker} years={years} projectFilters={unavailable ? undefined : filters}
      totals={<div className="nums" title={tree && area === "Citations" ? "Dated citations of papers with matching author affiliations" : tree && area === "Papers" ? "Distinct papers with matching author affiliations" : tree && area === "Funding"
        ? source === "EUR" ? "Projects with positive participant contributions" : "Projects with positive administered grants"
        : linkedProjects ? "Distinct papers linked through CORDIS" : undefined}>{summary}</div>} />
  </>;
}
