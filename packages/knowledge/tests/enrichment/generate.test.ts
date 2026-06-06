// packages/knowledge/tests/enrichment/generate.test.ts
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EnrichmentCache } from "../../src/enrichment/cache";
import { FakeEnricher } from "../../src/enrichment/enricher";
import { generateEnrichments } from "../../src/enrichment/generate";
import { CodexTimeoutError } from "../../src/enrichment/codex";
import type { EnrichmentUnit, Enrichment } from "../../src/enrichment/types";

const mk = (h: string): EnrichmentUnit => ({ contentHash: h, fragmentQualifier: "F" + h, fragmentName: "F", fragmentDescription: "", domainQualifier: "D", domainName: "D", ecuQualifier: "E", valueLabels: ["a", "b"], bitLen: 1, unparseable: false });
const E = (): Enrichment => ({ literalMeaning: "m", synonyms: { de: [], en: [], ru: [] }, enthusiastEffect: null, confidence: "low", uncertain: true, source: "llm" });

test("second run with a populated cache makes ZERO enricher calls", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "gen-")), "enrichment.json");
  try {
    const units = [mk("h1"), mk("h2")];
    const e1 = new FakeEnricher(E);
    const c1 = await EnrichmentCache.open(file, e1.id);
    const r1 = await generateEnrichments(units, e1, c1, {});
    expect(e1.calls).toBe(2);
    expect(r1.enriched).toBe(2);
    await c1.save();

    const e2 = new FakeEnricher(E);
    const c2 = await EnrichmentCache.open(file, e2.id); // same id → loads committed entries
    const r2 = await generateEnrichments(units, e2, c2, {});
    expect(e2.calls).toBe(0);                  // never pay twice
    expect(r2.enriched).toBe(0);
    expect(r2.fromCache).toBe(2);
  } finally { rmSync(join(file, ".."), { recursive: true, force: true }); }
});

test("maxSpend stops before exceeding the cap (sync)", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "gen2-")), "enrichment.json");
  try {
    const units = Array.from({ length: 100 }, (_, i) => mk("k" + i));
    const e = new FakeEnricher(E);
    const c = await EnrichmentCache.open(file, e.id);
    const r = await generateEnrichments(units, e, c, { maxSpendUsd: 0.0001, model: "gpt-5.5" }); // cap < 1 unit cost
    expect(r.enriched).toBeLessThan(100);
    expect(r.stoppedForBudget).toBe(true);
  } finally { rmSync(join(file, ".."), { recursive: true, force: true }); }
});

// Inline enricher whose enrich() can throw, to test overnight-run resilience.
function flakyEnricher(behavior: (batch: EnrichmentUnit[], call: number) => "throw" | Enrichment[]) {
  let call = 0;
  return {
    id: "fake:v1",
    async enrich(batch: EnrichmentUnit[]) {
      call++;
      const b = behavior(batch, call);
      if (b === "throw") throw new Error("transient failure");
      return b;
    },
  };
}

test("retries a transient batch failure, then succeeds (no abort)", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "gen3-")), "enrichment.json");
  try {
    const units = [mk("a"), mk("b")]; // one batch
    const e = flakyEnricher((_batch, call) => (call === 1 ? "throw" : units.map(E)));
    const c = await EnrichmentCache.open(file, e.id);
    const r = await generateEnrichments(units, e, c, { maxRetries: 2, retryBaseMs: 1 });
    expect(r.enriched).toBe(2);
    expect(r.failed).toBe(0);
  } finally { rmSync(join(file, ".."), { recursive: true, force: true }); }
});

// Inline enricher that throws a chosen error on the first call, then succeeds — to probe back-off.
function failOnceThenSucceed(units: EnrichmentUnit[], err: Error) {
  let call = 0;
  return {
    id: "fake:v1",
    async enrich(_batch: EnrichmentUnit[]) {
      call++;
      if (call === 1) throw err;
      return units.map(E);
    },
  };
}

test("a codex timeout backs off by timeoutRetryMs (not the exponential base), then retries", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "gen5-")), "enrichment.json");
  try {
    const units = [mk("a"), mk("b")];
    const e = failOnceThenSucceed(units, new CodexTimeoutError(240_000));
    const delays: number[] = [];
    const c = await EnrichmentCache.open(file, e.id);
    const r = await generateEnrichments(units, e, c, {
      maxRetries: 2, retryBaseMs: 4000, timeoutRetryMs: 1234,
      sleepImpl: async (ms) => { delays.push(ms); },
    });
    expect(r.enriched).toBe(2);
    expect(delays).toEqual([1234]); // timeout → fixed timeoutRetryMs back-off, NOT the 4000 exponential base
  } finally { rmSync(join(file, ".."), { recursive: true, force: true }); }
});

test("a generic (non-timeout) error keeps the exponential back-off", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "gen6-")), "enrichment.json");
  try {
    const units = [mk("a"), mk("b")];
    const e = failOnceThenSucceed(units, new Error("transient"));
    const delays: number[] = [];
    const c = await EnrichmentCache.open(file, e.id);
    const r = await generateEnrichments(units, e, c, {
      maxRetries: 2, retryBaseMs: 4000, timeoutRetryMs: 1234,
      sleepImpl: async (ms) => { delays.push(ms); },
    });
    expect(r.enriched).toBe(2);
    expect(delays).toEqual([4000]); // first retry delay = retryBaseMs * 2**0
  } finally { rmSync(join(file, ".."), { recursive: true, force: true }); }
});

test("a persistently failing batch is skipped (counted as failed), the run continues", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "gen4-")), "enrichment.json");
  try {
    const units = Array.from({ length: 40 }, (_, i) => mk("k" + i)); // two batches of 20
    // The first batch (contains "k0") always throws; the second batch succeeds.
    const e = flakyEnricher((batch) => (batch.some((u) => u.contentHash === "k0") ? "throw" : batch.map(E)));
    const warnings: string[] = [];
    const c = await EnrichmentCache.open(file, e.id);
    const r = await generateEnrichments(units, e, c, { maxRetries: 1, retryBaseMs: 1, onWarn: (m) => warnings.push(m) });
    expect(r.failed).toBe(20);   // first batch skipped after its retries
    expect(r.enriched).toBe(20); // second batch still processed → the run did NOT abort
    expect(warnings.some((w) => /skip/i.test(w))).toBe(true);
  } finally { rmSync(join(file, ".."), { recursive: true, force: true }); }
});
