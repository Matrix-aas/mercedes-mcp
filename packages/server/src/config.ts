// packages/server/src/config.ts
import { resolve } from "node:path";
import { HashEmbedder, TransformersEmbedder, type Embedder, ENRICH_PROMPT_VERSION } from "@mercedes-mcp/knowledge";

export interface Config { cbfDir: string; cacheDir: string; modelDir: string; embedder: Embedder; embedderKind: "hash" | "transformers"; }

export type EmbedderKind = "hash" | "transformers";

export function makeEmbedder(kind: EmbedderKind, modelDir?: string): Embedder {
  // The real embedder pins its model download to `modelDir` so the weights survive node_modules
  // reinstalls and live in a predictable, gitignored place (downloaded once, then reused).
  return kind === "hash" ? new HashEmbedder(256) : new TransformersEmbedder({ modelCacheDir: modelDir });
}

export function resolveConfig(): Config {
  // F10: `resolve(import.meta.dir, "../../..")` assumes running from source (packages/server/src/),
  // i.e. the repo root is three levels up. The env vars below override it, so a packaged/relocated
  // install just sets the MERCEDES_MCP_* dirs explicitly.
  const root = resolve(import.meta.dir, "../../..");
  const cbfDir = process.env.MERCEDES_MCP_CBF_DIR ?? resolve(root, "cbf");
  const cacheDir = process.env.MERCEDES_MCP_CACHE_DIR ?? resolve(root, ".cache");
  const modelDir = process.env.MERCEDES_MCP_MODEL_DIR ?? resolve(root, ".models");
  const embedderKind: EmbedderKind = process.env.MERCEDES_MCP_EMBEDDER === "hash" ? "hash" : "transformers";
  return { cbfDir, cacheDir, modelDir, embedder: makeEmbedder(embedderKind, modelDir), embedderKind };
}

export type EnrichProvider = "codex" | "openai";

export interface EnrichConfig {
  openAiKey?: string;
  enrichmentFile: string;
  model: string;
  /** Active provider — "codex" (default, uses ChatGPT subscription) or "openai" (paid API key). */
  provider: EnrichProvider;
  /** Stable enricher id for the active provider+model+prompt: `<provider>:<model>:<promptVersion>`.
   *  Used as the cache key — must be threaded into every Library.load call. */
  enricherId: string;
  /** Codex model name (used when provider = "codex"). */
  codexModel: string;
  /** Codex reasoning effort (used when provider = "codex"). */
  codexEffort: string;
  /** Per-batch wall-clock budget for a codex call, in ms (default 360000 = 6 min). Override via
   *  MERCEDES_MCP_CODEX_TIMEOUT_SEC to ride out subscription throttling without killing slow-but-working
   *  batches. */
  codexTimeoutMs: number;
}

export function resolveEnrichConfig(env: Record<string, string | undefined> = process.env): EnrichConfig {
  const root = resolve(import.meta.dir, "../../..");
  const provider: EnrichProvider = env.MERCEDES_MCP_ENRICH_PROVIDER === "openai" ? "openai" : "codex";
  const model = env.MERCEDES_MCP_ENRICH_MODEL ?? "gpt-5.5";
  const codexModel = env.MERCEDES_MCP_CODEX_MODEL ?? "gpt-5.5";
  const codexEffort = env.MERCEDES_MCP_CODEX_EFFORT ?? "low";
  const codexTimeoutSec = Number(env.MERCEDES_MCP_CODEX_TIMEOUT_SEC);
  const codexTimeoutMs = Number.isFinite(codexTimeoutSec) && codexTimeoutSec > 0 ? Math.round(codexTimeoutSec * 1000) : 360_000;
  // C1/C2: single source of truth — both enrichers compose id from ENRICH_PROMPT_VERSION
  const enricherId = `${provider}:${provider === "codex" ? codexModel : model}:${ENRICH_PROMPT_VERSION}`;
  return {
    openAiKey: env.OPENAI_API_KEY,
    enrichmentFile: env.MERCEDES_MCP_ENRICHMENT_FILE ?? resolve(root, "packages/knowledge/data/enrichment.json"),
    model,
    provider,
    enricherId,
    codexModel,
    codexEffort,
    codexTimeoutMs,
  };
}
