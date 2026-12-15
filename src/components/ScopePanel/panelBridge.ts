// The list opens out of the panel: the panel leaves its last on-screen box here
// for the list to grow from.
let lastPanelRect: DOMRect | null = null;
export function rememberPanelRect(rect: DOMRect | null): void {
  lastPanelRect = rect;
}
export function takePanelRect(): DOMRect | null {
  const rect = lastPanelRect;
  lastPanelRect = null;
  return rect;
}

// A card in front of the panel (Geo's university hover card) softens the panel
// underneath. The panel lives in App, so views reach it through these.
const panelElement = () => document.querySelector<HTMLElement>(".scope-panel");
export const scopePanelRef = {
  get current(): HTMLDivElement | null {
    return panelElement() as HTMLDivElement | null;
  },
};
export function setPanelObscured(obscured: boolean): void {
  const panel = panelElement();
  if (!panel) return;
  if (obscured) panel.dataset.obscured = "";
  else delete panel.dataset.obscured;
}
