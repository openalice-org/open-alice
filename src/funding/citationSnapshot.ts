import type { CitationSnapshot } from "./projectCitations";

let pending: Promise<CitationSnapshot> | undefined;
export function loadSnapshot() {
  pending ??= fetch(import.meta.env.BASE_URL + "data/funding/project-citations.json")
    .then(async response => {
      if (!response.ok) throw new Error("Missing citation data");
      return await response.json() as CitationSnapshot;
    }).catch(error => { pending = undefined; throw error; });
  return pending;
}
