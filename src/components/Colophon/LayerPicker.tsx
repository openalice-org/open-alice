import { useLayoutEffect, useRef, useState } from "react";
import { layers, layerGroups, layerKeys, type LayerGroup, type LayerKey } from "../../fields/layers";
import { shardIds, shardNames, type Shard } from "../../fields/mockShards";
import { useAppState } from "../../state/AppState";
import { useShards } from "../../state/ShardContext";
import { fmtInt, metricUnit } from "../../lib/format";
import { AnimatedNumber } from "../AnimatedNumber";
import "./LayerPicker.css";

export function LayerPicker({ open, onOpen }: {
  open: boolean;
  onOpen: (open: boolean) => void;
}) {
  const { dispatch } = useAppState();
  const { layer } = useShards();
  const trigger = useRef<HTMLButtonElement>(null);
  const [group, setGroup] = useState<LayerGroup>(layerGroups[0]);
  const active = layer ? layers[layer.key] : null;

  // Keep the choices beside the year unless they would run off the screen.
  useLayoutEffect(() => {
    const button = trigger.current;
    const anchor = button?.parentElement;
    const caption = button?.closest(".colophon");
    if (!button || !anchor || !caption || !open) return;
    const content = anchor.querySelector<HTMLElement>(".layer-options");
    if (!content) return;
    const place = () => {
      const right = button.getBoundingClientRect().right;
      anchor.toggleAttribute("data-above", right + 10 + content.offsetWidth > window.innerWidth - 14);
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(caption);
    observer.observe(content);
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [open]);

  function show(next: boolean) {
    if (next) setGroup(active?.group ?? layerGroups[0]);
    onOpen(next);
    trigger.current?.focus({ preventScroll: true });
  }
  function choose(key: LayerKey | null) {
    dispatch({ type: "SET_LAYER", key: key === layer?.key ? null : key });
    show(false);
  }

  return <div className="layer-picker" onKeyDown={event => {
    if (event.key === "Escape" && open) show(false);
  }}>
    <button className="layer-trigger selection-tool" type="button" ref={trigger}
      data-active={!!layer} aria-expanded={open} aria-label="Layers" title={open ? undefined : "Layers"}
      aria-description={active?.label ?? "Choose a layer"} onClick={() => show(!open)}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m2 8 10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5" />
      </svg>
    </button>
    {open && <section className="layer-options glass-panel" aria-label="Layers">
      <div className="layer-groups" role="group" aria-label="Layer groups">
        {layerGroups.map(name => <button key={name} type="button"
          aria-pressed={group === name} onClick={() => setGroup(name)}>{name}</button>)}
      </div>
      <div key={group} className="layer-choices" role="group" aria-label={group}>
        {layerKeys.filter(key => layers[key].group === group).map(key =>
          <button key={key} type="button" aria-pressed={layer?.key === key} onClick={() => choose(key)}>
            {layers[key].label}<span aria-hidden="true">{layer?.key === key && "✓"}</span>
          </button>)}
      </div>
      {active && <button type="button" className="clear-layer" onClick={() => choose(null)}>
        Clear {active.group === group ? "layer" : active.label}<span aria-hidden="true">×</span>
      </button>}
    </section>}
  </div>;
}

export function LayerReading({ comparing, onCompare }: {
  comparing: boolean;
  onCompare: (open: boolean) => void;
}) {
  const { state, dispatch } = useAppState();
  const { layer, switchShard } = useShards();
  const reading = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const key = layer?.key;

  // A short topic and a long institution can need very different widths.
  // Reserve a second line of the footer only when the two captions would meet.
  useLayoutEffect(() => {
    const note = reading.current;
    const picker = note?.closest(".colophon");
    if (!note || !picker) return;
    const place = () => {
      const gap = note.getBoundingClientRect().left - picker.getBoundingClientRect().right;
      note.toggleAttribute("data-stacked", gap < 12);
      note.toggleAttribute("data-tight", gap < 280);
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(note);
    observer.observe(picker);
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [key, comparing]);

  if (!layer) return null;
  function visit(key: Shard) {
    if (key !== state.shard) switchShard(key);
    else {
      dispatch({ type: "SET_DOMAIN_FILTER", domain: null });
      for (const shard of state.sharedWith) dispatch({ type: "SET_SHARED_ONLY", shard, enabled: false });
    }
    onCompare(false);
  }

  return <div className="view-caption layer-reading" ref={reading}
    onKeyDown={event => {
      if (event.key === "Escape" && comparing) {
        onCompare(false);
        toggle.current?.focus({ preventScroll: true });
      }
    }}>
    <div key={layer.key} className="layer-summary">
      <strong>{layers[layer.key].label}</strong> · {comparing
        ? <>{fmtInt(layer.distinct)} unique {metricUnit("people", layer.distinct)} across fields</>
        : <><AnimatedNumber value={layer.works.size} duration={170} /> of <AnimatedNumber value={layer.total} duration={170} /> {metricUnit("people", layer.total)}</>}
    </div>
    <div className="layer-source">
      {comparing ? "Quantum by title · Other fields simulated"
        : state.shard === "quantum" ? "Matched by paper title" : "Simulated matches"}
      {" · "}<button type="button" ref={toggle} aria-expanded={comparing}
        className="layer-compare" onClick={() => onCompare(!comparing)}>
        {comparing ? "This selection" : "Across fields"}
      </button>
    </div>
    {comparing && <div className="layer-fields" role="group" aria-label="Explore a field">
      {shardIds.map(id => <button key={id} type="button" className="layer-field" onClick={() => visit(id)}>
        {shardNames[id]} {fmtInt(layer.fields[id])}
      </button>)}
    </div>}
  </div>;
}
