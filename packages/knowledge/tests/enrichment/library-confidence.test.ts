// packages/knowledge/tests/enrichment/library-confidence.test.ts
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Library, HashEmbedder } from "../../src/index";
import { CURATED_ENTRIES } from "../../src/enrichment/glossary-data";

const CBF_DIR = resolve(import.meta.dir, "../../../../cbf");

test("a curated-backed intent is high confidence; gibberish is low and flagged", async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), "mlib-conf-"));
  try {
    const lib = await Library.load(CBF_DIR, { embedder: new HashEmbedder(256), cacheDir, glossaryEntries: CURATED_ENTRIES });
    const good = await lib.search("exhaust pop on startup", { cbf: "MED177.cbf", topK: 5 });
    const emo = good.find((h) => h.fragmentQualifier === "Emotionsstart")!;
    expect(emo.lowConfidence).toBe(false);
    expect(emo.confidence).toBeGreaterThan(0.5);

    // M-2: HashEmbedder cosines are arbitrary; keep this exact gibberish string (verified low) and the
    // robust `length===0 || lowConfidence` assertion — do not switch to asserting a specific number.
    const junk = await lib.search("zzzqqq nonsense unrelated token wxyz", { cbf: "MED177.cbf", topK: 5 });
    expect(junk.length === 0 || junk[0]!.lowConfidence === true).toBe(true); // no confident match
  } finally { rmSync(cacheDir, { recursive: true, force: true }); }
});
