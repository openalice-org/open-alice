import { Component, createRef } from "react";

type Snapshot = { height: number; transform: string; opacity: string };
/** Make a scope change legible without moving the panel's chrome or divider. */
export default class PanelTitle extends Component<{ label: string }, Record<string, never>, Snapshot | null> {
  private root = createRef<HTMLSpanElement>();
  private current = createRef<HTMLSpanElement>();
  private animations: Animation[] = [];
  private outgoing: HTMLSpanElement | null = null;

  getSnapshotBeforeUpdate(previous: { label: string }): Snapshot | null {
    if (previous.label === this.props.label || !this.root.current || !this.current.current) return null;
    const style = getComputedStyle(this.current.current);
    return { height: this.root.current.getBoundingClientRect().height, transform: style.transform, opacity: style.opacity };
  }
  componentDidUpdate(previous: { label: string }, _state: Record<string, never>, snapshot: Snapshot | null) {
    if (!snapshot) return;
    this.stop();
    const root = this.root.current;
    const current = this.current.current;
    if (!root || !current || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const height = current.getBoundingClientRect().height;
    const outgoing = document.createElement("span");
    outgoing.className = "panel-title-outgoing";
    outgoing.textContent = previous.label;
    outgoing.setAttribute("aria-hidden", "true");
    root.appendChild(outgoing);
    this.outgoing = outgoing;
    root.dataset.sliding = "true";
    const options = { duration: 520, easing: "cubic-bezier(.4,0,.2,1)" };
    this.animations = [
      root.animate([{ height: `${snapshot.height}px` }, { height: `${height}px` }], options),
      outgoing.animate([{ transform: snapshot.transform, opacity: snapshot.opacity }, { transform: "translateX(-100%)", opacity: 0 }], { ...options, fill: "forwards" }),
      current.animate([{ transform: "translateX(100%)", opacity: 0 }, { transform: "translateX(0)", opacity: 1 }], options),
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
    if (this.root.current) delete this.root.current.dataset.sliding;
  }
  componentWillUnmount() { this.stop(); }
  render() {
    return <span className="panel-title" ref={this.root}><span className="panel-title-current" ref={this.current}>{this.props.label}</span></span>;
  }
}
