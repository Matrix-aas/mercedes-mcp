// packages/knowledge/src/collapse.ts
// Output-layer de-duplication for search hits. A single fragment exists once per variant family in the
// CBF (the global domain pool holds one VCD_Implizite_Variantenkodierung per family), so search returns
// the same fragment up to ~8×. We collapse those rows to one, folding the variant families into a field.
// This is PRESENTATION ONLY: records, the index, vectors, and the embedding cache are untouched.

const SEP = String.fromCharCode(0); // NUL: cannot appear in a CBF label, so it can't collide across a join boundary

/** Order- and duplicate-insensitive signature of a fragment's selectable value labels.
 *  Joined on NUL so labels that themselves contain spaces can't collide (["a b","c"] vs ["a","b c"]). */
export function valueSignature(labels: string[]): string {
  return [...new Set(labels)].sort().join(SEP);
}

/** The de-dup key. `domainQualifier` is MANDATORY: without it, fragments that merely share a qualifier
 *  across DIFFERENT domains (e.g. an "enable HW output" vs a "shut channel off on fault" both named
 *  ANST_KL15_LORDOSE) would wrongly merge. With it, only true per-variant duplicates collapse. */
export function collapseKey(r: {
  fragmentQualifier: string; domainQualifier: string; bitPos: number; bitLen: number; valueLabels: string[];
}): string {
  return [r.fragmentQualifier, r.domainQualifier, r.bitPos, r.bitLen, valueSignature(r.valueLabels)].join("|");
}

export interface Collapsible {
  fragmentQualifier: string; domainQualifier: string; bitPos: number; bitLen: number;
  valueLabels: string[]; variantQualifiers: string[]; variantCount?: number;
}

/** Collapse same-key rows. Walks input in order; the first (highest-ranked) member of each key is the
 *  representative; later members' `variantQualifiers` are unioned into it. Representatives are cloned so
 *  the underlying shared records are never mutated. Sets `variantCount` to the unioned family count
 *  (always present on the output, hence the `& { variantCount: number }` return type). */
export function collapseHits<T extends Collapsible>(hits: T[]): (T & { variantCount: number })[] {
  // A Map preserves insertion order, and keys are inserted in first-seen (highest-ranked) order, so
  // iterating its values yields representatives in the right order — no separate ordering array needed.
  const byKey = new Map<string, T & { variantCount: number }>();
  for (const h of hits) {
    const key = collapseKey(h);
    const rep = byKey.get(key);
    if (!rep) {
      byKey.set(key, { ...h, variantQualifiers: [...h.variantQualifiers], variantCount: h.variantQualifiers.length });
    } else {
      for (const v of h.variantQualifiers) {
        if (!rep.variantQualifiers.includes(v)) rep.variantQualifiers.push(v);
      }
      rep.variantCount = rep.variantQualifiers.length;
    }
  }
  return [...byKey.values()];
}
