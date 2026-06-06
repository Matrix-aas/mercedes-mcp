// packages/cbf-core/src/vc-fragment.ts
// Port of reference/CaesarSuite/Caesar/VCFragment.cs:58-118 (constructor) + :158-241 (FindFragmentSize).
import { BinaryReader, Bitflags } from "./binary-reader";
import { parseVcSubfragment, type RawSubfragment } from "./vc-subfragment";
import type { RawPresentation } from "./presentation";

const FRAGMENT_LENGTH_TABLE = [0, 1, 4, 8, 0x10, 0x20, 0x40];

export interface RawFragment {
  qualifier: string | null;
  nameId: number;
  descriptionId: number;
  bitPos: number;             // ByteBitPos (bits)
  bitLen: number;             // derived
  byteOrder: number;
  readAccessLevel: number;
  writeAccessLevel: number;
  implementationType: number;
  infoPoolIndex: number;
  meaningB: number;
  unparseable: boolean;
  subfragments: RawSubfragment[];
}

export function parseVcFragment(r: BinaryReader, fragmentTable: number, index: number, internalPresentations: RawPresentation[], warnings: string[]): RawFragment {
  const entry = fragmentTable + 10 * index;
  r.seek(entry);
  const fragmentNewBaseOffset = r.readInt32();
  const bitPos = r.readInt32();              // ByteBitPos (bits)
  const implementationType = r.readUInt16();

  const base = fragmentTable + fragmentNewBaseOffset;
  r.seek(base);
  const f = new Bitflags(r.readUInt32());
  const nameId = r.readBitflagInt32(f, -1);
  const descriptionId = r.readBitflagInt32(f, -1);
  const readAccessLevel = r.readBitflagUInt8(f);
  const writeAccessLevel = r.readBitflagUInt8(f);
  const byteOrder = r.readBitflagUInt16(f);
  const rawBitLength = r.readBitflagInt32(f);
  r.readBitflagInt32(f);                     // IttOffset
  const infoPoolIndex = r.readBitflagInt32(f, -1);
  const meaningB = r.readBitflagInt32(f, -1);
  r.readBitflagInt32(f, -1);                 // MeaningC
  r.readBitflagInt16(f, -1);                 // CCFHandle
  const varcodeDumpSize = r.readBitflagInt32(f);
  r.readBitflagDump(f, varcodeDumpSize, base); // VarcodeDump (unused in v1)
  const subfragmentCount = r.readBitflagInt32(f);
  const subfragmentFileOffset = r.readBitflagInt32(f);
  const qualifier = r.readBitflagString(f, base);

  const subfragments: RawSubfragment[] = [];
  const sfTable = subfragmentFileOffset + base;
  for (let i = 0; i < subfragmentCount; i++) {
    r.seek(sfTable + i * 4);
    const sfAddr = r.readInt32() + sfTable;
    subfragments.push(parseVcSubfragment(r, sfAddr, varcodeDumpSize));
  }

  const { bitLen, unparseable } = findFragmentSize(implementationType, rawBitLength, infoPoolIndex, internalPresentations, qualifier, warnings);
  return { qualifier, nameId, descriptionId, bitPos, bitLen, byteOrder, readAccessLevel, writeAccessLevel, implementationType, infoPoolIndex, meaningB, unparseable, subfragments };
}

function findFragmentSize(implementationType: number, rawBitLength: number, infoPoolIndex: number, internalPresentations: RawPresentation[], qualifier: string | null, warnings: string[]): { bitLen: number; unparseable: boolean } {
  const upper = implementationType & 0xff0;
  const lower = implementationType & 0xf;
  if (lower > 6) throw new Error("fragment implementation lower > 6");
  if (upper > 0x420) {
    const pres = internalPresentations[infoPoolIndex];
    if (!pres) return { bitLen: 0, unparseable: true };
    let bitLen = pres.typeLength > 0 ? pres.typeLength : pres.typeLengthBytes;
    if (pres.type1c === 0) bitLen *= 8;
    return { bitLen, unparseable: false };
  }
  if (upper === 0x420 || upper === 0x320) return { bitLen: FRAGMENT_LENGTH_TABLE[lower]!, unparseable: false };
  if (upper === 0x330) return { bitLen: rawBitLength, unparseable: false };
  if (upper === 0x340) { warnings.push(`Fragment ${qualifier} requires ITT; marking unparseable`); return { bitLen: 0, unparseable: true }; }
  throw new Error(`Unknown fragment length format: upper 0x${upper.toString(16)}`);
}
