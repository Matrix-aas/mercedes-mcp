// packages/knowledge/src/confidence.ts
import type { ScoredId } from "./vector-store";

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** The match-quality signals confidence is built from (search relevance, NOT meaning certainty). */
export interface ConfidenceSignals {
  cos: number;      // cosine of the top id in the vector list (semantic strength)
  lexHit: boolean;  // top id has real (non-fuzzy) lexical overlap
  gap: number;      // group-aware margin: (top - first different-group score) / top
}
export interface ConfidenceResult { value: number; signals: ConfidenceSignals; }

/** Confidence in the top hit from match-QUALITY signals, not RRF rank.
 *  `groupOf` maps an id to its grouping key (fragmentQualifier in practice) so duplicate-variant copies
 *  of the SAME correct fragment don't self-penalize the gap. Returns value 0..1 + the raw signals.
 *  Thresholding is the caller's job. */
export function computeConfidence(
  topId: string, lex: ScoredId[], vec: ScoredId[], fused: ScoredId[],
  groupOf: (id: string) => string = (id) => id,
): ConfidenceResult {
  const cos = clamp01(vec.find((v) => v.id === topId)?.score ?? 0);
  const lexHit = lex.some((l) => l.id === topId);
  const topGroup = groupOf(topId);
  const top = fused[0]?.score ?? 0;
  const nextDiff = fused.find((f) => groupOf(f.id) !== topGroup)?.score ?? 0; // first genuinely-different result
  const gap = top > 0 ? (top - nextDiff) / top : 1;
  let c = cos * (0.7 + 0.3 * clamp01(gap * 3));   // gap shapes the semantic base
  if (lexHit) c = Math.max(c, 0.6);               // real lexical overlap floors AFTER the gap term
  return { value: clamp01(c), signals: { cos, lexHit, gap } };
}
