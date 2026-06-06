// packages/cbf-core/src/vc-subfragment.ts
// Port of reference/CaesarSuite/Caesar/VCSubfragment.cs:34-58
import { BinaryReader, Bitflags } from "./binary-reader";

export interface RawSubfragment {
  nameId: number;
  descriptionId: number;
  dump: Uint8Array;
  qualifier: string | null;
  supplementKey: string | null;
}

export function parseVcSubfragment(r: BinaryReader, baseAddress: number, dumpSize: number): RawSubfragment {
  r.seek(baseAddress);
  const f = new Bitflags(r.readUInt16());
  const nameId = r.readBitflagInt32(f, -1);
  const dump = r.readBitflagDump(f, dumpSize, baseAddress);
  const descriptionId = r.readBitflagInt32(f, -1);
  const qualifier = r.readBitflagString(f, baseAddress);
  r.readBitflagInt32(f, -1);                 // Unk3
  r.readBitflagInt16(f, -1);                 // Unk4
  const supplementKey = r.readBitflagString(f, baseAddress);
  return { nameId, descriptionId, dump, qualifier, supplementKey };
}
