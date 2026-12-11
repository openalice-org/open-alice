import { Component, createRef } from "react";

/** A short rolling change connects navigation elsewhere to the current scope. */
export default class ScopeLabel extends Component<{ label: string }, Record<string, never>, number | null> {
  private root = createRef<HTMLSpanElement>();
  private current = createRef<HTMLSpanElement>();
  private animations: Animation[] = [];
  private outgoing: HTMLSpanElement | null = null;

  getSnapshotBeforeUpdate(previous: { label: string }) {
    return previous.label !== this.props.label ? this.root.current?.getBoundingClientRect().width ?? null : null;
  }

  componentDidUpdate(previous: { label: string }, _state: Record<string, never>, width: number | null) {
    if (width === null) return;
    this.stop();
    const root = this.root.current;
    const current = this.current.current;
    if (!root || !current || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const targetWidth = current.getBoundingClientRect().width;
    const outgoing = document.createElement("span");
    outgoing.className = "scope-label-outgoing";
    outgoing.textContent = previous.label;
    outgoing.setAttribute("aria-hidden", "true");
    root.appendChild(outgoing);
    this.outgoing = outgoing;
    root.dataset.rolling = "true";
    const options = { duration: 460, easing: "cubic-bezier(.22,.7,.25,1)" };
    this.animations = [
      root.animate([{ width: `${width}px` }, { width: `${targetWidth}px` }], options),
      outgoing.animate([
        { transform: "translateY(0) rotateX(0)", opacity: 1 },
        { transform: "translateY(-65%) rotateX(65deg)", opacity: 0 },
      ], { ...options, fill: "forwards" }),
      current.animate([
        { transform: "translateY(65%) rotateX(-65deg)", opacity: 0 },
        { transform: "translateY(0) rotateX(0)", opacity: 1 },
      ], options),
    ];
    void Promise.allSettled(this.animations.map(animation => animation.finished)).then(() => {
      if (this.outgoing === outgoing) this.stop();
    });
  }

  private stop() {
    this.animations.forEach(animation => animation.cancel());
    this.animations = [];
    this.outgoing?.remove();
    this.outgoing = null;
    if (this.root.current) delete this.root.current.dataset.rolling;
  }
  componentWillUnmount() { this.stop(); }
  render() {
    return <span className="scope-label" ref={this.root} aria-hidden="true">
      <span className="scope-label-current" ref={this.current}>{this.props.label}</span>
    </span>;
  }
}
