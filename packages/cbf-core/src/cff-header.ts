// packages/cbf-core/src/cff-header.ts
import { BinaryReader, Bitflags } from "./binary-reader";
import { STUB_HEADER_SIZE } from "./stub-header";

export interface CffHeader {
  cffHeaderSize: number;
  baseAddress: number;
  caesarVersion: number;
  gpdVersion: number;
  ecuCount: number;
  ecuOffset: number;
  ctfOffset: number;
  stringPoolSize: number;
  cbfVersionString: string | null;
  gpdVersionString: string | null;
}

export function parseCffHeader(r: BinaryReader): CffHeader {
  r.seek(STUB_HEADER_SIZE);
  const cffHeaderSize = r.readInt32();
  const baseAddress = r.position; // == 0x414
  const f = new Bitflags(r.readUInt16());
  const caesarVersion = r.readBitflagInt32(f);
  const gpdVersion = r.readBitflagInt32(f);
  const ecuCount = r.readBitflagInt32(f);
  const ecuOffset = r.readBitflagInt32(f);
  const ctfOffset = r.readBitflagInt32(f);
  const stringPoolSize = r.readBitflagInt32(f);
  r.readBitflagInt32(f); // dscOffset (unused in v1)
  r.readBitflagInt32(f); // dscCount (unused)
  r.readBitflagInt32(f); // dscEntrySize (unused)
  const cbfVersionString = r.readBitflagString(f, baseAddress);
  const gpdVersionString = r.readBitflagString(f, baseAddress);
  // NOTE: xmlString (one more readBitflagString) follows in the reference but is unused in v1.
  // Nothing else reads from `f` afterward, so it is intentionally omitted. Do NOT add reads after
  // this point without first consuming xmlString's flag bit, or the register desyncs.
  if (caesarVersion < 400) throw new Error(`Unhandled Caesar version: ${caesarVersion}`);
  return { cffHeaderSize, baseAddress, caesarVersion, gpdVersion, ecuCount, ecuOffset, ctfOffset, stringPoolSize, cbfVersionString, gpdVersionString };
}
