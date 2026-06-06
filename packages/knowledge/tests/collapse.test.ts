import { expect, test } from "bun:test";
import { valueSignature, collapseKey, collapseHits } from "../src/collapse";

test("valueSignature is order- and duplicate-insensitive", () => {
  expect(valueSignature(["b", "a"])).toBe(valueSignature(["a", "b"]));
  expect(valueSignature(["a", "a", "b"])).toBe(valueSignature(["a", "b"]));
  expect(valueSignature([])).toBe("");
});

test("collapseKey includes domainQualifier so same-qualifier-different-domain do NOT share a key", () => {
  const base = { fragmentQualifier: "X", bitPos: 0, bitLen: 1, valueLabels: ["on", "off"] };
  const a = collapseKey({ ...base, domainQualifier: "DOM_A" });
  const b = collapseKey({ ...base, domainQualifier: "DOM_B" });
  expect(a).not.toBe(b);
});

test("collapseHits merges same-key rows, unions variants, sets variantCount, preserves order", () => {
  const mk = (frag: string, variants: string[], rank: number) => ({
    fragmentQualifier: frag, domainQualifier: "DOM", bitPos: 1, bitLen: 1,
    valueLabels: ["on", "off"], variantQualifiers: variants, rank,
  });
  const hits = [
    mk("Sound_Design", ["MED177"], 1),
    mk("Sound_Design", ["M276_VC9"], 2),
    mk("Other", ["MED177"], 3),
    mk("Sound_Design", ["M278LA_VC9"], 4),
  ];
  const out = collapseHits(hits);
  expect(out.length).toBe(2); // Sound_Design (x3) + Other
  expect(out[0]!.fragmentQualifier).toBe("Sound_Design"); // highest-ranked representative kept first
  expect(out[0]!.rank).toBe(1); // representative is the first (highest-ranked) member
  expect(out[0]!.variantQualifiers.sort()).toEqual(["M276_VC9", "M278LA_VC9", "MED177"]);
  expect(out[0]!.variantCount).toBe(3);
  expect(out[1]!.fragmentQualifier).toBe("Other");
});

test("collapseHits does not mutate the source rows' variant arrays", () => {
  const src = { fragmentQualifier: "X", domainQualifier: "D", bitPos: 0, bitLen: 1, valueLabels: ["a"], variantQualifiers: ["V1"] };
  const dup = { ...src, variantQualifiers: ["V2"] };
  collapseHits([src, dup]);
  expect(src.variantQualifiers).toEqual(["V1"]); // representative was cloned, source untouched
});
