import { expect, test } from "bun:test";
import { HashEmbedder } from "../src/embedder";

test("HashEmbedder is deterministic and normalized", async () => {
  const e = new HashEmbedder(64);
  const [a] = await e.embed(["sound design exhaust"], "passage");
  const [b] = await e.embed(["sound design exhaust"], "passage");
  expect(Array.from(a!)).toEqual(Array.from(b!));
  // unit length
  const norm = Math.sqrt(a!.reduce((s, x) => s + x * x, 0));
  expect(norm).toBeCloseTo(1, 5);
  expect(e.dimension).toBe(64);
  expect(e.id).toContain("hash");
});

test("HashEmbedder ranks related text closer than unrelated", async () => {
  const e = new HashEmbedder(256);
  const [q] = await e.embed(["sound design"], "query");
  const [near] = await e.embed(["sound design active"], "passage");
  const [far] = await e.embed(["coolant temperature sensor"], "passage");
  const dot = (x: Float32Array, y: Float32Array) => x.reduce((s, v, i) => s + v * y[i]!, 0);
  expect(dot(q!, near!)).toBeGreaterThan(dot(q!, far!));
});
