/**
 * Forgiving name search for the researcher list: accents and case are
 * ignored, query words may come in any order, a word may be cut short
 * ("sychu"), mistyped ("sychogov") or given as initials ("e dub").
 */

export const foldText = (text: string) =>
  text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

const words = (text: string) => foldText(text).split(/[\s.\-'’,]+/u).filter(Boolean);

/** Optimal-string-alignment distance (a swap of neighbours counts as one), or
 * max + 1 as soon as it is clearly further than `max`. */
function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2] + 1);
      cur.push(d);
      rowMin = Math.min(rowMin, d);
    }
    if (rowMin > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length];
}

/** Typos allowed for a query word of this length. */
const typoBudget = (len: number) => (len >= 7 ? 2 : len >= 4 ? 1 : 0);

/** How well one query word fits one name word (0 = not at all). */
function wordScore(q: string, w: string): number {
  if (w === q) return 4;
  if (w.startsWith(q)) return 3;
  if (q.length >= 3 && w.includes(q)) return 2;
  const budget = typoBudget(q.length);
  if (budget > 0) {
    // Mistyped whole word, or a mistyped beginning of a longer word.
    const d = Math.min(editDistance(q, w, budget), w.length > q.length ? editDistance(q, w.slice(0, q.length), budget) : budget + 1);
    if (d <= budget) return 1.5 - d * 0.25;
  }
  return 0;
}

/**
 * Score of `text` for `query`, higher is better; null when it does not match.
 * Every query word has to fit a different word of the text.
 */
export function fuzzyScore(query: string, text: string): number | null {
  const qs = words(query);
  if (!qs.length) return 0;
  const ws = words(text);
  const used = new Set<number>();
  let total = 0;
  // Longest query words first: they are the most telling, and a short one
  // (an initial) should not take the word a long one needs.
  for (const q of [...qs].sort((a, b) => b.length - a.length)) {
    let best = 0;
    let bestAt = -1;
    ws.forEach((w, i) => {
      if (used.has(i)) return;
      const s = wordScore(q, w);
      if (s > best) {
        best = s;
        bestAt = i;
      }
    });
    if (bestAt < 0) return null;
    used.add(bestAt);
    total += best;
  }
  // Among equal fits, prefer names with fewer words left over.
  return total - (ws.length - qs.length) * 0.05;
}
