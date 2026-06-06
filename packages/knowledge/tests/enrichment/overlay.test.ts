// packages/knowledge/tests/enrichment/overlay.test.ts
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseCbf } from "@mercedes-mcp/cbf-core";
import { buildRecords } from "../../src/records";
import { Glossary } from "../../src/enrichment/glossary";
import { CURATED_ENTRIES } from "../../src/enrichment/glossary-data";
import { EnrichmentCache } from "../../src/enrichment/cache";
import { attachOverlay, enrichedIndexTextFor } from "../../src/enrichment/overlay";

const cbf = parseCbf(new Uint8Array(readFileSync(resolve(import.meta.dir, "../../../../cbf/MED177.cbf"))), "MED177.cbf");

test("enrichedIndexTextFor includes valueGlosses gloss strings from LLM enrichment", () => {
  const enr = {
    literalMeaning: "Emotion start",
    synonyms: { de: ["Emotionsstart"], en: ["emotion start"], ru: ["старт"] },
    enthusiastEffect: null,
    confidence: "high" as const,
    uncertain: false,
    source: "llm" as const,
    valueGlosses: [
      { value: "aktiv", gloss: "feature is enabled" },
      { value: "nicht aktiv", gloss: "feature is disabled" },
    ],
  };
  const text = enrichedIndexTextFor("Emotionsstart base text", undefined, enr);
  expect(text).toContain("feature is enabled");
  expect(text).toContain("feature is disabled");
  expect(text).toContain("Emotionsstart base text");
});

test("enrichedIndexTextFor includes curated valueGlosses gloss strings", () => {
  const curated = {
    qualifier: "Emotionsstart",
    meaning: "Exhaust pop on startup",
    synonyms: { en: ["exhaust pop"] },
    valueGlosses: [
      { value: "aktiv", gloss: "pop sequence armed" },
    ],
  };
  const text = enrichedIndexTextFor("Emotionsstart base", curated, undefined);
  expect(text).toContain("pop sequence armed");
});

test("attachOverlay folds curated synonyms into enrichedIndexText", async () => {
  const records = buildRecords([cbf]);
  const cache = await EnrichmentCache.open("/nonexistent/enrichment.json", "null"); // empty
  attachOverlay(records, new Glossary(CURATED_ENTRIES), cache);
  const emo = records.find((r) => r.fragmentQualifier === "Emotionsstart")!;
  expect(emo.curated).toBeDefined();
  expect(emo.enrichedIndexText).toContain("хлопок"); // RU synonym now searchable
  expect(emo.enrichedIndexText).toContain("exhaust pop on startup");
  expect(emo.enrichedIndexText).toContain("Emotionsstart"); // base text preserved
  // a fragment with no overlay falls back to base indexText unchanged
  const plain = records.find((r) => !r.curated && !r.enrichment)!;
  expect(plain.enrichedIndexText).toBe(plain.indexText);
});
