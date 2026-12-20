import type { Person, TimeWindow } from "../types";
import { yearBounds } from "../lib/people";
import { activeProject, ALL_PROJECTS, memberInScope, organisationLabel, type Currency, type Participation } from "./fundingData";
import type { CitationSnapshot } from "./projectCitations";
import type { TimelineRow } from "./projectTimeline";
import paperShares from "./projectDomains.json";
import affiliations from "./projectAffiliations.json";
import textMatches from "./projectSensing.json";
import { sensingAreas, sensingKey, type SensingArea } from "../fields/sensingAreas";

export type Area = "Funding" | "Papers" | "Citations";
export type Domain = "computing" | "communication" | "sensing" | "other";
type Credit = { year: number | null; weight: number; count: number };
type Address = Pick<Participation, "id" | "institution" | "country" | "name">;
type Tile = {
  row: TimelineRow; domain: Domain;
} & ({ member: Participation; credits: null } | { member: Address; credits: Credit[] });

// Each address is listed once per DOI even if several authors share it.
// The regional view uses the same canonical institution IDs as the map.
const bylines = affiliations.papers.map(ids => ids.map(i => affiliations.institutions[i]));
const regionalBylines = bylines.map(row => row.filter(a => !a.institution.startsWith("org:")));
export function paperAddresses(key: number, scope: string) {
  if (scope === ALL_PROJECTS) return bylines[key];
  return regionalBylines[key].filter(a => memberInScope(a, scope));
}

export type TreeNode = {
  id: string; label: string; kind: "source" | "country" | "organisation" | "project";
  key: string;
  currency: Currency; children: TreeNode[]; tile?: Tile;
  full: number; value: number; count: number;
};

const regions = new Intl.DisplayNames(["en"], { type: "region" });

// Start playback where the selected measure first has evidence. Preserve
// explicit calendar years carried across from the list or a different measure.
export function treeYears(rows: TimelineRow[], scope: string, area: Area) {
  let first = Infinity, last = -Infinity;
  for (const {project,span,papers} of rows) {
    if (area === "Funding") {
      if (!span || !project.members.some(m=>memberInScope(m,scope) && m.amount !== null && m.amount>0)) continue;
      first = Math.min(first,span[0]); last = Math.max(last,span[1]);
    } else {
      for (const [key,year] of papers) {
        if (year == null || !paperAddresses(key,scope).length) continue;
        first = Math.min(first,year); last = Math.max(last,year);
      }
    }
  }
  return first <= last ? {first,last} : null;
}

// The list also includes zero contributions and linked papers that fall
// outside the project dates. Keep both in reach when changing layouts.
export function listYears(rows: TimelineRow[]) {
  let first = Infinity, last = -Infinity;
  for (const {span,grant,years} of rows) {
    first = Math.min(first, span?.[0] ?? Infinity, grant?.[0] ?? Infinity, ...years.keys());
    last = Math.max(last, span?.[1] ?? -Infinity, grant?.[1] ?? -Infinity, ...years.keys());
  }
  return first <= last ? {first,last} : null;
}

function countryName(code: string) {
  return /^[A-Z]{2}$/.test(code) ? regions.of(code === "EL" ? "GR" : code === "UK" ? "GB" : code) || code : code || "Unknown";
}

// CORDIS has actual classified papers. For Swecris the only evidence here
// is the research profile of each distinct ORCID-linked person.
function projectDomain(row: TimelineRow, people: Map<string, Person>): Domain {
  const sums = [0,0,0];
  const add = (s?: number | null, cm?: number | null, cp?: number | null) => {
    if (s == null || cm == null || cp == null) return;
    sums[0] += s; sums[1] += cm; sums[2] += cp;
  };
  if (row.project.currency === "EUR") {
    for (const [k] of row.papers) {
      const shares = paperShares[k];
      if (shares) add(shares[0],shares[1],shares[2]);
    }
  } else {
    for (const id of new Set(row.project.roles.map(role => role.person))) {
      const p = people.get(id);
      if (p) add(p.sensing_share,p.communication_share,p.computing_share);
    }
  }
  const highest = Math.max(...sums), total = sums[0] + sums[1] + sums[2];
  if (!total || highest < total * .4 || sums.filter(x => x === highest).length !== 1) return "other";
  return (["sensing","communication","computing"] as const)[sums.indexOf(highest)];
}

export function classifyProjects(rows: TimelineRow[], people: Person[]) {
  const profiles = new Map(people.map(p => [p.id, p]));
  return new Map(rows.map(row => [row.project.id, projectDomain(row, profiles)]));
}

export function domainCounts(rows: TimelineRow[], domains: Map<string, Domain>) {
  const counts = { computing:0, communication:0, sensing:0, other:0 };
  for (const row of rows) counts[domains.get(row.project.id) ?? "other"]++;
  return counts;
}

const terms: Record<string, Partial<Record<SensingArea,string>>> = textMatches;
export function sensingTerm(id: string, area: SensingArea) {
  return terms[id]?.[area];
}

export function matchesProjectDomain(id: string, domains: Map<string, Domain>, domain: string | null, area: SensingArea | null) {
  return !domain || (domains.get(id) === domain && (!area || !!sensingTerm(id, area)));
}

// The three filters can overlap. Keep the parent total independent of them.
export function projectSensingCounts(rows: TimelineRow[], domains: Map<string, Domain>) {
  return Object.fromEntries(sensingAreas.map(({id}) => [
    sensingKey(id), rows.filter(r => matchesProjectDomain(r.project.id, domains, "sensing", id)).length,
  ]));
}

function paperValue(key: number, area: "Papers" | "Citations", snapshot?: CitationSnapshot) {
  return area === "Papers" ? 1 : Object.values(snapshot?.items[key]?.counts ?? {}).reduce((a,b)=>a+b,0);
}

// A shared DOI can contribute to multiple projects and affiliations. Count
// it only once in the footer, and only if it can be placed in this view.
export function outputSelection(rows: TimelineRow[], scope: string, period: TimeWindow, area: "Papers" | "Citations", snapshot?: CitationSnapshot) {
  const [from,to] = yearBounds(period);
  const projects = new Set<string>();
  const papers = new Map<number,number>();
  for (const {project, papers: links} of rows) {
    for (const [key, year] of links) {
      if (year === null ? period !== "all" : year < from || year > to) continue;
      if (!paperAddresses(key,scope).length) continue;
      const count = papers.get(key) ?? paperValue(key,area,snapshot);
      if (count) projects.add(project.id);
      papers.set(key,count);
    }
  }
  return {projects, total: Array.from(papers.values()).reduce((a,b)=>a+b,0)};
}

export function projectContribution(row: TimelineRow, scope: string, period: TimeWindow) {
  if (period !== "all" && (!row.span || !activeProject(row.project,period))) return 0;
  return row.project.members.reduce((sum,m) => sum + (memberInScope(m,scope) && m.amount && m.amount > 0 ? m.amount : 0), 0);
}

export function portfolioTrees(rows: TimelineRow[], scope: string, area: Area, people: Person[], snapshot?: CitationSnapshot,
  domains = classifyProjects(rows,people)) {
  const roots: TreeNode[] = [];
  const nodes = new Map<string,TreeNode>();
  const branch = (parent: TreeNode | null, kind: TreeNode["kind"], key: string, label: string, currency: Currency) => {
    const id = (parent?.id ?? "") + "/" + key;
    let node = nodes.get(id);
    if (!node) {
      node = {id, key, label, currency, kind, children: [], full: 0, value: 0, count: 0};
      (parent?.children ?? roots).push(node);
      nodes.set(id,node);
    }
    return node;
  };
  // Each DOI has one common publication year (or null) across its links.
  // Splitting by the selected cohort therefore also works for any year window.
  const degrees = new Map<number, number>();
  if (area !== "Funding") {
    for (const row of rows) for (const [key] of row.papers)
      degrees.set(key, (degrees.get(key) ?? 0) + 1);
  }
  for (const row of rows) {
    const p = row.project;
    const domain = domains.get(p.id) ?? "other";
    function add(tile: Tile, weight: number) {
      const m = tile.member;
      const source = branch(null, "source", p.currency, p.currency === "EUR" ? "CORDIS" : "Swecris", p.currency);
      const country = branch(source, "country", m.country, countryName(m.country), p.currency);
      const org = branch(country, "organisation", m.institution, organisationLabel(m), p.currency);
      const leaf = branch(org, "project", p.id + ":" + m.id, p.title, p.currency);
      leaf.tile = tile;
      leaf.full = weight;
    }
    if (area === "Funding") {
      for (const member of p.members) {
        if (member.amount && member.amount > 0 && memberInScope(member,scope))
          add({row, member, domain, credits:null}, member.amount);
      }
      continue;
    }
    const outputs = new Map<Address, Credit[]>();
    for (const [key, year] of row.papers) {
      const count = paperValue(key,area,snapshot);
      const addresses = paperAddresses(key,scope);
      if (!count || !addresses.length) continue;
      const weight = count / degrees.get(key)! / addresses.length;
      for (const address of addresses) {
        const credits = outputs.get(address) ?? [];
        credits.push({year, count, weight});
        outputs.set(address,credits);
      }
    }
    for (const [member,credits] of outputs)
      add({row, member, domain, credits}, credits.reduce((sum,c) => sum+c.weight, 0));
  }
  function prepare(node: TreeNode) {
    if (node.tile) return;
    for (const child of node.children) { prepare(child); node.full += child.full; }
    node.children.sort((a,b) => b.full - a.full || a.id.localeCompare(b.id));
  }
  for (const root of roots) prepare(root);
  return roots.sort((a,b) => a.currency.localeCompare(b.currency));
}

// Keep the full-period partition even during scrubbing. Zero-weight branches
// collapse in place, so growing projects keep their neighbours.
export function sizeTrees(roots: TreeNode[], period: TimeWindow) {
  const [from, to] = yearBounds(period);
  function visit(node: TreeNode): TreeNode {
    let value = 0, count = 0;
    const children = node.children.map(visit);
    if (node.tile) {
      const { credits, row } = node.tile;
      if (credits) {
        for (const c of credits) {
          if (c.year == null ? period !== "all" : c.year < from || c.year > to) continue;
          value += c.weight;
          count += c.count;
        }
      } else if (period === "all" || (row.span && activeProject(row.project,period))) {
        value = count = node.full;
      }
    } else {
      for (const child of children) { value += child.value; count += child.count; }
    }
    return { ...node, children, value, count };
  }
  return roots.map(visit);
}

export type Box = { x: number; y: number; w: number; h: number };
export type TileBox = Box & { node: TreeNode };

type Guide = Pick<Box,"w" | "h">;

// Keep a hint anchored to its tile as the pointer crosses the label.
// Prefer the space below the mark, then the nearest free edge on small tiles.
export function hintPosition(tile: Box, hint: Guide, chart: Guide) {
  const gap = 9;
  const cx = tile.x + tile.w / 2, cy = tile.y + tile.h / 2;
  const below = tile.y + tile.h + gap, above = tile.y - hint.h - gap;
  const underMark = cy + Math.min(64, tile.h * .24);
  const top = underMark + hint.h + gap <= tile.y + tile.h ? underMark
    : below + hint.h <= chart.h ? below
    : above >= 0 ? above
    : cy < chart.h / 2 ? underMark : cy - hint.h - gap;
  return {
    left: Math.max(0, Math.min(chart.w - hint.w, cx - hint.w / 2)),
    top: Math.max(0, Math.min(chart.h - hint.h, top)),
  };
}
type Placement = TileBox & { guide: Guide };
type Branch = { funded: TreeNode[]; additional: TreeNode[]; fraction: number };
export type Layout = Map<string,Branch>;

// Freeze the cuts of the full-period Funding tree. Affiliations with no
// corresponding recipient get their own branch at the far edge. Citations
// are a subset of Papers, so we never have to compare euros with counts.
export function portfolioLayout(funding: TreeNode[], papers: TreeNode[]): Layout {
  const layout: Layout = new Map();
  function collect(node: TreeNode, output: boolean) {
    if (node.tile) return;
    const branch = layout.get(node.id) ?? { funded:[], additional:[], fraction:0 };
    if (output) {
      const recipients = new Set(branch.funded.map(n=>n.id));
      branch.additional = node.children.filter(n=>!recipients.has(n.id));
      branch.fraction = branch.additional.reduce((sum,n)=>sum+n.full,0) / node.full;
    } else branch.funded = node.children;
    layout.set(node.id,branch);
    for (const child of node.children) collect(child,output);
  }
  for (const root of funding) collect(root,false);
  for (const root of papers) collect(root,true);
  return layout;
}

// Guide dimensions decide the direction of every cut, even several levels
// down. Actual values only move the boundaries. Keep collapsed rectangles
// as animation endpoints, never as labels, hits or additional area.
export function placeChildren(parent: TreeNode, bounds: Box, guide: Guide, layout: Layout) {
  const {funded,additional,fraction} = layout.get(parent.id)!;
  const current = new Map(parent.children.map(n=>[n.id,n]));
  const result: Placement[] = [];
  function group(nodes:TreeNode[], box:Box, reference:Guide) {
    bisect(nodes, box, reference, current, result);
  }
  if (!additional.length || !funded.length) {
    group(funded.length ? funded : additional,bounds,guide);
  } else {
    const extra = additional.reduce((sum,n)=>sum+(current.get(n.id)?.value ?? 0),0);
    const ratio = parent.value ? Math.min(1,extra/parent.value) : fraction;
    if (guide.w >= guide.h) {
      const w = bounds.w * ratio;
      group(funded,{...bounds,w:bounds.w-w},guide);
      group(additional,{...bounds,x:bounds.x+bounds.w-w,w},{w:guide.w*fraction,h:guide.h});
    } else {
      const h = bounds.h * ratio;
      group(funded,{...bounds,h:bounds.h-h},guide);
      group(additional,{...bounds,y:bounds.y+bounds.h-h,h},{w:guide.w,h:guide.h*fraction});
    }
  }
  return result;
}

function bisect(children: TreeNode[], bounds: Box, guide: Guide, actual: Map<string,TreeNode>, out: Placement[]) {
  if (!children.length) return;
  const full = [0], current = [0];
  for (const node of children) {
    full.push(full[full.length-1] + node.full);
    current.push(current[current.length-1] + (actual.get(node.id)?.value ?? 0));
  }
  function divide(start: number, end: number, box: Box, width: number, height: number) {
    const weight = current[end] - current[start];
    if (end === start + 1) {
      const ref = children[start];
      out.push({...box, node:actual.get(ref.id) ?? ref, guide:{w:width,h:height}});
      return;
    }
    const mid = (full[start] + full[end]) / 2;
    let cut = start + 1;
    while (cut < end - 1 && Math.abs(full[cut+1] - mid) < Math.abs(full[cut] - mid)) cut++;
    const base = (full[cut] - full[start]) / (full[end] - full[start]);
    const ratio = weight ? (current[cut] - current[start]) / weight : base;
    if (width >= height) {
      const split = box.w * ratio;
      divide(start, cut, {...box, w:split}, width * base, height);
      divide(cut, end, {...box, x:box.x + split, w:box.w - split}, width * (1-base), height);
    } else {
      const split = box.h * ratio;
      divide(start, cut, {...box, h:split}, width, height * base);
      divide(cut, end, {...box, y:box.y + split, h:box.h - split}, width, height * (1-base));
    }
  }
  divide(0, children.length, bounds, guide.w, guide.h);
}
