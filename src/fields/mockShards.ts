import type { Dataset, Person, TaxNode, TaxPerson, TaxonomyDataset, TimeWindow } from "../types";
import type { PersonPaper } from "../lib/personPapers";
import { universityCountryMap } from "../lib/institutions";
import { isYearRange, yearBounds } from "../lib/people";

// One possible classification of this shard, by purpose. These are working labels.
export const shardNames = { quantum: "Quantum", photonics: "Photonics", nanofab: "Nanofabrication" } as const;
export type Shard = keyof typeof shardNames;
export type SimulatedShard = Exclude<Shard,"quantum">;
export const shardIds = Object.keys(shardNames) as Shard[];
const photonDomains = [
  { id: "links", label: "Communication", colour: "#24aa69", topics: ["Fibre networks", "Optical interconnects", "Free-space links"] },
  { id: "imaging", label: "Imaging", colour: "#9560a7", topics: ["Microscopy", "Optical tomography", "Computational imaging"] },
  { id: "metrology", label: "Sensing & Metrology", colour: "#407ed2", topics: ["Interferometry", "Spectroscopy", "Fibre sensors"] },
  { id: "processing", label: "Materials Processing", colour: "#d8873d", topics: ["Laser machining", "Photopolymerization", "Laser annealing"] },
] as const;
const nanoDomains = [
  { id: "deposition", label: "Deposition & Growth", colour: "#377cb8", topics: ["Thin films", "Atomic layer deposition", "Epitaxy"] },
  { id: "lithography", label: "Lithography & Patterning", colour: "#8d62ae", topics: ["Nanoimprint", "Resists", "Electron beam lithography"] },
  { id: "etching", label: "Etching", colour: "#d5892c", topics: ["Plasma etching", "Wet etching", "Atomic layer etching"] },
  { id: "inspection", label: "Characterization & Metrology", colour: "#219684", topics: ["Thin film metrology", "Defect inspection", "Surface analysis"] },
  { id: "integration", label: "Integration & Packaging", colour: "#c75d88", topics: ["Wafer bonding", "Chip integration", "Encapsulation"] },
] as const;
export const domains = { photonics: photonDomains, nanofab: nanoDomains };
export const simulatedDomains = [...photonDomains,...nanoDomains];
export type SimulatedDomain = typeof simulatedDomains[number]["id"];
export interface ShardProfile {
  shard: SimulatedShard;
  papers: PersonPaper[];
  shares: number[];
  primary: number;
}

function sequence(seed: number) {
  let n = seed;
  return () => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
    return n / 4294967296;
  };
}

function classify(papers: PersonPaper[], shard: SimulatedShard): ShardProfile {
  const purposes = domains[shard];
  const shares = purposes.map(d => papers.filter(p => p.mockDomain === d.id).length / papers.length);
  return { shard, papers, shares, primary: shares.indexOf(Math.max(...shares)) };
}

function corpusIndex(papers: PersonPaper[]) {
  return papers.map(p => p.citations).sort((a,b) => b-a).filter((n,i) => n > i).length;
}

// Keep synthetic work IDs local. Each work has exactly one tracked author in this fixture.
// Use the existing app's corpus metric slots only at the boundary with the shared views.
function withPapers(p: TaxPerson, papers: PersonPaper[], shard: SimulatedShard): TaxPerson {
  const profile = classify(papers,shard);
  return { ...p, shardProfile: profile, quantum_papers: papers.length,
    quantum_h_index: corpusIndex(papers), h_index: corpusIndex(papers) };
}

export function shardWindow(people: TaxPerson[], period: TimeWindow): TaxPerson[] {
  if (period === "all") return people;
  const [from, to] = yearBounds(period);
  const cumulative = isYearRange(period);
  return people.flatMap(p => {
    const profile = p.shardProfile!;
    const papers = profile.papers.filter(w => w.year >= from && w.year <= to);
    if (!papers.length) return [];
    const person = withPapers(p, papers, profile.shard);
    // Keep membership fixed during playback, as in Quantum.
    if (cumulative) person.shardProfile!.primary = profile.primary;
    return [person];
  });
}

const photonNames = "Alva Axel Anders Aino Bea Carl Casper Dag Eeva Elin Emil Emma Erik Freja Geir Hanna Hilma Hugo Ida Ilja Iris Jakob Johan Jonas Karin Kasper Klara Lars Lea Linnea Liv Lukas Maja Maria Mikael Nils Noah Oskar Per Pia Rasmus Rosa Saga Sara Signe Sofia Tove Wilma Yrsa Ylva".split(" ");
const nanoNames = "Ada Agne Agnes Albert Alma Amalie Ann Arne Astrid August Birgit Bo Britta Cecilia Christian David Ebba Edvin Elsa Ester Finn Frida Fredrik Gustaf Helena Holger Inger Ingrid Isak Jenny Jens Joakim Joel Jonna Julia Katja Lena Louise Malin Mikkel Otto Peder Pontus Rickard Sanna Siv Stella Sven Viktor".split(" ");
const last = "Aalto Aaltonen Ahlberg Alm Andersson Berg Björk Blom Dahl Ek Ekström Engström Falk Foss Gran Gustafsson Hansen Holm Iversen Jakobsen Järvi Karlsson Koski Laine Larsen Lehto Lind Lindberg Lund Lundgren Madsen Mäkelä Niemi Nord Olsen Persson Ranta Rasmussen Sand Sjöberg Skog Solberg Strand Sund Sørensen Tammi Vik West Wold Åberg".split(" ");

const nanoBranches = [
  ["Engineering", "Electrical Engineering", "Semiconductor devices"],
  ["Materials Science", "Electronic Materials", "Thin films"],
  ["Materials Science", "Surfaces and Interfaces", "Surface treatment"],
  ["Physics and Astronomy", "Condensed Matter", "Nanoscale structures"],
  ["Chemical Engineering", "Process Engineering", "Plasma processing"],
  ["Chemistry", "Physical Chemistry", "Surface chemistry"],
  ["Engineering", "Manufacturing", "Microsystems"],
];
const photonBranches = [
  ["Engineering", "Electrical Engineering", "Optical systems"],
  ["Physics and Astronomy", "Optics", "Light–matter interactions"],
  ["Materials Science", "Electronic Materials", "Photonic materials"],
  ["Computer Science", "Signal Processing", "Computational optics"],
  ["Medicine", "Biomedical Engineering", "Biophotonics"],
  ["Physics and Astronomy", "Optics", "Nonlinear optics"],
  ["Engineering", "Manufacturing", "Laser processing"],
  ["Materials Science", "Surfaces and Interfaces", "Thin films"],
];

function taxonomy(people: TaxPerson[]): TaxonomyDataset {
  const root: TaxNode = { name: "All" };
  for (const person of people) {
    let parent = root;
    for (const {name,level} of person.tax_levels) {
      const nodes: TaxNode[] = parent.children ??= [];
      let node = nodes.find(d => d.name === name);
      if (!node) { node = { name, level, count: 0 }; nodes.push(node); }
      node.count = (node.count ?? 0) + 1;
      parent = node;
    }
  }
  return { people, taxonomy: root };
}

export interface MockShard {
  dataset: Dataset;
  taxonomy: TaxonomyDataset;
  shared: Set<string>;
}

// Deliberately contrasting test populations, not estimates of national activity.
// Each row follows the domain order above. Keep the RNG sequence and IDs stable.
const testWeights: Record<SimulatedShard,Record<string,number[]>> = {
  photonics: {
    SE:[54,12,22,12], DK:[11,56,20,13], FI:[15,12,18,55], NO:[12,12,64,12],
    EE:[37,40,9,14], IS:[8,14,54,24], LV:[13,25,11,51], LT:[18,37,35,10],
  },
  nanofab: {
    SE:[16,48,13,16,7], DK:[15,10,9,44,22], FI:[49,15,12,8,16], NO:[8,14,46,19,13],
    EE:[11,14,18,9,48], IS:[30,9,11,41,9], LV:[43,11,12,14,20], LT:[9,17,33,12,29],
  },
};
function primaryFor(shard:SimulatedShard,country:string,bias:number) {
  const weights=testWeights[shard][country];
  if (!weights) return Math.floor(bias*domains[shard].length/100);
  let cumulative=0;
  return weights.findIndex(n=>(cumulative+=n)>bias);
}

function buildShard(quantum: Dataset, photons?: MockShard): MockShard {
  const nano = !!photons;
  const shard = nano ? "nanofab" : "photonics";
  const first = nano ? nanoNames : photonNames;
  const branches = nano ? nanoBranches : photonBranches;
  const purposes = domains[shard];
  const rand = sequence(nano ? 1347 : 5195);
  const pick = (n: number) => Math.floor(rand()*n);
  const countries = universityCountryMap(quantum.people);
  const shared = new Set<string>();
  const people: TaxPerson[] = [];
  const names = new Set(quantum.people.map(p => p.name));
  // Stable aliases keep invented papers and metrics off named Quantum profiles.
  // Shared IDs still let the comparison follow the same example across fields.
  const aliases = new Map(quantum.people.map((p, i) => [p.id, "Demo researcher " + String(i + 1).padStart(4, "0")]));
  let serial = 0;
  function add(base: Person, overlap: boolean) {
    const index = people.length;
    const university = base.university;
    const country = countries.get(university)!;
    let name = aliases.get(base.id) ?? base.name;
    if (overlap) shared.add(base.id);
    else {
      do {
        if (serial >= first.length * last.length) throw Error("No more mock names");
        const n = (serial++ * 727) % (first.length * last.length);
        name = first[n % first.length] + " " + last[Math.floor(n / first.length)];
      } while (names.has(name));
      names.add(name);
    }
    const id = overlap ? base.id : "mock-" + shard + "-" + serial;
    const bias = pick(100);
    const primary = primaryFor(shard,country,bias);
    const dominant = .22 + rand() * .73;
    const secondary = (primary + 1 + pick(purposes.length-1)) % purposes.length;
    const count = Math.min(overlap ? base.total_papers : Infinity, 4 + Math.floor(88*rand()**3));
    const end = overlap ? base.last_year ?? 2026 : 2026 - Math.floor(22*rand()**5);
    const start = !overlap && index === shared.size ? 1950 : Math.max(1950, end - 2 - pick(28));
    const yearly: NonNullable<Person["yearly"]> = {};
    const papers: PersonPaper[] = [];
    for (let k=0;k<count;k++) {
      const domain = rand() < dominant ? primary : rand() < .48 ? secondary : pick(purposes.length);
      const d = purposes[domain];
      const year = k === 0 ? start : k === 1 ? end : start + pick(end-start+1);
      const citations = Math.floor(140 * rand()**3);
      const yearRow = yearly[year] ??= { papers: 0, citations: 0 };
      yearRow.papers++;
      yearRow.citations += citations;
      papers.push({ wid: -((nano ? 4000000 : 0)+index*1000+k+1), mockDomain: d.id, year, citations, authors: 1 + pick(7),
        title: d.topics[pick(3)] + " · Paper " + (k+1), doi: "", fwci: null,
        ux: nano ? .06 + (domain%3)*.3 + rand()*.28 : .12 + (domain%2)*.38 + rand()*.38,
        uy: nano ? .08 + Math.floor(domain/3)*.44 + rand()*.4 : .12 + (domain>>1)*.38 + rand()*.38,
        sensing: 0, communication: 0, computing: 0 });
    }
    const total = overlap ? base.total_papers : Math.max(count,Math.round(count / (.08+rand()*.92)));
    const topics = [...purposes[primary]!.topics];
    const path = branches[pick(branches.length)];
    const confidence = count/(count+2);
    const empty = { computing: 0, communication: 0, sensing: 0, other: 0 };
    people.push(withPapers({
      id, name, university, country, institution: overlap ? base.institution : university,
      x: (2*count/total - 1)*confidence, y: (rand()+rand()-1)*confidence,
      first_year: start, last_year: end, yearly, total_papers: total, quantum_papers: count,
      h_index: null, quantum_h_index: null, global_h_index: overlap ? base.global_h_index : null,
      total_patents: overlap ? base.total_patents : rand()<.09 ? 1+pick(5) : 0, quantum_patents: 0,
      topic: topics[0], topics, tax_path: path, tax_evidence: count,
      tax_levels: path.map((name,i) => ({name,level:(["macro","meso","micro"] as const)[i],share:1})),
      domain_probs: empty, domain_probs_specter: empty, domain_top: null, domain_top_specter: null,
      domain_confidence: 0, domain_confidence_specter: 0, domain_evidence: 0, domain_evidence_specter: 0,
    }, papers,shard));
  }

  // Membership is scripted, never an inference about the named researchers.
  const eligible = quantum.people.filter(p => countries.has(p.university));
  if (photons) {
    // Three different intersections. Identity is stable, papers are independent.
    const allThree = photons.dataset.people.filter(p=>photons.shared.has(p.id));
    const photonOnly = photons.dataset.people.filter(p=>!photons.shared.has(p.id));
    const quantumOnly = eligible.filter(p=>!photons.shared.has(p.id) && p.total_papers>=4);
    for (const pool of [allThree, photonOnly, quantumOnly]) {
      const n = pool === allThree ? 96 : pool === photonOnly ? 280 : 360;
      for(let i=0;i<Math.min(n,pool.length);i++) {
        const j=i+pick(pool.length-i);
        [pool[i],pool[j]]=[pool[j],pool[i]];
        add(pool[i],true);
      }
    }
  } else {
    const sharedPool = eligible.filter(p => p.total_papers >= 4 &&
      /photon|optic|laser|spectroscop|imaging|light.matter/i.test([p.topic,...p.topics ?? []].join(" ")));
    for (let i=0;i<Math.min(720,sharedPool.length);i++) {
      const j = i + pick(sharedPool.length-i);
      [sharedPool[i],sharedPool[j]] = [sharedPool[j],sharedPool[i]];
      add(sharedPool[i],true);
    }
  }
  for (const university of countries.keys()) add(eligible.find(p => p.university===university)!,false);
  while (people.length < (nano ? 1920 : 3040) && serial < first.length*last.length-1) add(eligible[pick(eligible.length)],false);
  const dataset: Dataset = { people, meta: { universities:[...countries.keys()], axes:{
    x:{...quantum.meta.axes.x,field:shard+"_share",desc:"Share of works in "+shardNames[shard]},
    y:{...quantum.meta.axes.y,desc:"Simulated position from theoretical to applied work"},
  }, min_works:4, simulated:true } };
  return { dataset, shared, taxonomy:taxonomy(people) };
}

const cache = new WeakMap<Dataset, ReturnType<typeof createMocks>>();
function createMocks(quantum: Dataset) {
  const photonics = buildShard(quantum);
  const nanofab = buildShard(quantum, photonics);
  const membership = new Map<string,Shard[]>();
  for (const key of shardIds) {
    const dataset = key==="quantum" ? quantum : key==="photonics" ? photonics.dataset : nanofab.dataset;
    for (const p of dataset.people) membership.set(p.id,[...(membership.get(p.id) ?? []),key]);
  }
  return {photonics,nanofab,membership};
}
export function mockShards(quantum: Dataset) {
  let result = cache.get(quantum);
  if (!result) { result=createMocks(quantum); cache.set(quantum,result); }
  return result;
}
