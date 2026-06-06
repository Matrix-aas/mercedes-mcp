# @mercedes-mcp/server

An MCP server that exposes the Mercedes CBF coding knowledge base (`@mercedes-mcp/knowledge`) to an
LLM over **stdio** and **Streamable HTTP**, plus a small CLI.

The server starts from a **prebuilt embedding cache** and never embeds at startup. Building that cache
(running the real multilingual model over every record) is a one-time, heavy step done explicitly via
`build-index` — so the server itself starts instantly and never surprise-loads the machine.

## Quick start

```sh
# 1) One-time: build the embedding index (runs the real model — may take a few minutes; cached on disk).
bun run mercedes-mcp build-index

# 2a) Serve over stdio (for local MCP clients like Claude Desktop / editors):
bun run mercedes-mcp serve --stdio        # --stdio is the default

# 2b) Or serve over Streamable HTTP (hostable):
bun run mercedes-mcp serve --http --port 8765
```

If you run `serve` before `build-index`, it fails fast with a clear "run build-index" message
(it never embeds on the fly).

## Tools

| Tool | Purpose |
| --- | --- |
| `list_ecus` | Every ECU/CBF with variant + coding-domain counts. |
| `list_variants` | Variant names of one ECU. |
| `search` | Hybrid (lexical + semantic) search across all CBFs; any language. |
| `get_domain` | A whole coding domain with all fragments + value options. |
| `get_fragment` | Full card for one fragment: values, bit location, access levels, unit. |
| `suggest_for_intent` | Best-matching fragment + a likely 'enable' value + alternatives for a plain-language intent. |
| `decode_coding` | Decode a pasted hex coding dump into human-readable fragment values. |

`get_domain`, `get_fragment`, and `decode_coding` accept an optional `variant` to disambiguate:
within one ECU the same domain qualifier (e.g. `VCD_Implizite_Variantenkodierung`) can appear once per
variant family, each with a different fragment set. Passing `variant` resolves the correct instance.

Fragment cards include the `unit` (presentation unit). Numeric `scales` are intentionally omitted in
v1 — enum fragments dominate the corpus; this keeps cards token-efficient.

## MCP client config (stdio)

```json
{
  "mcpServers": {
    "mercedes-coding": {
      "command": "bun",
      "args": ["run", "mercedes-mcp", "serve", "--stdio"],
      "env": { "MERCEDES_MCP_CACHE_DIR": "/abs/path/.cache" }
    }
  }
}
```

## Environment variables

| Var | Default | Meaning |
| --- | --- | --- |
| `MERCEDES_MCP_CBF_DIR` | `<repo>/cbf` | Directory of `.cbf` files. |
| `MERCEDES_MCP_CACHE_DIR` | `<repo>/.cache` | Where the computed **embedding vectors** are cached. |
| `MERCEDES_MCP_MODEL_DIR` | `<repo>/.models` | Where the **model weights** are downloaded (once, ~hundreds of MB; reused, survives `node_modules` reinstalls). |
| `MERCEDES_MCP_EMBEDDER` | (real model) | Set to `hash` to use the offline `HashEmbedder` (dev only — not semantic-quality). |

Two distinct caches: `.cache/` holds the *vectors* produced by `build-index`; `.models/` holds the
*model weights* Transformers.js downloads. Both are gitignored.

The defaults assume running from source (`packages/server/src/`); the env vars override them for a
relocated/packaged install.

## Dev helpers (offline, instant)

```sh
MERCEDES_MCP_EMBEDDER=hash bun packages/server/src/cli.ts list             # ECU table
MERCEDES_MCP_EMBEDDER=hash bun packages/server/src/cli.ts search "sound design"
```

These use the `HashEmbedder` and a separate `dev-hash` cache, so they never load the real model and
need no `build-index` — they build an instant offline hash index on the fly. (Hash search is keyword-
quality, not semantic; it's for quick inspection, not the real cross-lingual recall.)

## Limitations (v1)

- **No HTTP auth.** The Streamable HTTP transport has no authentication; bind it to localhost
  (`127.0.0.1`, the default) or front it with your own auth/proxy before exposing it.
- **HTTP request bodies are capped at 4 MiB** (returns 413 above that) to avoid unbounded buffering.
- **Idle HTTP sessions are not reaped** — a session is removed on explicit `DELETE /mcp` or transport
  close, but there is no idle TTL sweep. Fine for the localhost posture; add one before public hosting.
