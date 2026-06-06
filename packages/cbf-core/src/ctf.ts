// packages/cbf-core/src/ctf.ts
import { BinaryReader, Bitflags } from "./binary-reader";
import { STUB_HEADER_SIZE } from "./stub-header";

export interface CtfLanguage { qualifier: string; strings: string[]; }
export interface CtfHeader { qualifier: string; languages: CtfLanguage[]; }

/** id<0 or id>length -> "" (matches reference GetString). */
export function getString(strings: string[], id: number): string {
  if (id < 0 || id >= strings.length) return ""; // reference uses `> length` (a latent off-by-one); `>=` is unambiguous
  return strings[id] ?? "";
}

export function parseCtfHeader(r: BinaryReader, baseAddress: number, cffHeaderSize: number): CtfHeader {
  r.seek(baseAddress);
  const f = new Bitflags(r.readUInt16());
  r.readBitflagInt32(f);                       // CtfUnk1
  const qualifier = r.readBitflagString(f, baseAddress) ?? "";
  r.readBitflagInt16(f);                       // CtfUnk3
  r.readBitflagInt32(f);                       // CtfUnk4
  const languageCount = r.readBitflagInt32(f);
  const languageTableOffset = r.readBitflagInt32(f);
  r.readBitflagString(f, baseAddress);         // CtfUnkString

  const tableBase = languageTableOffset + baseAddress;
  const languages: CtfLanguage[] = [];
  for (let i = 0; i < languageCount; i++) {
    r.seek(tableBase + i * 4);
    const entryAddr = r.readInt32() + tableBase;
    languages.push(parseCtfLanguage(r, entryAddr, cffHeaderSize));
  }
  return { qualifier, languages };
}

function parseCtfLanguage(r: BinaryReader, baseAddress: number, cffHeaderSize: number): CtfLanguage {
  r.seek(baseAddress);
  const f = new Bitflags(r.readUInt16());
  const qualifier = r.readBitflagString(f, baseAddress) ?? "";
  r.readBitflagInt16(f);                  // LanguageIndex
  r.readBitflagInt32(f);                  // StringPoolSize
  r.readBitflagInt32(f);                  // MaybeOffsetFromStringPoolBase
  const stringCount = r.readBitflagInt32(f);

  const stringTableOffset = cffHeaderSize + STUB_HEADER_SIZE + 4; // headerSize + 0x410 + 4
  const strings: string[] = [];
  for (let i = 0; i < stringCount; i++) {
    r.seek(stringTableOffset + i * 4);
    const off = r.readInt32();
    strings.push(r.readStringAt(off, stringTableOffset));
  }
  return { qualifier, strings };
}
