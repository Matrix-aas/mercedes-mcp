// packages/cbf-core/src/scale.ts
import { BinaryReader, Bitflags } from "./binary-reader";

export interface RawScale {
  enumLowBound: number; enumUpBound: number;
  multiplyFactor: number; addConstOffset: number;
  enumDescriptionId: number;
}

export function parseScale(r: BinaryReader, baseAddress: number): RawScale {
  r.seek(baseAddress);
  const f = new Bitflags(r.readUInt16());
  const enumLowBound = r.readBitflagInt32(f);
  const enumUpBound = r.readBitflagInt32(f);
  r.readBitflagInt32(f); // PrepLowBound — read-and-discard (keeps the bitflag register in sync)
  r.readBitflagInt32(f); // PrepUpBound  — read-and-discard (keeps the bitflag register in sync)
  const multiplyFactor = r.readBitflagFloat(f);
  const addConstOffset = r.readBitflagFloat(f);
  r.readBitflagInt32(f); // SICount
  r.readBitflagInt32(f); // OffsetSI
  r.readBitflagInt32(f); // USCount
  r.readBitflagInt32(f); // OffsetUS
  const enumDescriptionId = r.readBitflagInt32(f, -1);
  // UnkC follows, unused
  return { enumLowBound, enumUpBound, multiplyFactor, addConstOffset, enumDescriptionId };
}
