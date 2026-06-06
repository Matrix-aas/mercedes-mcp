// packages/knowledge/src/cache.ts
import { createHash } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

const SCHEMA_VERSION = 1;

export class EmbeddingCache {
  private map = new Map<string, Float32Array>();
  private dirty = false;
  private constructor(private readonly file: string, readonly embedderId: string) {}

  static async open(cacheDir: string, embedderId: string): Promise<EmbeddingCache> {
    await mkdir(cacheDir, { recursive: true });
    const safe = embedderId.replace(/[^a-z0-9._@-]/gi, "_");
    const file = join(cacheDir, `emb-${safe}.json`);
    const cache = new EmbeddingCache(file, embedderId);
    try {
      const raw = JSON.parse(await readFile(file, "utf8")) as { schemaVersion: number; embedderId: string; vectors: Record<string, string> };
      if (raw.schemaVersion === SCHEMA_VERSION && raw.embedderId === embedderId) {
        for (const [k, b64] of Object.entries(raw.vectors)) cache.map.set(k, b64ToF32(b64));
      }
    } catch { /* missing/corrupt cache -> start empty */ }
    return cache;
  }

  static keyFor(text: string): string { return createHash("sha256").update(text).digest("hex"); }

  get(text: string): Float32Array | undefined { return this.map.get(EmbeddingCache.keyFor(text)); }
  set(text: string, vector: Float32Array): void { this.map.set(EmbeddingCache.keyFor(text), vector); this.dirty = true; }

  async save(): Promise<void> {
    if (!this.dirty) return;
    const vectors: Record<string, string> = {};
    for (const [k, v] of this.map) vectors[k] = f32ToB64(v);
    await writeFile(this.file, JSON.stringify({ schemaVersion: SCHEMA_VERSION, embedderId: this.embedderId, vectors }));
    this.dirty = false;
  }
}

function f32ToB64(v: Float32Array): string {
  return Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString("base64");
}
function b64ToF32(b64: string): Float32Array {
  const buf = Buffer.from(b64, "base64");
  const out = new Float32Array(Math.floor(buf.byteLength / 4));
  // copy into the fresh, 4-aligned backing store — pooled Buffers may expose a non-aligned byteOffset,
  // which would make `new Float32Array(buf.buffer, buf.byteOffset, …)` throw or read the wrong bytes.
  Buffer.from(out.buffer).set(buf.subarray(0, out.length * 4));
  return out;
}
