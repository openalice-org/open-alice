import { yearBounds } from "../lib/people";
import { peopleForScope } from "../lib/institutions";
import type { Person, TimeWindow } from "../types";
import { shardIds, type Shard, type SimulatedDomain } from "./mockShards";
import evidence from "./quantumLayers.json";

export const layerGroups = ["Modalities", "Materials", "Methods"] as const;
export type LayerGroup = typeof layerGroups[number];
export type LayerKey = keyof typeof evidence;

// One selection across groups. The seed and domains only drive the two simulated fields.
export const layers: Record<LayerKey, {
  label: string;
  group: LayerGroup;
  seed: number;
  domains: SimulatedDomain[];
}> = {
  diamond: { label: "Colour centres in diamond", group: "Modalities", seed: 103, domains: ["imaging", "metrology", "etching", "inspection"] },
  circuits: { label: "Superconducting circuits", group: "Modalities", seed: 257, domains: ["links", "deposition", "lithography", "integration"] },
  integrated: { label: "Integrated photonics", group: "Modalities", seed: 379, domains: ["links", "processing", "lithography", "integration"] },
  dots: { label: "Quantum dots", group: "Modalities", seed: 613, domains: ["imaging", "processing", "deposition", "inspection"] },
  diamondMaterial: { label: "Diamond", group: "Materials", seed: 677, domains: ["metrology", "processing", "deposition", "etching"] },
  graphene: { label: "Graphene", group: "Materials", seed: 727, domains: ["links", "metrology", "deposition", "integration"] },
  siliconCarbide: { label: "Silicon carbide", group: "Materials", seed: 769, domains: ["metrology", "processing", "etching", "lithography"] },
  lithiumNiobate: { label: "Lithium niobate", group: "Materials", seed: 827, domains: ["links", "processing", "etching", "integration"] },
  interferometry: { label: "Interferometry", group: "Methods", seed: 887, domains: ["metrology", "imaging", "inspection", "lithography"] },
  microscopy: { label: "Microscopy", group: "Methods", seed: 929, domains: ["imaging", "inspection", "lithography"] },
  spectroscopy: { label: "Spectroscopy", group: "Methods", seed: 971, domains: ["metrology", "imaging", "inspection", "deposition"] },
  tomography: { label: "Tomography", group: "Methods", seed: 1021, domains: ["imaging", "inspection", "integration"] },
};
export const layerKeys = Object.keys(layers) as LayerKey[];
export type Cohorts = Record<Shard, Person[]>;
type Works = number[][]; // [year, work ID] from the local export or the fixture
type Index = Record<Shard, Map<string, Works>>;
export type LayerSelection = {
  key: LayerKey;
  works: Map<string, number[]>;
  counts: Map<string, number>;
  total: number;
  fields: Record<Shard, number>;
  distinct: number;
};

// Synthetic tags belong to individual simulated works, never to the real
// researcher or to a similarly named domain. Keep them stable when scrubbing.
export function buildIndex(cohorts: Cohorts, key: LayerKey): Index {
  const quantum = new Map(Object.entries(evidence[key]).map(([id, works]) => ["https://openalex.org/" + id, works] as const));
  const result: Index = { quantum, photonics: new Map(), nanofab: new Map() };
  const { seed, domains } = layers[key];
  for (const shard of ["photonics", "nanofab"] as const) {
    for (const p of cohorts[shard]) {
      const tags: Works = [];
      for (const w of p.shardProfile!.papers) {
        let hash = Math.imul(w.wid ^ seed, 0x45d9f3b);
        hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
        const sample = (hash ^ (hash >>> 16)) >>> 0;
        const probability = w.mockDomain && domains.includes(w.mockDomain) ? .018 : .0015;
        if (sample / 4294967296 < probability) tags.push([w.year, w.wid]);
      }
      if (tags.length) result[shard].set(p.id, tags);
    }
  }
  return result;
}

export function matchesInPeriod(index: Index, period: TimeWindow) {
  const [from, to] = yearBounds(period);
  const hits: Record<Shard, Map<string, number[]>> = { quantum: new Map(), photonics: new Map(), nanofab: new Map() };
  for (const field of shardIds) {
    for (const [id, works] of index[field]) {
      const ids = works.filter(([year]) => year >= from && year <= to).map(([, wid]) => wid);
      if (ids.length) hits[field].set(id, ids);
    }
  }
  return hits;
}

// Whole fields are destinations. They share geography, years and the patent
// constraint, while the local reading also respects the selected domain and overlaps.
export function readLayer(key: LayerKey, hits: ReturnType<typeof matchesInPeriod>, cohorts: Cohorts,
  countries: Map<string, string>, selected: Person[], shard: Shard, scope: string, patentsOnly: boolean): LayerSelection {
  const fields = { quantum: 0, photonics: 0, nanofab: 0 };
  const distinct = new Set<string>();
  for (const field of shardIds) {
    for (const p of peopleForScope(cohorts[field], scope, countries)) {
      if (!hits[field].has(p.id) || (patentsOnly && !p.total_patents)) continue;
      fields[field]++;
      distinct.add(p.id);
    }
  }
  const counts = new Map<string, number>();
  const works = new Map<string, number[]>();
  for (const p of selected) {
    const ids = hits[shard].get(p.id);
    if (!ids) continue;
    works.set(p.id, ids);
    for (const id of [p.university, "country:" + countries.get(p.university)]) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return { key, works, counts, total: selected.length, fields, distinct: distinct.size };
}
