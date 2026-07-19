/**
 * Okapi BM25 scoring over a candidate document set (query-time corpus).
 * Used for hybrid retrieval: dense vector score + BM25 lexical score.
 */

function tokenize(input: string): string[] {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 1);
}

function termFreqs(tokens: string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const t of tokens) {
    m.set(t, (m.get(t) ?? 0) + 1);
  }
  return m;
}

/** Min-max normalize to [0, 1]; identical values -> 1 (or 0.5 if all zero). */
export function minMaxNormalize(scores: number[]): number[] {
  if (scores.length === 0) return [];
  let min = Infinity;
  let max = -Infinity;
  for (const s of scores) {
    if (s < min) min = s;
    if (s > max) max = s;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max) || max === min) {
    return scores.map(() => (scores.every((x) => x === 0) ? 0 : 1));
  }
  return scores.map((s) => (s - min) / (max - min));
}

/**
 * BM25 scores for each document string in `docTexts` (same order).
 * Corpus statistics (df, avgdl) are computed from this set only (standard rerank pattern).
 */
export function bm25Scores(
  query: string,
  docTexts: string[],
  options: { k1: number; b: number }
): number[] {
  const { k1, b } = options;
  const qTokens = tokenize(query);
  const uniqueQueryTerms = [...new Set(qTokens)];
  const N = docTexts.length;
  if (N === 0) return [];

  const docTokenLists = docTexts.map((d) => tokenize(d));
  const docLens = docTokenLists.map((t) => t.length);
  const avgdl = docLens.reduce((a, x) => a + x, 0) / N || 1;

  const docTermMaps = docTokenLists.map((t) => termFreqs(t));

  const df = new Map<string, number>();
  for (const term of uniqueQueryTerms) {
    let c = 0;
    for (const m of docTermMaps) {
      if (m.has(term)) c += 1;
    }
    df.set(term, c);
  }

  const scores: number[] = [];
  for (let i = 0; i < N; i += 1) {
    const len = docLens[i];
    const tfm = docTermMaps[i];
    let score = 0;
    for (const term of uniqueQueryTerms) {
      const tf = tfm.get(term) ?? 0;
      if (tf === 0) continue;
      const dfi = df.get(term) ?? 0;
      const idf = Math.log((N - dfi + 0.5) / (dfi + 0.5) + 1);
      const denom = tf + k1 * (1 - b + (b * len) / avgdl);
      score += idf * ((tf * (k1 + 1)) / denom);
    }
    scores.push(score);
  }
  return scores;
}

export function hybridDenseLexicalScores(
  denseScores: number[],
  bm25Raw: number[],
  vectorWeight: number,
  bm25Weight: number
): number[] {
  const wSum = vectorWeight + bm25Weight;
  const wV = wSum > 0 ? vectorWeight / wSum : 0.5;
  const wB = wSum > 0 ? bm25Weight / wSum : 0.5;
  const nDense = minMaxNormalize(denseScores);
  const nBm25 = minMaxNormalize(bm25Raw);
  const n = denseScores.length;
  const out: number[] = [];
  for (let i = 0; i < n; i += 1) {
    out.push(Number((wV * nDense[i]! + wB * nBm25[i]!).toFixed(4)));
  }
  return out;
}
