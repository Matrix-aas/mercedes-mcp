// packages/knowledge/src/records.ts
import type { CbfFile, Ecu, CodingDomain, CodingFragment } from "@mercedes-mcp/cbf-core";

export interface FragmentRecord {
  id: string;                 // `${cbfName}|${ecuQualifier}|${domainIndex}:${domainQualifier}|${fragmentQualifier}`
  cbfName: string;
  ecuQualifier: string;
  ecuName: string;
  domainQualifier: string;
  domainName: string;
  fragmentQualifier: string;
  fragmentName: string;
  fragmentDescription: string;
  unit: string;
  bitPos: number;
  bitLen: number;
  unparseable: boolean;
  readAccessLevel: number;
  writeAccessLevel: number;
  valueLabels: string[];      // subfragment labels (the selectable values)
  variantQualifiers: string[];// variants whose domainRefs include this domain
  indexText: string;          // aggregated searchable surface (single-language; cross-lingual recall comes from the embedder)
  // overlay (attached after build, offline, from committed curated + enrichment data)
  curated?: import("./enrichment/types").CuratedEntry;
  enrichment?: import("./enrichment/types").Enrichment;
  enrichedIndexText: string;     // base indexText + curated/LLM text; == indexText when no overlay
}

export function buildRecords(files: CbfFile[]): FragmentRecord[] {
  const records: FragmentRecord[] = [];
  for (const cbf of files) {
    for (const ecu of cbf.ecus) {
      // map domain index -> variant qualifiers that reference it
      const variantsByDomain = new Map<number, string[]>();
      for (const v of ecu.variants) {
        for (const ref of v.domainRefs) {
          const list = variantsByDomain.get(ref) ?? [];
          list.push(v.qualifier);
          variantsByDomain.set(ref, list);
        }
      }
      ecu.codingDomains.forEach((domain, domainIndex) => {
        for (const frag of domain.fragments) {
          records.push(makeRecord(cbf, ecu, domain, domainIndex, frag, variantsByDomain));
        }
      });
    }
  }
  return records;
}

function makeRecord(cbf: CbfFile, ecu: Ecu, domain: CodingDomain, domainIndex: number, frag: CodingFragment, variantsByDomain: Map<number, string[]>): FragmentRecord {
  const valueLabels = frag.subfragments.map((sf) => sf.label).filter((l) => l.length > 0);
  const variantQualifiers = variantsByDomain.get(domainIndex) ?? [];

  // NOTE: the CBF format (per the Caesar reference, CTFLanguage.cs) stores ONE shared CTF string
  // pool that every declared "language" reads identically (the per-language offset is unused), so
  // resolving a string id across cbf.languages yields no extra text. We index the primary-language
  // resolved fields (frag.name/description, domain.name, value labels); genuine cross-lingual
  // matching (e.g. RU query → DE label) comes from the embedding model, not from the index text.
  const indexParts = [
    frag.qualifier, frag.name, frag.description, frag.presentation?.unit ?? "",
    domain.qualifier, domain.name, ecu.qualifier, ecu.name, cbf.fileName,
    ...valueLabels,
  ].filter((s) => s && s.length > 0);
  const indexText = [...new Set(indexParts)].join(" · ");

  return {
    // Domain qualifiers are NOT unique within an ECU in real CBFs (the global domain pool holds
    // one "VCD_Implizite_Variantenkodierung" per variant family, each with a different fragment set),
    // so the domainIndex is included to keep record ids unique. domainQualifier is still exposed as a
    // field for display/lookup; structural getters resolve by qualifier independently of this id.
    id: `${cbf.fileName}|${ecu.qualifier}|${domainIndex}:${domain.qualifier}|${frag.qualifier}`,
    cbfName: cbf.fileName,
    ecuQualifier: ecu.qualifier, ecuName: ecu.name,
    domainQualifier: domain.qualifier, domainName: domain.name,
    fragmentQualifier: frag.qualifier, fragmentName: frag.name, fragmentDescription: frag.description,
    unit: frag.presentation?.unit ?? "",
    bitPos: frag.bitPos, bitLen: frag.bitLen, unparseable: frag.unparseable,
    readAccessLevel: frag.readAccessLevel, writeAccessLevel: frag.writeAccessLevel,
    valueLabels, variantQualifiers, indexText, enrichedIndexText: indexText,
  };
}
