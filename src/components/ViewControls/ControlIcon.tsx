export function ControlIcon({ level }: { level: "base" | "detail" }) {
  const sliders = level === "detail";
  return <i className={`context-control-icon ph-light ${sliders ? "ph-sliders-horizontal" : "ph-gear"}`}
    data-symbol={sliders ? "sliders" : "gear"} aria-hidden="true" />;
}
