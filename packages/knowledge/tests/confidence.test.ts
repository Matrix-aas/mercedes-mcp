// packages/knowledge/tests/confidence.test.ts
import { expect, test } from "bun:test";
import { computeConfidence } from "../src/confidence";

const vec = (pairs: [string, number][]) => pairs.map(([id, score]) => ({ id, score }));

test("lexical hit on the top id yields high confidence", () => {
  const c = computeConfidence("a", vec([["a", 0.9], ["b", 0.1]]), vec([["a", 0.85]]), vec([["a", 0.03], ["b", 0.01]]));
  expect(c.value).toBeGreaterThan(0.6);
});

test("no lexical hit + low cosine + tiny gap yields low confidence", () => {
  const c = computeConfidence("a", vec([]), vec([["a", 0.2], ["b", 0.19]]), vec([["a", 0.02], ["b", 0.0195]]));
  expect(c.value).toBeLessThan(0.4);
});

test("confidence is clamped to [0,1]", () => {
  const c = computeConfidence("a", vec([["a", 1]]), vec([["a", 1]]), vec([["a", 1]]));
  expect(c.value).toBeLessThanOrEqual(1);
  expect(c.value).toBeGreaterThanOrEqual(0);
});

test("duplicate-variant copies of the SAME top fragment do not self-penalize (C-1 regression)", () => {
  // two fused hits are the same fragment (group "G"), one is a different fragment ("b").
  const groupOf = (id: string) => (id.startsWith("a") ? "G" : id);
  const c = computeConfidence(
    "a1",
    vec([["a1", 0.9]]),                                  // lexical hit on the top id
    vec([["a1", 0.56]]),                                 // cosine like the real Emotionsstart case
    vec([["a1", 0.0328], ["a2", 0.0323], ["b", 0.016]]), // near-tie with its own duplicate, real gap to "b"
    groupOf,
  );
  expect(c.value).toBeGreaterThanOrEqual(0.6); // gap measured vs "b"; lexical floor holds → confident
});

test("C-1 regression holds WITHOUT the lexical floor masking it (group-aware gap is load-bearing)", () => {
  // No lexical hit → the 0.6 floor does NOT apply, so the group-aware gap alone must carry confidence
  // above the 0.45 threshold. The buggy naive gap (vs fused[1]="a2", a duplicate of the SAME answer)
  // would collapse this to ~0.40 and flag a correct hit as low-confidence — this test fails if C-1 regresses.
  const groupOf = (id: string) => (id.startsWith("a") ? "G" : id);
  const c = computeConfidence(
    "a1",
    vec([]),                                             // NO lexical hit → no floor
    vec([["a1", 0.56]]),
    vec([["a1", 0.0328], ["a2", 0.0323], ["b", 0.016]]),
    groupOf,
  );
  expect(c.value).toBeGreaterThan(0.5); // group-aware gap vs "b" → ~0.56; naive gap vs "a2" → ~0.40
});

test("computeConfidence surfaces the signals it used (cos, lexHit, group-aware gap)", () => {
  const groupOf = (id: string) => (id.startsWith("a") ? "G" : id);
  const c = computeConfidence(
    "a1",
    vec([["a1", 0.9]]),
    vec([["a1", 0.56]]),
    vec([["a1", 0.0328], ["a2", 0.0323], ["b", 0.016]]),
    groupOf,
  );
  expect(c.signals.cos).toBeCloseTo(0.56, 5);
  expect(c.signals.lexHit).toBe(true);
  // group-aware gap: (top - first-different-group) / top = (0.0328 - 0.016) / 0.0328
  expect(c.signals.gap).toBeCloseTo((0.0328 - 0.016) / 0.0328, 5);
});
