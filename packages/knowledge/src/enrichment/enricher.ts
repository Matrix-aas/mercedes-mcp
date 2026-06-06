// packages/knowledge/src/enrichment/enricher.ts
import type { Enricher, EnrichmentUnit, Enrichment, EnrichProgress } from "./types";

/** Default enricher: produces nothing. Keeps serve + tests fully offline. */
export class NullEnricher implements Enricher {
  readonly id = "null";
  async enrich(units: EnrichmentUnit[], onProgress?: EnrichProgress): Promise<(Enrichment | null)[]> {
    onProgress?.(units.length, units.length);
    return units.map(() => null);
  }
}

/** Test enricher: canned output + a unit counter. */
export class FakeEnricher implements Enricher {
  readonly id: string;
  calls = 0;
  constructor(private readonly make: (u: EnrichmentUnit) => Enrichment | null, id = "fake:v1") { this.id = id; }
  async enrich(units: EnrichmentUnit[], onProgress?: EnrichProgress): Promise<(Enrichment | null)[]> {
    const out = units.map((u) => { this.calls++; return this.make(u); });
    onProgress?.(units.length, units.length);
    return out;
  }
}
