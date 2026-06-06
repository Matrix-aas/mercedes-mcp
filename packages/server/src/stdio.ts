// packages/server/src/stdio.ts
// IMPORTANT: stdout is the MCP channel here — NEVER write to stdout. All diagnostics go to stderr.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { Library } from "@mercedes-mcp/knowledge";
import { resolveConfig, resolveEnrichConfig } from "./config";
import { buildServer } from "./server";

export async function startStdio(): Promise<void> {
  const { cbfDir, cacheDir, embedder } = resolveConfig();
  let library: Library;
  try {
    // Cache-only: never embed at startup. If the index isn't built, fail loud with guidance.
    // Load the committed LLM enrichment cache (curated overlay is always on regardless).
    // C1: pass enricherId so the loaded cache matches what the enricher wrote.
    const { enrichmentFile, enricherId } = resolveEnrichConfig();
    library = await Library.load(cbfDir, { embedder, cacheDir, buildIfMissing: false, enrichmentFile, enricherId });
  } catch (e) {
    console.error(`[mercedes-mcp] Failed to start: ${(e as Error).message}`);
    console.error(`[mercedes-mcp] Hint: run \`mercedes-mcp build-index\` once to build the embedding cache.`);
    process.exit(1);
  }
  const server = buildServer(library);
  await server.connect(new StdioServerTransport());
  console.error("[mercedes-mcp] stdio server ready");
}
