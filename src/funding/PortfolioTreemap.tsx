import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useAppState } from "../state/AppState";
import { fmtInt, metricUnit } from "../lib/format";
import { DOMAIN_COLORS } from "../lib/ternary";
import CountryFlag from "../components/GeoView/CountryFlag";
import { ISOTYPE_CROPS } from "../components/GeoView/institutionIsotypes";
import { compositionFor } from "../components/GeoView/countryCompositions";
import { NORDICS_SCOPE, COUNTRY_LABELS } from "../lib/institutions";
import { useFunding } from "./FundingContext";
import { money, organisationLabel } from "./fundingData";
import { sensingAreas } from "../fields/sensingAreas";
import type { CitationSnapshot } from "./projectCitations";
import type { TimelineRow } from "./projectTimeline";
import { hintPosition, placeChildren, portfolioLayout, portfolioTrees, sensingTerm, sizeTrees, type Area, type Domain, type Box, type TileBox, type TreeNode, type Layout } from "./portfolioTree";
import type { Person } from "../types";
import "./portfolioTree.css";

const paints = { ...DOMAIN_COLORS, other: "#a7aaa6" };
const domains = { computing:"Computing", communication:"Communication", sensing:"Sensing", other:"Unclassified" };
const percent = new Intl.NumberFormat("en-GB", {style:"percent",maximumFractionDigits:1});

function share(value:number, total:number) {
  if (!total) return "—";
  return value > 0 && value/total < .0005 ? "<0.1%" : percent.format(value/total);
}
function measure(node: TreeNode, area: Area, within?: TreeNode) {
  if (area === "Funding") return money(node.value,node.currency);
  if (within) return share(node.value,within.value);
  const n = Math.round(node.value);
  return fmtInt(n) + " " + metricUnit(area.toLowerCase(),n);
}
function CountryMark({node}:{node:TreeNode}) {
  if (COUNTRY_LABELS[node.key]) return <CountryFlag country={node.key} />;
  const code = node.key === "UK" ? "GB" : node.key === "EL" ? "GR" : node.key;
  return <span aria-hidden="true" className="pt-flag">{/^[A-Z]{2}$/.test(code)
    ? String.fromCodePoint(...[...code].map(c => 0x1f1e6 + c.charCodeAt(0) - 65)) : node.key}</span>;
}
function shortName(node:TreeNode, width: number) {
  if (node.kind === "organisation") {
    if (node.label === "Karolinska Institutet" && width < 147) return "KI";
    if (/^Rise Research Institutes of Sweden/i.test(node.label)) return "RISE";
    if (/^European Spallation Source/i.test(node.label)) return "ESS";
    if (/^Stiftelsen Chalmers Industriteknik/i.test(node.label)) return width < 155 ? "CIT" : "Chalmers Industriteknik";
    if (/^Swedish University of Agricultural Sciences/i.test(node.label)) return "SLU";
  }
  if (node.label === "Teknologian Tutkimuskeskus VTT OY") return "VTT";
  if (node.label === "Southern Denmark") return "SDU";
  return node.label;
}

// Use the map artwork only for a canonical institution in its own country.
// In particular, a foundation with a university in its name is a separate recipient.
function institutionMark(node: TreeNode) {
  if (node.kind !== "organisation") return null;
  const composition = compositionFor(node.children[0]?.tile?.member.country ?? null);
  const mark = composition?.marks[node.key];
  if (!composition || !mark) return null;
  return { composition, mark, bounds: composition.artworkBounds[mark.file] };
}
type Mark = NonNullable<ReturnType<typeof institutionMark>>;

function Logo({art, box, amount}: {art: Mark; box: TileBox; amount: boolean}) {
  const {composition,mark,bounds} = art;
  const width = box.w - (box.w < 40 ? 10 : 16), height = box.h - (amount ? 33 : 12);
  const asset = composition.assetDirectory + "/" + mark.file;
  const scale = Math.min(.88, width * .78 / bounds.visibleWidth, height * .78 / mark.h);
  const compact = scale * mark.h < 19 || (mark.w > 93 && scale * bounds.visibleWidth < (mark.w > mark.h*1.5 ? 80 : 50));
  // Match the viewport to the crop so a narrow emblem never includes
  // neighbouring letters from a horizontal wordmark.
  const symbol = compact && ISOTYPE_CROPS[asset];
  const boxArt = symbol || {x:bounds.offset,y:0,w:bounds.visibleWidth,h:mark.h};
  const side = Math.min(38, width, height, Math.max(20,Math.min(box.w,box.h) * .4));
  const s = symbol ? side / Math.max(boxArt.w,boxArt.h) : scale;
  return <svg className="pt-logo" aria-hidden="true" focusable="false"
    width={boxArt.w*s} height={boxArt.h*s}
    viewBox={`${boxArt.x} ${boxArt.y} ${boxArt.w} ${boxArt.h}`}>
    <image href={`${import.meta.env.BASE_URL}${asset}.svg`}
      width={mark.w} height={mark.h} preserveAspectRatio="xMinYMid meet" />
  </svg>;
}

function inset(rect: Box, gap: number): Box {
  const x = Math.min(gap, rect.w*.08), y = Math.min(gap, rect.h*.08);
  return {x:rect.x+x, y:rect.y+y, w:rect.w-x*2, h:rect.h-y*2};
}
// Reserve the paper background for the space between countries. Keep
// the outer edge flush with the domain line and tiny groups in proportion.
function countryBox(rect:Box, parent:Box): Box {
  const dx = Math.min(3,rect.w*.08), dy = Math.min(3,rect.h*.08);
  const left = rect.x > parent.x+.001 ? dx : 0;
  const top = rect.y > parent.y+.001 ? dy : 0;
  const right = rect.x+rect.w < parent.x+parent.w-.001 ? dx : 0;
  const bottom = rect.y+rect.h < parent.y+parent.h-.001 ? dy : 0;
  return {x:rect.x+left,y:rect.y+top,w:rect.w-left-right,h:rect.h-top-bottom};
}
type PaintedTile = TileBox & {mix?:Record<Domain,number>; leftRule?:boolean; topRule?:boolean};
function paintTile(rect: TileBox, parent:Box): PaintedTile {
  const {node} = rect;
  if (node.tile || !node.value) return rect;
  const mix = {computing:0,communication:0,sensing:0,other:0};
  for (const p of node.children) mix[p.tile!.domain] += p.value / node.value;
  return {...rect,mix,leftRule:rect.x>parent.x+.001,topRule:rect.y>parent.y+.001};
}
function geometry(root: TreeNode, w: number, h: number, scope: string, layout: Layout) {
  const tiles: TileBox[] = [], frames: PaintedTile[] = [], labels: TileBox[] = [];
  const regional = scope === NORDICS_SCOPE;
  // Don't skip a level just because all but one institution dropped out.
  const onlyChild = (node: TreeNode) => {
    const branch = layout.get(node.id)!;
    return branch.funded.length + branch.additional.length === 1;
  };
  const singleOrg = root.kind === "source" && root.children.length === 1 && root.children[0].children.length === 1
    && (root.children[0].children[0].key === scope || (onlyChild(root) && onlyChild(root.children[0])));
  function visit(parent:TreeNode, box:Box, guide:Pick<Box,"w" | "h">, marker?:Box) {
    for (const rect of placeChildren(parent,box,guide,layout)) {
      const node = rect.node;
      if (node.tile || (node.kind === "organisation" && !singleOrg)) {
        frames.push(paintTile(rect,box));
        if (!node.value) continue;
        tiles.push(rect);
        // Only move the caption out of a flag's way. The area still
        // represents the full share, including in the smallest countries.
        const art = institutionMark(node);
        const clear = art && rect.w > 2*34 + .88*art.bounds.visibleWidth;
        const offset = marker && !clear && rect.x < marker.x+marker.w && rect.y < marker.y+marker.h && rect.h < 95
          ? marker.y+marker.h-rect.y : 0;
        const label = offset ? {...rect, y:rect.y+offset, h:rect.h-offset} : rect;
        const narrow = art && label.w >= 26 && label.h > 75 && ISOTYPE_CROPS[art.composition.assetDirectory + "/" + art.mark.file];
        if (node.tile ? label.w > 69 && label.h > 33 : art ? narrow || (label.w >= 40 && label.h >= 36) :
          label.w > Math.min(140,shortName(node,label.w).length*6.2 + 13) && label.h > 28)
          labels.push(label);
        continue;
      }
      const country = node.kind === "country" && (parent.children.length > 1 || regional);
      const r = country ? countryBox(rect,box) : rect;
      const marked = country && node.value > 0 && r.w >= (regional ? 24 : 28) && r.h >= 21;
      if (marked) labels.push({...r,node});
      visit(node,r,rect.guide,marked ? {...r,w:34,h:26} : undefined);
    }
  }
  visit(root,{x:0,y:0,w,h},{w,h});
  return {tiles, frames, labels};
}

function draw(context: CanvasRenderingContext2D, tiles: PaintedTile[], width: number, height: number, blue: string) {
  context.clearRect(0,0,width,height);
  const paper = "#fafaf8";
  context.fillStyle = paper;
  context.fillRect(0,0,width,height);
  const dpr = context.getTransform().a;
  const snap = (n:number) => Math.round(n*dpr)/dpr;
  for (const t of tiles) {
    if (t.w <= 0 || t.h <= 0 || !t.node.value) continue;
    const tile = t.node.tile;
    if (tile) {
      const rect = inset(t,.6);
      context.fillStyle = tile.domain === "sensing" ? blue : paints[tile.domain];
      context.globalAlpha = tile.domain === "other" ? .32 : .39;
      context.fillRect(rect.x,rect.y,rect.w,rect.h);
    } else if (t.mix) {
      // All neighbours share pixel-aligned edges. Only one side paints
      // the fine divider, including at a T junction.
      const left = snap(t.x), top = snap(t.y);
      const width = snap(t.x+t.w)-left, height = snap(t.y+t.h)-top;
      let x = t.x;
      for (const domain of Object.keys(t.mix) as Domain[]) {
        const w = t.w * t.mix[domain];
        if (!w) continue;
        context.fillStyle = domain === "sensing" ? blue : paints[domain];
        context.globalAlpha = domain === "other" ? .24 : .18;
        context.fillRect(snap(x),top,snap(x+w)-snap(x),height);
        x += w;
      }
      context.fillStyle = "#293631";
      context.globalAlpha = .17;
      if (t.leftRule && width >= 2) context.fillRect(left,top,1,height);
      if (t.topRule && height >= 2) context.fillRect(left,top,width,1);
    }
  }
  context.globalAlpha = 1;
}

function position(b: Box): CSSProperties {
  return {left:b.x, top:b.y, width:b.w, height:b.h};
}

function TileHint({rect, area, root, width, height}: {rect: TileBox; area: Area; root:TreeNode; width:number; height:number}) {
  const {state} = useAppState();
  const {node} = rect;
  const tile = node.tile;
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = panel.current!;
    const {left, top} = hintPosition(rect, {w:el.offsetWidth,h:el.offsetHeight}, {w:width,h:height});
    el.style.left = left + "px";
    el.style.top = top + "px";
  }, [rect,width,height]);
  if (!tile) {
    const count = node.children.filter(n=>n.value>0).length;
    return <div ref={panel} role="tooltip" className="pt-tip glass-panel">
        <strong>{institutionMark(node) ? node.key : node.label}</strong>
        <b>{count} {metricUnit("projects",count)} · {share(node.value,root.value)}</b>
        {area === "Funding" && <span>{money(node.value,node.currency,false)}</span>}
      </div>;
  }
  const {row,member,domain} = tile;
  const match = state.sensingArea && sensingTerm(row.project.id,state.sensingArea);
  const origin = tile.credits ? "Author affiliation" : tile.member.basis === "administered" ? "Administered by" : tile.member.role === "coordinator" ? "Coordinator" : "Participant";
  const shared = !!tile.credits && Math.abs(node.count-node.value) > .00001;
  return <div ref={panel} role="tooltip" className="pt-tip glass-panel">
      <strong>{node.label}</strong>
      <span>{origin} · {organisationLabel(member)} · {member.country}</span>
      <b>{tile.credits ? fmtInt(node.count) + " " + metricUnit(area.toLowerCase(),node.count) : money(node.value,node.currency,false)}
        {" · " + share(node.value,root.value)}</b>
      {shared && <span>Area adjusted for shared papers</span>}
      <span><i style={{background:paints[domain]}} />{domains[domain]}{match ? " · matched “"+match+"”" :
        domain !== "other" && (row.project.currency === "EUR" ? " · linked papers" : " · researcher profiles")}</span>
    </div>;
}

type Zoom = (node:TreeNode | null) => void;

function Mosaic({root, area, zoom, layout}: {root:TreeNode; area:Area; zoom:Zoom; layout:Layout}) {
  const { state } = useAppState();
  const { open } = useFunding();
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [dimensions,setDimensions] = useState({width:0,height:0});
  const {width,height} = dimensions;
  const regional = state.scope === NORDICS_SCOPE;
  const model = useMemo(() => geometry(root,width,height,state.scope,layout),[root,width,height,state.scope,layout]);
  const frame = useRef<PaintedTile[]>([]);
  const blue = sensingAreas.find(a=>a.id===state.sensingArea)?.colour ?? paints.sensing;
  const scene = [root.id,state.scope,state.domainFilter,state.sensingArea].join("|");
  const previousScene = useRef(scene);
  const [point,setPoint] = useState<TileBox | null>(null);
  const hover = point && model.tiles.includes(point) ? point : null;
  const [hint,setHint] = useState<TileBox | null>(null);
  useEffect(() => {
    if (hint === hover) return;
    // Let the old hint finish fading. Crossing another tile cancels the pending reveal.
    const timer = window.setTimeout(() => setHint(hover), hover ? 175 : 120);
    return () => window.clearTimeout(timer);
  }, [hover,hint]);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const {width,height} = entry.contentRect;
      if (width && height) setDimensions({width,height});
    });
    observer.observe(wrap.current!);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (!width || !height) return;
    const surface = canvas.current!;
    const context = surface.getContext("2d")!;
    const dpr = window.devicePixelRatio || 1;
    const previous = new Map(frame.current.map(t => [t.node.id,t]));
    const animate = previous.size > 0 && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Keep the last painted frame behind a regrouping. A fast second choice
    // therefore starts at what was on screen, even during a transition.
    let outgoing: HTMLCanvasElement | undefined;
    if (animate && previousScene.current !== scene) {
      outgoing = document.createElement("canvas");
      outgoing.width = surface.width;
      outgoing.height = surface.height;
      outgoing.getContext("2d")!.drawImage(surface,0,0);
    }
    previousScene.current = scene;
    surface.width = Math.round(width*dpr);
    surface.height = Math.round(height*dpr);
    context.scale(dpr,dpr);
    const start = performance.now();
    let token = 0;
    function paint(now:number) {
      const progress = animate ? Math.min(1,Math.max(0,now-start)/480) : 1;
      const t = progress*progress*(3 - 2*progress);
      frame.current = t === 1 ? model.frames : model.frames.map(box => {
        const old = previous.get(box.node.id);
        const w = (old?.w ?? 0)*(1-t) + box.w*t, h = (old?.h ?? 0)*(1-t) + box.h*t;
        const x = old ? old.x*(1-t) + box.x*t : box.x + (box.w-w)/2;
        const y = old ? old.y*(1-t) + box.y*t : box.y + (box.h-h)/2;
        const mix = box.mix && old?.mix ? {...box.mix} : box.mix ?? old?.mix;
        if (mix && box.mix && old?.mix) {
          for (const domain of Object.keys(mix) as Domain[])
            mix[domain] = old.mix[domain]*(1-t) + box.mix[domain]*t;
        }
        const edge = !box.node.value && old ? old : box;
        return {node:edge.node,mix,leftRule:edge.leftRule,topRule:edge.topRule,x,y,w,h};
      });
      draw(context,frame.current,width,height,blue);
      if (outgoing && t < 1) {
        context.globalAlpha = 1 - t;
        context.drawImage(outgoing,0,0,width,height);
        context.globalAlpha = 1;
      }
      if (t < 1) token = requestAnimationFrame(paint);
    }
    paint(start);
    return () => cancelAnimationFrame(token);
  }, [model,width,height,scene,blue]);
  function activate(node:TreeNode) {
    setPoint(null);
    if (node.tile) open(node.tile.credits ? state.scope : node.tile.member.institution,node.tile.row.project.id);
    else zoom(node);
  }
  function hit(x:number, y:number) {
    return model.tiles.find(t=>x>=t.x && x<t.x+t.w && y>=t.y && y<t.y+t.h);
  }
  const keyStep = (step:number) => {
    const list = model.tiles;
    if (!list.length) return;
    const i = hover ? list.indexOf(hover) : -1;
    const rect = list[i === -1 ? 0 : (i+step+list.length)%list.length];
    setPoint(rect);
  };
  return <div ref={wrap} className="pt-mosaic" onPointerLeave={() => setPoint(null)}>
    <canvas ref={canvas} tabIndex={0} role="group" aria-label={root.label + " project tiles"} aria-description="Arrow keys browse projects. Enter opens a project."
      onFocus={e => { if (e.currentTarget.matches(":focus-visible")) keyStep(0); }}
      onBlur={() => setPoint(null)}
      onKeyDown={e => {
        if (e.key.startsWith("Arrow")) { e.preventDefault(); keyStep(e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1); }
        if (e.key === "Enter" && hover) activate(hover.node);
      }}
      onPointerMove={e => {
        const {offsetX:x,offsetY:y} = e.nativeEvent;
        const rect = hit(x,y);
        if (rect !== hover) setPoint(rect ?? null);
      }}
      onClick={e => {
        const rect = hit(e.nativeEvent.offsetX,e.nativeEvent.offsetY);
        if (rect) activate(rect.node);
      }} />
    {model.labels.map(r => {
      const node = r.node;
      const label = shortName(node,r.w);
      const title = node.label + " · " + measure(node,area,root);
      if (node.kind === "country") return <div key={node.id} className="pt-label pt-country"
        data-small={r.w < 50 || r.h < 42 || undefined} data-end={r.x + 212 > width || undefined} style={position(r)}>
        <button type="button" aria-label={"Zoom into " + title} onClick={()=>activate(node)}
          onPointerEnter={()=>setPoint(null)} onFocus={()=>setPoint(null)}>
          {regional ? <CountryMark node={node}/> : <span>{node.key}</span>}
          <small aria-hidden="true">{title}</small>
        </button>
      </div>;
      const art = institutionMark(node);
      const amount = area === "Funding" && (node.tile
        ? r.h > 65 && r.w > 105
        : r.h > (art ? 65 : 54) && r.w > (node.currency === "SEK" ? 92 : 75));
      const inspect = () => setPoint(model.tiles.find(t=>t.node===node) ?? null);
      return <div className={"pt-label pt-"+node.kind} key={node.id} style={position(r)}
        data-active={hover?.node===node || undefined}>
        <button type="button" onPointerEnter={inspect}
          onFocus={e=>{if(e.currentTarget.matches(":focus-visible")) inspect();}} onBlur={()=>setPoint(null)}
          onClick={()=>activate(node)}
          style={!art && node.kind === "organisation" ? {fontSize:Math.min(23, Math.max(13,Math.min(r.w/(label.length*.57 + 1.7),r.h/7)))} : undefined}
          aria-label={(node.tile ? "Open " : "Zoom into ") + title}>
          {art ? <Logo art={art} box={r} amount={amount}/> : <span>{label}</span>}
          {amount && <small key={area}>{measure(node,area,root)}</small>}
        </button>
      </div>;
    })}
    {hint && model.tiles.includes(hint) && <div key={hint.node.id} className="pt-hover" data-visible={hint === hover || undefined} aria-hidden={hint !== hover}>
      <span className="pt-highlight" style={position(hint)} />
      <TileHint rect={hint} area={area} root={root} width={width} height={height} />
    </div>}
    <span className="pt-sr" aria-live="polite">{hover && hover.node.label + " · " + measure(hover.node,area,root)}</span>
  </div>;
}

type Props = {
  rows: TimelineRow[]; area: Area; people: Person[];
  snapshot?: CitationSnapshot; selectionKey: string;
  domains: Map<string,Domain>; countries: Map<string,string>;
};

function findPath(roots:TreeNode[], id:string | null): TreeNode[] {
  if (!id) return [];
  for (const node of roots) {
    if (node.id === id) return [node];
    if (id.startsWith(node.id + "/")) return [node,...findPath(node.children,id)];
  }
  return [];
}

export function PortfolioTreemap({rows,area,people,domains,countries,snapshot,selectionKey}:Props) {
  const { state, dispatch } = useAppState();
  const [focus, setFocus] = useState<{id:string; label:string; selectionKey:string} | null>(null);
  // Reset local drill-down without remounting the canvas when the basis changes.
  if (focus && focus.selectionKey !== selectionKey) setFocus(null);
  const basis = useMemo(() => {
    const Funding = portfolioTrees(rows,state.scope,"Funding",people,undefined,domains);
    const Papers = portfolioTrees(rows,state.scope,"Papers",people,undefined,domains);
    return {Funding,Papers,layout:portfolioLayout(Funding,Papers)};
  },[rows,state.scope,people,domains]);
  const trees = useMemo(() => area === "Citations" ? portfolioTrees(rows,state.scope,area,people,snapshot,domains)
    : basis[area],[basis,rows,state.scope,area,people,snapshot,domains]);
  const sized = useMemo(() => sizeTrees(trees,state.timeWindow),[trees,state.timeWindow]);
  const path = findPath(sized,focus?.id ?? null);
  const panel = path.at(-1) ?? sized[0];
  const zoom: Zoom = node => {
    // A byline address need not be a grant recipient. Zoom locally to keep
    // all contributing papers, even on projects coordinated elsewhere.
    if (area === "Funding" && node && (state.scope === NORDICS_SCOPE || state.scope.startsWith("country:"))) {
      if (node.kind === "country" && COUNTRY_LABELS[node.key]) {
        dispatch({type:"SET_SCOPE",scope:"country:" + node.key});
        return;
      }
      if (node.kind === "organisation" && countries.has(node.key)) {
        dispatch({type:"SET_SCOPE",scope:node.key});
        return;
      }
    }
    setFocus(node ? {id:node.id,label:node.label,selectionKey} : null);
  };
  const back = path.length > 2 && sized[0].children.length > 1 ? path[path.length-2] : null;
  const parentCountry = countries.get(state.scope);
  useEffect(() => {
    if (!focus && !parentCountry) return;
    function escape(e:KeyboardEvent) {
      if (e.key !== "Escape" || document.querySelector("dialog[open], :popover-open") ||
        e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (focus) setFocus(back && {id:back.id,label:back.label,selectionKey});
      else if (parentCountry) dispatch({type:"SET_SCOPE",scope:"country:" + parentCountry});
    }
    document.addEventListener("keydown",escape);
    return () => document.removeEventListener("keydown",escape);
  },[focus,back,parentCountry,dispatch,selectionKey]);
  if (focus && path.at(-1)?.id !== focus.id) return <div className="pv-empty">
    <p>{focus.label} · No {area.toLowerCase()} in this selection</p>
    <button onClick={()=>zoom(null)}>Zoom out</button>
  </div>;
  if (!panel) return <div className="pv-empty">{
    area === "Funding" ? "No recorded amounts in this period" : area === "Papers" ? "No matching author affiliations" : "No dated citations with matching affiliations"
  }</div>;
  const sourceName = panel.currency === "EUR" ? "CORDIS" : "Swecris";
  return <section className="pt-panel" aria-label={sourceName + " · " + area}>
    {focus && <div className="pt-heading">
        <button className="pt-back" aria-label="Zoom out" onClick={()=>zoom(back)}>←</button>
        {path.slice(1).map(node => <button key={node.id} className="pt-crumb" disabled={node===panel}
          title={node.label} aria-label={node.label} onClick={()=>zoom(node)}>{node.label}</button>)}
      <span className="pt-total">{area !== "Funding" && path.length>1 ? share(panel.value,path[0].value) + " of " + measure(path[0],area) : measure(panel,area)}</span>
    </div>}
    {panel.value > 0 ? <Mosaic root={panel} area={area} zoom={zoom} layout={basis.layout}/> : <div className="pv-empty">No data in this period</div>}
  </section>;
}
