import { useLayoutEffect, useRef } from "react";
import type { MosaicIsland, MosaicTile } from "../../lib/mosaic";
import type { FieldScene } from "../../lib/dynamicFields";
import type { TaxRings } from "../../lib/taxonomy";
import { paintFieldScene } from "../../lib/paintFieldScene";

interface Selection { key:string; islands:MosaicIsland[]; tiles:MosaicTile[] }
interface Props {
  selection:Selection|null;
  scene:FieldScene|null;
  rings:TaxRings;
  enabled:boolean;
  width:number; height:number;
  transform:{x:number;y:number;k:number};
}
const DURATION=600;

/** Paint each image once; let the compositor fade the actual visible layers.
 * No canvas redraw or React update is needed on animation frames. */
export default function SplinterOverlay({selection,scene,rings,enabled,width,height,transform}:Props) {
  const surface=useRef<HTMLDivElement>(null);
  const base=useRef<HTMLCanvasElement|null>(null);
  const layers=useRef(new Map<string,HTMLCanvasElement>());
  const animations=useRef<Animation[]>([]);

  useLayoutEffect(()=>{
    const host=surface.current;
    if(!host) return;
    const image=document.createElement("canvas");
    image.className="splinter-backdrop";
    image.style.opacity="1";
    if(scene) paintFieldScene(image,scene,rings,{width,height},transform);
    host.replaceChildren(image);
    base.current=image;
    layers.current.clear();
    return ()=>{
      animations.current.forEach(animation=>animation.cancel());
      animations.current=[];
      host.parentElement?.removeAttribute("data-splinter-rendering");
    };
  },[scene,rings,width,height,transform]);

  useLayoutEffect(()=>{
    const host=surface.current, backdrop=base.current;
    if(!host || !backdrop || !scene) return;
    const root=host.parentElement!;
    // Capture visible opacity before cancelling an interrupted transition.
    for(const image of [backdrop,...layers.current.values()]) image.style.opacity=getComputedStyle(image).opacity;
    animations.current.forEach(animation=>animation.cancel());
    animations.current=[];
    if(!enabled) {
      root.removeAttribute("data-splinter-rendering");
      for(const image of layers.current.values()) image.remove();
      layers.current.clear(); backdrop.style.opacity="1";
      return;
    }
    const target=selection;
    if(target && !layers.current.has(target.key)) {
      const image=document.createElement("canvas");
      image.className="splinter-selection";
      image.style.opacity="0";
      image.width=backdrop.width; image.height=backdrop.height;
      const ctx=image.getContext("2d")!;
      const dpr=window.devicePixelRatio || 1;
      ctx.setTransform(dpr,0,0,dpr,0,0);
      ctx.translate(transform.x,transform.y); ctx.scale(transform.k,transform.k); ctx.translate(rings.cx,rings.cy);
      ctx.globalAlpha=.94; ctx.lineWidth=.4; ctx.strokeStyle="rgba(255,255,255,.5)";
      for(const tile of target.tiles) {
        const path=new Path2D(tile.d); ctx.fillStyle=tile.fill; ctx.fill(path); ctx.stroke(path);
      }
      ctx.globalAlpha=1; ctx.strokeStyle="#707972"; ctx.lineWidth=1.3/transform.k;
      for(const island of target.islands) ctx.stroke(new Path2D(island.d));
      layers.current.set(target.key,image);
      host.appendChild(image);
    }
    if(!target && !layers.current.size) { root.removeAttribute("data-splinter-rendering"); return; }
    const reduced=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const running:Animation[]=[];
    const fade=(image:HTMLCanvasElement,to:number)=>{
      const from=Number(image.style.opacity);
      image.style.opacity=String(to);
      if(!reduced && from!==to) running.push(image.animate([{opacity:from},{opacity:to}],
        {duration:DURATION,easing:"cubic-bezier(.4,0,.2,1)"}));
    };
    fade(backdrop,target ? .17 : 1);
    // Cached canvases are imperative DOM layers, not React state.
    // eslint-disable-next-line react/immutability
    for(const [key,image] of layers.current) fade(image,key===target?.key ? 1 : 0);
    animations.current=running;
    root.setAttribute("data-splinter-rendering","true");
    const finish=()=>{
      if(animations.current!==running) return;
      for(const [key,image] of layers.current) if(key!==target?.key) { image.remove(); layers.current.delete(key); }
      if(!target) root.removeAttribute("data-splinter-rendering");
    };
    if(!running.length) finish();
    else void Promise.allSettled(running.map(animation=>animation.finished)).then(finish);
  },[selection,scene,rings,width,height,transform,enabled]);

  return <div ref={surface} className="field-splinter-overlay" data-splinter-key={selection?.key} aria-hidden="true" />;
}
