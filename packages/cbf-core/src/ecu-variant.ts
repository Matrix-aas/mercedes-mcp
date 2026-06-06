// packages/cbf-core/src/ecu-variant.ts
// Port of reference/CaesarSuite/Caesar/ECUVariant.cs:89-167 + CreateVCDomains :284-295.
import { BinaryReader, Bitflags } from "./binary-reader";

export interface RawVariant {
  qualifier: string | null;
  nameId: number;
  descriptionId: number;
  domainRefs: number[];   // indices into ecu.globalVcDomains
}

/** baseAddress + blockSize delimit the variant block in the file. */
export function parseVariant(fileReader: BinaryReader, baseAddress: number, blockSize: number): RawVariant {
  fileReader.seek(baseAddress);
  const block = fileReader.readBytes(blockSize);
  const r = new BinaryReader(block);
  const f = new Bitflags(r.readUInt32());
  r.readInt32(); // skip
  const qualifier = r.readBitflagString(f, 0);
  const nameId = r.readBitflagInt32(f, -1);
  const descriptionId = r.readBitflagInt32(f, -1);
  r.readBitflagString(f, 0); // UnkStr1
  r.readBitflagString(f, 0); // UnkStr2
  r.readBitflagInt32(f);                 // Unk1
  r.readBitflagInt32(f);                 // MatchingPatternCount
  r.readBitflagInt32(f);                 // MatchingPatternOffset
  r.readBitflagInt32(f);                 // SubsectionB_Count
  r.readBitflagInt32(f);                 // SubsectionB_Offset
  r.readBitflagInt32(f);                 // ComParamsCount
  r.readBitflagInt32(f);                 // ComParamsOffset
  r.readBitflagInt32(f);                 // DiagServiceCode_Count
  r.readBitflagInt32(f);                 // DiagServiceCode_Offset
  r.readBitflagInt32(f);                 // DiagServicesCount
  r.readBitflagInt32(f);                 // DiagServicesOffset
  r.readBitflagInt32(f);                 // DTC_Count
  r.readBitflagInt32(f);                 // DTC_Offset
  r.readBitflagInt32(f);                 // EnvironmentCtx_Count
  r.readBitflagInt32(f);                 // EnvironmentCtx_Offset
  r.readBitflagInt32(f);                 // Xref_Count
  r.readBitflagInt32(f);                 // Xref_Offset
  const vcDomainsCount = r.readBitflagInt32(f);
  const vcDomainsOffset = r.readBitflagInt32(f);
  r.readBitflagString(f, 0);             // NegativeResponseName
  r.readBitflagInt8(f);                  // UnkByte

  const domainRefs: number[] = [];
  r.seek(vcDomainsOffset);
  for (let i = 0; i < vcDomainsCount; i++) domainRefs.push(r.readInt32());
  return { qualifier, nameId, descriptionId, domainRefs };
}
