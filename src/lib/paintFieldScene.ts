import { disciplineSelection } from "./disciplineSelection";
import { arc, type DefaultArcObject } from "d3-shape";
import { PROFILE_FILLS, visitSceneBlocks, type FieldScene } from "./dynamicFields";
import { arcFill, sectorBandH, type TaxRings } from "./taxonomy";

export interface FieldEmphasis { universities:ReadonlySet<string>; strength:number }

/** Motion-only renderer. The exact same numeric scene and block geometry feed
 * SVG at rest. No per-frame React reconciliation or thousands of DOM writes. */
export function paintFieldScene(canvas:HTMLCanvasElement,scene:FieldScene,rings:TaxRings,
  size:{width:number;height:number}, transform:{x:number;y:number;k:number}, pinnedPath:string|null=null,
  emphasis:FieldEmphasis|null=null) {
  const ctx=canvas.getContext("2d"); if(!ctx) return;
  const dpr=window.devicePixelRatio || 1;
  const width=Math.round(size.width*dpr),height=Math.round(size.height*dpr);
  if(canvas.width!==width || canvas.height!==height) { canvas.width=width; canvas.height=height; }
  ctx.setTransform(dpr,0,0,dpr,0,0); ctx.clearRect(0,0,size.width,size.height);
  ctx.translate(transform.x,transform.y); ctx.scale(transform.k,transform.k); ctx.translate(rings.cx,rings.cy);
  const shape=arc<DefaultArcObject>().context(ctx);
  const path=(a0:number,a1:number,r0:number,r1:number,padAngle=0)=>{
    ctx.beginPath(); shape({startAngle:a0,endAngle:a1,innerRadius:r0,outerRadius:r1,padAngle});
  };
  const arcs=scene.arcs.filter(n=>n.x1-n.x0>1e-8);
  const strength=emphasis?.strength??0;
  const backdrop=1-.83*strength;
  ctx.globalAlpha=backdrop; ctx.strokeStyle="#f7f8f2"; ctx.lineWidth=1;
  for(const n of arcs) {
    path(n.x0,n.x1,rings.ringIn[n.depth],rings.ringOut[n.depth],.0045);
    ctx.fillStyle=arcFill(n); ctx.fill(); ctx.stroke();
  }
  visitSceneBlocks(scene,rings,(b,a0,a1,r0,r1)=>{
    ctx.globalAlpha=(b.opacity??1)*.94*(emphasis?.universities.has(b.owner.university) ? 1 : backdrop);
    ctx.strokeStyle="rgba(255,255,255,.5)"; ctx.lineWidth=.4;
    let start=a0;
    for(let i=0;i<4;i++) {
      const end=start+(a1-a0)*b.shares[i];
      if(end>start) { path(start,end,r0,r1); ctx.fillStyle=PROFILE_FILLS[i]; ctx.fill(); ctx.stroke(); }
      start=end;
    }
  });
  // Match SVG's non-scaling, whole-block outlines after all colour fills.
  ctx.strokeStyle="#fafbf5"; ctx.lineWidth=.65/transform.k;
  visitSceneBlocks(scene,rings,(b,a0,a1,r0,r1)=>{
    ctx.globalAlpha=(b.opacity??1)*backdrop; path(a0,a1,r0,r1); ctx.stroke();
  });
  // Carry the actual splinter emphasis into the morph; its outlines travel with
  // the same interpolated blocks and fade as the new full profile comes forward.
  if(emphasis && strength>0) {
    ctx.strokeStyle="#707972"; ctx.lineWidth=1.3/transform.k;
    visitSceneBlocks(scene,rings,(b,a0,a1,r0,r1)=>{
      if(!emphasis.universities.has(b.owner.university)) return;
      ctx.globalAlpha=(b.opacity??1)*strength; path(a0,a1,r0,r1); ctx.stroke();
    });
  }
  ctx.globalAlpha=backdrop; ctx.lineWidth=.5/transform.k; ctx.setLineDash([3/transform.k,3/transform.k]);
  ctx.strokeStyle="rgba(65,68,61,.12)"; ctx.fillStyle="rgba(246,244,238,.985)";
  for(const n of arcs) {
    const r0=rings.ringIn[n.depth]+1.2;
    path(n.x0,n.x1,r0,Math.min(rings.ringOut[n.depth]-2,r0+sectorBandH(n.depth)),.002);
    ctx.fill(); ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.globalAlpha=1;
  if(pinnedPath) {
    const selection=disciplineSelection(scene,pinnedPath,rings);
    ctx.strokeStyle="#4e6d80"; ctx.lineWidth=1.25/transform.k; ctx.setLineDash([3/transform.k,3/transform.k]);
    for(const band of selection?.bands??[]) ctx.stroke(new Path2D(band.d));
    ctx.setLineDash([]); ctx.lineWidth=1.8/transform.k;
    if(selection?.outline) ctx.stroke(new Path2D(selection.outline));
  }
}
