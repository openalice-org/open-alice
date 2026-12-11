import { useEffect } from "react";

const panels = ".tax-roster, .geo-aid-panel, .scatter-panel";
const overlays = ".tooltip, .geo-hover-card, .menu, .config-buttons, .inst-menu, .patents-overlay, .study-person-explorer";

/** Follow rendered geometry, including camera motion and the panel's docking animation. */
export function usePanelOcclusion() {
  useEffect(() => {
    let frame = 0;
    let panelNodes: HTMLElement[] = [];
    let overlayNodes: HTMLElement[] = [];

    const measure = () => {
      frame = 0;
      const foreground = overlayNodes.flatMap((node) => {
        const style = getComputedStyle(node);
        const rect = node.getBoundingClientRect();
        return style.visibility !== "hidden" && Number(style.opacity) > 0 && rect.width > 0 && rect.height > 0
          ? [{ node, rect }] : [];
      });
      for (const panel of panelNodes) {
        const bounds = panel.getBoundingClientRect();
        const covered = bounds.width > 0 && bounds.height > 0 && foreground.some(({ node, rect }) =>
          !panel.contains(node) && rect.left < bounds.right && rect.right > bounds.left &&
          rect.top < bounds.bottom && rect.bottom > bounds.top);
        if (covered !== panel.hasAttribute("data-covered")) panel.toggleAttribute("data-covered", covered);
      }
      // Only track frames while a foreground surface exists; no idle animation loop.
      if (panelNodes.length && overlayNodes.length) frame = requestAnimationFrame(measure);
    };
    const refresh = () => {
      panelNodes = Array.from(document.querySelectorAll<HTMLElement>(panels));
      overlayNodes = Array.from(document.querySelectorAll<HTMLElement>(overlays));
      if (!frame) frame = requestAnimationFrame(measure);
    };
    const observer = new MutationObserver(refresh);
    observer.observe(document.body, { childList: true, subtree: true });
    refresh();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      panelNodes.forEach((panel) => panel.removeAttribute("data-covered"));
    };
  }, []);
}
