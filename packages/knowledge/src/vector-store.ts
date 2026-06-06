// packages/knowledge/src/vector-store.ts
export interface ScoredId { id: string; score: number; }

export class VectorStore {
  private ids: string[] = [];
  private vectors: Float32Array[] = [];
  constructor(readonly dimension: number) {}

  add(id: string, vector: Float32Array): void {
    if (vector.length !== this.dimension) throw new Error(`Vector dim ${vector.length} != ${this.dimension}`);
    this.ids.push(id);
    this.vectors.push(vector);
  }

  get size(): number { return this.ids.length; }

  /** query must be unit-normalized; returns topK by cosine (dot) similarity.
   *  If allowedIds is given, only those ids are scored (scoped search filters BEFORE ranking). */
  search(query: Float32Array, topK: number, allowedIds?: Set<string>): ScoredId[] {
    if (query.length !== this.dimension) throw new Error(`Query dim ${query.length} != ${this.dimension}`);
    const scored: ScoredId[] = [];
    for (let i = 0; i < this.vectors.length; i++) {
      const id = this.ids[i]!;
      if (allowedIds && !allowedIds.has(id)) continue;
      const v = this.vectors[i]!;
      let dot = 0;
      for (let d = 0; d < this.dimension; d++) dot += v[d]! * query[d]!;
      scored.push({ id, score: dot });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, topK);
  }
}
