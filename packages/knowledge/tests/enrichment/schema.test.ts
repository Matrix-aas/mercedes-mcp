// packages/knowledge/tests/enrichment/schema.test.ts
import { expect, test } from "bun:test";
import { ENRICHMENT_JSON_SCHEMA } from "../../src/enrichment/schema";
import type { Enrichment, CuratedEntry } from "../../src/enrichment/types";

test("ENRICHMENT_JSON_SCHEMA is exported and has the expected top-level shape", () => {
  expect(ENRICHMENT_JSON_SCHEMA).toBeDefined();
  expect(ENRICHMENT_JSON_SCHEMA.type).toBe("object");
  expect(ENRICHMENT_JSON_SCHEMA.properties).toBeDefined();
  expect(ENRICHMENT_JSON_SCHEMA.properties.results).toBeDefined();
});

test("ENRICHMENT_JSON_SCHEMA results items require literalMeaning, synonyms, valueGlosses, enthusiastEffect, confidence, uncertain", () => {
  const itemRequired: readonly string[] = ENRICHMENT_JSON_SCHEMA.properties.results.items.required;
  expect(itemRequired).toContain("literalMeaning");
  expect(itemRequired).toContain("synonyms");
  expect(itemRequired).toContain("valueGlosses");
  expect(itemRequired).toContain("enthusiastEffect");
  expect(itemRequired).toContain("confidence");
  expect(itemRequired).toContain("uncertain");
});

test("schema uses no oneOf/anyOf (structured outputs reject them — codex 400 'oneOf is not permitted')", () => {
  // Regression: enthusiastEffect must be nullable via type:["string","null"], NOT oneOf/anyOf.
  const json = JSON.stringify(ENRICHMENT_JSON_SCHEMA);
  expect(json).not.toContain("oneOf");
  expect(json).not.toContain("anyOf");
  expect(ENRICHMENT_JSON_SCHEMA.properties.results.items.properties.enthusiastEffect.type).toEqual(["string", "null"]);
});

test("Enrichment accepts valueGlosses as optional (TS compile-time: existing literals without it still type-check)", () => {
  // no valueGlosses — must still be valid Enrichment
  const withoutGlosses: Enrichment = {
    literalMeaning: "m", synonyms: { de: [], en: [], ru: [] },
    enthusiastEffect: null, confidence: "low", uncertain: true, source: "llm",
  };
  // with valueGlosses — also valid
  const withGlosses: Enrichment = {
    literalMeaning: "m", synonyms: { de: [], en: [], ru: [] },
    enthusiastEffect: null, confidence: "low", uncertain: true, source: "llm",
    valueGlosses: [{ value: "aktiv", gloss: "enabled" }],
  };
  expect(withoutGlosses.valueGlosses).toBeUndefined();
  expect(withGlosses.valueGlosses).toHaveLength(1);
});

test("CuratedEntry accepts valueGlosses as optional", () => {
  const entry: CuratedEntry = {
    qualifier: "Emotionsstart",
    meaning: "Emotion start",
    synonyms: { de: ["Emotionsstart"], en: ["emotion start"], ru: [] },
    valueGlosses: [{ value: "aktiv", gloss: "enabled" }],
  };
  expect(entry.valueGlosses?.[0]?.gloss).toBe("enabled");
});
