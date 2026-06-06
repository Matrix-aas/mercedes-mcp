// packages/knowledge/src/embedder.ts
// NOTE: @huggingface/transformers is imported TYPE-ONLY here and loaded lazily via dynamic import
// inside TransformersEmbedder.getPipe(). This keeps the heavy ONNX runtime out of the offline path
// (HashEmbedder) and the test suite — importing this module never pulls in onnxruntime.
import type { FeatureExtractionPipeline } from "@huggingface/transformers";

export type EmbedKind = "query" | "passage";

/** Reports embedding progress (texts completed so far / total in this call). */
export type ProgressFn = (done: number, total: number) => void;

export interface Embedder {
  /** Stable identity: model + dimension. Used as part of the cache key. */
  readonly id: string;
  readonly dimension: number;
  /** Returns one unit-normalized vector per input text. `onProgress` (if supported) fires per batch. */
  embed(texts: string[], kind: EmbedKind, onProgress?: ProgressFn): Promise<Float32Array[]>;
}

/** Deterministic, offline embedder: hashed bag-of-words into a fixed-dim unit vector.
 *  Not semantic-quality, but stable and dependency-free — used for tests. */
export class HashEmbedder implements Embedder {
  readonly id: string;
  constructor(readonly dimension = 256) { this.id = `hash@${dimension}`; }

  async embed(texts: string[], _kind: EmbedKind, onProgress?: ProgressFn): Promise<Float32Array[]> {
    const out = texts.map((t) => this.embedOne(t));
    onProgress?.(texts.length, texts.length); // instant; report completion for a uniform contract
    return out;
  }

  private embedOne(text: string): Float32Array {
    const v = new Float32Array(this.dimension);
    for (const tok of tokenize(text)) {
      const h = fnv1a(tok);
      const i1 = h % this.dimension;
      const i2 = (h >>> 8) % this.dimension;
      // `noUncheckedIndexedAccess` types typed-array reads as number|undefined, so guard the read side
      v[i1] = (v[i1] ?? 0) + 1;
      v[i2] = (v[i2] ?? 0) + 0.5; // second bucket reduces collisions
    }
    let norm = 0;
    for (const x of v) norm += x * x;
    norm = Math.sqrt(norm) || 1;
    for (let i = 0; i < v.length; i++) v[i] = (v[i] ?? 0) / norm;
    return v;
  }
}

const E5_MODEL = "Xenova/multilingual-e5-small";
const E5_DIM = 384;
const DEFAULT_BATCH = 32;
const DEFAULT_DTYPE = "q8"; // int8-quantized: ~4x smaller download + far faster than the fp32 default

export type EmbedderDtype = "fp32" | "fp16" | "q8" | "q4";
export interface TransformersEmbedderOptions {
  model?: string;
  /** ONNX weight precision. Defaults to "q8" (quantized) — critical for acceptable WASM/CPU speed. */
  dtype?: EmbedderDtype;
  /** Texts per inference call. Large single batches pad to the longest sequence and are slow/memory-heavy. */
  batchSize?: number;
  /** Where Transformers.js downloads/caches the model weights. Defaults to its own dir INSIDE
   *  node_modules — set a stable path (e.g. `<repo>/.models`) so the model survives reinstalls and
   *  isn't re-downloaded. The model is fetched once and reused. */
  modelCacheDir?: string;
}

/** Production multilingual embedder (e5) via @huggingface/transformers.
 *  Loaded lazily; quantized + batched so it stays usable on a laptop. */
export class TransformersEmbedder implements Embedder {
  readonly id: string;
  readonly dimension = E5_DIM;
  private readonly model: string;
  private readonly dtype: EmbedderDtype;
  private readonly batchSize: number;
  private readonly modelCacheDir?: string;
  private pipe: Promise<FeatureExtractionPipeline> | null = null;

  constructor(opts: TransformersEmbedderOptions = {}) {
    this.model = opts.model ?? E5_MODEL;
    this.dtype = opts.dtype ?? DEFAULT_DTYPE;
    this.batchSize = opts.batchSize ?? DEFAULT_BATCH;
    this.modelCacheDir = opts.modelCacheDir;
    this.id = `${this.model}@${E5_DIM}/${this.dtype}`; // dtype in id → cache invalidates if precision changes
  }

  private getPipe(): Promise<FeatureExtractionPipeline> {
    if (!this.pipe) {
      this.pipe = (async () => {
        // Dynamic import: ONNX runtime loads only when the real embedder is actually used. Lets the
        // native onnxruntime-node backend be picked when available (much faster than WASM).
        const { pipeline, env } = await import("@huggingface/transformers");
        // Pin the model download/cache to a stable dir (survives node_modules reinstalls) when given.
        if (this.modelCacheDir) env.cacheDir = this.modelCacheDir;
        const make = pipeline as (task: "feature-extraction", model?: string, opts?: { dtype?: EmbedderDtype }) => Promise<FeatureExtractionPipeline>;
        return make("feature-extraction", this.model, { dtype: this.dtype });
      })();
    }
    return this.pipe;
  }

  async embed(texts: string[], kind: EmbedKind, onProgress?: ProgressFn): Promise<Float32Array[]> {
    if (texts.length === 0) return [];
    const prefix = kind === "query" ? "query: " : "passage: ";
    const pipe = await this.getPipe();
    const result: Float32Array[] = [];
    for (let start = 0; start < texts.length; start += this.batchSize) {
      const batch = texts.slice(start, start + this.batchSize).map((t) => prefix + t);
      const out = await pipe(batch, { pooling: "mean", normalize: true });
      // transformers types Tensor.data as a union; with pooling+normalize it is float32 in practice.
      // Assert it so a future dtype change surfaces as a clear error rather than wrong-byte garbage.
      if (!(out.data instanceof Float32Array)) throw new Error(`Expected Float32Array embedding output, got ${out.data?.constructor?.name}`);
      const data = out.data;
      const dim = data.length / batch.length;
      for (let i = 0; i < batch.length; i++) result.push(new Float32Array(data.slice(i * dim, (i + 1) * dim)));
      onProgress?.(Math.min(start + this.batchSize, texts.length), texts.length);
    }
    return result;
  }
}

export function tokenize(text: string): string[] {
  return text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((t) => t.length > 1);
}

function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
