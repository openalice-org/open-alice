import { Component, createRef, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  enabled: boolean;
  period: string;
  sort: string;
  contextKey: string;
}
interface RowSnapshot {
  rect: DOMRect;
  opacity: string;
  ghost: HTMLElement | null;
}
type Snapshot = Map<string, RowSnapshot> | null;
const DURATION = 560;
const EASING = "cubic-bezier(.22,.7,.25,1)";

/** Capture the old DOM before a period or sort change, then move
 * surviving rows from those positions. Only visible exits need ghost copies. */
export default class AnimatedRosterList extends Component<Props, Record<string, never>, Snapshot> {
  private list = createRef<HTMLDivElement>();
  private animations: Animation[] = [];
  private overlay: HTMLDivElement | null = null;

  getSnapshotBeforeUpdate(previous: Props): Snapshot {
    const list = this.list.current;
    if (!list || !this.props.enabled || !previous.enabled
      || (previous.period === this.props.period && previous.sort === this.props.sort)
      || previous.contextKey !== this.props.contextKey
      || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
    const bounds = list.getBoundingClientRect();
    const rows = new Map<string, RowSnapshot>();
    list.querySelectorAll<HTMLElement>("[data-roster-id]").forEach(row => {
      const rect = row.getBoundingClientRect();
      const visible = rect.bottom > bounds.top && rect.top < bounds.bottom;
      rows.set(row.dataset.rosterId!, {
        rect,
        opacity: getComputedStyle(row).opacity,
        ghost: visible ? row.cloneNode(true) as HTMLElement : null,
      });
    });
    return rows;
  }

  componentDidUpdate(previous: Props, _state: Record<string, never>, snapshot: Snapshot) {
    if (!this.props.enabled || previous.contextKey !== this.props.contextKey) this.stop();
    if (!snapshot) return;
    this.stop();
    const list = this.list.current;
    if (!list) return;
    const bounds = list.getBoundingClientRect();
    const overlay = document.createElement("div");
    overlay.className = "tax-roster-exits";
    overlay.setAttribute("aria-hidden", "true");
    overlay.inert = true;
    Object.assign(overlay.style, {
      position: "fixed", left: `${bounds.left}px`, top: `${bounds.top}px`,
      width: `${bounds.width}px`, height: `${bounds.height}px`,
      overflow: "hidden", pointerEvents: "none", zIndex: "21",
    });
    document.body.appendChild(overlay);
    this.overlay = overlay;
    list.dataset.reordering = "true";
    const currentIds = new Set<string>();
    const animate = (element: HTMLElement, frames: Keyframe[]) => {
      this.animations.push(element.animate(frames, { duration: DURATION, easing: EASING }));
    };
    list.querySelectorAll<HTMLElement>("[data-roster-id]").forEach(row => {
      const id = row.dataset.rosterId!;
      currentIds.add(id);
      const rect = row.getBoundingClientRect();
      const old = snapshot.get(id);
      if ((rect.bottom <= bounds.top || rect.top >= bounds.bottom) && !old?.ghost) return;
      if (old?.ghost) {
        const dy = old.rect.top - rect.top;
        animate(row, [
          { transform: `translateY(${dy}px)`, opacity: old.opacity },
          { transform: "translateY(0)", opacity: 1 },
        ]);
      } else {
        animate(row, [
          { transform: "translateY(8px)", opacity: 0 },
          { transform: "translateY(0)", opacity: 1 },
        ]);
      }
    });
    snapshot.forEach((old, id) => {
      if (currentIds.has(id) || !old.ghost) return;
      const ghost = old.ghost;
      ghost.removeAttribute("data-roster-id");
      ghost.classList.remove("active");
      Object.assign(ghost.style, {
        position: "absolute", left: `${old.rect.left - bounds.left}px`,
        top: `${old.rect.top - bounds.top}px`, width: `${old.rect.width}px`,
        height: `${old.rect.height}px`, margin: "0",
      });
      overlay.appendChild(ghost);
      animate(ghost, [
        { opacity: old.opacity, transform: "translateY(0)" },
        { opacity: 0, transform: "translateY(-6px)" },
      ]);
    });
    void Promise.allSettled(this.animations.map(animation => animation.finished)).then(() => {
      if (this.overlay === overlay) this.stop();
    });
  }

  componentWillUnmount() { this.stop(); }

  private stop() {
    this.animations.forEach(animation => animation.cancel());
    this.animations = [];
    this.overlay?.remove();
    this.overlay = null;
    if (this.list.current) delete this.list.current.dataset.reordering;
  }

  render() {
    return <div ref={this.list} className="tax-roster-list">{this.props.children}</div>;
  }
}
