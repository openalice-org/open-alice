import { useGraphPanel } from "../../state/GraphPanel";
import "./GraphPanel.css";
export default function PanelToggle() {
  const { setMinimized } = useGraphPanel();
  return <button type="button" className="graph-panel-toggle" aria-label="Hide panel"
    onClick={() => {
      setMinimized(true);
      requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(".context-control, .panel-return-eye")?.focus({preventScroll:true}));
    }}>
    <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15" /></svg>
  </button>;
}
