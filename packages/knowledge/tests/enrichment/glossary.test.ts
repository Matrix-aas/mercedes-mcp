// packages/knowledge/tests/enrichment/glossary.test.ts
import { expect, test } from "bun:test";
import { Glossary } from "../../src/enrichment/glossary";
import { CURATED_ENTRIES } from "../../src/enrichment/glossary-data";
import type { CuratedEntry } from "../../src/enrichment/types";

test("seeded entries cover Emotionsstart and Sound_Design with RU synonyms", () => {
  const g = new Glossary(CURATED_ENTRIES);
  const emo = g.lookup({ fragmentQualifier: "Emotionsstart", valueLabels: ["Emotionsstart aktiv", "Emotionsstart nicht aktiv"], ecuQualifier: "MED177", domainQualifier: "VCD_Implizite_Variantenkodierung" });
  expect(emo?.enthusiastEffect?.toLowerCase()).toContain("startup");
  expect((emo?.synonyms.ru ?? []).join(" ")).toContain("хлопок");
  const sd = g.lookup({ fragmentQualifier: "Sound_Design", valueLabels: ["Sounddesign aktiviert", "Sounddesign nicht aktiviert"], ecuQualifier: "MED177", domainQualifier: "VCD_Implizite_Variantenkodierung" });
  expect((sd?.synonyms.ru ?? []).join(" ")).toMatch(/отстрел|сброс/);
});

test("an explicit ecu/domain override beats a signature-only entry", () => {
  const entries: CuratedEntry[] = [
    { qualifier: "Foo", meaning: "generic", synonyms: {} },
    { qualifier: "Foo", ecu: "MED177", domain: "D", meaning: "specific", synonyms: {} },
  ];
  const g = new Glossary(entries);
  expect(g.lookup({ fragmentQualifier: "Foo", valueLabels: [], ecuQualifier: "MED177", domainQualifier: "D" })?.meaning).toBe("specific");
  expect(g.lookup({ fragmentQualifier: "Foo", valueLabels: [], ecuQualifier: "OTHER", domainQualifier: "Z" })?.meaning).toBe("generic");
});
