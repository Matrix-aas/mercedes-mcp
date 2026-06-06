// packages/cbf-core/src/coding.ts
// Port of reference/CaesarSuite/Caesar/VCFragment.cs:120-134 (GetSubfragmentConfiguration).
import type { CodingDomain, CodingFragment, Subfragment } from "./model";
import { byteArrayToBitArray } from "./bit-utility";

export function valueOptions(fragment: CodingFragment): { label: string; dump: Uint8Array }[] {
  return fragment.subfragments.map((sf) => ({ label: sf.label, dump: sf.dump }));
}

function bitsEqual(a: Uint8Array, b: Uint8Array, len: number): boolean {
  for (let i = 0; i < len; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return false;
  return true;
}

export interface DecodeResult { fragment: CodingFragment; matched: Subfragment | null; rawBits: Uint8Array; }

export function decodeCoding(domain: CodingDomain, codingBytes: Uint8Array): DecodeResult[] {
  const allBits = byteArrayToBitArray(codingBytes); // LE
  return domain.fragments.map((fragment) => {
    if (fragment.unparseable || fragment.bitLen <= 0) return { fragment, matched: null, rawBits: new Uint8Array(0) };
    const rawBits = allBits.slice(fragment.bitPos, fragment.bitPos + fragment.bitLen);
    // Under-length coding dump: rawBits is shorter than bitLen. C# GetSubfragmentConfiguration
    // (VCFragment.cs:120-134) uses SequenceEqual, which requires equal lengths -> no match.
    // bitsEqual would treat the missing tail as zeros and could falsely match an all-zero
    // subfragment, so refuse to compare and report no match.
    if (rawBits.length < fragment.bitLen) return { fragment, matched: null, rawBits };
    let matched: Subfragment | null = null;
    for (const sf of fragment.subfragments) {
      const sfBits = byteArrayToBitArray(sf.dump);
      if (sfBits.length < fragment.bitLen) continue; // too-short dump can't match (mirror C# Take+SequenceEqual length semantics)
      if (bitsEqual(sfBits, rawBits, fragment.bitLen)) { matched = sf; break; }
    }
    return { fragment, matched, rawBits };
  });
}
