import { Fragment, Suspense, lazy, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAppState, type PersonSort, type PlaceSort } from "../../state/AppState";
import { isGeoScope } from "../../lib/institutions";
import type { Person } from "../../types";
import { DOMAIN_LABELS } from "../../lib/geoAggregate";
import { matchesPersonSearch } from "../../lib/people";
import { studyInstitutionName } from "../../lib/studyInstitutionName";
import { dominantDomainOf, type DomainKey } from "../../lib/ternary";
import YearlyChart from "../YearlyChart/YearlyChart";
import MetricHelp from "./MetricHelp";
import { departWithHistory, registerUiState, takePendingUi } from "../../lib/navHistory";
import { takePanelRect } from "../ScopePanel/panelBridge";
import "./TableView.css";
import { RichTitle } from "../RichTitle/RichTitle";
import { DetailContext } from "./DetailContext";
import { PaperFocusContext } from "../PersonExplorer/PaperFocusContext";
import { fetchPersonPapers, type PersonPaper } from "../../lib/personPapers";

// The full researcher view (profile + 3D paper explorer); loaded on first use, like in App.
const PersonExplorer = lazy(() => import("../PersonExplorer/PersonExplorer"));

interface TableViewProps {
  people: Person[]; // pre-filtered by App to the current scope (Nordics/country/university)
}

type SortKey =
  | "name"
  | "institution"
  | "country"
  | "topic"
  | "quantum_h_index"
  | "global_h_index"
  | "quantum_papers"
  | "total_papers"
  | "first_year"
  | "last_year";

const COLUMNS: { key: SortKey; label: string }[] = [
  { key: "name", label: "Name" },
  { key: "institution", label: "Institution" },
  { key: "quantum_h_index", label: "Corpus h-index" },
  { key: "quantum_papers", label: "Papers in corpus" },
];

const PAGE_SIZE = 100;

// The List carries the scope panel's order over, and hands a matching column
// sort back. Three panel orders have a column: A–Z is Name, Papers is Papers
// in corpus, Citations is Corpus h-index (the panel's all-period citation
// measure). Places sorted by People have no person column, so the List keeps
// its own default.
type ListSort = { key: SortKey; dir: "asc" | "desc" };
function listSortFor(sort: PersonSort | PlaceSort): ListSort | null {
  if (sort === "name") return { key: "name", dir: "asc" };
  if (sort === "papers") return { key: "quantum_papers", dir: "desc" };
  if (sort === "citations") return { key: "quantum_h_index", dir: "desc" };
  return null;
}
function panelSortFor({ key, dir }: ListSort): "name" | "papers" | "citations" | null {
  if (key === "name" && dir === "asc") return "name";
  if (key === "quantum_papers" && dir === "desc") return "papers";
  if (key === "quantum_h_index" && dir === "desc") return "citations";
  return null;
}

function shareOf(p: Person, k: DomainKey): number {
  return (k === "sensing" ? p.sensing_share : k === "communication" ? p.communication_share : p.computing_share) ?? 0;
}

type CorpusTab = "works" | "recent" | "collaborators" | "topics";
const CORPUS_TABS: { key: CorpusTab; label: string }[] = [
  { key: "works", label: "Most cited works" },
  { key: "recent", label: "Most recent works" },
  { key: "collaborators", label: "Top collaborators" },
  { key: "topics", label: "Top topics" },
];
/** How each list is ranked, shown when hovering the selector. */
const CORPUS_TAB_HELP: Record<CorpusTab, string> = {
  works: "Ranked using OpenAlex records: citation counts, then newer years.",
  recent: "Ranked using OpenAlex records: publication year, then citation counts.",
  collaborators:
    "Researchers in Alice ranked by shared papers in the quantum corpus. This is not the researcher’s complete collaboration network.",
  topics: "Top topics from the OpenAlex author profile, in the order supplied by the dataset.",
};
const LIST_SIZE = 5;
// Remembered across people: the panel remounts per person, and hopping collaborator to collaborator should keep
// the Top collaborators tab open.
let lastCorpusTab: CorpusTab = "works";

/** Small switchable list under "Example corpus works": most cited works, top collaborators, top OpenAlex topics. */
function CorpusList({ person }: { person: Person }) {
  const { state, dispatch } = useAppState();
  const { collaborations, peopleById } = useContext(DetailContext);
  const focus = useContext(PaperFocusContext);
  const [tab, setTabState] = useState<CorpusTab>(() => (takePendingUi("corpusTab") as CorpusTab | undefined) ?? lastCorpusTab);
  useEffect(() => registerUiState(() => ({ corpusTab: tab })), [tab]);
  const setTab = (t: CorpusTab) => {
    lastCorpusTab = t;
    setTabState(t);
  };
  const [papers, setPapers] = useState<PersonPaper[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if ((tab !== "works" && tab !== "recent") || papers || failed) return;
    let alive = true;
    fetchPersonPapers(person.id)
      .then((p) => alive && setPapers(p))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [tab, papers, failed, person.id]);

  // never leave a paper lit in the 3D view when the list goes away or changes
  useEffect(() => () => focus.hover(null), [focus, tab, person.id]);

  const topWorks = useMemo(() => {
    if (!papers) return null;
    const byCitations = (a: PersonPaper, b: PersonPaper) => b.citations - a.citations;
    const sorted = [...papers].sort(tab === "recent" ? (a, b) => b.year - a.year || byCitations(a, b) : byCitations);
    return sorted.slice(0, LIST_SIZE);
  }, [papers, tab]);
  const coauthors = useMemo(
    () =>
      (collaborations?.[person.id]?.top_coauthors ?? [])
        .filter((c) => c.id !== person.id && c.name !== person.name)
        .slice(0, LIST_SIZE),
    [collaborations, person.id, person.name],
  );
  const topics = (person.topics ?? (person.topic ? [person.topic] : [])).slice(0, LIST_SIZE);

  // Leave the explorer modal (if open), switch to the collaborator's scope, and pin them: the table scrolls to
  // their row, the map views highlight them.
  function goTo(id: string) {
    const target = peopleById.get(id);
    if (!target) return;
    departWithHistory(state); // Back returns to this researcher, with the list as it is
    lastCorpusTab = "collaborators"; // the next person's panel opens on collaborators
    if (target.university !== state.scope) dispatch({ type: "SET_SCOPE", scope: target.university });
    // FOCUS_PERSON also closes the explorer modal and pins; the scatter map then zooms to the person
    dispatch({ type: "FOCUS_PERSON", id });
    if (state.mapMode === "list" || state.mapMode === "geo" || state.mapMode === "taxonomy") {
      dispatch({ type: "FOCUS_PERSON", id: null }); // no scatter map to consume the request
    }
  }

  let body;
  if (tab === "works" || tab === "recent") {
    if (failed) body = <div className="detail-empty">Could not load works</div>;
    else if (!topWorks) body = <div className="detail-empty">Loading…</div>;
    else if (!topWorks.length) body = <div className="detail-empty">No works available</div>;
    else
      body = (
        <ul className="detail-works-list">
          {topWorks.map((w) => (
            <li key={w.wid} onMouseEnter={() => focus.hover(w.wid)} onMouseLeave={() => focus.hover(null)}>
              <button type="button" className="detail-work-link detail-link-btn" onClick={() => focus.select(w.wid)}>
                <RichTitle text={w.title} />
              </button>
              <span className="detail-work-meta">
                {w.year} · {w.citations.toLocaleString()} {w.citations === 1 ? "citation" : "citations"}
              </span>
            </li>
          ))}
        </ul>
      );
  } else if (tab === "collaborators") {
    body = coauthors.length ? (
      <ul className="detail-works-list">
        {coauthors.map((c) => (
          <li key={c.id}>
            {peopleById.has(c.id) ? (
              <button type="button" className="detail-work-link detail-link-btn" onClick={() => goTo(c.id)}>
                {c.name}
              </button>
            ) : (
              c.name
            )}
            <span className="detail-work-meta">{c.papers} shared papers</span>
          </li>
        ))}
      </ul>
    ) : (
      <div className="detail-empty">No collaborators available</div>
    );
  } else {
    body = topics.length ? (
      <ul className="detail-works-list">
        {topics.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    ) : (
      <div className="detail-empty">No topics available</div>
    );
  }

  return (
    <>
      <select
        className="detail-select"
        value={tab}
        onChange={(e) => setTab(e.target.value as CorpusTab)}
        aria-label="What to list for this researcher"
        title={CORPUS_TAB_HELP[tab]}
      >
        {CORPUS_TABS.map((t) => (
          <option key={t.key} value={t.key}>
            {t.label}
          </option>
        ))}
      </select>
      {body}
    </>
  );
}

export function PersonDetail({ person, onExplore }: { person: Person; onExplore?: () => void }) {
  const dom = dominantDomainOf(person);
  const hasYearly = person.yearly && Object.keys(person.yearly).length >= 2;
  return (
    <div className="detail-panel">
      <div className="detail-col">
        <div className="detail-section-label">
          Metrics from OpenAlex
          {person.id && (
            <a className="detail-ext-link" href={person.id} target="_blank" rel="noopener noreferrer">
              ↗
            </a>
          )}
        </div>
        <div className="detail-line">
          <span>Global h-index</span>
          <b>{person.global_h_index ?? "Not available"}</b>
        </div>
        <div className="detail-line">
          <span>Total works</span>
          <b>{person.total_papers}</b>
        </div>
        {person.current_institution && (
          <div className="detail-line">
            <span>Current institution</span>
            <b>
              {person.current_institution.name}
              {person.current_institution.country ? ` · ${person.current_institution.country}` : ""}
            </b>
          </div>
        )}
        <div className="detail-line">
          <span>Active years</span>
          <b>
            {person.first_year ?? "?"}–{person.last_year ?? "?"}
          </b>
        </div>

        {onExplore && (
          <button type="button" className="detail-explore-btn" onClick={onExplore}>
            See details
          </button>
        )}

        <div className="detail-section-label">Alice’s interpretation</div>
        {person.topic && <div className="detail-topic">{person.topic}</div>}
        <div className="detail-line">
          <MetricHelp
            label="Corpus h-index"
            explanation="The largest number h for which h of this researcher’s corpus papers have at least h citations each, using OpenAlex citation counts."
          />
          <b>{person.quantum_h_index ?? person.h_index ?? "?"}</b>
        </div>
        <div className="detail-line">
          <MetricHelp
            label="Works in corpus"
            explanation="The number of this researcher’s works included in Alice’s quantum corpus, based on Alice’s quantum classification."
          />
          <b>{person.quantum_papers}</b>
        </div>
        <div className="detail-line">
          <MetricHelp
            label="Domain profile"
            explanation="The strongest domain in Alice’s modelled profile. We average paper-level domain scores, exclude ‘Other’, and rescale Sensing, Communication and Computing to total 100%."
          />
          <b>{dom ? `${DOMAIN_LABELS[dom]} ${Math.round(shareOf(person, dom) * 100)}%` : "—"}</b>
        </div>
        {hasYearly && (
          <YearlyChart yearly={person.yearly!} />
        )}
      </div>
      <div className="detail-col">
        <CorpusList person={person} />
      </div>
    </div>
  );
}

function valueOf(p: Person, key: SortKey): string | number {
  switch (key) {
    case "quantum_h_index":
      return p.quantum_h_index ?? p.h_index ?? -1;
    case "global_h_index":
      return p.global_h_index ?? -1;
    case "quantum_papers":
      return p.quantum_papers ?? 0;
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

export default function TableView({ people }: TableViewProps) {
  const { state, dispatch } = useAppState();
  // The list is the scope panel opened out: arriving from a view, it grows from
  // where the panel stood (a clip, so nothing inside is stretched).
  const panelRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const from = takePanelRect();
    const el = panelRef.current;
    if (!from || !el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const to = el.getBoundingClientRect();
    const inset = (r: DOMRect) =>
      `inset(${Math.max(0, r.top - to.top)}px ${Math.max(0, to.right - r.right)}px ${Math.max(0, to.bottom - r.bottom)}px ${Math.max(0, r.left - to.left)}px round 12px)`;
    el.animate([{ clipPath: inset(from) }, { clipPath: "inset(0px 0px 0px 0px round 14px)" }], {
      duration: 560,
      easing: "cubic-bezier(0.22, 0.7, 0.25, 1)",
    });
  }, []);
  // Put back by the browser's Back/Forward: start from the list as it was left.
  const [restored] = useState(() => takePendingUi("list"));
  const [search, setSearch] = useState(restored?.search ?? "");
  // Back/Forward restores the list as it was left; otherwise it opens in the panel's order.
  const personLevel = !isGeoScope(state.scope);
  const [initialSort] = useState<ListSort>(() =>
    restored?.sortKey
      ? { key: restored.sortKey as SortKey, dir: (restored.sortDir as "asc" | "desc" | undefined) ?? "desc" }
      : (listSortFor(personLevel ? state.personSort : state.placeSort) ?? { key: "quantum_papers", dir: "desc" }),
  );
  const [sortKey, setSortKey] = useState<SortKey>(initialSort.key);
  const [sortDir, setSortDir] = useState<"asc" | "desc">(initialSort.dir);
  const [page, setPage] = useState(restored?.page ?? 0);
  useEffect(
    () =>
      registerUiState(() => ({
        list: { search, sortKey, sortDir, page, scrollTop: document.querySelector<HTMLElement>(".table-scroll")?.scrollTop ?? 0 },
      })),
    [search, sortKey, sortDir, page],
  );
  // The exact scroll position comes back too, once the opened row has settled.
  const keepScroll = useRef(restored != null);
  useLayoutEffect(() => {
    if (!restored) return;
    const apply = () => {
      const box = document.querySelector<HTMLElement>(".table-scroll");
      if (box) box.scrollTop = restored.scrollTop;
    };
    apply();
    const timer = window.setTimeout(apply, 320);
    return () => window.clearTimeout(timer);
  }, [restored]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const rows = needle ? people.filter((person) => matchesPersonSearch(person, needle)) : people;
    const sorted = [...rows].sort((a, b) => {
      const va = valueOf(a, sortKey);
      const vb = valueOf(b, sortKey);
      if (typeof va === "number" && typeof vb === "number") return va - vb;
      return String(va).localeCompare(String(vb));
    });
    if (sortDir === "desc") sorted.reverse();
    return sorted;
  }, [people, search, sortKey, sortDir]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const clampedPage = Math.min(page, pageCount - 1);
  const pageRows = filtered.slice(clampedPage * PAGE_SIZE, clampedPage * PAGE_SIZE + PAGE_SIZE);
  const rangeStart = filtered.length === 0 ? 0 : clampedPage * PAGE_SIZE + 1;
  const rangeEnd = Math.min(filtered.length, clampedPage * PAGE_SIZE + PAGE_SIZE);

  // Opening someone the list isn't showing, because the search hides them or they are on another page,
  // reveals them first: a search that excludes them is cleared (one that matches them is kept) and the
  // list moves to their page.
  const revealed = useRef<string | null>(null);
  useEffect(() => {
    const id = state.pinnedPersonId;
    if (!id) {
      revealed.current = null;
      return;
    }
    if (revealed.current === id) return;
    if (keepScroll.current) {
      revealed.current = id; // put back by Back/Forward: the list is already as it was
      return;
    }
    const index = filtered.findIndex((p) => p.id === id);
    if (index === -1) {
      if (search) setSearch(""); // the search hides them: clear it, and this runs again with the full list
      else revealed.current = id; // not in this list at all
      return;
    }
    revealed.current = id;
    setPage(Math.floor(index / PAGE_SIZE));
  }, [state.pinnedPersonId, filtered, search]);

  // Bring a freshly opened row to the top of the table, just under the sticky header, so the whole view is on
  // screen. The previously opened row collapses over ~0.28s and shifts everything below it, so the scroll is
  // aligned again once that has finished. It also runs when the row first appears after being revealed.
  const pinnedVisible = pageRows.some((p) => p.id === state.pinnedPersonId);
  useEffect(() => {
    if (!state.pinnedPersonId || !pinnedVisible) return;
    if (keepScroll.current) {
      keepScroll.current = false; // the page was put back as it was; leave the scroll where it came back to
      return;
    }
    const id = state.pinnedPersonId;
    const align = () => {
      const row = document.querySelector<HTMLElement>(`[data-person-row="${CSS.escape(id)}"]`);
      const box = row?.closest<HTMLElement>(".table-scroll");
      if (!row || !box) return;
      const head = box.querySelector("thead")?.getBoundingClientRect().height ?? 0;
      const top = row.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - head;
      box.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    };
    align();
    const t = window.setTimeout(align, 320);
    return () => window.clearTimeout(t);
  }, [state.pinnedPersonId, pinnedVisible]);

  function toggleSort(key: SortKey) {
    // A new column starts the way the panel reads it (names A–Z, figures highest first).
    const next: ListSort =
      key === sortKey ? { key, dir: sortDir === "asc" ? "desc" : "asc" } : { key, dir: key === "name" ? "asc" : "desc" };
    setSortKey(next.key);
    setSortDir(next.dir);
    setPage(0);
    const panelSort = panelSortFor(next);
    if (panelSort) {
      if (personLevel) dispatch({ type: "SET_PERSON_SORT", sort: panelSort });
      else dispatch({ type: "SET_PLACE_SORT", sort: panelSort });
    }
  }

  return (
    <div className="table-overlay">
      <div className="table-panel glass-panel" ref={panelRef}>
        <div className="table-toolbar">
          <input
            type="text"
            placeholder="Search name, institution, topic…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
          />
          <span className="table-count">{filtered.length.toLocaleString()} people</span>
          <div className="table-pager">
            <button type="button" disabled={clampedPage === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>
              ‹
            </button>
            <span className="page-label">
              {rangeStart}–{rangeEnd} of {filtered.length} · page {clampedPage + 1} of {pageCount}
            </span>
            <button
              type="button"
              disabled={clampedPage >= pageCount - 1}
              onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
            >
              ›
            </button>
          </div>
        </div>
        <div className="table-scroll">
          <table className="people-table">
            <thead>
              <tr>
                {COLUMNS.map((col) => (
                  <th key={col.key} onClick={() => toggleSort(col.key)}>
                    {col.label}
                    {sortKey === col.key && <span className="sort-arrow">{sortDir === "asc" ? " ▲" : " ▼"}</span>}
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
                      className={expanded ? "pinned-row" : ""}
                      data-person-row={p.id}
                      onClick={() => dispatch({ type: "SET_PINNED", id: expanded ? null : p.id })}
                    >
                      <td>{p.name}</td>
                      <td>{studyInstitutionName(p.institution)}</td>
                      <td>{p.quantum_h_index ?? p.h_index ?? "—"}</td>
                      <td>{p.quantum_papers}</td>
                    </tr>
                    <tr className="detail-row">
                      <td colSpan={COLUMNS.length}>
                        <div className={"detail-collapse" + (expanded ? " expanded" : "")}>
                          <div className="detail-collapse-inner">
                            {expanded && (
                              <Suspense fallback={<div className="detail-empty">Loading…</div>}>
                                <PersonExplorer
                                  key={p.id}
                                  embedded
                                  person={p}
                                  detail={<PersonDetail person={p} />}
                                  onClose={() => dispatch({ type: "SET_PINNED", id: null })}
                                />
                              </Suspense>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
