import { expect, test } from "bun:test";
import { reciprocalRankFusion } from "../src/fusion";

test("fuses two ranked lists; items high in both rank first", () => {
  const lexical = [{ id: "a", score: 9 }, { id: "b", score: 5 }, { id: "c", score: 1 }];
  const vector = [{ id: "b", score: 0.9 }, { id: "a", score: 0.8 }, { id: "d", score: 0.1 }];
  const fused = reciprocalRankFusion([lexical, vector], 60);
  // a and b appear in both -> should outrank c (only lexical) and d (only vector)
  expect(fused.slice(0, 2).map((r) => r.id).sort()).toEqual(["a", "b"]);
  // scores descending
  for (let i = 1; i < fused.length; i++) expect(fused[i - 1]!.score).toBeGreaterThanOrEqual(fused[i]!.score);
});

test("handles empty lists", () => {
  expect(reciprocalRankFusion([[], []], 60)).toEqual([]);
});
