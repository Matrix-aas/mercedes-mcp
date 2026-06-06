# CLAUDE.md

Guidance for AI agents (and humans) working in this repo. Keep it short and current.

## What this is
A bun + TypeScript monorepo that parses Mercedes-Benz **Vediamo CBF** files and serves them as an
**MCP server** an LLM uses to advise on ECU **coding**. **v1 = knowledge & advice only**: no hardware,
no writing to the car, no encode-to-bytes. Read/decode direction only.

## Commands (from repo root)
- `bun install`
- `bun test` — whole workspace. **Fully offline** (deterministic `HashEmbedder`; no model, no network). Keep it that way.
- `cd packages/<pkg> && bunx tsc --noEmit` — typecheck (`strict` + `noUncheckedIndexedAccess`).
- `bun run mercedes-mcp build-index` — one-time heavy embed with the **real** model → disk cache. The ONLY real-model path in normal use.
- `bun run mercedes-mcp build-index --enrich [--cbf MED177.cbf]` — one-time enrichment of coding
  fragments → committed write-once cache (`packages/knowledge/data/enrichment.json`). **Default provider
  is `codex` (ChatGPT subscription, no API key needed)** — requires `codex` on PATH. Use
  `--provider openai` for the paid API path (requires `OPENAI_API_KEY` in `.env` + `--max-spend N`).
  A fragment is enriched at most once across all runs/clones (the result is in git). Curated ground truth
  lives in `packages/knowledge/src/enrichment/glossary-data.ts` and always wins.
- `bun run mercedes-mcp serve --stdio` (default) | `serve --http --port 8765` — run the MCP server. Loads cache-only; fails fast if not indexed yet.
- Dev helpers (offline, instant): `MERCEDES_MCP_EMBEDDER=hash bun packages/server/src/cli.ts list` | `… search "<query>"`.
- Real cross-lingual smoke (manual, self-bounded, won't hang): `bun run packages/knowledge/scripts/embed-smoke.ts --limit 5`.

## Architecture — dependency direction: `cbf-core ← knowledge ← server`
- **`packages/cbf-core`** — CBF binary parser → normalized model (`Ecu → Variant → CodingDomain → CodingFragment → Subfragment`) + `valueOptions`/`decodeCoding`. Pure (no fs/net in the parse path). A focused port of CaesarSuite's C# `Caesar` lib (reference at `reference/CaesarSuite`, gitignored).
- **`packages/knowledge`** — load `cbf/`, flatten to `FragmentRecord[]`, hybrid search (MiniSearch lexical + multilingual e5 embeddings via `@huggingface/transformers`, fused by RRF), versioned on-disk embedding cache. Embeddings live behind the `Embedder` seam.
- **`packages/server`** — 7 MCP tools (`list_ecus`, `list_variants`, `search`, `get_domain`, `get_fragment`, `suggest_for_intent`, `decode_coding`) over stdio + Streamable HTTP; the `mercedes-mcp` CLI.

Flow: `parseCbf` → `buildRecords` → `Library.search/getFragment` → MCP tool JSON → LLM.

## Hard rules
- **TDD**: failing test → minimal impl → green → commit. Frequent, scoped commits ([Conventional Commits](https://www.conventionalcommits.org)).
- **Tests stay offline.** Never load the real embedding model or hit the network in `bun test` — use `HashEmbedder`. Real model only in `build-index` / the manual smoke script.
- **No `console.log` in library/parse paths.** Server stdio reserves **stdout** for the MCP channel; all diagnostics go to **stderr**. The parser collects non-fatal issues into `CbfFile.warnings` instead of printing.
- The `Embedder` interface is the only place the embedding stack lives — changing the model is a one-line swap.

## Gotchas (these bite)
- **Domain qualifiers are NOT unique within an ECU** — the global pool holds one per variant family, each with a different fragment set. Resolve via a variant's `domainRefs`; pass `variant` to `get_domain`/`get_fragment`/`decode_coding`.
- Coding **values come from `subfragments`**, not presentation scales. `bitPos` is in **bits**; `bitLen` is **derived** (`findFragmentSize`); ITT/`0x340` fragments are `unparseable` (`bitLen: 0`).
- The enable-heuristic must **skip negated labels** — `"Sounddesign nicht aktiviert"` also contains "aktiv".
- Parser port has load-bearing footguns: LSB-first bitflags, per-struct register width + mid-parse reload, deliberate raw-byte `readBitflagInt8`, little-endian everywhere. See module comments + `reference/CaesarSuite`.
- The embedding cache invalidates on the embedder id (model + dtype) and parser schema version — change those and re-run `build-index`.
- The **enricher id** (`<provider>:<model>:<promptVersion>`) is the cache key. `ENRICH_PROMPT_VERSION` in `openai.ts` is the single source — bumping it invalidates old enrichment and requires a re-run.

## Layout
`cbf/` data the server serves · `.cache/` computed embedding vectors (gitignored) · `.models/` downloaded model weights (gitignored; pinned via `MERCEDES_MCP_MODEL_DIR` so they survive `node_modules` reinstalls) · `packages/knowledge/data/` committed overlay (curated glossary is a TS module at `packages/knowledge/src/enrichment/glossary-data.ts`; LLM cache is `enrichment.json` — both version-controlled) · `.env` holds `OPENAI_API_KEY` (gitignored; required only to generate enrichments) · `reference/CaesarSuite` C# study copy (gitignored, MIT, not a dependency) · `docs/superpowers/{specs,plans}` design docs.

## Working style (repo owner's preference)
Brainstorm → spec → plan → subagent-driven implementation. Run a code review after each spec, each plan, after major steps, and a final whole-product review; fix **all** findings including suggestions. Don't pause for spec/plan sign-off — work autonomously to the goal.
