import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useAppState } from "../state/AppState";
import { sensingTerm } from "./portfolioTree";
import { useGraphPanel, usePanelSort } from "../state/GraphPanel";
import { COUNTRY_LABELS, COUNTRY_ORDER, isGeoScope, labelForScope, NORDICS_SCOPE } from "../lib/institutions";
import { studyInstitutionName } from "../lib/studyInstitutionName";
import { primaryDomainOf } from "../lib/geoAggregate";
import CountryFlag from "../components/GeoView/CountryFlag";
import InstitutionIsotype from "../components/GeoView/InstitutionIsotype";
import type { Person } from "../types";
import { activeProject, ALL_PROJECTS, dateLabel, evidenceLabel, fundingTotal, money, projectById, projectOrganisation, projects, projectsByPerson, projectsInScope, type Project } from "./fundingData";
import { FundingContext, useFunding, type useFundingSource } from "./FundingContext";
import { readMap, localSites, rollUp, type Reading } from "./mapReadings";
import { hasMeasure } from "./mapMeasures";
import CitationDetail, { type CitationSelection } from "./CitationDetail";
import { timelineRow } from "./projectTimeline";
import quantumLayers from "../fields/quantumLayers.json";
import "./funding.css";

type SourcePerson = { personId: string; fullName: string; roleEn: string };
type PersonLink = { personId?: string; evidence: string; sourcePersonId: string };
type Publication = { doi: string; cordisPublicationYears: string[]; localWorks: { year: number; title: string }[] };
type ProjectDetail = { record: { abstract: string | null; abstractSv?: string; terminationDate?: string | null };
  people: SourcePerson[]; personLinks: PersonLink[]; publications: Publication[] };
const detailCache = new Map<string, Promise<Record<string, ProjectDetail>>>();
function fetchDetail(project: Project) {
  let request = detailCache.get(project.detail);
  if (!request) {
    request = fetch(`${import.meta.env.BASE_URL}data/funding/${project.detail}.json`).then(r => {
      if (!r.ok) throw new Error("Project details could not be loaded");
      return r.json() as Promise<Record<string, ProjectDetail>>;
    }).catch(error => { detailCache.delete(project.detail); throw error; });
    detailCache.set(project.detail, request);
  }
  return request.then(rows => rows[project.id]);
}

export function FundingProvider({ funding, people, countries, mapPeople, matches, baseline: base, children }: {
  funding: ReturnType<typeof useFundingSource>;
  people: Person[]; countries: Map<string,string>; mapPeople: Person[]; matches?: Map<string, number[]>;
  baseline?: { people: Person[]; matching?: Person[] }; children: ReactNode;
}) {
  const { state } = useAppState();
  const { measures } = useGraphPanel();
  const { currency, setCurrency, includeCandidates, setIncludeCandidates, records } = funding;
  // The combined list has its own evidence filter, independent of the map.
  const source = state.mapMode === "projects" ? projects : records;
  const contextKey = [state.scope, state.shard, state.domainFilter, state.sensingArea, state.layerKey, state.patentsOnly, state.projectLeadsOnly].join(":");
  const [detail, setDetail] = useState<{ scope: string; projectId?: string; contextKey: string } | null>(null);
  const unavailable = state.shard !== "quantum" || (!!state.sensingArea && state.mapMode !== "projects") || state.sharedWith.length > 0;
  const personalLeads = state.projectLeadsOnly && state.mapMode !== "projects";
  const restricted = !!state.domainFilter || !!state.layerKey || state.patentsOnly || personalLeads;
  const { portfolio, allYears, leadProjects } = useMemo(() => {
    if (unavailable) return { portfolio: [], allYears: [], leadProjects: null };
    const layer = state.layerKey ? (quantumLayers as Record<string, Record<string, unknown>>)[state.layerKey] : null;
    const eligible = people.filter(p => (!state.patentsOnly || p.total_patents > 0) &&
      (!layer || !!layer[p.id.replace("https://openalex.org/", "")]));
    const linked = (cohort: Person[], onlyLeads = personalLeads) => {
      const ids = new Set(cohort.map(p=>p.id));
      return source.filter(p => onlyLeads ? p.roles.some(r=>r.role==="PI" && ids.has(r.person))
        : p.roles.some(r=>ids.has(r.person)) || p.authors.some(id=>ids.has(id)));
    };
    // Keep the PI subset separate. Only a Swecris-only portfolio can use it.
    const leadProjects = state.mapMode === "projects" && state.projectLeadsOnly
      ? new Set(linked(eligible,true).map(p=>p.id)) : null;
    const portfolio = layer || state.patentsOnly || personalLeads ? linked(eligible) : source;
    // The portfolio filters by the same project classification as its tiles.
    // Keep sibling projects available for the domain selector in both layouts.
    const allYears = state.domainFilter && state.mapMode !== "projects"
      ? linked(eligible.filter(p=>primaryDomainOf(p)===state.domainFilter)) : portfolio;
    return { portfolio, allYears, leadProjects };
  }, [people, unavailable, source, state.domainFilter, state.mapMode, state.layerKey, state.patentsOnly, state.projectLeadsOnly, personalLeads]);
  const entries = useMemo(() => allYears.filter(p => activeProject(p, state.timeWindow)), [allYears, state.timeWindow]);
  const grants = state.mapMode !== "projects" && hasMeasure(measures,"funding");
  const patents = state.mapMode !== "projects" && hasMeasure(measures,"patents");
  const domains = useMemo(() => new Map(grants ? people.map(p => [p.id,primaryDomainOf(p)] as const) : []), [people, grants]);
  const sites = useMemo(() => !grants && !patents ? new Map<string,Reading>() : readMap(countries,
    !patents ? [] : matches ? mapPeople.filter(p => matches.has(p.id)) : mapPeople,
    grants ? entries : [], currency, domains), [countries, patents, grants, mapPeople, matches, entries, currency, domains]);
  const baseline = useMemo(() => {
    if ((!grants && !patents) || !base) return null;
    const cohort = base.matching ?? base.people;
    return readMap(countries, !patents ? [] : state.domainFilter ? cohort.filter(p => primaryDomainOf(p) === state.domainFilter) : cohort,
      grants ? allYears : [], currency, domains);
  }, [countries, patents, grants, base, state.domainFilter, allYears, currency, domains]);
  const mapMix = useMemo(() => {
    if (!grants || unavailable) return null;
    // Keep sibling domains available while one is selected. Sorting the
    // combined view by patents must not recolour the funding surface.
    const unfiltered = state.domainFilter
      ? readMap(countries,[],portfolio.filter(p => activeProject(p,state.timeWindow)),currency,domains) : sites;
    return rollUp(localSites(unfiltered,state.scope),state.scope).researchMix;
  },[grants,unavailable,state.domainFilter,state.scope,state.timeWindow,countries,portfolio,currency,domains,sites]);
  return <FundingContext.Provider value={{ currency, setCurrency, includeCandidates, setIncludeCandidates, restricted, unavailable, entries, allYears, leadProjects, mapMix,
    sites, baseline: baseline ?? sites,
    open: (scope, projectId) => setDetail({ scope, projectId, contextKey }) }}>
    {children}
    {detail?.contextKey === contextKey && <ProjectDialog scope={detail.scope} initialId={detail.projectId} people={people} onClose={() => setDetail(null)} />}
  </FundingContext.Provider>;
}

export function FundingChoices({ evidence = true }: { evidence?: boolean }) {
  const { currency, setCurrency, includeCandidates, setIncludeCandidates } = useFunding();
  return <div className="funding-source" role="group" aria-label="Funding sources">
    <button type="button" aria-pressed={currency === "EUR"} onClick={() => setCurrency("EUR")}>CORDIS</button>
    <button type="button" aria-pressed={currency === "SEK"} onClick={() => setCurrency("SEK")}>Swecris</button>
    {evidence && <select aria-label="Project evidence" value={includeCandidates ? "all" : "linked"}
      onChange={e => setIncludeCandidates(e.target.value === "all")}>
      <option value="all">All matches</option><option value="linked">Linked only</option>
    </select>}
  </div>;
}
function CoverageNote() {
  const { currency, restricted, includeCandidates, unavailable } = useFunding();
  const { state } = useAppState();
  if (unavailable) return <p className="funding-empty">Funding is available for Quantum. Clear simulated intersections to explore the source records.</p>;
  return <details className="funding-coverage"><summary>About this selection</summary>
    <p>{currency === "EUR" ? "Recorded participant contributions, net where reported. Older records may report gross contributions or no amount. Personal coordinator roles are not supplied by CORDIS."
      : "Project grants grouped by administering organisation. These are not that organisation’s own share, or a researcher’s personal award. Swecris covers participating Swedish funders from 2008."}</p>
    <p>{includeCandidates ? "Includes candidate subject and identity matches. Each project shows its evidence." : "CORDIS: exact publication DOI links. Swecris: exact researcher ORCID links. A connection does not classify the whole project as Quantum."}</p>
    {restricted && <p>Projects linked to the selected researchers. Whole recorded awards; no budget is assigned to a subfield or material.</p>}
    {state.projectLeadsOnly && <p>Recorded Swecris PIs of projects in the period. Appointment dates are unknown. Co-investigators are excluded from Project leads.</p>}
    <p>Each contribution counts once in the selected project interval, not once per year. No annual payments or inflation adjustment. — means unknown. † marks missing amounts.</p>
    <p>Snapshot 20 Dec 2026. Project dates and grant dates are separate. Later starts are planned; undated projects appear only with the full time range.</p>
    {state.mapMode === "geo" && <p>The map and ranking cover matched institutions only. Colours describe the researchers linked to each project portfolio. The sources do not allocate budgets to domains.</p>}
  </details>;
}

export function FundingRows() {
  const { state, dispatch } = useAppState();
  const { currency, entries, open, includeCandidates } = useFunding();
  const { sort } = usePanelSort();
  const country = state.scope.startsWith("country:") ? state.scope.slice(8) : null;
  const available = entries.filter(p => p.currency === currency);
  const institutions = new Map(available.flatMap(p => p.members.filter(m => !country || m.country === country).map(m => [m.institution, m] as const)));
  const rows = state.scope === NORDICS_SCOPE ? COUNTRY_ORDER.map(cc => ({ id: "country:" + cc, name: COUNTRY_LABELS[cc], country: cc }))
    : country ? [...institutions].map(([id, m]) => ({ id, name: id.startsWith("org:") ? m.name : studyInstitutionName(id), country })) : [];
  const ranked = rows.map(row => ({ ...row, total: fundingTotal(available, row.id, currency), count: projectsInScope(available, row.id).length }))
    .sort((a, b) => (sort === "name" ? 0 : (b.total.amount ?? -1) - (a.total.amount ?? -1)) || a.name.localeCompare(b.name));
  const localProjects = projectsInScope(available, state.scope);
  return <div className="funding-rows">
    <FundingChoices />
    <p className="funding-note">{currency === "EUR" ? "Participant contributions" : "Grants by administering organisation"}{includeCandidates ? " · includes candidates" : " · linked records"}</p>
    <button type="button" className="funding-browse" onClick={() => open(state.scope === NORDICS_SCOPE ? ALL_PROJECTS : state.scope)}>
      Browse {state.scope === NORDICS_SCOPE ? available.length : localProjects.length} projects <span aria-hidden="true">↗</span>
    </button>
    <div className="funding-ranking">
      {ranked.map(row => <button type="button" className="funding-rank" key={row.id}
        onClick={() => state.scope === NORDICS_SCOPE ? dispatch({ type: "SET_SCOPE", scope: row.id }) : open(row.id)}>
        {state.scope === NORDICS_SCOPE ? <CountryFlag country={row.country} /> : <InstitutionIsotype country={row.country} name={row.id} />}
        <span>{row.name}<small>{row.count} projects</small></span><span className="funding-value">{money(row.total.amount, currency)}{row.total.unknown > 0 && <sup>†</sup>}</span>
      </button>)}
      {!isGeoScope(state.scope) && localProjects.slice(0, 30).map(p => <button type="button" key={p.id} className="funding-rank" onClick={() => open(state.scope, p.id)}>
        <span>{p.title}<small>{evidenceLabel(p)}</small></span>
        <span className="funding-value">{money(fundingTotal([p], state.scope, currency).amount, currency)}</span>
      </button>)}
    </div>
    {!localProjects.length && <p className="funding-empty">No records in this selection. {currency === "SEK" ? "Swecris coverage starts in 2008." : state.projectLeadsOnly ? "Choose Swecris for project leads." : "Try All matches for older subject candidates."}</p>}
    <CoverageNote />
  </div>;
}

export function FundingTotals() {
  const { state } = useAppState();
  const { currency, entries } = useFunding();
  const { amount, unknown } = fundingTotal(entries, state.scope, currency);
  const count = projectsInScope(entries.filter(p => p.currency === currency), state.scope).length;
  return <div className="nums" title="Recorded amounts counted once per project and organisation. Not annual expenditure or the total funding of Quantum.">
    {count} {count === 1 ? "project" : "projects"} · {money(amount, currency)}{unknown > 0 ? " + unknown" : ""}
  </div>;
}

function ProjectTimeline({ project: p }: { project: Project }) {
  const [detail, setDetail] = useState<CitationSelection | null>(null);
  const { years: paperYears, papers } = timelineRow(p);
  const dates = [p.start, p.end, p.fundingStart, p.fundingEnd, p.signature].filter((d): d is string => !!d);
  const all = [...dates.map(d => Number(d.slice(0, 4))), ...paperYears.keys()];
  if (!all.length) return null;
  const first = Math.min(...all) - 1, last = Math.max(...all) + 1;
  const pos = (year: number) => 100 * (year - first) / (last - first + 1);
  const point = (date: string, end = false) => Number(date.slice(0, 4)) + (date.length === 4 ? (end ? 1 : 0) : (Number(date.slice(5, 7)) - 1) / 12);
  const bar = (label: string, from: string | null, to: string | null) => <div className="project-timeline-row"><span>{label}</span><div className="project-duration-track">
    {from && to && from <= to && <span title={`${label}: ${from} – ${to}`} style={{ left: pos(point(from)) + "%", width: Math.max(.5, pos(point(to, true)) - pos(point(from))) + "%" }} />}
    {label === "Project" && p.signature && <i title={`Agreement: ${p.signature}`} style={{ left: pos(point(p.signature)) + "%" }} />}
  </div></div>;
  return <div className="project-duration" aria-label="Project, grant and linked publication timeline">
    {bar("Project", p.start, p.end)}
    {(p.fundingStart || p.fundingEnd) && bar("Grant", p.fundingStart, p.fundingEnd)}
    {paperYears.size > 0 && <div className="project-timeline-row"><span>DOI</span><div className="project-duration-track project-paper-track">
      {[...paperYears].map(([year, n]) => <button key={year} type="button" aria-haspopup="dialog"
        aria-label={year + " · " + n + " linked DOI · View citations"} title={year + " · View citations"}
        aria-expanded={detail?.year === year} style={{ left: pos(year + .5) + "%", width: Math.min(12, 4 + Math.sqrt(n)) }}
        onClick={event => setDetail({anchor:event.currentTarget, project:p.title, year,
          keys:papers.filter(([, y]) => y === year).map(([key]) => key)})} />)}
    </div></div>}
    <div className="project-duration-years"><span>{first}</span><span>{last}</span></div>
    {detail && <CitationDetail key={detail.year} selection={detail}
      dismiss={() => setDetail(value => value === detail ? null : value)} />}
  </div>;
}

function mappedTotal(project: Project, scope: string, sites: ReturnType<typeof useFunding>["sites"]) {
  const members = sites.size ? project.members.filter(m => sites.get(m.institution)?.country === m.country) : project.members;
  return fundingTotal([{...project, members}],scope,project.currency);
}

function ProjectCard({ project, scope, people, onClose }: { project: Project; scope: string; people: Person[]; onClose: () => void }) {
  const { state, dispatch } = useAppState();
  const match = state.mapMode === "projects" && state.sensingArea && sensingTerm(project.id,state.sensingArea);
  const { sites } = useFunding();
  const { setGroupSort, setComparisonMetric } = useGraphPanel();
  const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [paperLimit, setPaperLimit] = useState(20);
  useEffect(() => {
    let live = true;
    fetchDetail(project).then(value => { if (live) setDetail(value); }).catch(() => { if (live) setError(true); });
    return () => { live = false; };
  }, [project, retry]);
  const scoped = !scope.startsWith("person:") && scope !== ALL_PROJECTS;
  const total = mappedTotal(project, scope, sites);
  const organisation = projectOrganisation(project);
  const exact = new Map<string, string>();
  for (const link of detail?.personLinks ?? []) {
    if (link.evidence === "orcid-exact" && link.personId) exact.set(link.sourcePersonId, link.personId);
  }
  const sourcePeople = detail?.people ?? [];
  return <div className="project-card">
    <p className="funding-note">{project.funder} · {project.sourceId}{match && " · Matched “"+match+"”"}</p>
    <h3>{project.title}</h3>
    {project.title !== project.fullTitle && <p className="project-subtitle">{project.fullTitle}</p>}
    <p className="project-evidence-label">{evidenceLabel(project)}{project.planned ? " · planned" : ""}</p>
    <p className="project-dates">{dateLabel(project.start)} — {dateLabel(project.end)}</p>
    <ProjectTimeline project={project} />
    <dl className="project-facts">
      {organisation && <div><dt>{project.currency === "EUR" ? "Coordinator" : "Administered by"}</dt><dd title={organisation.full}>{organisation.label} · {organisation.country}</dd></div>}
      {scoped && <div><dt>{project.currency === "EUR" ? "Participant contribution here" : "Grant administered here"}</dt><dd>{money(total.amount, project.currency, false)}{total.unknown ? " †" : ""}</dd></div>}
      <div><dt>Whole project grant</dt><dd>{money(project.award, project.currency, false)}</dd></div>
      {project.signature && <div><dt>Agreement signed</dt><dd>{dateLabel(project.signature)}</dd></div>}
      {(project.fundingStart || project.fundingEnd) && <div><dt>Grant period</dt><dd>{dateLabel(project.fundingStart)} – {dateLabel(project.fundingEnd)}</dd></div>}
      {detail?.record.terminationDate && <div><dt>Terminated</dt><dd>{dateLabel(detail.record.terminationDate)}</dd></div>}
    </dl>
    <p className="funding-note">Total recorded award · not annual spending or a personal allocation.</p>
    {error ? <button className="funding-browse" type="button" onClick={() => { setError(false); setRetry(n => n + 1); }}>Retry loading source details</button> : !detail && <p className="funding-note" role="status">Loading project evidence…</p>}
    {detail && <>
      <details className="project-evidence"><summary>Project description</summary><p>{detail.record.abstract || detail.record.abstractSv || "No description supplied."}</p></details>
      <div className="project-leads">
        <h4>Project people</h4>
        {sourcePeople.map((p, i) => {
          const personId = exact.get(p.personId);
          const name = people.find(person => person.id === personId)?.name ?? p.fullName;
          const label = <><span>{name}<small>{p.roleEn === "Principal Investigator" ? "PI" : p.roleEn} · {personId ? "ORCID matched" : "not linked to a corpus identity"}</small></span>{personId && <span aria-hidden="true">↗</span>}</>;
          return personId ? <button type="button" key={i} onClick={() => {
            onClose(); setGroupSort("people"); setComparisonMetric("people"); dispatch({ type: "OPEN_EXPLORER", id: personId });
          }}>{label}</button> : <div className="project-person-unlinked" key={i}>{label}</div>;
        })}
        <p className="funding-note">{sourcePeople.length ? "Recorded roles; appointment dates are not supplied." : "CORDIS records coordinating organisations, not personal project leads."}</p>
      </div>
      <details className="project-evidence"><summary>{project.publications ? `${project.publications} linked publication DOI` : "Publication links · not established"}</summary>
        <p>{project.publications ? "Exact DOI matches in the Quantum export. These are project-level links; they do not assign an award to an author or institution. Dots use local publication years." : "No article link established in this source extract. A missing link is not evidence of no publications."}</p>
        {detail.publications.slice(0, paperLimit).map(l => {
          const localYears = [...new Set(l.localWorks.map(w => w.year))].join(", ");
          const sourceYears = l.cordisPublicationYears.join(", ");
          return <a className="project-publication" key={l.doi} href={`https://doi.org/${l.doi}`} target="_blank" rel="noopener noreferrer">
            {l.localWorks[0]?.title}<small>{localYears}{localYears.includes(",") && " · conflicting years, omitted from timeline"}{sourceYears !== localYears ? ` · CORDIS year: ${sourceYears || "unknown"}` : ""} · {l.doi} ↗</small>
          </a>;
        })}
        {paperLimit < detail.publications.length && <button className="funding-browse" onClick={() => setPaperLimit(n => n + 20)}>Show more publications</button>}
      </details>
    </>}
    <details className="project-evidence"><summary>{project.members.length} {project.currency === "EUR" ? "participating organisations" : "administering organisation"}</summary>
      {project.members.map(m => <div className="project-participant" key={m.id + m.country}><span>{m.name}<small>{m.country} · {m.role}{m.ended ? " · participation ended" : ""}</small></span>
        <span>{money(m.amount, project.currency)}<small>{m.basis === "net" ? "net contribution" : m.basis === "contribution" ? "recorded contribution" : "administered grant"}</small></span></div>)}
      <p className="funding-note">{project.currency === "EUR" ? "Historical participation is retained. Organisation amounts are not assigned to the university affiliations of article authors." : "The administering organisation’s own share is not reported separately."}</p>
    </details>
    <a className="project-source-link" href={project.source} target="_blank" rel="noopener noreferrer">Source record ↗</a>
  </div>;
}

function ProjectDialog({ scope, initialId, people, onClose }: { scope: string; initialId?: string; people: Person[]; onClose: () => void }) {
  const { entries, currency, includeCandidates, sites } = useFunding();
  const { state } = useAppState();
  const [id, setId] = useState(initialId);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState({ key: "", limit: 40 });
  const pageKey = [query, currency, includeCandidates, state.timeWindow].join(":");
  const limit = page.key === pageKey ? page.limit : 40;
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const selected = id ? projectById.get(id) : undefined;
  const personal = scope.startsWith("person:");
  const connectionLabel = (project: Project) => {
    if (!personal) return evidenceLabel(project);
    const roles = project.roles.filter(r => r.person === scope.slice(7));
    return roles.length ? `${[...new Set(roles.map(r => r.role))].join(", ")} · ORCID verified` : "Linked through publications";
  };
  const name = personal ? people.find(p => p.id === scope.slice(7))?.name : scope === ALL_PROJECTS ? "All countries" : scope.startsWith("org:") ? projects.flatMap(p => p.members).find(m => m.institution === scope)?.name : labelForScope(scope);
  const available = useMemo(() => {
    const names = new Map(people.map(p => [p.id, p.name]));
    const mapped = sites.size && scope !== ALL_PROJECTS ? new Set(localSites(sites,scope).flatMap(r => [...r.projects])) : null;
    const source = personal ? (projectsByPerson.get(scope.slice(7)) ?? []).filter(p => activeProject(p, state.timeWindow))
      : mapped ? entries.filter(p => mapped.has(p.id)) : entries;
    const needle = query.trim().toLocaleLowerCase();
    return projectsInScope(source, scope).filter(p => (personal || p.currency === currency) && (!needle ||
      [p.title, p.fullTitle, p.sourceId, p.funder, ...p.members.map(m => m.name), ...p.roles.map(r => names.get(r.person))].join(" ").toLocaleLowerCase().includes(needle)))
      .sort((a, b) => (b.start ?? "").localeCompare(a.start ?? "") || a.title.localeCompare(b.title));
  }, [entries, sites, scope, currency, query, people, personal, state.timeWindow]);
  useLayoutEffect(() => {
    const prior = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const node = dialog.current!; node.showModal();
    return () => { if (node.open) node.close(); if (prior?.isConnected) prior.focus({ preventScroll: true }); };
  }, []);
  useEffect(() => { closeButton.current?.focus({ preventScroll: true }); dialog.current?.scrollTo(0, 0); }, [id]);
  return createPortal(<dialog ref={dialog} className="project-dialog" aria-labelledby="project-dialog-title" onKeyDown={event => event.stopPropagation()} onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === event.currentTarget) { const r = event.currentTarget.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) onClose(); } }}>
    <div className="project-dialog-header">
      {selected ? <button type="button" onClick={() => initialId && state.mapMode === "projects" ? onClose() : setId(undefined)} aria-label="Back to projects">←</button> : <span />}
      <h2 id="project-dialog-title">{selected ? "Project" : "Projects"} · {name}</h2>
      <button ref={closeButton} type="button" aria-label="Close projects" onClick={onClose}>×</button>
    </div>
    {selected ? <ProjectCard key={selected.id} project={selected} scope={scope} people={people} onClose={onClose} /> : <>
      {!personal && <FundingChoices />}
      <input className="project-search" type="search" placeholder="Search projects, people, organisations…" aria-label="Search projects" value={query} onChange={e => setQuery(e.target.value)} />
      <p className="funding-note">{available.length} {available.length === 1 ? "project" : "projects"} in period{personal ? " · recorded roles and publication links" : includeCandidates ? " · includes candidates" : " · linked records"}</p>
      {available.slice(0, limit).map(p => <button className="project-list-row" type="button" key={p.id} onClick={() => setId(p.id)}>
        <span>{p.title}<small>{dateLabel(p.start)}–{dateLabel(p.end)} · {connectionLabel(p)}{p.planned ? " · planned" : ""}</small></span>
        <span>{money(personal || scope === ALL_PROJECTS ? p.award : mappedTotal(p,scope,sites).amount, p.currency)} <span aria-hidden="true">›</span></span>
      </button>)}
      {limit < available.length && <button className="funding-browse" type="button" onClick={() => setPage({ key: pageKey, limit: limit + 40 })}>Show more projects ({available.length - limit})</button>}
      {!available.length && <p className="funding-empty">No project records match this period and search.</p>}
      {personal || scope === ALL_PROJECTS ? <p className="funding-note">Whole project grants. No personal allocation or Quantum share is implied.</p> : null}
      {personal ? <details className="funding-coverage"><summary>About these connections</summary>
        <p>Swecris roles use exact ORCID matches. CORDIS links use publication DOI and do not establish a personal project role. Appointment dates are unknown; this list uses project intervals.</p>
        <p>EUR and SEK remain separate. These are whole project grants, not personal awards or the Quantum share of a project. No annual payments are inferred. Missing publication links do not mean no publications.</p>
      </details> : <CoverageNote />}
    </>}
  </dialog>, document.body);
}

export function PersonProjects({ person }: { person: Person }) {
  const { state } = useAppState();
  const { open } = useFunding();
  if (state.shard !== "quantum" || person.shardProfile) return null;
  const linked = (projectsByPerson.get(person.id) ?? []).filter(p => activeProject(p, state.timeWindow));
  if (!linked.length) return null;
  const roles = linked.filter(p => p.roles.some(r => r.person === person.id)).length;
  return <button type="button" className="person-projects-link" onClick={() => open("person:" + person.id)}>
    <span>Projects <small>{roles ? `${roles} with a recorded role` : "Linked through publications"}</small></span><span>{linked.length} ↗</span>
  </button>;
}
