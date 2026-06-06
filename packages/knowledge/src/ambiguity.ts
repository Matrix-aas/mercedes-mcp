// packages/knowledge/src/ambiguity.ts
// Deterministic, structural cross-fragment flags derived purely from CBF shape — no meaning attached.
// Two questions, both answerable from the record set: (a) does this (cbf,ecu,bitPos) carry more than one
// qualifier? (the bit-212 footgun: Abgasklappe vs Abgasklappe_Ansteuerung); (b) does this qualifier carry
// more than one distinct value-signature across variants? Keyed by cbf|ecu to match FragmentRecord.id's
// uniqueness boundary (qualifiers are not globally unique).
import type { FragmentRecord } from "./records";
import { valueSignature } from "./collapse";

export interface Ambiguity { sharesBitWith?: string[]; variesByVariant?: boolean; }
export interface AmbiguityIndex {
  bitPosToQualifiers: Map<string, Set<string>>;
  qualifierToSignatures: Map<string, Set<string>>;
}

const bitKey = (cbf: string, ecu: string, bitPos: number) => `${cbf}|${ecu}|${bitPos}`;
const qualKey = (cbf: string, ecu: string, q: string) => `${cbf}|${ecu}|${q}`;

function add(map: Map<string, Set<string>>, key: string, value: string): void {
  let s = map.get(key);
  if (!s) { s = new Set(); map.set(key, s); }
  s.add(value);
}

export function buildAmbiguityIndex(records: FragmentRecord[]): AmbiguityIndex {
  const bitPosToQualifiers = new Map<string, Set<string>>();
  const qualifierToSignatures = new Map<string, Set<string>>();
  for (const r of records) {
    add(bitPosToQualifiers, bitKey(r.cbfName, r.ecuQualifier, r.bitPos), r.fragmentQualifier);
    add(qualifierToSignatures, qualKey(r.cbfName, r.ecuQualifier, r.fragmentQualifier), valueSignature(r.valueLabels));
  }
  return { bitPosToQualifiers, qualifierToSignatures };
}

export function lookupAmbiguity(idx: AmbiguityIndex, cbf: string, ecu: string, bitPos: number, fragmentQualifier: string): Ambiguity | undefined {
  const out: Ambiguity = {};
  const bits = idx.bitPosToQualifiers.get(bitKey(cbf, ecu, bitPos));
  if (bits && bits.size > 1) {
    const others = [...bits].filter((q) => q !== fragmentQualifier).sort();
    if (others.length > 0) out.sharesBitWith = others;
  }
  const sigs = idx.qualifierToSignatures.get(qualKey(cbf, ecu, fragmentQualifier));
  if (sigs && sigs.size > 1) out.variesByVariant = true;
  return out.sharesBitWith || out.variesByVariant ? out : undefined;
}
