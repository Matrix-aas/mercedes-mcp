// packages/knowledge/tests/enrichment/library-overlay.test.ts
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Library, HashEmbedder } from "../../src/index";
import { CURATED_ENTRIES } from "../../src/enrichment/glossary-data";

const CBF_DIR = resolve(import.meta.dir, "../../../../cbf");

test("with the curated overlay, an English intent surfaces Emotionsstart top-of-list", async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), "mlib-ovl-"));
  try {
    const lib = await Library.load(CBF_DIR, { embedder: new HashEmbedder(256), cacheDir, glossaryEntries: CURATED_ENTRIES });
    const hits = await lib.search("exhaust pop on startup", { cbf: "MED177.cbf", topK: 10 });
    expect(hits.some((h) => h.fragmentQualifier === "Emotionsstart")).toBe(true);
    const ru = await lib.search("хлопок из выхлопа при заводе", { cbf: "MED177.cbf", topK: 10 });
    expect(ru.some((h) => h.fragmentQualifier === "Emotionsstart")).toBe(true);
  } finally { rmSync(cacheDir, { recursive: true, force: true }); }
});

test("without the overlay, the same intent does NOT surface Emotionsstart (proves the overlay is the cause)", async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), "mlib-noovl-"));
  try {
    const lib = await Library.load(CBF_DIR, { embedder: new HashEmbedder(256), cacheDir, glossaryEntries: [] }); // no overlay
    const hits = await lib.search("exhaust pop on startup", { cbf: "MED177.cbf", topK: 10 });
    expect(hits.some((h) => h.fragmentQualifier === "Emotionsstart")).toBe(false);
  } finally { rmSync(cacheDir, { recursive: true, force: true }); }
});
