import { useGraphPanel } from "../../state/GraphPanel";
import "./GraphPanel.css";

export default function PanelToggle() {
  const { minimized, setMinimized } = useGraphPanel();
  return <button type="button" className="graph-panel-toggle"
    aria-label={minimized ? "Show panel" : "Minimize panel"}
    aria-expanded={!minimized} onClick={() => setMinimized(value => !value)}>
    <svg viewBox="0 0 20 20" aria-hidden="true">
      {minimized ? <path d="M14 6 6 14M6 7v7h7" /> : <path d="m6 14 8-8M7 6h7v7" />}
    </svg>
  </button>;
}
