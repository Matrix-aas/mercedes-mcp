// packages/knowledge/tests/enrichment/cache.test.ts
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EnrichmentCache } from "../../src/enrichment/cache";
import type { Enrichment } from "../../src/enrichment/types";

const E: Enrichment = {
  literalMeaning: "m", synonyms: { de: [], en: ["pop"], ru: ["хлопок"] },
  enthusiastEffect: null, confidence: "medium", uncertain: false, source: "llm",
};

function tmpFile() { return join(mkdtempSync(join(tmpdir(), "enr-")), "enrichment.json"); }

test("set + save + reopen round-trips entries for the same enricherId", async () => {
  const file = tmpFile();
  try {
    const c1 = await EnrichmentCache.open(file, "openai:gpt-5.5:p1");
    expect(c1.get("h1")).toBeUndefined();
    c1.set("h1", E);
    await c1.save();
    const c2 = await EnrichmentCache.open(file, "openai:gpt-5.5:p1");
    expect(c2.get("h1")).toEqual(E);
  } finally { rmSync(join(file, ".."), { recursive: true, force: true }); }
});

test("a different enricherId ignores the stored entries (clean invalidation)", async () => {
  const file = tmpFile();
  try {
    const c1 = await EnrichmentCache.open(file, "openai:gpt-5.5:p1");
    c1.set("h1", E); await c1.save();
    const c2 = await EnrichmentCache.open(file, "openai:gpt-5.5:p2"); // prompt bumped
    expect(c2.get("h1")).toBeUndefined();
  } finally { rmSync(join(file, ".."), { recursive: true, force: true }); }
});
