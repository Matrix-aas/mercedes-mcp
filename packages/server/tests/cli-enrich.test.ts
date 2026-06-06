import { expect, test } from "bun:test";
import { resolveEnrichConfig } from "../src/config";
import { ENRICH_PROMPT_VERSION } from "@mercedes-mcp/knowledge";

test("resolveEnrichConfig reports missing key (no throw) so the CLI can fail fast on stderr", () => {
  const c = resolveEnrichConfig({});
  expect(c.openAiKey).toBeUndefined();
  const c2 = resolveEnrichConfig({ OPENAI_API_KEY: "sk-test" });
  expect(c2.openAiKey).toBe("sk-test");
  expect(c2.enrichmentFile.endsWith("packages/knowledge/data/enrichment.json")).toBe(true);
});

test("resolveEnrichConfig defaults provider to 'codex'", () => {
  const c = resolveEnrichConfig({});
  expect(c.provider).toBe("codex");
});

test("resolveEnrichConfig defaults the codex per-batch timeout to 360s (6 min)", () => {
  expect(resolveEnrichConfig({}).codexTimeoutMs).toBe(360_000);
});

test("resolveEnrichConfig honors MERCEDES_MCP_CODEX_TIMEOUT_SEC (seconds → ms)", () => {
  expect(resolveEnrichConfig({ MERCEDES_MCP_CODEX_TIMEOUT_SEC: "600" }).codexTimeoutMs).toBe(600_000);
});

test("resolveEnrichConfig falls back to 360s for a non-numeric/zero codex timeout", () => {
  expect(resolveEnrichConfig({ MERCEDES_MCP_CODEX_TIMEOUT_SEC: "abc" }).codexTimeoutMs).toBe(360_000);
  expect(resolveEnrichConfig({ MERCEDES_MCP_CODEX_TIMEOUT_SEC: "0" }).codexTimeoutMs).toBe(360_000);
});

test("resolveEnrichConfig respects MERCEDES_MCP_ENRICH_PROVIDER env var", () => {
  const c = resolveEnrichConfig({ MERCEDES_MCP_ENRICH_PROVIDER: "openai" });
  expect(c.provider).toBe("openai");
});

test("resolveEnrichConfig exposes the active enricherId for codex provider", () => {
  const c = resolveEnrichConfig({});
  expect(c.enricherId).toBe(`codex:gpt-5.5:${ENRICH_PROMPT_VERSION}`);
});

test("resolveEnrichConfig exposes the active enricherId for openai provider", () => {
  const c = resolveEnrichConfig({ MERCEDES_MCP_ENRICH_PROVIDER: "openai" });
  expect(c.enricherId).toBe(`openai:gpt-5.5:${ENRICH_PROMPT_VERSION}`);
});

test("resolveEnrichConfig: codex provider does NOT require OPENAI_API_KEY", () => {
  // Should not throw; openAiKey may be undefined
  const c = resolveEnrichConfig({ MERCEDES_MCP_ENRICH_PROVIDER: "codex" });
  expect(c.provider).toBe("codex");
  // openAiKey absence is fine for codex
  expect(c.openAiKey).toBeUndefined();
});

test("resolveEnrichConfig exposes codexModel and codexEffort", () => {
  const c = resolveEnrichConfig({});
  expect(c.codexModel).toBe("gpt-5.5");
  expect(c.codexEffort).toBe("low");
});
