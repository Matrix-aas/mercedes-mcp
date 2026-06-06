# @mercedes-mcp/knowledge

Loads a folder of CBF files (via `@mercedes-mcp/cbf-core`), flattens every coding fragment into a
searchable record, and answers plain-language queries with **hybrid search**: lexical/fuzzy
([MiniSearch](https://github.com/lucaong/minisearch)) + multilingual **semantic embeddings**, fused by
Reciprocal Rank Fusion. Only embeddings are cached on disk (parsing is sub-second); the cache is
versioned by embedder id + text hash so file edits and model swaps invalidate correctly.

## API

```ts
import { Library, HashEmbedder, TransformersEmbedder } from "@mercedes-mcp/knowledge";

const lib = await Library.load("cbf", { embedder: new TransformersEmbedder(), cacheDir: ".cache" });
await lib.search("отстрелы выхлоп", { topK: 15 });        // RU query → German Sound_Design, cross-lingual
lib.listEcus(); lib.listVariants(cbf, ecu);
lib.getDomain(cbf, ecu, domain, variant?);                 // variant disambiguates same-qualifier domains
lib.getFragment(cbf, ecu, domain, fragment, variant?);
lib.decode(cbf, ecu, domain, bytes, variant?);
```

`Library.load(dir, { embedder, cacheDir, buildIfMissing? })`. With `buildIfMissing: false` it never
embeds at load time — it throws if the cache is incomplete (lets the server start instantly from cache).

## Embeddings (the `Embedder` seam)

Everything depends only on the `Embedder` interface (`embed(texts, "query"|"passage") → Float32Array[]`),
so the model is a one-line swap and the test suite is fully offline.

- **`TransformersEmbedder`** (production): [Transformers.js](https://github.com/huggingface/transformers.js)
  with **`Xenova/multilingual-e5-small`**, **`dtype: "q8"`** (quantized), batched, lazily loaded. Chosen
  for cross-lingual recall (a Russian query matches German coding labels) at a laptop-friendly size.
  The model is **dynamically imported** — importing this package never pulls in onnxruntime. First use
  downloads the model (~tens of MB, cached by Transformers.js under your HF cache dir).
- **`HashEmbedder`** (tests/dev): deterministic, offline, dependency-free. Keyword-quality only.
- To use a different model/precision: `new TransformersEmbedder({ model, dtype, batchSize, modelCacheDir })`.
  The id (e.g. `Xenova/multilingual-e5-small@384/q8`) is part of the cache key, so changing it rebuilds.
  Pass `modelCacheDir` to pin where the weights download (default is inside `node_modules`; the server
  pins it to `<repo>/.models` so the one-time download survives reinstalls).

## Cost & caching

Across the 21 sample CBFs there are ~19k fragment records that dedupe to ~5k unique texts to embed.
That one-time embed is the only heavy step (minutes on CPU); it's persisted, so subsequent loads read
vectors from disk and are instant. In the full product this is driven by `mercedes-mcp build-index`.

## Tests & manual smoke

```sh
bun test                                   # offline, deterministic HashEmbedder — no model, no network
bun run scripts/embed-smoke.ts --limit 5   # MANUAL, self-bounded: real e5 model, RU→DE cross-lingual check
```
The real model is **never** loaded by `bun test`; only the manual smoke script (and `build-index`) use it.
