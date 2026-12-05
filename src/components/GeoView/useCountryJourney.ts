import { useLayoutEffect, useRef, type RefObject } from "react";

const ZOOM_MS = 850;
const SVG_NS = "http://www.w3.org/2000/svg";
const ease = "cubic-bezier(.45,0,.2,1)";
type Box = { x: number; y: number; width: number; height: number };
type Outline = { node: SVGPathElement; box: Box; local: Box };
type Snapshot = { key: string; svg: SVGSVGElement; box: Box; outlines: Map<string, Outline> };
const boxOf = (element: Element): Box => {
  const { x, y, width, height } = element.getBoundingClientRect();
  return { x, y, width, height };
};

// Keep only visual properties: detached copies carry no listeners or active UI.
function visualCopy<T extends Element>(element: T): T {
  const copy = element.cloneNode(true) as T;
  const original = [element, ...element.querySelectorAll("*")];
  const clones = [copy, ...copy.querySelectorAll("*")];
  const properties = ["fill", "stroke", "stroke-width", "stroke-linejoin", "opacity", "filter", "font-family", "font-size", "font-weight", "color", "background-color", "border", "border-radius", "box-shadow", "padding", "gap", "display", "flex-direction", "align-items"];
  original.forEach((node, i) => {
    const style = getComputedStyle(node);
    const clone = clones[i] as HTMLElement | SVGElement;
    for (const property of properties) clone.style.setProperty(property, style.getPropertyValue(property));
    clone.style.animation = "none";
    clone.style.transition = "none";
    clone.removeAttribute("id");
    clone.removeAttribute("tabindex");
  });
  return copy;
}
function snapshot(root: HTMLElement, key: string): Snapshot | null {
  const svg = root.querySelector<SVGSVGElement>(".country-logo-svg, .geo-svg");
  if (!svg) return null;
  const outlines = new Map<string, Outline>();
  svg.querySelectorAll<SVGPathElement>(".logo-map-outline, .geo-outline").forEach(path => {
    const cc = path.dataset.cc ?? key;
    const local = path.getBBox();
    outlines.set(cc, { node: visualCopy(path), box: boxOf(path), local: { x: local.x, y: local.y, width: local.width, height: local.height } });
  });
  return { key, svg: visualCopy(svg), box: boxOf(svg), outlines };
}
function place(element: HTMLElement | SVGElement, box: Box) {
  Object.assign(element.style, { position: "fixed", left: `${box.x}px`, top: `${box.y}px`, width: `${box.width}px`, height: `${box.height}px`, margin: "0", minWidth: "0", maxWidth: "none", maxHeight: "none", transform: "none", pointerEvents: "none" });
}

/** Join the two layouts in screen coordinates; neither their SVG sizes nor projections need to match. */
export function useCountryJourney(rootRef: RefObject<HTMLDivElement | null>, key: string, enabled: boolean) {
  const previous = useRef<Snapshot | null>(null);
  const running = useRef<null | (() => void)>(null);
  const capture = useRef<() => void>(() => {});

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    capture.current = () => {
      if (!running.current) previous.current = snapshot(root, key);
    };
    const from = previous.current;
    if (!enabled || !from || from.key === key || (from.key !== "all" && key !== "all")) {
      capture.current();
      return;
    }
    running.current?.();
    const to = snapshot(root, key);
    previous.current = to;
    if (!to || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const cc = key === "all" ? from.key : key;
    const start = from.outlines.get(cc);
    const end = to.outlines.get(cc);
    if (!start || !end || !end.box.width || !end.box.height) return;

    const overlay = document.createElement("div");
    overlay.className = "country-journey-overlay";
    overlay.setAttribute("aria-hidden", "true");
    Object.assign(overlay.style, { position: "fixed", inset: "0", pointerEvents: "none", zIndex: "30", overflow: "hidden" });
    document.body.append(overlay);
    const animations: Animation[] = [];
    const animate = (element: Element, frames: Keyframe[], duration: number, delay = 0) => {
      const animation = element.animate(frames, { duration, delay, easing: ease, fill: "both" });
      animations.push(animation);
      return animation;
    };

    // Briefly retain the previous context while the chosen country takes over.
    const oldMap = from.svg;
    oldMap.querySelectorAll<SVGPathElement>(".logo-map-outline, .geo-outline").forEach(path => {
      if ((path.dataset.cc ?? from.key) === cc) path.style.opacity = "0";
    });
    place(oldMap, from.box);
    overlay.append(oldMap);
    animate(oldMap, [{ opacity: 1 }, { opacity: 0 }], 200);


    // One country silhouette travels all the way from its old position to its new one.
    const traveller = document.createElement("div");
    place(traveller, end.box);
    traveller.style.transformOrigin = "0 0";
    const shape = document.createElementNS(SVG_NS, "svg");
    shape.setAttribute("viewBox", `${end.local.x} ${end.local.y} ${end.local.width} ${end.local.height}`);
    shape.setAttribute("preserveAspectRatio", "none");
    Object.assign(shape.style, { width: "100%", height: "100%", overflow: "visible" });
    const path = end.node;
    path.removeAttribute("class");
    path.style.opacity = "1";
    path.setAttribute("vector-effect", "non-scaling-stroke");
    shape.append(path);
    traveller.append(shape);
    overlay.append(traveller);
    const sx = start.box.width / end.box.width;
    const sy = start.box.height / end.box.height;
    const travel = animate(traveller, [
      { transform: `translate(${start.box.x - end.box.x}px, ${start.box.y - end.box.y}px) scale(${sx}, ${sy})` },
      { transform: "translate(0, 0) scale(1, 1)" },
    ], ZOOM_MS);

    const liveMap = root.querySelector<SVGSVGElement>(".country-logo-svg, .geo-svg")!;
    const liveOutline = key === "all"
      ? liveMap.querySelector<SVGPathElement>(`.geo-outline[data-cc="${cc}"]`)
      : liveMap.querySelector<SVGPathElement>(".logo-map-outline, .geo-outline");
    if (liveOutline) liveOutline.style.visibility = "hidden";
    animate(liveMap, [{ opacity: 0 }, { opacity: 1 }], 250, ZOOM_MS - 250);
    // The information panel remains live and visible throughout the map journey.

    // On arrival, the existing northern-to-southern DOM order drives the stagger.
    liveMap.querySelectorAll(".institution-logo-arrival").forEach((logo, index) => {
      for (const animation of logo.getAnimations()) animation.effect?.updateTiming({ delay: ZOOM_MS + index * 65 });
    });
    liveMap.querySelectorAll(".logo-map-leaders line").forEach((line, index) => {
      for (const animation of line.getAnimations()) animation.effect?.updateTiming({ delay: ZOOM_MS + index * 65 });
    });
    const finish = () => {
      window.clearTimeout(timer);
      animations.forEach(animation => animation.cancel());
      if (liveOutline) liveOutline.style.removeProperty("visibility");
      overlay.remove();
      running.current = null;
      capture.current();
    };
    const timer = window.setTimeout(finish, ZOOM_MS + 300);
    // The travelling contour hands over exactly when the zoom finishes.
    travel.finished.then(() => {
      if (liveOutline) liveOutline.style.removeProperty("visibility");
      traveller.remove();
    }).catch(() => {});
    running.current = finish;
  });

  useLayoutEffect(() => {
    const refresh = () => capture.current();
    const resize = () => { running.current?.(); refresh(); };
    window.addEventListener("pointerdown", refresh, true);
    window.addEventListener("keydown", refresh, true);
    window.addEventListener("scroll", refresh, true);
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("pointerdown", refresh, true);
      window.removeEventListener("keydown", refresh, true);
      window.removeEventListener("scroll", refresh, true);
      window.removeEventListener("resize", resize);
      running.current?.();
    };
  }, []);
}
