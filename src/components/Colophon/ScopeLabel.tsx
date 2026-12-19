import { Component, createRef } from "react";

type Props = { label: string; position?: number };
type Snapshot = { width: number; opacity: string; transform: string };

/** Let place and time follow the changing label width, even during rapid choices. */
export default class ScopeLabel extends Component<Props, Record<string, never>, Snapshot | null> {
  private root = createRef<HTMLSpanElement>();
  private current = createRef<HTMLSpanElement>();
  private animations: Animation[] = [];
  private outgoing: HTMLSpanElement | null = null;

  getSnapshotBeforeUpdate(previous: Props) {
    const root = this.root.current;
    const current = this.current.current;
    if (previous.label === this.props.label || !root || !current) return null;
    const { opacity, transform } = getComputedStyle(current);
    return { width:root.getBoundingClientRect().width, opacity, transform };
  }

  componentDidUpdate(previous: Props, _state: Record<string, never>, snapshot: Snapshot | null) {
    if (!snapshot) return;
    const { width, opacity, transform } = snapshot;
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
    // Follow the order of the colour strip. Geographic labels keep their original roll.
    const { position } = this.props;
    const direction = position != null && previous.position != null && position < previous.position ? -1 : 1;
    const travel = position == null ? 65 : 90;
    const roll = (sign: number) => `translateY(${sign * travel}%) rotateX(${-sign * 65}deg)`;
    const options = position == null
      ? { duration:460, easing:"cubic-bezier(.22,.7,.25,1)" }
      : { duration:390, easing:"cubic-bezier(.32,.04,.2,1)" };
    this.animations = [
      root.animate([{ width: `${width}px` }, { width: `${targetWidth}px` }], options),
      outgoing.animate([
        { transform: transform === "none" ? roll(0) : transform, opacity },
        { transform: roll(-direction), opacity: 0 },
      ], { ...options, fill: "forwards" }),
      current.animate([
        { transform: roll(direction), opacity: 0 },
        { transform: roll(0), opacity: 1 },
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
    return <span className="scope-label" ref={this.root}>
      <span className="scope-label-current" ref={this.current}>{this.props.label}</span>
    </span>;
  }
}
