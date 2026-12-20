import { CITY_UNIS } from "../../lib/cityGeo";
import { addMix, type Mix } from "../../funding/mapReadings";
import type { HeatNode } from "./universityHeat";

const city = new Map(Object.entries(CITY_UNIS).flatMap(([name,unis]) => unis.map(uni => [uni,name] as const)));
export type Summit = { name: string; x: number; y: number; value: number; mix: Mix; members: string[] };

// The heat itself stays at the exact campus coordinates. Pool only the
// colour key and the patent ring for campuses sharing the same city.
export function summits(nodes: HeatNode[]) {
  const groups = new Map<string,Summit>();
  for (const n of nodes) {
    const name = city.get(n.name) ?? n.name;
    const g = groups.get(name) ?? { name, x:0, y:0, value:0, mix:{}, members:[] as string[] };
    g.x += n.x * n.value;
    g.y += n.y * n.value;
    g.value += n.value;
    g.members.push(n.name);
    if (n.mix) addMix(g.mix,n.mix);
    groups.set(name,g);
  }
  return [...groups.values()].map(g => ({ ...g,x:g.x/g.value,y:g.y/g.value }));
}

type Point = [number,number];
// Clip the local palette to the nearest summit. Neighbouring campuses
// can share a contour without either painting over the other's centre.
export function cell(site: Summit, sites: Summit[]) {
  const {x,y} = site;
  const r = 76;
  let points: Point[] = [[x-r,y-r],[x+r,y-r],[x+r,y+r],[x-r,y+r]];
  for (const next of sites) {
    const dx = next.x-x, dy = next.y-y;
    if (next === site || Math.abs(dx)>2*r || Math.abs(dy)>2*r) continue;
    const mid = (dx*dx + dy*dy)/2;
    const side = ([a,b]:Point) => (a-x)*dx + (b-y)*dy - mid;
    const clipped: Point[] = [];
    for (let i=0;i<points.length;i++) {
      const a=points[i], b=points[(i+1)%points.length];
      const p=side(a), q=side(b);
      if (p<=0) clipped.push(a);
      if ((p<=0)!==(q<=0)) {
        const f=p/(p-q);
        clipped.push([a[0]+f*(b[0]-a[0]),a[1]+f*(b[1]-a[1])]);
      }
    }
    points=clipped;
  }
  return points.map(([a,b]) => a.toFixed(2)+","+b.toFixed(2)).join(" ");
}

export function segments(mix: Mix, order: string[]) {
  const keys = [...order,"unknown"];
  const total = keys.reduce((s,k) => s+(mix[k]||0),0);
  let angle = -Math.PI/2;
  if (!total) return [];
  return keys.flatMap(k => {
    const value = mix[k]||0;
    if (!value) return [];
    const start = angle;
    angle += 2*Math.PI*value/total;
    return [{ key:k,start,end:angle }];
  });
}
