// packages/knowledge/tests/enrichment/enricher.test.ts
import { expect, test } from "bun:test";
import { NullEnricher, FakeEnricher } from "../../src/enrichment/enricher";
import type { EnrichmentUnit, Enrichment } from "../../src/enrichment/types";

const unit: EnrichmentUnit = {
  contentHash: "h1", fragmentQualifier: "Emotionsstart", fragmentName: "Emotionsstart",
  fragmentDescription: "", domainQualifier: "VCD_Implizite_Variantenkodierung",
  domainName: "Implizite Variantenkodierung", ecuQualifier: "MED177",
  valueLabels: ["Emotionsstart aktiv", "Emotionsstart nicht aktiv"], bitLen: 1, unparseable: false,
};

test("NullEnricher returns one null per unit and reports a stable id", async () => {
  const e = new NullEnricher();
  expect(e.id).toBe("null");
  expect(await e.enrich([unit, unit])).toEqual([null, null]);
});

test("FakeEnricher returns canned enrichment and counts calls", async () => {
  const canned: Enrichment = {
    literalMeaning: "x", synonyms: { de: [], en: ["startup pop"], ru: ["хлопок при запуске"] },
    enthusiastEffect: "exhaust pop on startup", confidence: "high", uncertain: false, source: "llm",
  };
  const e = new FakeEnricher(() => canned);
  const out = await e.enrich([unit, unit]);
  expect(out).toEqual([canned, canned]);
  expect(e.calls).toBe(2); // counts UNITS seen — proves "0 calls when fully cached" later
});
