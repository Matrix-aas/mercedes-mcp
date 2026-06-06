import { expect, test, beforeAll } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Library, HashEmbedder, contentHashOf } from "@mercedes-mcp/knowledge";
import { ENRICH_PROMPT_VERSION } from "@mercedes-mcp/knowledge";
import { listEcus, search, getDomain, getFragment, suggestForIntent, decodeCoding } from "../src/tools";

let lib: Library;
let libWithEnrichment: Library;
beforeAll(async () => {
  lib = await Library.load(resolve(import.meta.dir, "../../../cbf"), {
    embedder: new HashEmbedder(256), cacheDir: mkdtempSync(join(tmpdir(), "mtools-")),
  });

  // Build a library with fake enrichment so we can test meaning/valueGlosses on tools
  const enrichCacheDir = mkdtempSync(join(tmpdir(), "mtools-enr-"));
  const enrichmentFile = join(enrichCacheDir, "enrichment.json");
  const enricherId = `codex:gpt-5.5:${ENRICH_PROMPT_VERSION}`;
  // Sound_Design: valueLabels for the first VCD_Implizite_Variantenkodierung domain
  const soundValueLabels = ["Sounddesign aktiviert", "Sounddesign nicht aktiviert"];
  const soundHash = contentHashOf("Sound_Design", soundValueLabels);
  // A non-curated fragment with an LLM enthusiastEffect, to test the card's LLM fallback (no curated entry).
  const scav = getFragment(lib, { cbf: "MED177.cbf", domain: "VCD_Implizite_Variantenkodierung", fragment: "Scavenging" });
  const scavHash = contentHashOf("Scavenging", scav!.values);
  writeFileSync(enrichmentFile, JSON.stringify({
    schemaVersion: 1,
    enricherId,
    entries: {
      [soundHash]: {
        literalMeaning: "Sound design activation",
        synonyms: { de: ["Sounddesign"], en: ["sound design"], ru: ["звуковой дизайн"] },
        enthusiastEffect: null,
        confidence: "high",
        uncertain: false,
        source: "llm",
        valueGlosses: [
          { value: "Sounddesign aktiviert", gloss: "acoustic engine note is active" },
          { value: "Sounddesign nicht aktiviert", gloss: "stock exhaust note" },
        ],
      },
      [scavHash]: {
        literalMeaning: "Scavenging boost-build mode",
        synonyms: { de: [], en: ["scavenging"], ru: [] },
        enthusiastEffect: "faster turbo spool / scavenging",
        confidence: "medium",
        uncertain: true,
        source: "llm",
        valueGlosses: [],
      },
    },
  }));
  libWithEnrichment = await Library.load(resolve(import.meta.dir, "../../../cbf"), {
    embedder: new HashEmbedder(256), cacheDir: enrichCacheDir, enrichmentFile, enricherId,
  });
});

test("listEcus returns the corpus with counts", () => {
  const ecus = listEcus(lib);
  expect(ecus.length).toBeGreaterThanOrEqual(21);
  expect(ecus.some((e) => e.cbf === "MED177.cbf")).toBe(true);
});

test("search returns Sound_Design with context for a sound query", async () => {
  const hits = await search(lib, { query: "sound design aktiv", topK: 10 });
  const sd = hits.find((h) => h.fragment === "Sound_Design");
  expect(sd).toBeDefined();
  expect(sd!.cbf).toBe("MED177.cbf");
  expect(sd!.domain).toBe("VCD_Implizite_Variantenkodierung");
  expect(sd!.values.some((v) => v.toLowerCase().includes("aktiv"))).toBe(true);
  // F5: unparseable surfaced on every row
  expect(typeof sd!.unparseable).toBe("boolean");
  expect(sd!.unparseable).toBe(false);
  // F4: value list carries no blank entries
  expect(sd!.values.every((v) => v.length > 0)).toBe(true);
});

test("getFragment returns a full card", () => {
  const card = getFragment(lib, { cbf: "MED177.cbf", domain: "VCD_Implizite_Variantenkodierung", fragment: "Sound_Design" });
  expect(card).not.toBeNull();
  expect(card!.values.length).toBeGreaterThan(0);
  expect(card!.bitLen).toBeGreaterThan(0);
  // F4: no blank value labels in the card
  expect(card!.values.every((v) => v.length > 0)).toBe(true);
  // F5: unparseable flag present
  expect(card!.unparseable).toBe(false);
});

test("getFragment threads the variant through (F1) and records it on the card", () => {
  const card = getFragment(lib, { cbf: "MED177.cbf", ecu: "MED177", domain: "VCD_Implizite_Variantenkodierung", fragment: "Sound_Design", variant: "M278LA_VC9" });
  expect(card).not.toBeNull();
  expect(card!.variant).toBe("M278LA_VC9");
  expect(card!.values.length).toBeGreaterThan(0);
});

test("getDomain returns its fragments with filtered value lists (F4)", () => {
  const d = getDomain(lib, { cbf: "MED177.cbf", ecu: "MED177", domain: "VCD_Implizite_Variantenkodierung" });
  expect("error" in d).toBe(false);
  if ("error" in d) throw new Error("unexpected error");
  expect(d.fragments.length).toBeGreaterThan(0);
  for (const f of d.fragments) expect(f.values.every((v) => v.length > 0)).toBe(true);
  const sd = d.fragments.find((f) => f.fragment === "Sound_Design");
  expect(sd).toBeDefined();
});

test("getDomain on a missing domain returns an error object", () => {
  const d = getDomain(lib, { cbf: "MED177.cbf", domain: "NOPE" });
  expect("error" in d).toBe(true);
});

test("suggestForIntent surfaces a best fragment and the ENABLE (not negated) candidate", async () => {
  const s = await suggestForIntent(lib, { intent: "sound design aktivieren" });
  expect(s.best).not.toBeNull();
  expect(s.best!.fragment).toBe("Sound_Design");
  // Must recommend the ENABLE value, not the negated "Sounddesign nicht aktiviert" (which also
  // contains "aktiv"). Both labels exist on this fragment; the heuristic must skip the negated one.
  expect(s.recommendedValue).toBe("Sounddesign aktiviert");
  expect(s.recommendedValue?.toLowerCase().includes("nicht")).toBe(false);
});

test("decodeCoding errors cleanly on a bad domain", () => {
  const r = decodeCoding(lib, { cbf: "MED177.cbf", domain: "NOPE", hex: "00" });
  expect(r.error).toBeDefined();
});

test("suggest_for_intent flags no-confident-match instead of returning junk", async () => {
  const res = await suggestForIntent(lib, { intent: "zzzqqq unrelated nonsense wxyz", cbf: "MED177.cbf" });
  expect(res.confident).toBe(false);
  expect(res.recommendedValue).toBeNull();
});

test("suggest_for_intent is confident for a curated intent", async () => {
  const res = await suggestForIntent(lib, { intent: "exhaust pop on startup", cbf: "MED177.cbf" });
  expect(res.confident).toBe(true);
  expect(res.best?.fragment).toBe("Emotionsstart");
});

test("decodeCoding errors cleanly on bad hex", () => {
  const r = decodeCoding(lib, { cbf: "MED177.cbf", domain: "VCD_Implizite_Variantenkodierung", hex: "zz" });
  expect(r.error).toBeDefined();
});

test("decodeCoding reports richer per-fragment status (F6)", () => {
  // Decode the domain's own default dump so at least some fragments match.
  const dom = lib.getDomain("MED177.cbf", "MED177", "VCD_Implizite_Variantenkodierung");
  expect(dom).toBeDefined();
  const defaultDump = dom!.defaults[0]?.dump ?? new Uint8Array(dom!.dumpSize);
  // build a hex string from the default dump
  const hex = Array.from(defaultDump).map((b) => b.toString(16).padStart(2, "0")).join("");
  const r = decodeCoding(lib, { cbf: "MED177.cbf", ecu: "MED177", domain: "VCD_Implizite_Variantenkodierung", hex });
  expect(r.error).toBeUndefined();
  expect(r.values).toBeDefined();
  const sd = r.values!.find((v) => v.fragment === "Sound_Design");
  expect(sd).toBeDefined();
  // F6: each fragment carries matched/unparseable/truncated flags
  expect(typeof sd!.matched).toBe("boolean");
  expect(typeof sd!.unparseable).toBe("boolean");
  expect(typeof sd!.truncated).toBe("boolean");
  expect(typeof sd!.bitPos).toBe("number");
  expect(typeof sd!.bitLen).toBe("number");
});

test("getFragment card merges curated + LLM field-by-field (curated meaning/effect win, LLM glosses flow)", () => {
  // Sound_Design has BOTH a curated entry (meaning + enthusiastEffect, no glosses) and fake LLM enrichment
  // (glosses, no effect) → curated wins per field, LLM fills the gaps.
  const card = getFragment(libWithEnrichment, {
    cbf: "MED177.cbf", ecu: "MED177", domain: "VCD_Implizite_Variantenkodierung", fragment: "Sound_Design",
  });
  expect(card).not.toBeNull();
  // curated meaning wins over the LLM "Sound design activation"
  expect(card!.meaning).toMatch(/overrun|crackle/i);
  // enthusiastEffect surfaced from curated
  expect(card!.enthusiastEffect).toMatch(/overrun/i);
  // curated Sound_Design has no valueGlosses → the LLM glosses flow
  expect(card!.valueGlosses).toBeDefined();
  expect(card!.valueGlosses!.some((g) => g.value === "Sounddesign aktiviert")).toBe(true);
});

test("get_fragment card surfaces enthusiastEffect + risk + curated meaning for a curated fragment", () => {
  // Emotionsstart is curated with meaning, enthusiastEffect and a risk note — all must reach the card.
  const card = getFragment(lib, { cbf: "MED177.cbf", ecu: "MED177", domain: "VCD_Implizite_Variantenkodierung", fragment: "Emotionsstart" });
  expect(card).not.toBeNull();
  expect(card!.enthusiastEffect).toMatch(/exhaust pop/i);
  expect(card!.risk).toMatch(/cold start|residential|mechanical/i);
  expect(card!.meaning).toMatch(/exhaust pop|higher-rev/i);
});

test("get_fragment card falls back to the LLM enthusiastEffect when there is no curated entry", () => {
  // Scavenging has no curated entry; the fake LLM enrichment carries an enthusiastEffect → it surfaces, no risk.
  const card = getFragment(libWithEnrichment, { cbf: "MED177.cbf", ecu: "MED177", domain: "VCD_Implizite_Variantenkodierung", fragment: "Scavenging" });
  expect(card).not.toBeNull();
  expect(card!.enthusiastEffect).toBe("faster turbo spool / scavenging");
  expect(card!.risk).toBeUndefined();
});

test("search rows carry meaning from enrichment when available", async () => {
  const hits = await search(libWithEnrichment, { query: "sound design aktiv", topK: 10 });
  const sd = hits.find((h) => h.fragment === "Sound_Design");
  expect(sd).toBeDefined();
  expect(sd!.meaning).toBe("Sound design activation");
});

test("search rows are de-duplicated and self-describe confidence (C1/C2/C4)", async () => {
  const hits = await search(lib, { query: "erweiterte schubabschaltung", cbf: "MED177.cbf", topK: 12 });
  const esa = hits.filter((h) => h.fragment === "Erweiterte_Schubabschaltung");
  expect(esa.length).toBe(1);                       // C1: one row, not ~8
  const row = esa[0]!;
  expect(row.variantCount).toBeGreaterThan(1);      // C1: families folded in
  expect(row.variants.length).toBe(row.variantCount!);
  expect(row.confidenceKind).toBe("search-relevance"); // C4: names what `confidence` is
  expect(row.signals).toBeDefined();                // C4: raw signals surfaced
  expect(typeof row.signals!.cos).toBe("number");
});

test("search row flags bit ambiguity for MED177 bit 212 (C2)", async () => {
  const hits = await search(lib, { query: "abgasklappe", cbf: "MED177.cbf", topK: 15 });
  expect(hits.some((h) => (h.ambiguous?.sharesBitWith?.length ?? 0) > 0)).toBe(true);
});

test("get_fragment card surfaces structural ambiguity and curated relations (C2/C5)", () => {
  // Erweiterte_Schubabschaltung has curated doesNotDo + antagonisticWith (seeded), fetched without a variant.
  const card = getFragment(lib, { cbf: "MED177.cbf", ecu: "MED177", domain: "VCD_Implizite_Variantenkodierung", fragment: "Erweiterte_Schubabschaltung" });
  expect(card).not.toBeNull();
  expect(card!.doesNotDo).toMatch(/pop/i);
  expect(card!.antagonisticWith).toContain("Sound_Design");
});

test("get_fragment card flags bit ambiguity when fetched without a variant (C2)", () => {
  // bit 212 on MED177 carries Abgasklappe vs Abgasklappe_Ansteuerung across families.
  const card = getFragment(lib, { cbf: "MED177.cbf", ecu: "MED177", domain: "VCD_Implizite_Variantenkodierung", fragment: "Abgasklappe_Ansteuerung" });
  expect(card).not.toBeNull();
  expect((card!.ambiguous?.sharesBitWith?.length ?? 0)).toBeGreaterThan(0);
});

test("suggest_for_intent: honest method label + curated caveats, ENABLE value preserved (C3)", async () => {
  // Deterministic: "sound design aktivieren" reliably ranks Sound_Design top under the offline HashEmbedder
  // (existing green test). Sound_Design carries a seeded commonMisconception, so it MUST flow into caveats.
  // (We assert on Sound_Design — NOT on Erweiterte, which the crude embedder does not rank top for fuel-cut
  // phrasings; the Erweiterte data path is covered deterministically by the unit test below.)
  const s = await suggestForIntent(lib, { intent: "sound design aktivieren" });
  expect(s.confident).toBe(true);
  expect(s.best!.fragment).toBe("Sound_Design");
  expect(s.method).toBe("label-heuristic");                 // names the heuristic, not reasoning
  expect(s.recommendedValue).toBe("Sounddesign aktiviert"); // enable value still chosen
  expect(Array.isArray(s.caveats)).toBe(true);
  expect(s.caveats.some((c) => /synth|speaker|real/i.test(c))).toBe(true); // misconception caveat flows
});

test("Erweiterte_Schubabschaltung 'doesNotDo' caveat data resolves (the C3 'this won't help' path)", () => {
  // Deterministic unit-level check of the seed + variant-aware resolution that suggest_for_intent reads.
  const cur = lib.getFragmentCurated("MED177.cbf", "MED177", "VCD_Implizite_Variantenkodierung", "Erweiterte_Schubabschaltung");
  expect(cur).toBeDefined();
  expect(cur!.doesNotDo).toMatch(/pop/i);
  expect(cur!.antagonisticWith).toContain("Sound_Design");
});
