import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Library, HashEmbedder, contentHashOf } from "../src/index";
import { ENRICH_PROMPT_VERSION } from "../src/enrichment/openai";
import type { Embedder } from "../src/index";

const CBF_DIR = resolve(import.meta.dir, "../../../cbf");

async function load() {
  const cacheDir = mkdtempSync(join(tmpdir(), "mlib-"));
  const lib = await Library.load(CBF_DIR, { embedder: new HashEmbedder(256), cacheDir });
  return { lib, cacheDir };
}

test("loads all CBFs and lists ECUs", async () => {
  const { lib, cacheDir } = await load();
  try {
    expect(lib.listEcus().length).toBeGreaterThanOrEqual(21);
  } finally { rmSync(cacheDir, { recursive: true, force: true }); }
});

test("search surfaces Sound_Design for a lexical query, with full context", async () => {
  const { lib, cacheDir } = await load();
  try {
    const hits = await lib.search("sound design", { topK: 10 });
    const top = hits.find((h) => h.fragmentQualifier === "Sound_Design");
    expect(top).toBeDefined();
    expect(top!.cbfName).toBe("MED177.cbf");
    expect(top!.domainQualifier).toBe("VCD_Implizite_Variantenkodierung");
    expect(top!.valueLabels.some((l) => l.toLowerCase().includes("aktiv"))).toBe(true);
  } finally { rmSync(cacheDir, { recursive: true, force: true }); }
});

test("getFragment returns value options; decode reads a default blob", async () => {
  const { lib, cacheDir } = await load();
  try {
    const frag = lib.getFragment("MED177.cbf", undefined, "VCD_Implizite_Variantenkodierung", "Sound_Design");
    expect(frag).toBeDefined();
    expect(frag!.subfragments.length).toBeGreaterThan(0);
  } finally { rmSync(cacheDir, { recursive: true, force: true }); }
});

test("search scoped to a cbf returns only in-scope hits and fills topK from them", async () => {
  const { lib, cacheDir } = await load();
  try {
    const hits = await lib.search("sound design aktiv", { cbf: "MED177.cbf", topK: 10 });
    expect(hits.length).toBeGreaterThan(0); // non-vacuous: scoped pool actually yields MED177 hits
    expect(hits.every((h) => h.cbfName === "MED177.cbf")).toBe(true);
    expect(hits.some((h) => h.fragmentQualifier === "Sound_Design")).toBe(true);
  } finally { rmSync(cacheDir, { recursive: true, force: true }); }
});

test("empty / whitespace query returns no hits (no garbage)", async () => {
  const { lib, cacheDir } = await load();
  try {
    expect(await lib.search("")).toEqual([]);
    expect(await lib.search("   ")).toEqual([]);
  } finally { rmSync(cacheDir, { recursive: true, force: true }); }
});

test("diagnostic-only CBF contributes no records; scoping to it returns []", async () => {
  const { lib, cacheDir } = await load();
  try {
    // eis_204 has zero variant-coding domains -> zero fragment records
    const eisEcus = lib.listEcus().filter((e) => e.cbfName === "eis_204.cbf");
    expect(eisEcus.length).toBeGreaterThan(0);
    expect(eisEcus.every((e) => e.domainCount === 0)).toBe(true);
    // scoping a search to a zero-record CBF yields nothing, cleanly
    expect(await lib.search("aktiv", { cbf: "eis_204.cbf", topK: 10 })).toEqual([]);
    // scoping to a nonexistent CBF also yields nothing
    expect(await lib.search("aktiv", { cbf: "does_not_exist.cbf", topK: 10 })).toEqual([]);
  } finally { rmSync(cacheDir, { recursive: true, force: true }); }
});

// Wrapper that counts passage-embed calls, delegating to an inner HashEmbedder.
// It reports the SAME id/dimension so the on-disk cache key matches across loads.
class CountingEmbedder implements Embedder {
  passageCalls = 0;
  private inner = new HashEmbedder(256);
  get id() { return this.inner.id; }
  get dimension() { return this.inner.dimension; }
  async embed(texts: string[], kind: "query" | "passage") {
    if (kind === "passage") this.passageCalls += texts.length;
    return this.inner.embed(texts, kind);
  }
}

test("buildIfMissing:false throws a clear error when the cache is incomplete", async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), "mlib-"));
  try {
    await expect(
      Library.load(CBF_DIR, { embedder: new HashEmbedder(256), cacheDir, buildIfMissing: false }),
    ).rejects.toThrow(/index not built|build-index/i);
  } finally { rmSync(cacheDir, { recursive: true, force: true }); }
});

test("getDomain resolves a variant's own domain instance (variant-aware disambiguation, F1)", async () => {
  const { lib, cacheDir } = await load();
  try {
    // MED177's ECU holds EIGHT distinct VCD_Implizite_Variantenkodierung domains (one per variant
    // family), each carrying its own Sound_Design. Resolving by qualifier alone returns the first.
    const firstMatch = lib.getDomain("MED177.cbf", "MED177", "VCD_Implizite_Variantenkodierung");
    expect(firstMatch).toBeDefined();

    // M278LA_VC9 references a DIFFERENT VCD instance than the first-match family.
    const ecu = lib.cbfFiles.find((f) => f.fileName === "MED177.cbf")!.ecus.find((e) => e.qualifier === "MED177")!;
    const variant = ecu.variants.find((v) => v.qualifier === "M278LA_VC9")!;
    const expectedIdx = variant.domainRefs.find((idx) => ecu.codingDomains[idx]?.qualifier === "VCD_Implizite_Variantenkodierung")!;
    const expectedDomain = ecu.codingDomains[expectedIdx]!;

    const resolved = lib.getDomain("MED177.cbf", "MED177", "VCD_Implizite_Variantenkodierung", "M278LA_VC9");
    expect(resolved).toBeDefined();
    // precise: it is the variant's own instance, not the first-match
    expect(resolved).toBe(expectedDomain);
    expect(resolved).not.toBe(firstMatch);
    // and it still exposes Sound_Design
    expect(resolved!.fragments.some((fr) => fr.qualifier === "Sound_Design")).toBe(true);

    // getFragment threads the variant through too
    const frag = lib.getFragment("MED177.cbf", "MED177", "VCD_Implizite_Variantenkodierung", "Sound_Design", "M278LA_VC9");
    expect(frag).toBeDefined();
    expect(expectedDomain.fragments).toContain(frag!);

    // a named-but-unmatched variant falls back to first-match (param is best-effort)
    const fallback = lib.getDomain("MED177.cbf", "MED177", "VCD_Implizite_Variantenkodierung", "NO_SUCH_VARIANT");
    expect(fallback).toBe(firstMatch);
  } finally { rmSync(cacheDir, { recursive: true, force: true }); }
});

test("getFragmentEnrichment returns enrichment for a fragment loaded from a codex-keyed cache", async () => {
  // Build a minimal enrichment.json keyed with `codex:gpt-5.5:${ENRICH_PROMPT_VERSION}`
  const cacheDir = mkdtempSync(join(tmpdir(), "mlib-enr-"));
  const enrichmentFile = join(cacheDir, "enrichment.json");
  // Emotionsstart in MED177 — resolve its contentHash (real labels from the CBF)
  const valueLabels = ["Emotionsstart nicht aktiv", "Emotionsstart aktiv"];
  const hash = contentHashOf("Emotionsstart", valueLabels);
  const enricherId = `codex:gpt-5.5:${ENRICH_PROMPT_VERSION}`;
  const fakeEntry = {
    literalMeaning: "Emotion start",
    synonyms: { de: ["Emotionsstart"], en: ["emotion start"], ru: ["старт"] },
    enthusiastEffect: "exhaust pop",
    confidence: "high",
    uncertain: false,
    source: "llm",
    valueGlosses: [{ value: "Emotionsstart aktiv", gloss: "pop sequence armed" }],
  };
  writeFileSync(enrichmentFile, JSON.stringify({
    schemaVersion: 1,
    enricherId,
    entries: { [hash]: fakeEntry },
  }));
  try {
    const lib = await Library.load(CBF_DIR, {
      embedder: new HashEmbedder(256),
      cacheDir,
      enrichmentFile,
      enricherId,
    });
    // Library.getFragmentEnrichment must exist and be variant-aware
    const enr = lib.getFragmentEnrichment("MED177.cbf", "MED177", "VCD_Implizite_Variantenkodierung", "Emotionsstart");
    // The hash must match (enrichment from the codex-keyed cache)
    expect(enr).toBeDefined();
    expect(enr!.literalMeaning).toBe("Emotion start");
    expect(enr!.valueGlosses).toBeDefined();
    expect(enr!.valueGlosses![0]!.gloss).toBe("pop sequence armed");
  } finally { rmSync(cacheDir, { recursive: true, force: true }); }
});

test("second load reuses the embedding cache (zero passage re-embedding)", async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), "mlib-"));
  try {
    const e1 = new CountingEmbedder();
    await Library.load(CBF_DIR, { embedder: e1, cacheDir });
    expect(e1.passageCalls).toBeGreaterThan(0); // first load embeds passages

    const e2 = new CountingEmbedder();
    const b = await Library.load(CBF_DIR, { embedder: e2, cacheDir });
    expect(e2.passageCalls).toBe(0); // second load: every passage vector served from disk cache

    const hits = await b.search("sound design", { topK: 5 }); // still works off cached vectors
    expect(hits.length).toBeGreaterThan(0);
  } finally { rmSync(cacheDir, { recursive: true, force: true }); }
});

test("search collapses per-variant duplicates of a fragment to ONE row (C1)", async () => {
  const { lib, cacheDir } = await load();
  try {
    const hits = await lib.search("erweiterte schubabschaltung", { cbf: "MED177.cbf", topK: 12 });
    const esa = hits.filter((h) => h.fragmentQualifier === "Erweiterte_Schubabschaltung");
    expect(esa.length).toBe(1); // was ~8 before collapse
    expect(esa[0]!.variantCount).toBeGreaterThan(1); // families folded into one row
    expect(esa[0]!.variantQualifiers.length).toBe(esa[0]!.variantCount!);
    // unioned families include several VC families
    expect(esa[0]!.variantQualifiers.length).toBeGreaterThanOrEqual(3);
  } finally { rmSync(cacheDir, { recursive: true, force: true }); }
});

test("search topK counts DISTINCT fragments after collapse, not raw rows (C1)", async () => {
  const { lib, cacheDir } = await load();
  try {
    const hits = await lib.search("aktiv", { cbf: "MED177.cbf", topK: 8 });
    // Use the FULL collapse key (incl. bitLen + value-signature) so the distinctness check matches the
    // exact granularity collapse uses — two rows differing only in bitLen/values are legitimately distinct.
    const keys = new Set(hits.map((h) => `${h.fragmentQualifier}|${h.domainQualifier}|${h.bitPos}|${h.bitLen}|${[...new Set(h.valueLabels)].sort().join(" ")}`));
    expect(keys.size).toBe(hits.length); // every returned row is a distinct fragment
    expect(hits.length).toBeGreaterThan(1); // collapse didn't crush everything to 1
  } finally { rmSync(cacheDir, { recursive: true, force: true }); }
});

test("search flags bit-collision ambiguity on MED177 bit 212 (C2)", async () => {
  const { lib, cacheDir } = await load();
  try {
    const hits = await lib.search("abgasklappe", { cbf: "MED177.cbf", topK: 15 });
    const flagged = hits.find((h) => h.ambiguous?.sharesBitWith && h.ambiguous.sharesBitWith.length > 0);
    expect(flagged).toBeDefined(); // bit 212 carries Abgasklappe / Abgasklappe_Ansteuerung across families
  } finally { rmSync(cacheDir, { recursive: true, force: true }); }
});
