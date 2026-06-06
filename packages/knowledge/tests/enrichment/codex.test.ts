// packages/knowledge/tests/enrichment/codex.test.ts
import { expect, test } from "bun:test";
import { CodexEnricher, CodexTimeoutError } from "../../src/enrichment/codex";
import { ENRICH_PROMPT_VERSION } from "../../src/enrichment/openai";
import { ENRICHMENT_JSON_SCHEMA } from "../../src/enrichment/schema";
import type { EnrichmentUnit } from "../../src/enrichment/types";

const makeUnit = (h: string, qualifier = "Emotionsstart"): EnrichmentUnit => ({
  contentHash: h,
  fragmentQualifier: qualifier,
  fragmentName: qualifier,
  fragmentDescription: "",
  domainQualifier: "VCD_Implizite_Variantenkodierung",
  domainName: "x",
  ecuQualifier: "MED177",
  valueLabels: ["aktiv", "nicht aktiv"],
  bitLen: 1,
  unparseable: false,
});

function makeCannonResponse(count: number): string {
  const results = Array.from({ length: count }, () => ({
    literalMeaning: "Emotion start",
    synonyms: { de: ["Emotionsstart"], en: ["emotion start"], ru: ["старт эмоций"] },
    valueGlosses: [
      { value: "aktiv", gloss: "feature enabled" },
      { value: "nicht aktiv", gloss: "feature disabled" },
    ],
    enthusiastEffect: "exhaust pop on startup",
    confidence: "high",
    uncertain: false,
  }));
  return JSON.stringify({ results });
}

test("CodexEnricher id composes from model and ENRICH_PROMPT_VERSION (not hard-coded)", () => {
  const capturedArgs: string[][] = [];
  const e = new CodexEnricher({
    model: "gpt-5.5",
    runCodex: async (args, _prompt) => { capturedArgs.push(args); return makeCannonResponse(1); },
  });
  expect(e.id).toBe(`codex:gpt-5.5:${ENRICH_PROMPT_VERSION}`);
  // Must NOT hard-code "p2"
  expect(e.id).toContain(ENRICH_PROMPT_VERSION);
});

test("CodexEnricher.enrich returns one Enrichment per unit", async () => {
  const e = new CodexEnricher({
    model: "gpt-5.5",
    runCodex: async (_args, _prompt) => makeCannonResponse(1),
  });
  const out = await e.enrich([makeUnit("h1")]);
  expect(out).toHaveLength(1);
  expect(out[0]?.source).toBe("llm");
  expect(out[0]?.literalMeaning).toBe("Emotion start");
  expect(out[0]?.valueGlosses).toEqual([
    { value: "aktiv", gloss: "feature enabled" },
    { value: "nicht aktiv", gloss: "feature disabled" },
  ]);
});

test("CodexEnricher batches at ~25 units per call", async () => {
  const callCount = { n: 0 };
  const e = new CodexEnricher({
    model: "gpt-5.5",
    batchSize: 25,
    runCodex: async (_args, _prompt) => {
      callCount.n++;
      return makeCannonResponse(25);
    },
  });
  const units = Array.from({ length: 50 }, (_, i) => makeUnit(`h${i}`));
  const out = await e.enrich(units);
  expect(out).toHaveLength(50);
  expect(callCount.n).toBe(2); // 50 units / 25 per batch = 2 calls
});

test("CodexEnricher.enrich never spawns real codex (injectable runCodex seam)", async () => {
  let spawned = false;
  const e = new CodexEnricher({
    model: "gpt-5.5",
    runCodex: async (_args, _prompt) => {
      spawned = true;
      return makeCannonResponse(1);
    },
  });
  await e.enrich([makeUnit("h1")]);
  // The fake was called (seam is used), never the real codex binary
  expect(spawned).toBe(true);
});

test("CodexEnricher argv includes required flags", async () => {
  const capturedArgs: string[][] = [];
  const e = new CodexEnricher({
    model: "gpt-5.5",
    runCodex: async (args, _prompt) => {
      capturedArgs.push([...args]);
      return makeCannonResponse(1);
    },
  });
  await e.enrich([makeUnit("h1")]);
  const args = capturedArgs[0] ?? [];

  // Must include these flags
  expect(args).toContain("exec");
  expect(args).toContain("--model");
  expect(args[args.indexOf("--model") + 1]).toBe("gpt-5.5");
  expect(args).toContain("-c");
  expect(args[args.indexOf("-c") + 1]).toBe("model_reasoning_effort=low");
  expect(args).toContain("--ignore-user-config");
  expect(args).toContain("--ignore-rules");
  expect(args).toContain("--ephemeral");
  expect(args).toContain("--skip-git-repo-check");
  expect(args).toContain("--sandbox");
  expect(args[args.indexOf("--sandbox") + 1]).toBe("read-only");
  expect(args).toContain("--color");
  expect(args[args.indexOf("--color") + 1]).toBe("never");
  expect(args).toContain("--output-schema");
  expect(args).toContain("--output-last-message");
});

test("CodexEnricher threads a custom reasoning effort into argv", async () => {
  const captured: string[][] = [];
  const e = new CodexEnricher({
    model: "gpt-5.5", effort: "high",
    runCodex: async (args, _prompt) => { captured.push([...args]); return makeCannonResponse(1); },
  });
  await e.enrich([makeUnit("h1")]);
  const args = captured[0] ?? [];
  expect(args[args.indexOf("-c") + 1]).toBe("model_reasoning_effort=high");
});

test("CodexEnricher uses ENRICHMENT_JSON_SCHEMA for --output-schema (schema serializable)", () => {
  // The schema must be serializable to JSON for writing to temp file
  const serialized = JSON.stringify(ENRICHMENT_JSON_SCHEMA);
  const parsed = JSON.parse(serialized) as unknown;
  expect(parsed).toBeDefined();
  expect((parsed as { type: string }).type).toBe("object");
});

test("enrich throws CodexTimeoutError when a batch exceeds timeoutMs", async () => {
  const e = new CodexEnricher({
    model: "gpt-5.5",
    timeoutMs: 20,
    runCodex: () => new Promise<string>(() => {}), // never resolves → must time out
  });
  await expect(e.enrich([makeUnit("h1")])).rejects.toThrow(CodexTimeoutError);
});

test("a timeout aborts the AbortSignal handed to runCodex (so the real spawn can kill the codex tree)", async () => {
  let abortedSeen = false;
  const e = new CodexEnricher({
    model: "gpt-5.5",
    timeoutMs: 20,
    runCodex: (_args, _prompt, signal) =>
      new Promise<string>((_res, rej) => {
        signal?.addEventListener("abort", () => { abortedSeen = true; rej(new Error("aborted")); });
      }),
  });
  await expect(e.enrich([makeUnit("h1")])).rejects.toBeInstanceOf(CodexTimeoutError);
  expect(abortedSeen).toBe(true);
});

test("a batch that returns before the timeout does NOT time out", async () => {
  const e = new CodexEnricher({
    model: "gpt-5.5",
    timeoutMs: 5000,
    runCodex: async () => makeCannonResponse(1),
  });
  const out = await e.enrich([makeUnit("h1")]);
  expect(out).toHaveLength(1);
  expect(out[0]?.literalMeaning).toBe("Emotion start");
});

test("CodexEnricher handles partial last batch (not multiple of batchSize)", async () => {
  const callBatchSizes: number[] = [];
  const e = new CodexEnricher({
    model: "gpt-5.5",
    batchSize: 25,
    runCodex: async (_args, prompt) => {
      // Extract batch size from the prompt (it contains the count)
      const m = /Enrich these (\d+) fragments/.exec(prompt);
      const count = m ? parseInt(m[1]!, 10) : 1;
      callBatchSizes.push(count);
      return makeCannonResponse(count);
    },
  });
  const units = Array.from({ length: 30 }, (_, i) => makeUnit(`h${i}`));
  const out = await e.enrich(units);
  expect(out).toHaveLength(30);
  expect(callBatchSizes).toEqual([25, 5]); // first batch 25, second batch 5
});
