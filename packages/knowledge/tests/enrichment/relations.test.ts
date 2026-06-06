import { expect, test } from "bun:test";
import { enrichedIndexTextFor } from "../../src/enrichment/overlay";
import type { CuratedEntry } from "../../src/enrichment/types";

test("relation fields do NOT change enrichedIndexText (protects the embedding cache / no re-index)", () => {
  const baseEntry: CuratedEntry = {
    qualifier: "X",
    meaning: "does a thing",
    synonyms: { de: ["dingsbums"], en: ["a thing"], ru: ["штука"] },
  };
  const withRelations: CuratedEntry = {
    ...baseEntry,
    relatedFragments: ["Y", "Z"],
    antagonisticWith: ["W"],
    doesNotDo: "does not fly",
    commonMisconception: "people think it flies",
  };
  // The new relation fields are output-only — they must not leak into the searchable passage.
  expect(enrichedIndexTextFor("base", withRelations)).toBe(enrichedIndexTextFor("base", baseEntry));
});

import { CURATED_ENTRIES } from "../../src/enrichment/glossary-data";

test("seed: Erweiterte_Schubabschaltung has a doesNotDo caveat and is antagonistic to Sound_Design", () => {
  const esa = CURATED_ENTRIES.find((e) => e.qualifier === "Erweiterte_Schubabschaltung");
  expect(esa).toBeDefined();
  expect(esa!.doesNotDo).toMatch(/pop/i);
  expect(esa!.antagonisticWith).toContain("Sound_Design");
});

test("seed: Sound_Design corrects the synthetic-sound misconception and links related fragments", () => {
  const sd = CURATED_ENTRIES.find((e) => e.qualifier === "Sound_Design");
  expect(sd!.commonMisconception).toMatch(/synth|speaker|real/i);
  expect(sd!.relatedFragments).toEqual(expect.arrayContaining(["Erweiterte_Schubabschaltung", "Emotionsstart"]));
});
