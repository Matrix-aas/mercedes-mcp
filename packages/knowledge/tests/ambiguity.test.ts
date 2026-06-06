import { expect, test } from "bun:test";
import { buildAmbiguityIndex, lookupAmbiguity } from "../src/ambiguity";
import type { FragmentRecord } from "../src/records";

const rec = (over: Partial<FragmentRecord>): FragmentRecord => ({
  id: "x", cbfName: "C.cbf", ecuQualifier: "E", ecuName: "E", domainQualifier: "D", domainName: "D",
  fragmentQualifier: "F", fragmentName: "F", fragmentDescription: "", unit: "",
  bitPos: 0, bitLen: 1, unparseable: false, readAccessLevel: 0, writeAccessLevel: 0,
  valueLabels: [], variantQualifiers: [], indexText: "", enrichedIndexText: "", ...over,
});

test("sharesBitWith flags two different qualifiers at the same (cbf,ecu,bitPos)", () => {
  const idx = buildAmbiguityIndex([
    rec({ fragmentQualifier: "Abgasklappe", bitPos: 212, valueLabels: ["v", "n"] }),
    rec({ fragmentQualifier: "Abgasklappe_Ansteuerung", bitPos: 212, valueLabels: ["e", "p"] }),
  ]);
  const a = lookupAmbiguity(idx, "C.cbf", "E", 212, "Abgasklappe");
  expect(a?.sharesBitWith).toEqual(["Abgasklappe_Ansteuerung"]);
});

test("same qualifier at same bitPos across variants is NOT sharesBitWith", () => {
  const idx = buildAmbiguityIndex([
    rec({ fragmentQualifier: "Sound_Design", bitPos: 159, valueLabels: ["on", "off"] }),
    rec({ fragmentQualifier: "Sound_Design", bitPos: 159, valueLabels: ["on", "off"] }),
  ]);
  expect(lookupAmbiguity(idx, "C.cbf", "E", 159, "Sound_Design")).toBeUndefined();
});

test("variesByVariant flags a qualifier carrying >1 distinct value-signature", () => {
  const idx = buildAmbiguityIndex([
    rec({ fragmentQualifier: "Baureihe", bitPos: 5, valueLabels: ["W204"] }),
    rec({ fragmentQualifier: "Baureihe", bitPos: 5, valueLabels: ["W212", "W221"] }),
  ]);
  const a = lookupAmbiguity(idx, "C.cbf", "E", 5, "Baureihe");
  expect(a?.variesByVariant).toBe(true);
});

test("index is keyed by cbf|ecu — same qualifier/bit in two CBFs does not conflate", () => {
  const idx = buildAmbiguityIndex([
    rec({ cbfName: "A.cbf", fragmentQualifier: "F", bitPos: 1, valueLabels: ["x"] }),
    rec({ cbfName: "B.cbf", fragmentQualifier: "G", bitPos: 1, valueLabels: ["x"] }),
  ]);
  expect(lookupAmbiguity(idx, "A.cbf", "E", 1, "F")).toBeUndefined(); // F is alone within A.cbf
});
