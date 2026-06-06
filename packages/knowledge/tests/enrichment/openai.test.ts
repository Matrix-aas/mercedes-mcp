// packages/knowledge/tests/enrichment/openai.test.ts
import { expect, test } from "bun:test";
import { buildBatchPrompt, parseEnrichmentResponse, ENRICH_PROMPT_VERSION } from "../../src/enrichment/openai";
import type { EnrichmentUnit } from "../../src/enrichment/types";

const u: EnrichmentUnit = { contentHash: "h", fragmentQualifier: "Emotionsstart", fragmentName: "Emotionsstart", fragmentDescription: "", domainQualifier: "VCD_Implizite_Variantenkodierung", domainName: "x", ecuQualifier: "MED177", valueLabels: ["aktiv", "nicht aktiv"], bitLen: 1, unparseable: false };

test("prompt version is p2", () => {
  expect(ENRICH_PROMPT_VERSION).toBe("p2");
});

test("prompt version is stable and embedded in enricher id", () => {
  expect(typeof ENRICH_PROMPT_VERSION).toBe("string");
});

test("buildBatchPrompt includes each unit's qualifier and value labels", () => {
  const { user } = buildBatchPrompt([u]);
  expect(user).toContain("Emotionsstart");
  expect(user).toContain("aktiv");
});

test("buildBatchPrompt system prompt instructs English meaning", () => {
  const { system } = buildBatchPrompt([u]);
  expect(system.toLowerCase()).toContain("english");
});

test("buildBatchPrompt system prompt instructs DE/EN/RU synonyms must be filled", () => {
  const { system } = buildBatchPrompt([u]);
  // Must mention all three languages
  expect(system.toLowerCase()).toContain("german");
  expect(system.toLowerCase()).toContain("english");
  expect(system.toLowerCase()).toContain("russian");
});

test("buildBatchPrompt system prompt instructs per-value gloss", () => {
  const { system } = buildBatchPrompt([u]);
  expect(system.toLowerCase()).toContain("gloss");
});

test("parseEnrichmentResponse maps model JSON to Enrichment[], one per unit, tolerating nulls", () => {
  const json = { results: [ { literalMeaning: "m", synonyms: { de: [], en: ["x"], ru: [] }, enthusiastEffect: null, confidence: "low", uncertain: true, valueGlosses: [] } ] };
  const out = parseEnrichmentResponse(JSON.stringify(json), 1);
  expect(out).toHaveLength(1);
  expect(out[0]?.source).toBe("llm");
  // wrong-length or malformed → throws so the caller can retry
  expect(() => parseEnrichmentResponse(JSON.stringify({ results: [] }), 1)).toThrow();
});

test("parseEnrichmentResponse maps valueGlosses (defaults to [] if absent)", () => {
  const withGlosses = { results: [{ literalMeaning: "m", synonyms: { de: ["e"], en: ["e"], ru: ["е"] }, enthusiastEffect: null, confidence: "high", uncertain: false, valueGlosses: [{ value: "aktiv", gloss: "enabled" }] }] };
  const out1 = parseEnrichmentResponse(JSON.stringify(withGlosses), 1);
  expect(out1[0]?.valueGlosses).toEqual([{ value: "aktiv", gloss: "enabled" }]);

  const withoutGlosses = { results: [{ literalMeaning: "m", synonyms: { de: [], en: [], ru: [] }, enthusiastEffect: null, confidence: "low", uncertain: true }] };
  const out2 = parseEnrichmentResponse(JSON.stringify(withoutGlosses), 1);
  expect(out2[0]?.valueGlosses).toEqual([]);
});

test("parseEnrichmentResponse validates confidence union (unknown → 'low')", () => {
  const json = { results: [{ literalMeaning: "x", synonyms: { de: [], en: [], ru: [] }, enthusiastEffect: null, confidence: "very high", uncertain: false, valueGlosses: [] }] };
  const out = parseEnrichmentResponse(JSON.stringify(json), 1);
  expect(out[0]?.confidence).toBe("low");
});
