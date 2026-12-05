import { useLayoutEffect, useRef } from "react";
import { AnimatedNumber } from "../AnimatedNumber";
import { studyInstitutionName } from "../../lib/studyInstitutionName";

type Row = { name: string; value: number };

export function StudyLeaderboard({ id, rows, onChoose }: { id: string; rows: Row[]; onChoose: (name: string) => void }) {
  const listRef = useRef<HTMLOListElement>(null);
  const positions = useRef(new Map<string, number>());
  const rowAnimations = useRef(new Map<string, Animation>());
  const entrance = useRef<Animation | null>(null);
  const mounted = useRef(false);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const nextPositions = new Map<string, number>();
    const listTop = list.getBoundingClientRect().top;
    for (const element of Array.from(list.children) as HTMLElement[]) {
      const name = element.dataset.institution!;
      const previousTop = positions.current.get(name);
      // Include any remaining movement when a second period is chosen mid-slide.
      const transform = getComputedStyle(element).transform;
      const remainingY = transform === "none" ? 0 : new DOMMatrixReadOnly(transform).m42;
      // Measure in the list's coordinate system: offsetTop for static grid
      // children differs across engines. Remove the in-flight transform to
      // retain the new layout position, including fractional row heights.
      const top = element.getBoundingClientRect().top - listTop - remainingY;
      rowAnimations.current.get(name)?.cancel();
      rowAnimations.current.delete(name);
      nextPositions.set(name, top);
      if (!reduced && previousTop !== undefined) {
        const delta = previousTop + remainingY - top;
        if (Math.abs(delta) > 0.5) {
          rowAnimations.current.set(name, element.animate([
            { transform: `translateY(${delta}px)` },
            { transform: "translateY(0)" },
          ], { duration: 1200, easing: "cubic-bezier(.333333,0,.666667,1)" }));
        }
      }
    }
    positions.current = nextPositions;
    if (!mounted.current && !reduced) {
      entrance.current = list.animate([
        { opacity: 0, transform: "translateY(8px)" },
        { opacity: 1, transform: "translateY(0)" },
      ], { duration: 600, easing: "cubic-bezier(.22,.7,.25,1)" });
    }
    mounted.current = true;
  }, [rows]);

  useLayoutEffect(() => () => {
    entrance.current?.cancel();
    rowAnimations.current.forEach(animation => animation.cancel());
    rowAnimations.current.clear();
    mounted.current = false;
    positions.current.clear();
  }, []);

  return <ol id={id} ref={listRef} className="study-leaderboard" aria-label="Institution ranking">
    {rows.map((row, index) => <li className="study-leaderboard-row" key={row.name} data-institution={row.name}>
      <span className="rank" aria-hidden="true">{index + 1}</span>
      <span className="name"><button type="button" className="study-institution-link" onClick={() => onChoose(row.name)}>{studyInstitutionName(row.name)}</button></span>
      <span className="value"><AnimatedNumber value={row.value} /></span>
    </li>)}
  </ol>;
}
