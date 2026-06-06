import { expect, test } from "bun:test";
import { LexicalIndex } from "../src/lexical-index";

const docs = [
  { id: "1", indexText: "Sound_Design VCD_Implizite_Variantenkodierung Sounddesign aktiviert exhaust" },
  { id: "2", indexText: "Kuehlmitteltemperatur coolant temperature sensor" },
];

test("finds by qualifier and by fuzzy term", () => {
  const idx = new LexicalIndex(docs);
  expect(idx.search("sound design", 5)[0]!.id).toBe("1");
  expect(idx.search("Sounddesgn", 5)[0]!.id).toBe("1"); // fuzzy typo
});

test("returns [] for no match and respects topK", () => {
  const idx = new LexicalIndex(docs);
  expect(idx.search("zzzznotaword", 5)).toEqual([]);
  expect(idx.search("temperature", 1).length).toBeLessThanOrEqual(1);
});

test("exact mode disables fuzzy/prefix so typos and partials miss", () => {
  const idx = new LexicalIndex([{ id: "1", indexText: "Sounddesign aktiviert exhaust" }]);
  expect(idx.search("Sounddesgn", 5).length).toBe(1);               // fuzzy ON (default): typo still matches
  expect(idx.search("Sounddesgn", 5, undefined, true)).toEqual([]); // exact: typo misses
  expect(idx.search("exhaust", 5, undefined, true).length).toBe(1); // exact: a literal token still matches
});

test("stopwords do not create spurious matches (query 'on' must not hit Country_ON)", () => {
  const idx = new LexicalIndex([
    { id: "country", indexText: "Country_ON Country_OFF Austria speed limit" },
    { id: "emotion", indexText: "Emotionsstart exhaust pop on startup" },
  ]);
  const hits = idx.search("exhaust pop on startup", 10);
  // 'country' shares ONLY the stopword 'on' with the query → it must NOT match
  expect(hits.map((h) => h.id)).not.toContain("country");
  expect(hits[0]?.id).toBe("emotion");
  // a query of only stopwords yields nothing
  expect(idx.search("on the to of for", 10)).toEqual([]);
});
