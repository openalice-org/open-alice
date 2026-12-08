import { useId, useState } from "react";

/** A measure's name that explains itself on hover, focus or tap. */
export default function MetricHelp({ label, explanation }: { label: string; explanation: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <span className="detail-metric-help" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        className="detail-metric-label"
        aria-describedby={open ? id : undefined}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && open) {
            e.stopPropagation();
            setOpen(false);
          }
        }}
      >
        {label}
      </button>
      {open && (
        <span id={id} role="tooltip" className="detail-metric-tooltip">
          {explanation}
        </span>
      )}
    </span>
  );
}
