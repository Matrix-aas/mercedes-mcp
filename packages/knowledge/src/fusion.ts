// packages/knowledge/src/fusion.ts
import type { ScoredId } from "./vector-store";

/** Reciprocal Rank Fusion: score(id) = sum over lists of 1/(k + rank), rank 0-based. */
export function reciprocalRankFusion(lists: ScoredId[][], k = 60): ScoredId[] {
  const fused = new Map<string, number>();
  for (const list of lists) {
    list.forEach((item, rank) => {
      fused.set(item.id, (fused.get(item.id) ?? 0) + 1 / (k + rank + 1));
    });
  }
  return [...fused.entries()]
    .map(([id, score]) => ({ id, score }))
    .sort((a, b) => b.score - a.score);
}
