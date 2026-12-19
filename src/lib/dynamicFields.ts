import { domains } from "../fields/mockShards";
import { hierarchy, partition } from "d3-hierarchy";
import type { TaxNode, TaxPerson, TimeWindow } from "../types";
import { assignedDepth, cellPath, contentRingIn, taxNodePath, type TaxHierarchyNode, type TaxRings, mixHex } from "./taxonomy";
import { domainProbsOf, type MosaicOwner, type MosaicResult, type UniAggregateOwner } from "./mosaic";
import { personPaperCountForWindow } from "./people";
import { islandBounds } from "./taxonomyFocus";
import { DOMAIN_COLORS } from "./ternary";

export const PROFILE_KEYS = ["computing", "communication", "sensing", "other"] as const;
export interface FieldBlock {
  id: string; path: string; owner: MosaicOwner; weight: number;
  // Unit angle and unit squared radius inside a field's content band.
  u0: number; u1: number; v0: number; v1: number;
  shares: number[]; opacity?: number;
}
export interface FieldScene {
  fills: string[];
  root: TaxHierarchyNode; arcs: TaxHierarchyNode[];
  blocks: Map<string, FieldBlock>; aggregation: boolean;
  classified: number; missingWeights: number;
  resolveBlock?: (id:string) => FieldBlock | undefined;
}
interface Entry { owner: MosaicOwner; weight: number; shares: number[]; opacity?: number }
function sharesOf(owner: MosaicOwner): number[] {
  if ("shardProfile" in owner && owner.shardProfile) return owner.shardProfile.shares;
  const probs = domainProbsOf(owner);
  const values = PROFILE_KEYS.map(k => Math.max(0, probs?.[k] ?? 0));
  const total = values.reduce((a,b) => a+b, 0);
  return total ? values.map(v => v/total) : [0,0,0,1];
}

/** Stable taxonomy order; each classified active researcher contributes one
 * home path. No publication weight or selected person enters this partition. */
export function fieldLayout(tree: TaxNode, people: TaxPerson[]) {
  const counts = new Map<string, number>();
  for (const p of people) {
    if (!p.tax_path?.length) continue;
    const key = p.tax_path.join("›");
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  // Copy nodes: d3 scratch weights must never mutate the loaded source tree.
  const root = hierarchy(tree).copy();
  root.each(n => { n.data = { ...n.data, __own: n.depth ? counts.get(taxNodePath(n)) ?? 0 : 0 }; });
  root.sum(d => d.__own ?? 0);
  const placed = partition<TaxNode>().size([Math.PI*2, 1])(root);
  return { root: placed, arcs: placed.descendants().filter(n => n.depth > 0) };
}

/** Fixed binary topology from the full corpus, split by ID, never by changing
 * weights or aspect ratio. Zero-weight leaves keep their collapsed position.
 * Splitting squared radius makes the allocated polar area exactly weighted. */
function boxes(entries: Entry[], path: string, out: Map<string, FieldBlock>,
  u0=0, u1=1, v0=0, v1=1, depth=0) {
  if (!entries.length) return;
  if (entries.length === 1) {
    const e = entries[0]; const id = `${path}::${e.owner.id}`;
    out.set(id, { ...e, id, path, u0, u1, v0, v1 }); return;
  }
  const cut = Math.floor(entries.length/2);
  const left = entries.slice(0,cut), right = entries.slice(cut);
  const a = left.reduce((s,e) => s+e.weight,0), b = right.reduce((s,e) => s+e.weight,0);
  const fraction = a+b ? a/(a+b) : .5;
  if (depth%2 === 0) {
    const split = u0+(u1-u0)*fraction;
    boxes(left,path,out,u0,split,v0,v1,depth+1);
    boxes(right,path,out,split,u1,v0,v1,depth+1);
  } else {
    const split = v0+(v1-v0)*fraction;
    boxes(left,path,out,u0,u1,v0,split,depth+1);
    boxes(right,path,out,u0,u1,split,v1,depth+1);
  }
}

export function buildFieldScene(tree: TaxNode, corpus: TaxPerson[], people: TaxPerson[],
  window: TimeWindow, aggregation: boolean, matches?: ReadonlyMap<string, unknown>): FieldScene {
  const layout = fieldLayout(tree, people);
  const active = new Map(people.map(p => [p.id, p]));
  let missingWeights = 0;
  for (const p of people) if (personPaperCountForWindow(p,window) == null) missingWeights++;
  const groups = new Map<string, Entry[]>();
  for (const person of corpus) {
    const path = person.tax_path ?? [];
    const depth = Math.min(assignedDepth(person), path.length);
    const weight = active.has(person.id) ? Math.max(0,personPaperCountForWindow(person,window) ?? 0) : 0;
    for (let d=1; d<=depth; d++) {
      const key = path.slice(0,d).join("›");
      const group = groups.get(key) ?? [];
      const opacity = matches ? (matches.has(person.id) ? 1 : .15) : undefined;
      group.push({ owner: person, weight, shares: sharesOf(person), opacity }); groups.set(key,group);
    }
  }
  const blocks = new Map<string, FieldBlock>();
  for (const [path, group] of groups) {
    let entries = group;
    if (aggregation) {
      const unis = new Map<string, Entry[]>();
      for (const e of group) { const g = unis.get(e.owner.university) ?? []; g.push(e); unis.set(e.owner.university,g); }
      entries = [...unis].map(([uni, group]) => {
        const weight = group.reduce((s,e) => s+e.weight,0);
        const shares = group[0].shares.map((_,i) => weight ? group.reduce((s,e) => s+e.shares[i]*e.weight,0)/weight : i===3 ? 1 : 0);
        const count = group.filter(e => active.has(e.owner.id)).length;
        const owner: UniAggregateOwner = { isUni:true,id:`uni::${uni}`,name:uni,university:uni,
          people:count,quantum_papers:weight,totalPeople:count,totalPapers:weight,arcName:path.split("›").at(-1)!,arcDepth:path.split("›").length,
          domain_probs_specter:{ computing:shares[0],communication:shares[1],sensing:shares[2],other:shares[3] },
          domain_top_specter:"unknown",domain_confidence_specter:0 };
        // Each branch has its own set of members. A hit at one university
        // lights its block in this branch only. The geometry stays intact.
        const opacity = matches ? (group.some(e => e.weight > 0 && e.opacity === 1) ? 1 : .15) : undefined;
        return { owner, weight, shares, opacity };
      });
    }
    entries.sort((a,b) => a.owner.id < b.owner.id ? -1 : a.owner.id > b.owner.id ? 1 : 0);
    boxes(entries,path,blocks);
  }
  const fills = corpus[0]?.shardProfile ? domains[corpus[0].shardProfile.shard].map(d=>mixHex(d.colour,"#ffffff",.55)) : PROFILE_FILLS;
  return { ...layout, blocks, fills, aggregation, classified:layout.root.value ?? 0, missingWeights };
}

const lerp = (a:number,b:number,t:number) => a+(b-a)*t;
/** Interpolate one shared numeric scene, including zero-width field nodes.
 * An interrupted transition starts from the actual displayed scene. */
function blockAt(scene:FieldScene,id:string) {
  return scene.blocks.get(id) ?? scene.resolveBlock?.(id);
}
function blendBlock(a:FieldBlock|undefined,b:FieldBlock|undefined,t:number):FieldBlock|undefined {
  if (!b) return a ? {...a,opacity:(a.opacity ?? 1)*(1-t)} : undefined;
  return { ...b,
    weight:lerp(a?.weight ?? 0,b.weight,t),opacity:lerp(a ? a.opacity ?? 1 : 0,b.opacity ?? 1,t),
    u0:lerp(a?.u0 ?? b.u0,b.u0,t),u1:lerp(a?.u1 ?? b.u1,b.u1,t),
    v0:lerp(a?.v0 ?? b.v0,b.v0,t),v1:lerp(a?.v1 ?? b.v1,b.v1,t),
    shares:b.shares.map((v,i)=>lerp(a?.shares[i] ?? v,v,t)) };
}

/** Prepare once per destination. Only visible/entering/exiting blocks need
 * per-frame work. Invisible leaves remain lazily resolvable at their EXACT
 * interpolated position if a rapid reversal makes them visible again. */
export function createFieldInterpolator(from:FieldScene,to:FieldScene) {
  const oldArcs=new Map(from.arcs.map(n=>[taxNodePath(n),n]));
  const targetArcs=new Map(to.arcs.map(n=>[taxNodePath(n),n]));
  const ids=new Set([...from.blocks.values(),...to.blocks.values()].filter(b=>b.weight>0).map(b=>b.id));
  const pairs=[...ids].map(id=>({id,a:blockAt(from,id),b:blockAt(to,id)}));
  return (t:number):FieldScene=>{
    if(t<=0) return from;
    if(t>=1) return to;
    const root=to.root.copy() as TaxHierarchyNode;
    root.each(n=>{
      const target=n.depth ? targetArcs.get(taxNodePath(n))! : to.root;
      const old=n.depth ? oldArcs.get(taxNodePath(n)) : from.root;
      n.x0=lerp(old?.x0 ?? target.x0,target.x0,t); n.x1=lerp(old?.x1 ?? target.x1,target.x1,t);
      n.y0=target.y0; n.y1=target.y1;
    });
    const blocks=new Map<string,FieldBlock>();
    for(const {id,a,b} of pairs) blocks.set(id,blendBlock(a,b,t)!);
    return {...to,root,arcs:root.descendants().filter(n=>n.depth>0),blocks,
      resolveBlock:(id)=>blendBlock(blockAt(from,id),blockAt(to,id),t)};
  };
}
export function interpolateFieldScene(from:FieldScene,to:FieldScene,t:number):FieldScene {
  return createFieldInterpolator(from,to)(t);
}

/** Shared exact geometry for the SVG resting view and canvas motion layer. */
export function visitSceneBlocks(scene:FieldScene,rings:TaxRings,
  visit:(b:FieldBlock,a0:number,a1:number,r0:number,r1:number)=>void) {
  const arcs=new Map(scene.arcs.map(n=>[taxNodePath(n),n]));
  for (const b of scene.blocks.values()) {
    if (b.weight<=0) continue;
    const n=arcs.get(b.path); if (!n || n.x1-n.x0<1e-8) continue;
    const inner=contentRingIn(n.depth,rings.ringIn,rings.ringOut), outer=rings.ringOut[n.depth];
    const r0=Math.sqrt(inner*inner+(outer*outer-inner*inner)*b.v0);
    const r1=Math.sqrt(inner*inner+(outer*outer-inner*inner)*b.v1);
    const a0=n.x0+(n.x1-n.x0)*b.u0, a1=n.x0+(n.x1-n.x0)*b.u1;
    if (a1-a0<1e-9 || r1-r0<1e-6) continue;
    visit(b,a0,a1,r0,r1);
  }
}

export const PROFILE_FILLS = PROFILE_KEYS.map(key => key === "other" ? "#b3b4ad" : mixHex(DOMAIN_COLORS[key],"#ffffff",.55));

export function sceneMosaic(scene:FieldScene,rings:TaxRings):MosaicResult {
  const result:MosaicResult={islands:[],tiles:[]};
  visitSceneBlocks(scene,rings,(b,a0,a1,r0,r1)=>{
    const d=cellPath(a0,a1,r0,r1) ?? "";
    result.islands.push({id:b.id,ownerId:b.owner.id,owner:b.owner,d,opacity:b.opacity,cell:{a0,a1,r0,r1},bounds:islandBounds(a0,a1,r0,r1)});
    let start=a0;
    scene.fills.forEach((_,i)=>{
      const key = PROFILE_KEYS[i] ?? String(i);
      const end=start+(a1-a0)*b.shares[i];
      if(end>start) result.tiles.push({id:`${b.id}::${key}`,islandId:b.id,ownerId:b.owner.id,owner:b.owner,
        key:`${b.id}::${key}`,arc:b.path,cell:{a0:start,a1:end,r0,r1},d:cellPath(start,end,r0,r1) ?? "",opacity:b.opacity,fill:scene.fills[i]});
      start=end;
    });
  });
  return result;
}
