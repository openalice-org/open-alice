import { useState } from "react";

export function StudyYear({ year }: { year: number }) {
  const [change, setChange] = useState<{ current: number; previous: number | null; step: number }>({
    current: year, previous: null, step: 0,
  });
  if (change.current !== year) {
    setChange({ current: year, previous: change.current, step: change.step + 1 });
  }

  return <span className="study-year">
    <span className="study-year-accessible">{year}</span>
    <span key={change.step} aria-hidden="true" className="study-year-frame">
      {change.previous !== null && <span className="study-year-out">{change.previous}</span>}
      <span className={change.previous === null ? "study-year-static" : "study-year-in"}>{change.current}</span>
    </span>
  </span>;
}
