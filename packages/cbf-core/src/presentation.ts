// packages/cbf-core/src/presentation.ts
import { BinaryReader, Bitflags } from "./binary-reader";
import { parseScale, type RawScale } from "./scale";

export interface RawPresentation {
  qualifier: string | null;
  descriptionId: number;
  unitId: number;
  description2Id: number;
  enumMaxValue: number;
  typeLength: number;        // TypeLength_1A
  typeLengthBytes: number;   // TypeLengthBytesMaybe_21
  internalDataType: number;
  type1c: number;
  signBit: number;
  byteOrder: number;
  scaleCount: number;
  scales: RawScale[];
}

export function parseDiagPresentation(r: BinaryReader, baseAddress: number): RawPresentation {
  r.seek(baseAddress);
  const f = new Bitflags(r.readUInt32());
  const ext = new Bitflags(r.readUInt16());

  const qualifier = r.readBitflagString(f, baseAddress);
  const descriptionId = r.readBitflagInt32(f, -1);
  const scaleTableOffset = r.readBitflagInt32(f, -1);
  const scaleCount = r.readBitflagInt32(f);
  r.readBitflagInt32(f, -1); // Unk5
  r.readBitflagInt32(f); r.readBitflagInt32(f); r.readBitflagInt32(f); // Unk6-8
  r.readBitflagInt32(f); r.readBitflagInt32(f); r.readBitflagInt32(f); r.readBitflagInt32(f); // Unk9-C
  r.readBitflagInt16(f); r.readBitflagInt16(f); r.readBitflagInt16(f); // UnkD-F
  const unitId = r.readBitflagInt32(f, -1); // DisplayedUnit_CTF
  r.readBitflagInt32(f); r.readBitflagInt32(f); // Unk11,12
  const enumMaxValue = r.readBitflagInt32(f);
  r.readBitflagInt32(f, -1); // Unk14
  r.readBitflagInt32(f);     // Unk15
  const description2Id = r.readBitflagInt32(f, -1);
  r.readBitflagInt32(f, -1); // Unk17
  r.readBitflagInt32(f);     // Unk18
  r.readBitflagInt32(f, -1); // Unk19
  const typeLength = r.readBitflagInt32(f, -1); // TypeLength_1A
  const internalDataType = r.readBitflagInt8(f, -1);
  const type1c = r.readBitflagInt8(f, -1);
  r.readBitflagInt8(f);      // Unk1d
  const signBit = r.readBitflagInt8(f);
  const byteOrder = r.readBitflagInt8(f);
  r.readBitflagInt32(f);     // Unk20

  // swap to extended register
  const typeLengthBytes = r.readBitflagInt32(ext); // TypeLengthBytesMaybe_21
  // remaining ext fields (Unk22-26) unused

  const scales: RawScale[] = [];
  if (scaleTableOffset >= 0) {
    const scaleTableBase = baseAddress + scaleTableOffset;
    for (let i = 0; i < scaleCount; i++) {
      r.seek(scaleTableBase + i * 4);
      const rel = r.readInt32();
      scales.push(parseScale(r, scaleTableBase + rel));
    }
  }
  return { qualifier, descriptionId, unitId, description2Id, enumMaxValue, typeLength, typeLengthBytes, internalDataType, type1c, signBit, byteOrder, scaleCount, scales };
}
