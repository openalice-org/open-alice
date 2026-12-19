import { hierarchy, treemap, treemapSquarify } from "d3-hierarchy";
import type { PersonPaper } from "./personPapers";
import { cellPath, mixHex } from "./taxonomy";
import { simulatedDomains } from "../fields/mockShards";
import { DOMAIN_COLORS } from "./ternary";
import type { MosaicIsland } from "./mosaic";

export interface PaperSquare {
  id: number;
  d: string;
  fill: string;
}

/** A paper's main domain, or none when no domain clearly leads. */
function leadingDomain(p: PersonPaper): "computing" | "communication" | "sensing" | null {
  const shares = [
    ["computing", p.computing],
    ["communication", p.communication],
    ["sensing", p.sensing],
  ] as const;
  const [key, share] = shares.reduce((best, next) => (next[1] > best[1] ? next : best));
  return share >= 0.4 ? key : null;
}

/**
 * One cell per paper, filling the researcher's block. A cell's area follows the
 * paper's citations (square-rooted, so one famous paper does not swallow the
 * block, and an uncited paper still gets a visible cell). The cells are laid
 * out by arc length and depth, so they come out roughly square.
 */
export function paperSquares(papers: PersonPaper[], cell: MosaicIsland["cell"]): PaperSquare[] {
  if (!papers.length) return [];
  const width = (cell.a1 - cell.a0) * ((cell.r0 + cell.r1) / 2);
  const height = cell.r1 - cell.r0;
  if (width <= 0 || height <= 0) return [];

  const root = hierarchy<{ paper?: PersonPaper; children?: { paper: PersonPaper }[] }>({
    children: papers.map((paper) => ({ paper })),
  }).sum((d) => (d.paper ? Math.sqrt(1 + d.paper.citations) : 0));
  const laidOut = treemap<(typeof root)["data"]>().size([width, height]).tile(treemapSquarify.ratio(1))(root);

  const out: PaperSquare[] = [];
  for (const leaf of laidOut.leaves()) {
    const paper = leaf.data.paper!;
    const d = cellPath(
      cell.a0 + (leaf.x0 / width) * (cell.a1 - cell.a0),
      cell.a0 + (leaf.x1 / width) * (cell.a1 - cell.a0),
      cell.r0 + leaf.y0,
      cell.r0 + leaf.y1,
    );
    if (!d) continue;
    if (paper.mockDomain) {
      const colour = simulatedDomains.find(d=>d.id===paper.mockDomain)!.colour;
      out.push({id:paper.wid, d, fill:mixHex(colour,"#ffffff",.4)});
      continue;
    }
    const domain = leadingDomain(paper);
    out.push({ id: paper.wid, d, fill: domain ? mixHex(DOMAIN_COLORS[domain], "#ffffff", 0.4) : "#d9d9d6" });
  }
  return out;
}
