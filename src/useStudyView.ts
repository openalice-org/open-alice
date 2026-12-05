import { useSyncExternalStore } from "react";

function subscribe(onChange: () => void) {
  window.addEventListener("study-view-change", onChange);
  return () => window.removeEventListener("study-view-change", onChange);
}
export function useStudyView() {
  return useSyncExternalStore(subscribe, () => document.documentElement.dataset.studyView === "sketch", () => false);
}
