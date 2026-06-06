// packages/server/src/server.ts
// Verified against @modelcontextprotocol/sdk@1.29.0 (see plan §F8):
//   registerTool(name, { description, inputSchema /* ZodRawShape */ }, cb)
//   handler returns a CallToolResult: { content: [{ type: "text", text }], isError? }
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Library } from "@mercedes-mcp/knowledge";
import * as T from "./tools";
import { SERVER_VERSION } from "./version";

// F2/F3: a tool failure must set `isError` so the client sees an error, not a "successful" null/error
// payload. A null/undefined result, or an object carrying an `error` key, is reported as an MCP error.
function toResult(data: unknown) {
  const failed =
    data === null || data === undefined ||
    (typeof data === "object" && data !== null && "error" in data);
  const payload = data === null || data === undefined ? { error: "not found" } : data;
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }],
    isError: failed || undefined,
  };
}

export function buildServer(library: Library): McpServer {
  const server = new McpServer({ name: "mercedes-coding", version: SERVER_VERSION });

  server.registerTool(
    "list_ecus",
    { description: "List every ECU/CBF in the library with variant and coding-domain counts.", inputSchema: T.schemas.list_ecus },
    async () => toResult(T.listEcus(library)),
  );
  server.registerTool(
    "list_variants",
    { description: "List the variant names of one ECU.", inputSchema: T.schemas.list_variants },
    async (a) => toResult(T.listVariants(library, a)),
  );
  server.registerTool(
    "search",
    { description: "Hybrid search across all CBFs for coding fragments matching a plain-language query (any language). Returns ranked fragments with full context, ONE row per fragment (its variant families are folded into `variants`/`variantCount`). Each row carries `confidenceKind:\"search-relevance\"` + raw `signals` (this is retrieval relevance, NOT certainty of meaning) and an optional `ambiguous` flag (`sharesBitWith`/`variesByVariant`) — when present, pass an explicit `variant` to disambiguate. Optionally scope to a cbf/ecu.", inputSchema: T.schemas.search },
    async (a) => toResult(await T.search(library, a)),
  );
  server.registerTool(
    "get_domain",
    { description: "Get a whole coding domain (group) with all its fragments and value options. Pass `variant` to disambiguate when an ECU has multiple domains sharing a qualifier.", inputSchema: T.schemas.get_domain },
    async (a) => toResult(T.getDomain(library, a)),
  );
  server.registerTool(
    "get_fragment",
    { description: "Get the full card for one coding fragment: every value option, bit location, access levels, unit. May include an `ambiguous` flag (shares its bit / varies by variant) and curated cross-fragment context (`relatedFragments`, `antagonisticWith`, `doesNotDo`, `commonMisconception`) when known. Pass `variant` to disambiguate same-qualifier domains.", inputSchema: T.schemas.get_fragment },
    async (a) => toResult(T.getFragment(library, a)),
  );
  server.registerTool(
    "suggest_for_intent",
    { description: "Given a plain-language intent, return the best-matching coding fragment, a likely 'enable' value, and alternatives. A convenience wrapper over search + get_fragment. `recommendedValue` is a label heuristic (`method:\"label-heuristic\"`), NOT a guarantee that enabling achieves the intent — always read `caveats` (curated 'this does not do X' / misconception warnings) and verify against the user's actual goal.", inputSchema: T.schemas.suggest_for_intent },
    async (a) => toResult(await T.suggestForIntent(library, a)),
  );
  server.registerTool(
    "decode_coding",
    { description: "Decode a coding dump (hex) the user pasted from their tool into current human-readable fragment values.", inputSchema: T.schemas.decode_coding },
    async (a) => toResult(T.decodeCoding(library, a)),
  );

  return server;
}
