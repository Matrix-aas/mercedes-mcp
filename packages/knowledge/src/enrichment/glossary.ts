// packages/knowledge/src/enrichment/glossary.ts
import type { CuratedEntry } from "./types";

export interface LookupKey { fragmentQualifier: string; valueLabels: string[]; ecuQualifier: string; domainQualifier: string; }

// NUL delimiter (a character value labels never contain) so distinct label sets can't collide
// (["ab","c"] vs ["a","bc"], or labels containing spaces). Used symmetrically for insert and lookup,
// mirroring contentHashOf's collision-safety on the machine-generated path.
const SEP = String.fromCharCode(0);

function sig(qualifier: string, valueLabels: string[]): string {
  return `${qualifier.trim()}|${[...new Set(valueLabels)].sort().join(SEP)}`;
}

/** Curated overlay: explicit (ecu/domain) entries win over signature-only entries. */
export class Glossary {
  private explicit = new Map<string, CuratedEntry>();    // key: qualifier|ecu|domain
  private bySig = new Map<string, CuratedEntry>();        // key: qualifier|sortedValues
  private byQualifier = new Map<string, CuratedEntry>();  // fallback: qualifier only (valueLabels omitted)

  constructor(entries: CuratedEntry[]) {
    for (const e of entries) {
      if (e.ecu && e.domain) this.explicit.set(`${e.qualifier.trim()}|${e.ecu}|${e.domain}`, e);
      else if (e.valueLabels) this.bySig.set(sig(e.qualifier, e.valueLabels), e);
      else this.byQualifier.set(e.qualifier.trim(), e);
    }
  }

  lookup(k: LookupKey): CuratedEntry | undefined {
    return this.explicit.get(`${k.fragmentQualifier.trim()}|${k.ecuQualifier}|${k.domainQualifier}`)
      ?? this.bySig.get(sig(k.fragmentQualifier, k.valueLabels))
      ?? this.byQualifier.get(k.fragmentQualifier.trim());
  }

  get size(): number { return this.explicit.size + this.bySig.size + this.byQualifier.size; }
}
