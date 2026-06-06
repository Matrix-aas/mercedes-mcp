import { expect, test } from "bun:test";
import { VectorStore } from "../src/vector-store";

function unit(v: number[]): Float32Array { const n = Math.hypot(...v) || 1; return new Float32Array(v.map((x) => x / n)); }

test("returns nearest by cosine, sorted desc, respecting topK", () => {
  const store = new VectorStore(2);
  store.add("a", unit([1, 0]));
  store.add("b", unit([0.9, 0.1]));
  store.add("c", unit([0, 1]));
  const res = store.search(unit([1, 0]), 2);
  expect(res.map((r) => r.id)).toEqual(["a", "b"]);
  expect(res[0]!.score).toBeGreaterThanOrEqual(res[1]!.score);
});

test("rejects dimension mismatch", () => {
  const store = new VectorStore(3);
  expect(() => store.add("x", new Float32Array(2))).toThrow();
});
