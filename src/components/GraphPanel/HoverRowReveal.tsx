import { useEffect, type RefObject } from "react";

/** Mounted with the hosted list, so its DOM exists before a graph hover reveals a row. */
export default function HoverRowReveal({ listRef, rowId, enabled, orderKey }: {
  listRef: RefObject<HTMLDivElement | null>; rowId: string | null; enabled: boolean; orderKey: string;
}) {
  useEffect(() => {
    const list = listRef.current;
    if (!enabled || !rowId || !list || list.clientHeight === 0) return;
    const row = [...list.querySelectorAll<HTMLElement>("[data-row-id]")].find(node => node.dataset.rowId === rowId);
    if (!row) return;
    const viewport = list.getBoundingClientRect();
    const rect = row.getBoundingClientRect();
    const top = viewport.top + list.clientTop;
    const bottom = top + list.clientHeight;
    const delta = rect.top < top ? rect.top - top : rect.bottom > bottom ? rect.bottom - bottom : 0;
    if (!delta) return;
    list.scrollTo({ top: list.scrollTop + delta, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    // Leaving or changing the inspected node cancels the previous scroll target.
    return () => list.scrollTo({ top: list.scrollTop, behavior: "instant" });
  }, [listRef, rowId, enabled, orderKey]);
  return null;
}
