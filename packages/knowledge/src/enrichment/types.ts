// packages/knowledge/src/enrichment/types.ts
export interface EnrichmentUnit {
  contentHash: string;            // sha256(JSON{q, v}) — see units.ts; cache + fan-out key
  fragmentQualifier: string;
  fragmentName: string;
  fragmentDescription: string;
  domainQualifier: string;
  domainName: string;
  ecuQualifier: string;
  valueLabels: string[];          // truncated to the first 60 (document order)
  bitLen: number;
  unparseable: boolean;
}

export interface Enrichment {
  literalMeaning: string;
  synonyms: { de: string[]; en: string[]; ru: string[] };
  enthusiastEffect: string | null;
  confidence: "high" | "medium" | "low";
  uncertain: boolean;
  source: "curated" | "llm";
  valueGlosses?: { value: string; gloss: string }[];
}

export type EnrichProgress = (done: number, total: number) => void;

export interface Enricher {
  /** Stable identity (model + prompt version). Part of the enrichment-cache key. */
  readonly id: string;
  /** One result per input unit, order-preserving; null = no enrichment produced. */
  enrich(units: EnrichmentUnit[], onProgress?: EnrichProgress): Promise<(Enrichment | null)[]>;
}

/** Hand-authored authoritative entry (curated overlay). */
export interface CuratedEntry {
  /** Match by content signature `${fragmentQualifier}|${sorted valueLabels}` ... */
  qualifier: string;
  valueLabels?: string[];         // if given, must match (sorted) for the entry to apply
  /** ... or pin to a specific fragment when the signature is ambiguous. */
  ecu?: string; domain?: string;
  meaning: string;
  synonyms: { de?: string[]; en?: string[]; ru?: string[] };
  enthusiastEffect?: string;
  risk?: string;
  valueGlosses?: { value: string; gloss: string }[];
  /** C5 — cross-fragment relations & caveats. Output-only: NEVER folded into enrichedIndexText. */
  relatedFragments?: string[];     // other fragment qualifiers worth looking at together
  antagonisticWith?: string[];     // qualifiers whose effect this works AGAINST
  doesNotDo?: string;              // explicit "this does not achieve X" caveat
  commonMisconception?: string;    // the wrong belief to correct
}
