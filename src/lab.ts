import "./CountryStudy.css";
import "./LabelStudy.css";

// Change only presentation; keep the map, data, selection and controls mounted.
const buttons = document.querySelectorAll<HTMLButtonElement>(".study-switch [data-view]");
function showView(view: string | null) {
  const selected = view === "sketch" ? "sketch" : "current";
  document.documentElement.dataset.studyView = selected;
  window.dispatchEvent(new Event("study-view-change"));
  buttons.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.view === selected)));
}
showView(new URL(location.href).searchParams.get("view"));
buttons.forEach(button => button.addEventListener("click", () => {
  const url = new URL(location.href);
  url.searchParams.set("view", button.dataset.view!);
  history.replaceState(null, "", url);
  showView(button.dataset.view!);
}));
window.addEventListener("popstate", () => showView(new URL(location.href).searchParams.get("view")));
