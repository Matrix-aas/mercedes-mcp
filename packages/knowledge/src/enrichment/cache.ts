// packages/knowledge/src/enrichment/cache.ts
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import type { Enrichment } from "./types";

const SCHEMA_VERSION = 1;

/** Durable, version-controlled, write-once cache of paid LLM enrichments, keyed by contentHash.
 *  Committed to git so a fragment is enriched at most once across all runs/machines/clones. */
export class EnrichmentCache {
  private map = new Map<string, Enrichment>();
  private dirty = false;
  private constructor(private readonly file: string, readonly enricherId: string) {}

  static async open(file: string, enricherId: string): Promise<EnrichmentCache> {
    const c = new EnrichmentCache(file, enricherId);
    try {
      const raw = JSON.parse(await readFile(file, "utf8")) as { schemaVersion: number; enricherId: string; entries: Record<string, Enrichment> };
      if (raw.schemaVersion === SCHEMA_VERSION && raw.enricherId === enricherId) {
        for (const [k, v] of Object.entries(raw.entries)) c.map.set(k, v);
      }
    } catch { /* missing/corrupt/foreign-id -> start empty */ }
    return c;
  }

  /** An empty cache backed by no file. Used when a caller doesn't request enrichment (e.g. the offline
   *  test suite), so tests stay deterministic regardless of what an enrichment run has written to disk. */
  static empty(enricherId: string): EnrichmentCache { return new EnrichmentCache("", enricherId); }

  has(contentHash: string): boolean { return this.map.has(contentHash); }
  get(contentHash: string): Enrichment | undefined { return this.map.get(contentHash); }
  set(contentHash: string, e: Enrichment): void { this.map.set(contentHash, e); this.dirty = true; }
  get size(): number { return this.map.size; }

  /** Write to disk. Sorted keys → stable, review-friendly git diffs. */
  async save(): Promise<void> {
    if (!this.dirty) return;
    await mkdir(dirname(this.file), { recursive: true });
    const entries: Record<string, Enrichment> = {};
    for (const k of [...this.map.keys()].sort()) entries[k] = this.map.get(k)!;
    await writeFile(this.file, JSON.stringify({ schemaVersion: SCHEMA_VERSION, enricherId: this.enricherId, entries }, null, 2) + "\n");
    this.dirty = false;
  }
}
