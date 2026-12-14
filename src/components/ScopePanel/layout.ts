// Where the scope panel sits, shared with the views that keep their content
// clear of it (the Disciplines wheel, pinned cards, camera fits).
export const PANEL_WIDTH = 300;
export const PANEL_RIGHT = 32;
/** Folded, the panel is a title-only tab in the top-right corner, under the cog. */
export const PANEL_FOLDED_TOP = 96;
const GAP = 16;

/** Horizontal space the panel takes from the right edge of the canvas. Folded, it takes none. */
export function panelReserve(minimized: boolean): number {
  return minimized ? 0 : PANEL_WIDTH + PANEL_RIGHT + GAP;
}
