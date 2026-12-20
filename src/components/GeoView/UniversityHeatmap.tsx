import { useId, useLayoutEffect, useRef } from "react";
import { TerrainPaint } from "./TerrainPaint";
import { contourPaths, densityField, LEVELS, type HeatNode, type heatReference } from "./universityHeat";

const DURATION = 560;
const ARRIVAL = 920;

export default function UniversityHeatmap({nodes, colour, unit, reference, cumulative, order, preview}: {
  order?: string[];
  preview?: string|null;
  reference?: ReturnType<typeof heatReference>;
  cumulative?: boolean;
  nodes: HeatNode[];
  colour?: string;
  unit: string;
}) {
  const layer = useRef<SVGGElement>(null);
  const id = "terrain-" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const mixed = !colour && order && nodes.length > 0;
  const drawn = useRef<Float32Array | null>(null);

  useLayoutEffect(() => {
    const group = layer.current!;
    const target = densityField(nodes, 1, undefined, reference);
    const start = drawn.current;
    function draw(field: Float32Array) {
      // Only paths change per frame. Keep the map, ranking and picker still.
      contourPaths(field).forEach((path, i) => group.children[i].setAttribute("d", path));
      drawn.current = field;
    }
    if (group.closest(".geo-scene-out") || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      draw(target);
      return;
    }
    if (start && target.every((v, i) => v === start[i])) return;

    const frame = new Float32Array(target.length);
    let began = 0;
    let request = 0;
    function advance(now: number) {
      if (!began) {
        // The parent sets the zoom direction in its first layout effect.
        // Leave the outgoing country's logos room to clear the map.
        const returning = !start && group.closest('.geo-svg[data-dir="out"]');
        began = now + (returning ? 360 : 0);
      }
      const t = (now - began) / (start ? (cumulative ? 205 : DURATION) : ARRIVAL);
      if (t >= 1) {
        draw(target);
        return;
      }
      if (t > 0) {
        const mix = t + t * t * (1 - t);
        if (!start) {
          // Widen each kernel at its own coordinates. Neighbours meet as
          // their contours grow. The underlying map never scales with them.
          densityField(nodes, .14 + .86 * mix, frame, reference);
          const strength = Math.min(1, mix * 3);
          for (let i = 0; i < frame.length; i++) frame[i] *= strength;
        } else {
          // Interpolate the last visible surface, even on a mid-flight reversal.
          for (let i = 0; i < frame.length; i++) frame[i] = start[i] + (target[i] - start[i]) * mix;
        }
        draw(frame);
      }
      request = requestAnimationFrame(advance);
    }
    request = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(request);
  }, [nodes, reference, cumulative]);

  return (
    <>
    {mixed && <TerrainPaint id={id} nodes={nodes} order={order} preview={preview}/>}
    <g ref={layer} className="university-heat" role="img"
      aria-label={"Relative concentration of " + unit + " by institution"}
      color={colour ?? "#6098bc"} style={{ transitionDuration: DURATION + "ms" }}>
      {LEVELS.map((level, i) => (
        <path key={level} fill={mixed ? "url(#"+id+")" : "currentColor"}
          fillOpacity={(mixed ? .096 : .105) + i * .026} strokeWidth={i % 3 === 2 ? .95 : .65}
          strokeOpacity={.67 - i * .025} />
      ))}
    </g>
    </>
  );
}
