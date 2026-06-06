import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EmbeddingCache } from "../src/cache";

test("round-trips vectors and invalidates on embedderId change", async () => {
  const dir = mkdtempSync(join(tmpdir(), "mcache-"));
  try {
    const c1 = await EmbeddingCache.open(dir, "hash@64");
    const v = new Float32Array([0.1, 0.2, 0.3]);
    c1.set("sound design", v);
    await c1.save();

    const c2 = await EmbeddingCache.open(dir, "hash@64");
    expect(Array.from(c2.get("sound design")!)).toEqual(Array.from(v));

    // different embedder id => empty (no cross-embedder reuse)
    const c3 = await EmbeddingCache.open(dir, "e5@384");
    expect(c3.get("sound design")).toBeUndefined();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
