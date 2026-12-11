import type { FieldScene } from "./dynamicFields";
import type { TaxPerson } from "../types";
import { cellPath, sectorBandPath, taxNodePath, TAX_UNI_COUNTRY, type TaxRings } from "./taxonomy";

/** Count researchers at their canonical corpus institution, including all
 * descendants of the selected field/subfield. Input already has scope/period filters.
 * This measures presence in the corpus, not quality or topic-specific paper output.
 */
function largestGroupsInArea(people: TaxPerson[], path: string, group:(person:TaxPerson)=>string|undefined) {
  const parts = path.split("›");
  const counts = new Map<string, number>();
  for (const person of people) {
    if (!parts.every((part, index) => person.tax_path?.[index] === part)) continue;
    const id=group(person);
    if(id) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const ranked = [...counts].map(([id, count]) => ({ id, count }))
    .sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
  return ranked.filter(entry => entry.count === ranked[0]?.count);
}

export function leadingInstitutionsInArea(people:TaxPerson[],path:string) {
  return largestGroupsInArea(people,path,p=>p.university).map(({id,count})=>({university:id,count}));
}

export function leadingCountriesInArea(people:TaxPerson[],path:string) {
  return largestGroupsInArea(people,path,p=>TAX_UNI_COUNTRY.get(p.university)).map(({id,count})=>({country:id,count}));
}

/** A taxonomy path is stable across entity/period changes, including zero area.
 * Selection reads the scene; it never changes membership or layout weights. */
export function disciplineSelection(scene:FieldScene,path:string,rings:TaxRings) {
  const node=scene.arcs.find(n=>taxNodePath(n)===path);
  if(!node) return null;
  const nodes=node.ancestors().reverse().filter(n=>n.depth>0);
  const occupied=node.x1-node.x0>1e-8;
  return {
    nodes,
    count:node.value??0,
    share:scene.classified ? (node.value??0)/scene.classified : 0,
    bands:nodes.filter(n=>n.x1-n.x0>1e-8).map(n=>({path:taxNodePath(n),d:sectorBandPath(n,rings)??""})),
    outline:occupied ? cellPath(node.x0,node.x1,rings.ringIn[node.depth],rings.ringOut[3]) : null,
  };
}
