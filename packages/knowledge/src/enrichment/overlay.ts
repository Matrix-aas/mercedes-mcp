// packages/knowledge/src/enrichment/overlay.ts
import type { FragmentRecord } from "../records";
import type { CuratedEntry, Enrichment } from "./types";
import type { Glossary } from "./glossary";
import type { EnrichmentCache } from "./cache";
import { contentHashOf } from "./units";

/** Build the searchable text: base + curated (high signal) + LLM literal/synonyms + speculative effect + glosses. */
export function enrichedIndexTextFor(base: string, curated?: CuratedEntry, enr?: Enrichment): string {
  const parts: string[] = [base];
  if (curated) {
    parts.push(curated.meaning, ...(curated.synonyms.de ?? []), ...(curated.synonyms.en ?? []), ...(curated.synonyms.ru ?? []));
    if (curated.enthusiastEffect) parts.push(curated.enthusiastEffect);
    if (curated.valueGlosses) parts.push(...curated.valueGlosses.map((g) => g.gloss));
  }
  if (enr) {
    parts.push(enr.literalMeaning, ...enr.synonyms.de, ...enr.synonyms.en, ...enr.synonyms.ru);
    if (enr.enthusiastEffect) parts.push(enr.enthusiastEffect);
    if (enr.valueGlosses) parts.push(...enr.valueGlosses.map((g) => g.gloss));
  }
  return [...new Set(parts.filter((s) => s && s.trim().length > 0))].join(" · ");
}

/** Mutates records in place: attaches curated entry + cached LLM enrichment + enrichedIndexText. */
export function attachOverlay(records: FragmentRecord[], glossary: Glossary, cache: EnrichmentCache): void {
  for (const r of records) {
    const curated = glossary.lookup({ fragmentQualifier: r.fragmentQualifier, valueLabels: r.valueLabels, ecuQualifier: r.ecuQualifier, domainQualifier: r.domainQualifier });
    const enr = cache.get(contentHashOf(r.fragmentQualifier, r.valueLabels));
    if (curated) r.curated = curated;
    if (enr) r.enrichment = enr;
    r.enrichedIndexText = (curated || enr) ? enrichedIndexTextFor(r.indexText, curated, enr) : r.indexText;
  }
}
