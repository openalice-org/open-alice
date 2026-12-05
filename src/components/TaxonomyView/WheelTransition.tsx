import { Component, createRef, type ReactNode } from "react";

interface Props {
  scope: string;
  depth: number;
  enabled: boolean;
  cx: number;
  cy: number;
  children: ReactNode;
}
interface Snapshot { wheel: SVGGElement; direction: number }

/** Crossfade whole layouts: aggregation changes between geographic levels,
 * so individual mosaic cells do not have a one-to-one correspondence. */
export default class WheelTransition extends Component<Props, Record<string, never>, Snapshot | null> {
  private live = createRef<SVGGElement>();
  private outgoing = createRef<SVGGElement>();
  private animations: Animation[] = [];
  private revision = 0;

  getSnapshotBeforeUpdate(previous: Props): Snapshot | null {
    if (!this.live.current || !previous.enabled || !this.props.enabled || previous.scope === this.props.scope
      || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
    const wheel = this.live.current.cloneNode(true) as SVGGElement;
    wheel.setAttribute("aria-hidden", "true");
    wheel.style.pointerEvents = "none";
    wheel.querySelectorAll("[tabindex]").forEach(el => el.removeAttribute("tabindex"));
    // Keep cloned SVG definitions local to the outgoing picture.
    const prefix = `wheel-exit-${++this.revision}-`;
    const ids = new Map<string, string>();
    wheel.querySelectorAll("[id]").forEach(el => {
      const id = el.id;
      ids.set(id, prefix + id);
      el.id = prefix + id;
    });
    wheel.querySelectorAll("*").forEach(el => {
      for (const attr of Array.from(el.attributes)) {
        let value = attr.value;
        value = value.replace(/url\(#([^)]+)\)/g, (original, id: string) =>
          ids.has(id) ? `url(#${ids.get(id)})` : original);
        if (value.startsWith("#") && ids.has(value.slice(1))) value = `#${ids.get(value.slice(1))}`;
        if (value !== attr.value) el.setAttribute(attr.name, value);
      }
    });
    return { wheel, direction: this.props.depth >= previous.depth ? 1 : -1 };
  }

  componentDidUpdate(previous: Props, _state: Record<string, never>, snapshot: Snapshot | null) {
    if (!this.props.enabled) { this.stop(); return; }
    if (!snapshot) {
      if (previous.scope !== this.props.scope) this.stop();
      return;
    }
    this.stop();
    const live = this.live.current!;
    const outgoing = this.outgoing.current!;
    outgoing.appendChild(snapshot.wheel);
    const origin = `${this.props.cx}px ${this.props.cy}px`;
    live.style.transformOrigin = origin;
    snapshot.wheel.style.transformOrigin = origin;
    const options = { duration: 650, easing: "cubic-bezier(.22,.61,.36,1)" };
    this.animations = [
      snapshot.wheel.animate([
        { opacity: 1, transform: "scale(1)" },
        { opacity: 0, transform: `scale(${1 + .035 * snapshot.direction})` },
      ], { ...options, fill: "forwards" }),
      live.animate([
        { opacity: 0, transform: `scale(${1 - .035 * snapshot.direction})` },
        { opacity: 1, transform: "scale(1)" },
      ], options),
    ];
    const revision = this.revision;
    void Promise.allSettled(this.animations.map(a => a.finished)).then(() => {
      if (revision === this.revision) this.stop();
    });
  }

  componentWillUnmount() { ++this.revision; this.stop(); }
  private stop() {
    this.animations.forEach(a => a.cancel());
    this.animations = [];
    this.outgoing.current?.replaceChildren();
  }
  render() {
    return <g>
      <g ref={this.outgoing} aria-hidden="true" pointerEvents="none" />
      <g ref={this.live}>{this.props.children}</g>
    </g>;
  }
}
