// packages/cbf-core/src/model.ts

export interface CbfHeader {
  translatorVersion: string;
  targetRelease: string;
  date: string;
  gpdVersion: string;
  fingerprint: string;
  cbfName: string;
  language: string;
  cbfVersionString: string;
  gpdVersionString: string;
}

export interface CtfLanguageStrings { qualifier: string; strings: string[]; }

export interface Scale {
  enumLowBound: number;
  enumUpBound: number;
  multiplyFactor: number;
  addConstOffset: number;
  enumDescriptionId: number;
  enumDescription: string;
}

export interface Presentation {
  qualifier: string;
  descriptionId: number;
  description: string;
  unitId: number;
  unit: string;
  description2: string;
  enumMaxValue: number;
  typeLength: number;        // TypeLength_1A
  typeLengthBytes: number;   // TypeLengthBytesMaybe_21
  internalDataType: number;
  type1c: number;            // Type_1C
  signBit: number;
  byteOrder: number;
  scaleCount: number;
  scales: Scale[];
}

export interface Subfragment {
  nameId: number;
  descriptionId: number;
  /** Human label (resolved Description_CTF). */
  label: string;
  dump: Uint8Array;
  qualifier: string | null;
  supplementKey: string | null;
}

export interface CodingFragment {
  qualifier: string;
  nameId: number;
  name: string;
  descriptionId: number;
  description: string;
  bitPos: number;            // ByteBitPos — in BITS
  bitLen: number;            // derived (findFragmentSize)
  byteOrder: number;
  readAccessLevel: number;
  writeAccessLevel: number;
  implementationType: number;
  infoPoolIndex: number;
  meaningB: number;
  unparseable: boolean;      // true for ITT/0x340 fragments
  subfragments: Subfragment[];
  presentation: Presentation | null; // resolved from ECU pool by meaningB
}

export interface CodingDomain {
  qualifier: string;
  nameId: number;
  name: string;
  descriptionId: number;
  description: string;
  dumpSize: number;
  readServiceName: string | null;
  writeServiceName: string | null;
  fragments: CodingFragment[];
  defaults: { label: string; dump: Uint8Array }[];
}

export interface Variant {
  qualifier: string;
  nameId: number;
  name: string;
  descriptionId: number;
  description: string;
  /**
   * Indices into the owning `Ecu.codingDomains` (resolved from VCDomainPoolOffsets), in the same
   * order as `globalVcDomains`. These values are trusted as-is from the file and are NOT
   * bounds-checked here; consumers handling untrusted input should verify each index is within
   * `[0, Ecu.codingDomains.length)` before indexing.
   */
  domainRefs: number[];
}

export interface Ecu {
  qualifier: string;
  nameId: number;
  name: string;
  descriptionId: number;
  description: string;
  variants: Variant[];
  /** Global pool, referenced by Variant.domainRefs. */
  codingDomains: CodingDomain[];
}

export interface CbfFile {
  fileName: string;
  header: CbfHeader;
  languages: CtfLanguageStrings[];
  ecus: Ecu[];
  /**
   * Non-fatal conditions collected during parsing (e.g. unexpected stub magic byte, fragments
   * that require an ITT and were marked unparseable). A library must not print, so these are
   * surfaced here instead of written to stderr.
   */
  warnings: string[];
}
