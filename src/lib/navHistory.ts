// Browser Back/Forward for researcher links. Each time the user follows a link
// from one researcher to another, the page they leave is kept: the app's state
// plus the small bits of screen state that live inside components (the list's
// search, sort, page and scroll, and the reading choice). Back and Forward then
// put that page back, as the browser's own history would.
import type { AppState } from "../state/AppState";

/** Screen state held by components rather than by the app state. */
export interface UiSnapshot {
  list?: { search: string; sortKey: string; sortDir: string; page: number; scrollTop: number };
  corpusTab?: string;
}

interface Entry {
  app: AppState;
  ui: UiSnapshot;
}

const STATE_KEY = "aliceNav";
const entries = new Map<string, Entry>();
const readers = new Set<() => UiSnapshot>();
let pendingUi: UiSnapshot | null = null;

const newId = () => Math.random().toString(36).slice(2);

function currentIdFromHistory(): string {
  const existing = (window.history.state as Record<string, unknown> | null)?.[STATE_KEY];
  if (typeof existing === "string") return existing;
  const id = newId();
  window.history.replaceState({ ...(window.history.state ?? {}), [STATE_KEY]: id }, "");
  return id;
}

let currentId = typeof window === "undefined" ? "" : currentIdFromHistory();

/** A component offers its own screen state to be kept with the page. */
export function registerUiState(read: () => UiSnapshot): () => void {
  readers.add(read);
  return () => {
    readers.delete(read);
  };
}

function collectUi(): UiSnapshot {
  return [...readers].reduce<UiSnapshot>((all, read) => ({ ...all, ...read() }), {});
}

/** Screen state waiting to be picked up by the component that owns it; each part is handed out once. */
export function takePendingUi<K extends keyof UiSnapshot>(key: K): UiSnapshot[K] | undefined {
  const value = pendingUi?.[key];
  if (pendingUi) delete pendingUi[key];
  return value;
}

/** Call just before following a link that replaces the current researcher: it gets a history entry of its own. */
export function departWithHistory(app: AppState): void {
  entries.set(currentId, { app, ui: collectUi() });
  currentId = newId();
  window.history.pushState({ ...(window.history.state ?? {}), [STATE_KEY]: currentId }, "");
}

/** Back or Forward: keep the page being left, and return the page being entered (if we hold it). */
export function enterHistoryEntry(state: unknown, leaving: AppState): AppState | null {
  const id = (state as Record<string, unknown> | null)?.[STATE_KEY];
  if (typeof id !== "string") return null;
  entries.set(currentId, { app: leaving, ui: collectUi() });
  currentId = id;
  const entry = entries.get(id);
  if (!entry) return null;
  pendingUi = { ...entry.ui };
  return entry.app;
}
