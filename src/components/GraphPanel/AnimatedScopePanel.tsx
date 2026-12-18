import { Component, createRef, type CSSProperties, type ReactNode, type RefObject } from "react";

export interface ScopePanelProps {
  children: ReactNode;
  style?: CSSProperties;
  enabled: boolean;
  scope: string;
  depth: number;
  className: string;
  contentSelector: string;
  populationKey?: string;
  bodySelector?: string;
  panelRef?: RefObject<HTMLDivElement | null>;
  obscured?: boolean;
  animateHeight?: boolean;
  ariaLabel?: string;
  simple?: boolean;
  viewKey: string;
  waiting?: boolean;
}
type Props = ScopePanelProps;
interface Snapshot { rect: DOMRect; listRect: DOMRect; ghost: HTMLElement; opacity: string; rows?: Map<string,DOMRect> }
const EASING = "cubic-bezier(.4,0,.2,1)";
const DURATION = 520;

/** Keep the card's frame continuous when navigating between roster levels.
 * Period/sort reordering remains independent of scope navigation. */
export default class AnimatedScopePanel extends Component<Props, Record<string, never>, Snapshot | null> {
  private panel = createRef<HTMLDivElement>();
  private animations: Animation[] = [];
  private ghost: HTMLElement | null = null;
  private viewScroll: number | null = null;
  private viewFrom: DOMRect | null = null;
  private viewAnimations: Animation[] = [];
  private contextGhosts: HTMLElement[] = [];
  private graphFrom: { rect: DOMRect; listTop: number; sortTop: number; extras: { node: HTMLElement; rect: DOMRect }[] } | null = null;

  private fitCountryPanel = () => {
    const panel = this.panel.current;
    if (!panel) return;
    panel.removeAttribute("data-country-overflow");
    if (!this.props.enabled || !this.props.scope.startsWith("country:")) {
      panel.style.top = "";
      return;
    }
    // Keep every university visible where the viewport allows it. Lift a tall
    // country panel before falling back to scrolling on genuinely short screens.
    if (panel.offsetHeight > window.innerHeight - 112) panel.dataset.countryOverflow = "true";
    const anchor = parseFloat(getComputedStyle(panel).getPropertyValue("--geographic-panel-top")) || 106;
    panel.style.top = `${Math.max(88, Math.min(anchor, window.innerHeight - panel.offsetHeight - 24))}px`;
  };

  componentDidMount() {
    this.fitCountryPanel();
    window.addEventListener("resize", this.fitCountryPanel);
  }

  private stopViewMotion() {
    this.viewAnimations.forEach(animation => animation.cancel());
    this.viewAnimations = [];
    this.contextGhosts.forEach(node => node.remove());
    this.contextGhosts = [];
    if (this.panel.current) delete this.panel.current.dataset.viewTransition;
  }

  private animateViewChange() {
    const panel = this.panel.current;
    const from = this.viewFrom;
    this.viewFrom = null;
    this.stopViewMotion();
    if (!panel || !from || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const to = panel.getBoundingClientRect();
    if (!to.width || !to.height || !from.width || !from.height) return;
    panel.dataset.viewTransition = "true";
    const frame = panel.animate([
      { translate: `${from.left - to.left}px ${from.top - to.top}px`, scale: `${from.width / to.width} ${from.height / to.height}`, transformOrigin: "top left" },
      { translate: "0 0", scale: "1 1", transformOrigin: "top left" },
    ], { duration: 560, easing: "cubic-bezier(.22,.7,.25,1)" });
    this.viewAnimations.push(frame);
    // Reveal the new content after most of the expansion, avoiding stretched text.
    for (const child of Array.from(panel.children)) {
      this.viewAnimations.push(child.animate([{ opacity: 0 }, { opacity: 1 }],
        { duration: 220, delay: 240, fill: "backwards", easing: "ease-out" }));
    }
    void frame.finished.then(() => {
      if (this.viewAnimations.includes(frame)) { this.stopViewMotion(); this.fitCountryPanel(); }
    }).catch(() => {});
  }

  private animateGraphViewChange() {
    const from = this.graphFrom;
    this.graphFrom = null;
    const panel = this.panel.current;
    if (!from || !panel || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const to = panel.getBoundingClientRect();
    const list = panel.querySelector<HTMLElement>(this.props.contentSelector);
    const sort = panel.querySelector<HTMLElement>(".aid-sort,.tax-roster-sort,.scatter-panel-sort");
    const listDelta = list ? from.listTop - (list.getBoundingClientRect().top - to.top) : 0;
    if (Math.abs(from.rect.height - to.height) < 1 && Math.abs(from.rect.top - to.top) < 1 && Math.abs(listDelta) < 1) return;
    const options = { duration: DURATION, easing: EASING };
    panel.dataset.viewTransition = "true";
    const frame = panel.animate([{ height: `${from.rect.height}px`, top: `${from.rect.top}px` }, { height: `${to.height}px`, top: `${to.top}px` }], options);
    this.viewAnimations.push(frame);
    for (const [node, delta] of [[list, listDelta], [sort, sort ? from.sortTop - (sort.getBoundingClientRect().top - to.top) : 0]] as const) {
      if (node) this.viewAnimations.push(node.animate([{ transform: `translateY(${delta}px)` }, { transform: "translateY(0)" }], options));
    }
    for (const extra of from.extras) {
      const ghost = extra.node;
      ghost.classList.add("graph-panel-context-exit");
      ghost.inert = true;
      ghost.setAttribute("aria-hidden", "true");
      Object.assign(ghost.style, { position: "absolute", left: `${extra.rect.left - from.rect.left - 1}px`, top: `${extra.rect.top - from.rect.top - 1}px`, width: `${extra.rect.width}px`, height: `${extra.rect.height}px`, boxSizing: "border-box", pointerEvents: "none" });
      panel.appendChild(ghost);
      this.contextGhosts.push(ghost);
      this.viewAnimations.push(ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: "forwards" }));
    }
    for (const extra of panel.querySelectorAll<HTMLElement>(".aid-panel-body > .aid-comparison,.aid-panel-body > .aid-overview")) {
      this.viewAnimations.push(extra.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, delay: 180, fill: "backwards" }));
    }
    void frame.finished.then(() => {
      if (this.viewAnimations.includes(frame)) { this.stopViewMotion(); this.fitCountryPanel(); }
    }).catch(() => {});
  }

  getSnapshotBeforeUpdate(previous: Props): Snapshot | null {
    const panel = this.panel.current;
    if (previous.viewKey !== this.props.viewKey) {
      if (previous.viewKey === "list" || this.props.viewKey === "list") this.viewFrom = panel?.getBoundingClientRect() ?? null;
      else if (panel && previous.scope === this.props.scope && previous.enabled && this.props.enabled) {
        const rect = panel.getBoundingClientRect();
        this.graphFrom = {
          rect,
          listTop: (panel.querySelector(previous.contentSelector)?.getBoundingClientRect().top ?? rect.top) - rect.top,
          sortTop: (panel.querySelector(".aid-sort,.tax-roster-sort,.scatter-panel-sort")?.getBoundingClientRect().top ?? rect.top) - rect.top,
          extras: [...panel.querySelectorAll<HTMLElement>(".aid-panel-body > .aid-comparison,.aid-panel-body > .aid-overview")].map(node => ({ node: node.cloneNode(true) as HTMLElement, rect: node.getBoundingClientRect() })),
        };
      }
      this.viewScroll = previous.scope === this.props.scope
        && previous.viewKey !== "list" && this.props.viewKey !== "list"
        ? panel?.querySelector<HTMLElement>(previous.contentSelector)?.scrollTop ?? 0 : null;
      if (previous.scope === this.props.scope || previous.viewKey === "list" || this.props.viewKey === "list") return null;
    }
    const populationChanged = previous.populationKey !== this.props.populationKey && previous.scope === this.props.scope;
    if (!panel || !this.props.enabled || !previous.enabled || (previous.scope === this.props.scope && !populationChanged)
      || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
    const rect = panel.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const sourceList = panel.querySelector<HTMLElement>(previous.viewKey !== this.props.viewKey ? previous.bodySelector ?? previous.contentSelector : previous.contentSelector);
    if (!sourceList) return null;
    const listRect = sourceList.getBoundingClientRect();
    const ghost = sourceList.cloneNode(true) as HTMLElement;
    const sourceRows = [...sourceList.children];
    [...ghost.children].forEach((child, index) => {
      const row = sourceRows[index]?.getBoundingClientRect();
      if (row && (row.bottom <= listRect.top || row.top >= listRect.bottom)) (child as HTMLElement).style.visibility = "hidden";
    });
    ghost.dataset.exitScrollTop = String(sourceList.scrollTop);
    ghost.querySelectorAll("[id]").forEach(node => node.removeAttribute("id"));
    ghost.querySelectorAll(".active").forEach(node => node.classList.remove("active"));
    return { rect, listRect, ghost, opacity: getComputedStyle(sourceList).opacity,
      rows:populationChanged ? new Map([...sourceList.querySelectorAll<HTMLElement>("[data-row-id]")].map(row=>[row.dataset.rowId!,row.getBoundingClientRect()])) : undefined };
  }

  componentDidUpdate(previous: Props, _state: Record<string, never>, snapshot: Snapshot | null) {
    // Inspection rerenders during a slide must not refit against its temporary height.
    if (!snapshot && (this.animations.length || this.viewAnimations.length) && this.props.enabled && previous.viewKey === this.props.viewKey && previous.scope === this.props.scope) return;
    if (snapshot) this.stop();
    if (snapshot || !this.props.enabled || previous.viewKey !== this.props.viewKey) this.stopViewMotion();
    if (this.panel.current) this.panel.current.style.height = "";
    this.fitCountryPanel();
    if (previous.viewKey !== this.props.viewKey && !snapshot) {
      this.stop();
      const list = this.panel.current?.querySelector<HTMLElement>(this.props.contentSelector);
      if (list && this.viewScroll !== null) list.scrollTop = this.viewScroll;
      this.viewScroll = null;
      if (this.graphFrom) this.animateGraphViewChange();
      else this.animateViewChange();
      return;
    }
    if (!this.props.enabled) { this.stop(); return; }
    if (!snapshot) return;
    this.stop();
    const panel = this.panel.current;
    if (!panel) return;
    const target = panel.getBoundingClientRect();
    const direction = this.props.depth >= previous.depth ? 1 : -1;
    const travel = Math.min(48, target.width * 0.16);
    const list = panel.querySelector<HTMLElement>(previous.viewKey !== this.props.viewKey ? this.props.bodySelector ?? this.props.contentSelector : this.props.contentSelector);
    const ghost = snapshot.ghost;
    ghost.classList.add("graph-panel-outgoing");
    ghost.classList.remove("glass-panel");
    ghost.inert = true;
    ghost.setAttribute("aria-hidden", "true");
    Object.assign(ghost.style, {
      position: "absolute", left: `${snapshot.listRect.left - snapshot.rect.left - 1}px`, top: `${snapshot.listRect.top - snapshot.rect.top - 1}px`, right: "auto", bottom: "auto",
      width: `${snapshot.listRect.width}px`, height: `${snapshot.listRect.height}px`, maxHeight: "none",
      transform: "none", margin: "0", background: "transparent", boxShadow: "none",
      backdropFilter: "none", border: "0", boxSizing: "border-box", pointerEvents: "none", overflow: "hidden",
    });
    panel.appendChild(ghost);
    this.ghost = ghost;
    ghost.scrollTop = Number(ghost.dataset.exitScrollTop ?? 0);
    panel.dataset.navigating = "true";
    if (this.props.animateHeight !== false) this.animations.push(panel.animate([
      { height: `${snapshot.rect.height}px`, top: `${snapshot.rect.top}px` }, { height: `${target.height}px`, top: `${target.top}px` },
    ], { duration: DURATION, easing: EASING }));
    if (snapshot.rows && list) {
      const liveRows = [...list.querySelectorAll<HTMLElement>("[data-row-id]")];
      const liveIds = new Set(liveRows.map(row=>row.dataset.rowId));
      ghost.querySelectorAll<HTMLElement>("[data-row-id]").forEach(row=>{
        if (liveIds.has(row.dataset.rowId)) row.style.visibility="hidden";
      });
      this.animations.push(ghost.animate([{opacity:snapshot.opacity},{opacity:0}],{duration:240,fill:"forwards"}));
      for (const row of liveRows) {
        const old = snapshot.rows.get(row.dataset.rowId!);
        const delta = old ? (old.top-snapshot.rect.top)-(row.getBoundingClientRect().top-target.top) : 0;
        this.animations.push(row.animate([
          {transform:`translateY(${delta}px)`,opacity:old ? 1 : 0},{transform:"translateY(0)",opacity:1},
        ],{duration:DURATION,easing:EASING}));
      }
      void Promise.allSettled(this.animations.map(animation=>animation.finished)).then(()=>{
        if (this.ghost===ghost) {this.stop();this.fitCountryPanel();}
      });
      return;
    }
    this.animations.push(ghost.animate([
      { opacity: snapshot.opacity, transform: "translateX(0)" },
      { opacity: 0, transform: `translateX(${-direction * travel}px)` },
    ], { duration: DURATION, easing: EASING, fill: "forwards" }));
    if (list) {
      this.animations.push(list.animate([
        { opacity: 0, transform: `translateX(${direction * travel}px)` },
        { opacity: 1, transform: "translateX(0)" },
      ], { duration: DURATION, easing: EASING, fill: "backwards" }));
    }
    void Promise.allSettled(this.animations.map(animation => animation.finished)).then(() => {
      if (this.ghost === ghost) { this.stop(); this.fitCountryPanel(); }
    });
  }

  componentWillUnmount() { this.stop(); this.stopViewMotion(); window.removeEventListener("resize", this.fitCountryPanel); }

  private stop() {
    this.animations.forEach(animation => animation.cancel());
    this.animations = [];
    this.ghost?.remove();
    this.ghost = null;
    if (this.panel.current) delete this.panel.current.dataset.navigating;
  }

  render() {
    return <div ref={node => { this.panel.current = node; if (this.props.panelRef) this.props.panelRef.current = node; }}
      className={this.props.className} style={this.props.style} aria-label={this.props.ariaLabel}
      role={this.props.ariaLabel ? "complementary" : undefined}
      aria-busy={this.props.waiting || undefined}
      aria-hidden={this.props.viewKey !== "list" && !this.props.enabled ? true : undefined}
      inert={this.props.waiting || (this.props.viewKey !== "list" && !this.props.enabled) || undefined}
      data-simple={this.props.simple ? "" : undefined}
      data-country-panel={this.props.scope.startsWith("country:") || undefined}
      data-panel-open={this.props.enabled || undefined}
      data-obscured={this.props.obscured || undefined}>{this.props.children}</div>;
  }
}
