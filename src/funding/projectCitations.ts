export interface CitationPaper {
  doi: string;
  title: string;
  year: number | null;
  wid?: string;
  counts?: Record<number, number>;
  total?: number;
}

export interface CitationSnapshot {
  date: string;
  from: number;
  through: number;
  items: CitationPaper[];
}

// A dot is one project's set of distinct DOI keys in a publication year.
// Keep the citation clock independent of the selected publication window.
export function citationsByYear(snapshot: CitationSnapshot, keys: number[], published: number) {
  const papers = [...new Set(keys)].map(key => snapshot.items[key]);
  const covered = papers.filter(p => p.counts != null);
  const first = Math.max(snapshot.from, Math.min(published, ...covered.flatMap(p => Object.keys(p.counts!).map(Number))));
  const years = covered.length ? Array.from({length: snapshot.through - first + 1}, (_, i) => {
    const year = first + i;
    const count = covered.reduce((sum, p) => sum + (p.counts![year] ?? 0), 0);
    return { year, count };
  }) : [];
  const dated = years.reduce((sum, y) => sum + y.count, 0);
  const recorded = covered.reduce((sum, p) => sum + (p.total ?? 0), 0);
  return { years, dated, recorded, covered: covered.length, peak: Math.max(1, ...years.map(y => y.count)) };
}
