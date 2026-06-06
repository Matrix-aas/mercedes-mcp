// packages/cbf-core/src/ecu.ts
// Port of reference/CaesarSuite/Caesar/ECU.cs (constructor :232-314, pool helpers :147-228,
// CreatePresentations/CreateInternalPresentations/CreateVCDomains/CreateEcuVariants).
import { BinaryReader, Bitflags } from "./binary-reader";
import type { CffHeader } from "./cff-header";
import { parseDiagPresentation, type RawPresentation } from "./presentation";
import { parseVcDomain, type RawDomain } from "./vc-domain";
import { parseVariant, type RawVariant } from "./ecu-variant";

/** A pool descriptor: a contiguous table of `entryCount` entries of `entrySize` bytes at `blockOffset`. */
interface PoolDescriptor {
  blockOffset: number;
  entryCount: number;
  entrySize: number;
  blockSize: number;
}

interface EcuHeader {
  qualifier: string | null;
  nameId: number;
  descriptionId: number;
  variants: PoolDescriptor;
  vcDomains: PoolDescriptor;
  presentations: PoolDescriptor;
  internalPresentations: PoolDescriptor;
}

export interface EcuParse {
  qualifier: string;
  nameId: number;
  descriptionId: number;
  globalPresentations: RawPresentation[];
  globalInternalPresentations: RawPresentation[];
  globalVcDomains: RawDomain[];
  variants: RawVariant[];
}

function parseEcuHeader(r: BinaryReader, baseAddress: number, cff: CffHeader): EcuHeader {
  r.seek(baseAddress);
  // Read 32+16 bits; after exhausting the 32-bit register, swap to the extended 16-bit one.
  const f = new Bitflags(r.readUInt32());
  const ext = new Bitflags(r.readUInt16());

  r.readInt32(); // ecuHdrIdk1 (skip)

  const qualifier = r.readBitflagString(f, baseAddress);
  const nameId = r.readBitflagInt32(f, -1);
  const descriptionId = r.readBitflagInt32(f, -1);
  r.readBitflagString(f, baseAddress);   // ecuXmlVersion
  r.readBitflagInt32(f);                 // interfaceBlockCount
  r.readBitflagInt32(f);                 // interfaceTableOffset
  r.readBitflagInt32(f);                 // subinterfacesCount
  r.readBitflagInt32(f);                 // subinterfacesOffset
  r.readBitflagString(f, baseAddress);   // ecuClassName
  r.readBitflagString(f, baseAddress);   // unkStr7
  r.readBitflagString(f, baseAddress);   // unkStr8

  // dataBufferOffset = StringPoolSize + 0x410 + CffHeaderSize + 4
  const dbo = cff.stringPoolSize + 0x410 + cff.cffHeaderSize + 4;

  r.readBitflagInt16(f);                 // ignitionRequired
  r.readBitflagInt16(f);                 // unk2
  r.readBitflagInt16(f);                 // unkBlockCount
  r.readBitflagInt32(f);                 // unkBlockOffset
  r.readBitflagInt16(f);                 // ecuSgmlSource
  r.readBitflagInt32(f);                 // unk6RelOffset

  // EcuVariant pool
  const variants: PoolDescriptor = {
    blockOffset: r.readBitflagInt32(f) + dbo,
    entryCount: r.readBitflagInt32(f),
    entrySize: r.readBitflagInt32(f),
    blockSize: r.readBitflagInt32(f),
  };
  // DiagJob pool (unused body)
  r.readBitflagInt32(f); r.readBitflagInt32(f); r.readBitflagInt32(f); r.readBitflagInt32(f);
  // DTC pool (unused body)
  r.readBitflagInt32(f); r.readBitflagInt32(f); r.readBitflagInt32(f); r.readBitflagInt32(f);
  // Env pool: blockOffset, entryCount, entrySize on the primary register...
  r.readBitflagInt32(f); r.readBitflagInt32(f); r.readBitflagInt32(f);

  // ---- primary bitflags exhausted (exactly 32 reads): swap to the extended register ----
  // Env_BlockSize is the first read on the extended register.
  r.readBitflagInt32(ext); // env.blockSize

  const vcDomains: PoolDescriptor = {
    blockOffset: r.readBitflagInt32(ext) + dbo,
    entryCount: r.readBitflagInt32(ext),
    entrySize: r.readBitflagInt32(ext),
    blockSize: r.readBitflagInt32(ext),
  };
  const presentations: PoolDescriptor = {
    blockOffset: r.readBitflagInt32(ext) + dbo,
    entryCount: r.readBitflagInt32(ext),
    entrySize: r.readBitflagInt32(ext),
    blockSize: r.readBitflagInt32(ext),
  };
  const internalPresentations: PoolDescriptor = {
    blockOffset: r.readBitflagInt32(ext) + dbo,
    entryCount: r.readBitflagInt32(ext),
    entrySize: r.readBitflagInt32(ext),
    blockSize: r.readBitflagInt32(ext),
  };
  // remaining Unk pool + Unk39 unused

  return { qualifier, nameId, descriptionId, variants, vcDomains, presentations, internalPresentations };
}

/**
 * Pool table entries live at `blockOffset` with stride `entrySize`. Each entry begins with
 * int32 offset + int32 size (then per-pool extra bytes we ignore). The entry's body is located
 * at `offset + blockOffset` (reference adds `*_BlockOffset`).
 */
function readPool<T>(r: BinaryReader, pool: PoolDescriptor, parseEntryBody: (bodyAddr: number) => T): T[] {
  const out: T[] = [];
  for (let i = 0; i < pool.entryCount; i++) {
    r.seek(pool.blockOffset + i * pool.entrySize);
    const off = r.readInt32();
    r.readInt32(); // size (unused)
    out.push(parseEntryBody(off + pool.blockOffset));
  }
  return out;
}

export function parseEcuAt(r: BinaryReader, baseAddress: number, cff: CffHeader, langStrings: string[], warnings: string[]): EcuParse {
  const header = parseEcuHeader(r, baseAddress, cff);

  const globalPresentations = readPool(r, header.presentations, (off) => parseDiagPresentation(r, off));
  const globalInternalPresentations = readPool(r, header.internalPresentations, (off) => parseDiagPresentation(r, off));

  const globalVcDomains: RawDomain[] = readPool(r, header.vcDomains, (off) =>
    parseVcDomain(r, off, langStrings, globalInternalPresentations, warnings),
  );

  const variants: RawVariant[] = [];
  for (let i = 0; i < header.variants.entryCount; i++) {
    r.seek(header.variants.blockOffset + i * header.variants.entrySize);
    const off = r.readInt32();
    const size = r.readInt32();
    r.readUInt16(); // poolEntryAttributes
    variants.push(parseVariant(r, off + header.variants.blockOffset, size));
  }

  return {
    qualifier: header.qualifier ?? "",
    nameId: header.nameId,
    descriptionId: header.descriptionId,
    globalPresentations,
    globalInternalPresentations,
    globalVcDomains,
    variants,
  };
}
