import { PersonProjects } from "../../../funding/Funding";
import { useSubjectPanel } from "../../GraphPanel/useSubjectPanel";
import { studyInstitutionName } from "../../../lib/studyInstitutionName";
import { Fragment, Suspense, lazy, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAppState } from "../../../state/AppState";
import type { Person, CollaborationEntry, Collaborations } from "../../../types";
import { DOMAIN_LABELS } from "../../../lib/geoAggregate";
import { matchesPersonSearch, personPaperCountForWindow, yearBounds } from "../../../lib/people";
import { fmtInt, metricUnit } from "../../../lib/format";
import { dominantDomainOf, type DomainKey } from "../../../lib/ternary";
import { shardNames } from "../../../fields/mockShards";
import { DomainBreakdown, SharedLink } from "../../../state/Shards";
import { useShards } from "../../../state/ShardContext";
import YearlyChart from "../YearlyChart/YearlyChart";
import "./TableView.css";
import { PaperHoverContext } from "../PersonExplorer/PaperHoverContext";
import { AlicePeopleContext } from "../PersonExplorer/AlicePeopleContext";
import { displayPersonName } from "../../../lib/researcherStudy/displayPersonName";
import { RichTitle } from "../../RichTitle/RichTitle";
import { doiUrl, fetchPersonPapers, openAlexWorkUrl, type PersonPaper } from "../../../lib/personPapers";

import { readListHistory, saveListHistory } from "../../../lib/researcherStudy/listHistory";

import { BeforeAliceNavigation } from "./BeforeAliceNavigation";

const PersonExplorer = lazy(() => import("../PersonExplorer/PersonExplorer"));

/** Keep the view alive while the row folds shut; a quick reversal keeps its state. */
function ResearcherExpansion({ expanded, id, children }: { expanded: boolean; id: string; children: (entered: boolean) => ReactNode }) {
  const [mounted, setMounted] = useState(expanded);
  const [open, setOpen] = useState(false);
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    if (expanded) setMounted(true);
  }, [expanded]);
  useEffect(() => {
    if (!mounted) return;
    let first = 0;
    let second = 0;
    let timer = 0;
    if (expanded) {
      // Let the browser paint the zero-height frame before opening it.
      first = requestAnimationFrame(() => {
        second = requestAnimationFrame(() => {
          setOpen(true);
          if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) setEntered(true);
        });
      });
    } else {
      setOpen(false);
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      timer = window.setTimeout(() => { setMounted(false); setEntered(false); }, reduced ? 0 : 500);
    }
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
      clearTimeout(timer);
    };
  }, [expanded, mounted]);
  return <div id={id} className={`study-researcher-expansion${open ? " is-open" : ""}`}
    onTransitionEnd={event => {
      if (event.target === event.currentTarget && event.propertyName === "grid-template-rows" && expanded && open) setEntered(true);
    }}
    aria-hidden={!expanded} inert={!expanded}>
    <div className="study-researcher-expansion-clip">
      <div className="study-researcher-expansion-content">{mounted && children(entered)}</div>
    </div>
  </div>;
}

interface TableViewProps {
  people: Person[]; // pre-filtered by App to the current scope (Nordics/country/university)
  collaborations?: Collaborations | null;
  navigation?: ReactNode;
  footer?: ReactNode;
}

type SortKey =
  | "name"
  | "institution"
  | "country"
  | "topic"
  | "quantum_h_index"
  | "global_h_index"
  | "quantum_papers"
  | "total_patents"
  | "total_papers"
  | "first_year"
  | "last_year";

const COLUMNS: { key: SortKey; label: string }[] = [
  { key: "name", label: "Name" },
  { key: "institution", label: "Institution" },
  { key: "quantum_h_index", label: "Corpus h-index" },
  { key: "quantum_papers", label: "Papers in corpus" },
  { key: "total_patents", label: "Patents" },
];
const PAGE_SIZE = 100;

function MetricHelp({ label, explanation }: { label: string; explanation: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return <span className="study-detail-metric-help" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
    <button type="button" className="study-detail-metric-label" aria-describedby={open ? id : undefined}
      onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
      onClick={e => { e.stopPropagation(); setOpen(true); }}
      onKeyDown={e => { if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(false); } }}>
      {label}
    </button>
    {open && <span id={id} role="tooltip" className="study-detail-metric-tooltip">{explanation}</span>}
  </span>;
}

function shareOf(p: Person, k: DomainKey): number {
  return (k === "sensing" ? p.sensing_share : k === "communication" ? p.communication_share : p.computing_share) ?? 0;
}

type PaperOrder = "citations" | "recent" | "collaborators" | "topics";

function ExampleWorks({ person, order, collaboration }: { person: Person; order: PaperOrder; collaboration?: CollaborationEntry | null }) {
  const onHoverPaper = useContext(PaperHoverContext);
  const alicePeople = useContext(AlicePeopleContext);
  const beforeAliceNavigation = useContext(BeforeAliceNavigation);
  const { state } = useAppState();
  useEffect(() => {
    onHoverPaper?.(null);
    return () => onHoverPaper?.(null);
  }, [order, person.id, onHoverPaper]);
  const [papers, setPapers] = useState<PersonPaper[] | null>(null);
  const [failed, setFailed] = useState(false);
  const topics = (person.topics ?? (person.topic ? [person.topic] : [])).slice(0, 5);
  const listArea = useRef<HTMLDivElement>(null);
  const collaboratorList = useRef<HTMLOListElement>(null);
  const [fittingCollaborators, setFittingCollaborators] = useState(0);
  const coauthors = useMemo(() => [...(collaboration?.top_coauthors ?? [])]
    .sort((a, b) => b.papers - a.papers), [collaboration]);
  useLayoutEffect(() => {
    const area = listArea.current;
    const list = collaboratorList.current;
    if (!area || !list) return;
    const measure = () => {
      let count = 0;
      for (const row of Array.from(list.children) as HTMLElement[]) {
        // Layout offsets ignore the arrival animation's translateY.
        if (row.offsetTop + row.offsetHeight > area.clientHeight + 0.5) break;
        count++;
      }
      setFittingCollaborators(count);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    observer.observe(list);
    for (const row of Array.from(list.children)) observer.observe(row);
    return () => observer.disconnect();
  }, [coauthors]);
  useEffect(() => {
    let active = true;
    fetchPersonPapers(person.id)
      .then(rows => { if (active) setPapers([...new Map(rows.map(p => [p.wid, p])).values()]); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [person.id]);
  const paperStatus = failed ? "Couldn’t load ranked papers." : !papers ? "Loading papers…" : !papers.length ? "No paper records available." : null;
  const ranked = (selection: PaperOrder) => [...(papers ?? [])].sort((a, b) => selection === "citations"
    ? b.citations - a.citations || b.year - a.year || a.wid - b.wid
    : b.year - a.year || b.citations - a.citations || a.wid - b.wid).slice(0, 5);
  return <>
    <div className="study-detail-works-switcher" ref={listArea}>
    {(["citations", "recent"] as const).map(selection => <ol key={selection}
      className={`study-detail-works-list study-detail-works-choice${order === selection ? " is-active" : ""}`}
      aria-label={selection === "citations" ? "Most cited papers" : "Most recent papers"}
      aria-hidden={order !== selection} inert={order !== selection}>
    {paperStatus && <li className="study-detail-empty">{paperStatus}</li>}
    {ranked(selection).map(paper => <li key={paper.wid}>
        <span className="study-detail-work-chevron" aria-hidden="true">›</span>
        <a className="study-detail-work-link" href={paper.doi ? doiUrl(paper.doi) : openAlexWorkUrl(paper.wid)}
            onMouseEnter={() => onHoverPaper?.(paper.wid)}
            onMouseLeave={event => { if (!event.currentTarget.matches(":focus")) onHoverPaper?.(null); }}
            onFocus={() => onHoverPaper?.(paper.wid)}
            onBlur={event => { if (!event.currentTarget.matches(":hover")) onHoverPaper?.(null); }}
            target="_blank" rel="noopener noreferrer" title={`Open ${paper.doi ? "article via DOI" : "OpenAlex record"} in a new tab`}>
          <RichTitle text={paper.title} /><span className="study-detail-work-external" aria-hidden="true"> ↗</span>
        </a>
      </li>)}
    </ol>)}
    <ol className={`study-detail-works-list study-detail-works-choice study-detail-collaborators${order === "collaborators" ? " is-active" : ""}`}
      ref={collaboratorList}
      aria-label="Top collaborators among researchers in Alice, by shared corpus papers"
      aria-hidden={order !== "collaborators"} inert={order !== "collaborators"}>
      {coauthors.map((author, index) => <li key={author.id}
        className={index >= fittingCollaborators ? "is-overflow" : undefined}
        aria-hidden={index >= fittingCollaborators} inert={index >= fittingCollaborators}>
        <span className="study-detail-work-chevron" aria-hidden="true">›</span>
        <span className="study-detail-collaborator-name" title={`${author.papers} shared corpus papers`}>{displayPersonName(author.name)}</span>
        <span className="study-detail-collaborator-links">
          <a href={author.id} target="_blank" rel="noopener noreferrer"
            aria-label={`View ${displayPersonName(author.name)} in OpenAlex`}>Alex ↗</a>
          {alicePeople.has(author.id) && <a href={`?researcher=${encodeURIComponent(author.id.split("/").pop()!)}&researcherView=${state.mapMode === "list" ? "list" : "popup"}`}
            onClick={event => {
              if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) beforeAliceNavigation();
            }}
            aria-label={`View ${displayPersonName(author.name)} in Alice`}>Alice →</a>}
        </span>
      </li>)}
      {!coauthors.length && <li className="study-detail-empty">{collaboration === undefined
        ? "Collaboration data unavailable." : "No collaborators recorded among researchers in Alice."}</li>}
    </ol>
    <ol className={`study-detail-works-list study-detail-works-choice study-detail-topics${order === "topics" ? " is-active" : ""}`}
      aria-label="Topics from the OpenAlex author profile"
      aria-hidden={order !== "topics"} inert={order !== "topics"}>
      {topics.map(topic => <li key={topic}>
        <span className="study-detail-work-chevron" aria-hidden="true">›</span>
        <span>{topic}</span>
      </li>)}
      {!topics.length && <li className="study-detail-empty">No topics available for this researcher.</li>}
    </ol>
    </div>
  </>;
}

function MatchedWorks({ person }: { person: Person }) {
  const { layer } = useShards();
  const ids = layer?.works.get(person.id);
  const [papers, setPapers] = useState<PersonPaper[] | null>(null);
  const fetchTitles = !!ids && !person.shardProfile;
  useEffect(() => {
    if (!fetchTitles) return;
    let active = true;
    setPapers(null);
    fetchPersonPapers(person.id).then(result => { if (active) setPapers(result); })
      .catch(() => { if (active) setPapers([]); });
    return () => { active = false; };
  }, [person.id, fetchTitles]);
  if (!ids) return null;
  if (person.shardProfile) return <div className="study-detail-line">
    <span>Simulated matching papers</span><b>{ids.length}</b>
  </div>;
  const byId = new Map(papers?.map(p => [p.wid, p]));
  return <details className="layer-evidence">
    <summary>{ids.length} matching {ids.length === 1 ? "paper" : "papers"} by title</summary>
    {ids.map(id => {
      const row = byId.get(id);
      return <a key={id} href={openAlexWorkUrl(id)} target="_blank" rel="noopener noreferrer">
        {row ? row.year + " · " + row.title : "OpenAlex W" + id} ↗
      </a>;
    })}
  </details>;
}

export function PersonDetail({ person, onExplore, showExamples = true, collaboration, periodPapers }: { person: Person; periodPapers?: number | null; onExplore?: () => void; showExamples?: boolean; collaboration?: CollaborationEntry | null }) {
  const dom = dominantDomainOf(person);
  const hasYearly = person.yearly && Object.keys(person.yearly).length >= 2;
  if (person.shardProfile) return <div className="study-detail-panel">
    <div className="study-detail-col">
      <div className="study-detail-section-label">{shardNames[person.shardProfile.shard]} · Simulated profile</div>
      <SharedLink person={person}/>
      <MatchedWorks key={person.id} person={person}/>
      <div className="study-detail-line"><span>{periodPapers === undefined ? "Works in corpus" : "Works in period"}</span><b>{periodPapers === undefined ? person.quantum_papers : periodPapers ?? "—"}</b></div>
      <div className="study-detail-line"><span>Corpus h-index</span><b>{person.quantum_h_index}</b></div>
      <DomainBreakdown person={person}/>
      {hasYearly && <YearlyChart yearly={person.yearly!}/>}
      {onExplore && <button className="shared-link" type="button" onClick={onExplore}>Explore papers →</button>}
    </div>
  </div>;
  return (
    <div className="study-detail-panel">
      <div className="study-detail-col">
        <SharedLink person={person}/>
        <MatchedWorks key={person.id} person={person}/>
        <PersonProjects person={person} />
        <div className="study-detail-section-label">
          Metrics from OpenAlex
          {person.id && (
            <a className="study-detail-ext-link" href={person.id} target="_blank" rel="noopener noreferrer">
              ↗
            </a>
          )}
        </div>
        <div className="study-detail-line">
          <span>Global h-index</span>
          <b>{person.global_h_index ?? "Not available"}</b>
        </div>
        <div className="study-detail-line">
          <span>Total works</span>
          <b>{person.total_papers}</b>
        </div>
        {person.current_institution && <div className="study-detail-line">
          <span>Current institution</span>
          <b>{studyInstitutionName(person.current_institution.name)}
            {person.current_institution.country ? ` · ${person.current_institution.country}` : ""}</b>
        </div>}
        <div className="study-detail-line">
          <span>Active years</span>
          <b>
            {person.first_year ?? "?"}–{person.last_year ?? "?"}
          </b>
        </div>

        {onExplore && (
          <button type="button" className="study-detail-explore-btn" onClick={onExplore}>
            See details
          </button>
        )}

        <div className="study-detail-section-label">Alice’s interpretation</div>
        <div className="study-detail-line">
          <MetricHelp label="Corpus h-index" explanation="The largest number h for which h of this researcher’s corpus papers have at least h citations each, using OpenAlex citation counts." />
          <b>{person.quantum_h_index ?? person.h_index ?? "?"}</b>
        </div>
        <div className="study-detail-line">
          <MetricHelp label={periodPapers === undefined ? "Works in corpus" : "Works in period"}
            explanation={periodPapers === undefined ? "The number of this researcher’s works included in Alice’s quantum corpus, based on Alice’s quantum classification."
              : "This researcher’s works in the quantum corpus published during the selected years."} />
          <b>{periodPapers === undefined ? person.quantum_papers : periodPapers ?? "—"}</b>
        </div>
        <div className="study-detail-line">
          <MetricHelp label="Domain profile" explanation="The strongest domain in Alice’s modelled profile. We average paper-level domain scores, exclude ‘Other’, and rescale Sensing, Communication and Computing to total 100%." />
          <b>{dom ? `${DOMAIN_LABELS[dom]} ${Math.round(shareOf(person, dom) * 100)}%` : "—"}</b>
        </div>
        {hasYearly && (
          <YearlyChart yearly={person.yearly!} />
        )}
      </div>
      {showExamples && <PersonExamples person={person} collaboration={collaboration} />}
    </div>
  );
}

function PersonExamples({ person, collaboration }: { person: Person; collaboration?: CollaborationEntry | null }) {
  const [order, setOrder] = useState<PaperOrder>(() => {
    const saved = readListHistory().orders?.[person.id];
    return saved && ["citations", "recent", "collaborators", "topics"].includes(saved) ? saved as PaperOrder : "citations";
  });
  return <div className="study-detail-col person-examples">
    <h3 className="study-detail-works-heading">
      <select className="study-detail-works-order" aria-label="Researcher highlights" value={order}
        title={order === "topics" ? "Top topics from the OpenAlex author profile, in the order supplied by the dataset."
          : order === "collaborators" ? "Researchers in Alice ranked by shared papers in the quantum corpus. This is not the researcher’s complete collaboration network."
          : "Ranked using OpenAlex records. Most cited uses citation counts, then newer years. Most recent uses publication year, then citation counts."}
        onChange={event => {
          const next = event.target.value as PaperOrder;
          setOrder(next);
          saveListHistory({ orders: { ...readListHistory().orders, [person.id]: next } });
        }}>
        <option value="citations">Most cited</option>
        <option value="recent">Most recent</option>
        <option value="collaborators">Top collaborators</option>
        <option value="topics">Topics</option>
      </select>
      {order === "topics" && <a className="study-detail-topic-source" href={person.id} target="_blank" rel="noopener noreferrer"
        title="Open the OpenAlex author profile.">OpenAlex ↗</a>}
    </h3>
    <ExampleWorks key={person.id} person={person} order={order} collaboration={collaboration} />
  </div>;
}

function valueOf(p: Person, key: SortKey, paperCount: (person: Person) => number | null): string | number {
  switch (key) {
    case "quantum_h_index":
      return p.quantum_h_index ?? p.h_index ?? -1;
    case "global_h_index":
      return p.global_h_index ?? -1;
    case "quantum_papers":
      return paperCount(p) ?? -1;
    case "total_patents":
      return p.total_patents ?? 0;
    case "total_papers":
      return p.total_papers ?? 0;
    case "first_year":
      return p.first_year ?? -1;
    case "last_year":
      return p.last_year ?? -1;
    case "topic":
      return p.topic ?? "";
    default:
      return p[key] ?? "";
  }
}

// Hovering a segment only needs to repaint the bar, not all the visible rows.
function ListDomainBar() {
  return useSubjectPanel().bar;
}

function ListSearch({ value, onChange }: { value: string; onChange: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const expanded = open || !!value;
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();

  useLayoutEffect(() => {
    if (open) input.current?.focus({ preventScroll: true });
  }, [open]);

  function close() {
    if (value) onChange("");
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  return <div className="study-list-search" data-expanded={expanded || undefined}
    onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget) && !value) setOpen(false);
    }}
    onKeyDown={event => {
      if (expanded && event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    }}>
    <button type="button" ref={trigger} aria-expanded={expanded} aria-controls={id}
      aria-label={expanded ? "Clear and close search" : "Search researchers"}
      onMouseDown={event => { if (expanded) event.preventDefault(); }}
      onClick={() => expanded ? close() : setOpen(true)}>
      <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor"
        strokeWidth="1.45" strokeLinecap="round" aria-hidden="true">
        {expanded ? <path d="M5 5l10 10M15 5 5 15" /> : <><circle cx="8.5" cy="8.5" r="5.9" /><path d="m13 13 4.5 4.5" /></>}
      </svg>
    </button>
    <input id={id} ref={input} type="text" role="searchbox" value={value}
      aria-label="Search name, institution or topic" placeholder="Name, institution, topic…"
      disabled={!expanded} aria-hidden={!expanded} onChange={event => onChange(event.target.value)} />
  </div>;
}

export default function TableView({ people, collaborations, navigation, footer }: TableViewProps) {
  const { state, dispatch } = useAppState();
  const { shared, membership, layer } = useShards();
  const [from, to] = yearBounds(state.timeWindow);
  const restricted = state.timeWindow !== "all";
  const paperLabel = !Number.isFinite(from) || !Number.isFinite(to)
    ? "Papers in period" : from === to ? `Papers ${from}` : `Papers ${from}–${to}`;

  // The simulated profiles already contain just the selected papers. Quantum
  // keeps its full profile, so count its dated works once per window, before sorting.
  const paperCount = useMemo(() => {
    if (state.shard !== "quantum" || state.timeWindow === "all") return (p: Person) => p.quantum_papers;
    const counts = new Map(people.map(p => [p, personPaperCountForWindow(p, state.timeWindow)]));
    return (p: Person) => counts.get(p) ?? null;
  }, [people, state.shard, state.timeWindow]);
  const [returnState] = useState(() => readListHistory().table);
  const returnScroll = useRef(returnState?.scrollTop ?? null);
  const rowButtons = useRef(new Map<string, HTMLButtonElement>());
  const scrollPanel = useRef<HTMLDivElement>(null);
  const scrollTail = useRef<HTMLDivElement>(null);
  const scrollAnchor = useRef<{ id: string; rows: Person[]; page: number } | null>(null);
  const [search, setSearch] = useState(() => returnState?.search ?? "");
  const [sortKey, setSortKey] = useState<SortKey>((returnState?.sortKey as SortKey) ?? "quantum_papers");
  const [sortDir, setSortDir] = useState<"asc" | "desc">(returnState?.sortDir ?? "desc");

  // A restored list must never stay sorted by a hidden column.
  useLayoutEffect(() => {
    if (!state.patentsOnly && sortKey === "total_patents") {
      setSortKey("quantum_papers");
      setSortDir("desc");
    }
  }, [state.patentsOnly, sortKey]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const rows = needle ? people.filter((person) => matchesPersonSearch(person, needle)) : people;
    const sorted = [...rows].sort((a, b) => {
      const va = valueOf(a, sortKey, paperCount);
      const vb = valueOf(b, sortKey, paperCount);
      if (typeof va === "number" && typeof vb === "number") return va - vb;
      return String(va).localeCompare(String(vb));
    });
    if (sortDir === "desc") sorted.reverse();
    // Stable grouping preserves the chosen order within each group.
    if (layer) sorted.sort((a, b) => Number(layer.works.has(b.id)) - Number(layer.works.has(a.id)));
    return sorted;
  }, [people, search, sortKey, sortDir, paperCount, layer]);

  // Start on the target's actual page, retaining the surrounding list and sort order.
  const [page, setPage] = useState(() => returnState?.page ?? Math.floor(
    Math.max(0, filtered.findIndex(person => person.id === state.pinnedPersonId)) / PAGE_SIZE));
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const clampedPage = Math.min(page, pageCount - 1);
  const pageRows = filtered.slice(clampedPage * PAGE_SIZE, clampedPage * PAGE_SIZE + PAGE_SIZE);
  const rangeStart = filtered.length === 0 ? 0 : clampedPage * PAGE_SIZE + 1;
  const rangeEnd = Math.min(filtered.length, clampedPage * PAGE_SIZE + PAGE_SIZE);

  const previousScopePeriod = useRef(`${state.scope}:${state.timeWindow}:${state.patentsOnly}:${state.domainFilter}:${state.sensingArea}:${state.layerKey}`);
  useLayoutEffect(() => {
    const key = `${state.scope}:${state.timeWindow}:${state.patentsOnly}:${state.domainFilter}:${state.sensingArea}:${state.layerKey}`;
    if (previousScopePeriod.current === key) return;
    previousScopePeriod.current = key;
    setPage(0);
    returnScroll.current = null;
    scrollAnchor.current = null;
    if (scrollPanel.current) scrollPanel.current.scrollTop = 0;
  }, [state.scope, state.timeWindow, state.patentsOnly, state.domainFilter, state.sensingArea, state.layerKey]);

  useEffect(() => {
    const panel = scrollPanel.current;
    const tail = scrollTail.current;
    if (state.pinnedPersonId) {
      scrollAnchor.current = { id: state.pinnedPersonId, rows: filtered, page: clampedPage };
    } else if (scrollAnchor.current?.rows !== filtered || scrollAnchor.current?.page !== clampedPage) {
      scrollAnchor.current = null;
    }
    const anchorId = scrollAnchor.current?.id;
    const row = anchorId ? rowButtons.current.get(anchorId)?.closest("tr") : null;
    const table = panel?.querySelector("table");
    const header = table?.querySelector("thead");
    if (!panel || !tail || !table || !header) return;
    if (!row) {
      tail.style.height = "0px";
      return;
    }

    const updateTail = () => {
      // Keep the last opened row at the top even after its details fold away.
      // Without this space, the browser clamps scrollTop as the table shrinks.
      const remaining = tail.getBoundingClientRect().top - row.getBoundingClientRect().top;
      tail.style.height = `${Math.max(0, panel.clientHeight - header.getBoundingClientRect().height - remaining)}px`;
      if (returnScroll.current !== null) panel.scrollTop = returnScroll.current;
    };
    const observer = new ResizeObserver(updateTail);
    observer.observe(panel);
    observer.observe(table);
    updateTail();

    const startScroll = panel.scrollTop;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let started: number | undefined;
    const step = (now: number) => {
      started ??= now;
      const progress = reduced ? 1 : Math.min(1, (now - started) / 600);
      const eased = progress * progress * (3 - 2 * progress);
      updateTail();
      // Recalculate while the previous row folds shut and this row opens.
      const target = returnScroll.current ?? (panel.scrollTop + row.getBoundingClientRect().top
        - panel.getBoundingClientRect().top - header.getBoundingClientRect().height);
      panel.scrollTop = startScroll + (Math.max(0, target) - startScroll) * eased;
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    const cancel = () => { cancelAnimationFrame(frame); returnScroll.current = null; };
    const onKey = (event: KeyboardEvent) => {
      if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(event.key)) cancel();
    };
    panel.addEventListener("wheel", cancel, { passive: true });
    panel.addEventListener("touchstart", cancel, { passive: true });
    panel.addEventListener("pointerdown", cancel);
    panel.addEventListener("keydown", onKey);
    return () => {
      // Effect cleanup (including StrictMode's replay) is not user input.
      cancelAnimationFrame(frame);
      observer.disconnect();
      panel.removeEventListener("wheel", cancel);
      panel.removeEventListener("touchstart", cancel);
      panel.removeEventListener("pointerdown", cancel);
      panel.removeEventListener("keydown", onKey);
    };
  }, [state.pinnedPersonId, filtered, clampedPage]);

  function showPage(next: number) {
    if (state.pinnedPersonId) dispatch({ type: "SET_PINNED", id: null });
    returnScroll.current = null;
    scrollAnchor.current = null;
    if (scrollPanel.current) scrollPanel.current.scrollTop = 0;
    setPage(next);
  }

  function toggleSort(key: SortKey) {
    if (key === sortKey) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
    showPage(0);
  }

  return (
    <BeforeAliceNavigation.Provider value={() => saveListHistory({
      app: state,
      table: { search, sortKey, sortDir, page: clampedPage, scrollTop: scrollPanel.current?.scrollTop ?? 0 },
    })}>
    <div className="study-table-overlay" ref={scrollPanel}>
      {navigation}
      <div className="study-table-panel glass-panel">
        <div className="study-table-scroll">
          <table className="study-people-table" data-patents={state.patentsOnly || undefined}>
            <colgroup>
              {COLUMNS.map(col => <col key={col.key} />)}
            </colgroup>
            <thead>
              <tr>
                <td className="study-tools-cell" colSpan={COLUMNS.length}>
                  <div className="study-table-toolbar">
                    <ListSearch value={search} onChange={text => { setSearch(text); showPage(0); }} />
                    <div className="study-table-pager">
                      {pageCount > 1 && <button type="button" aria-label="Previous page" disabled={clampedPage === 0}
                        onClick={() => showPage(clampedPage - 1)}>
                        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5" /></svg>
                      </button>}
                      <span className="page-label" aria-live="polite">
                        {pageCount > 1 ? `${fmtInt(rangeStart)}–${fmtInt(rangeEnd)} of ${fmtInt(filtered.length)}`
                          : `${filtered.length} ${metricUnit("people", filtered.length)}`}
                      </span>
                      {pageCount > 1 && <button type="button" aria-label="Next page" disabled={clampedPage === pageCount - 1}
                        onClick={() => showPage(clampedPage + 1)}>
                        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5" /></svg>
                      </button>}
                    </div>
                    <ListDomainBar />
                  </div>
                </td>
              </tr>
              <tr>
                {COLUMNS.map((col) => (
                  <th key={col.key} scope="col"
                    className={col.key === "total_patents" ? "study-patent-cell" : undefined}
                    aria-hidden={col.key === "total_patents" && !state.patentsOnly || undefined}
                    aria-sort={sortKey !== col.key ? undefined : sortDir === "asc" ? "ascending" : "descending"}>
                    <button type="button" onClick={() => toggleSort(col.key)} disabled={col.key === "total_patents" && !state.patentsOnly}
                      title={col.key === "total_patents" ? "All recorded patents per researcher, regardless of the selected years"
                        : col.key === "quantum_h_index" && state.shard === "quantum" ? "H-index for the full Quantum corpus, across all years" : undefined}>
                      {restricted && col.key === "quantum_papers" ? paperLabel : col.label}
                      {sortKey === col.key && <span className="study-sort-arrow" aria-hidden="true">{sortDir === "asc" ? "\u00a0▲" : "\u00a0▼"}</span>}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pageRows.map((p) => {
                const expanded = p.id === state.pinnedPersonId;
                return (
                  <Fragment key={p.id}>
                    <tr
                      className={expanded ? "study-pinned-row" : ""}
                      data-layer-hit={layer?.works.has(p.id) || undefined}
                      data-layer-muted={!!layer && !layer.works.has(p.id) && !expanded || undefined}
                      onClick={() => dispatch({ type: "SET_PINNED", id: expanded ? null : p.id })}
                    >
                      <td><button type="button" className="study-person-row-toggle"
                        ref={el => { if (el) rowButtons.current.set(p.id, el); else rowButtons.current.delete(p.id); }}
                        aria-description={layer?.works.has(p.id) ? (p.shardProfile ? "Simulated layer match" : "Layer match by title") : undefined}
                        aria-expanded={expanded} aria-controls={`researcher-${p.id.split("/").pop()}`}
                        onClick={e => { e.stopPropagation(); dispatch({ type: "SET_PINNED", id: expanded ? null : p.id }); }}>
                        <span className="study-person-row-chevron" aria-hidden="true">›</span>{displayPersonName(p.name)}{shared.has(p.id) && <i className="ph-light ph-intersect" style={{marginLeft:6}} title={"Simulated overlap with "+membership.get(p.id)?.filter(key=>key!==state.shard).map(key=>shardNames[key]).join(" & ")}/>}
                      </button></td>
                      <td>{studyInstitutionName(p.institution)}</td>
                      <td>{p.quantum_h_index ?? p.h_index ?? "—"}</td>
                      <td>{paperCount(p) ?? "—"}</td>
                      <td className="study-patent-cell" aria-hidden={!state.patentsOnly || undefined}><span>{p.total_patents || null}</span></td>
                    </tr>
                    <tr className="study-detail-row">
                      <td colSpan={COLUMNS.length}>
                        <ResearcherExpansion expanded={expanded} id={`researcher-${p.id.split("/").pop()}`}>
                          {entered => <Suspense fallback={<div className="study-inline-loading">Loading researcher view…</div>}>
                            <PersonExplorer key={p.id} person={p} inline
                              introAllowed={entered}
                              detail={<PersonDetail person={p} periodPapers={restricted ? paperCount(p) : undefined} collaboration={collaborations ? collaborations[p.id] ?? null : undefined} />}
                              onClose={() => {
                                if (!expanded) return;
                                dispatch({ type: "SET_PINNED", id: null });
                                rowButtons.current.get(p.id)?.focus({ preventScroll: true });
                              }} />
                          </Suspense>}
                        </ResearcherExpansion>
                      </td>
                    </tr>
                  </Fragment>
                );
              })}
            </tbody>
            <tfoot aria-hidden="true">
              <tr><td className="study-tail-cell" colSpan={COLUMNS.length}><div ref={scrollTail} /></td></tr>
            </tfoot>
          </table>
        </div>
      </div>
      {footer && <div className="study-table-page-footer">{footer}</div>}
    </div>
    </BeforeAliceNavigation.Provider>
  );
}
