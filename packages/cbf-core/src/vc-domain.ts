// packages/cbf-core/src/vc-domain.ts
// Port of reference/CaesarSuite/Caesar/VCDomain.cs:46-127
import { BinaryReader, Bitflags } from "./binary-reader";
import { parseVcFragment, type RawFragment } from "./vc-fragment";
import type { RawPresentation } from "./presentation";

export interface RawDomain {
  qualifier: string | null;
  nameId: number;
  descriptionId: number;
  readServiceName: string | null;
  writeServiceName: string | null;
  dumpSize: number;
  fragments: RawFragment[];
  defaults: { label: string; dump: Uint8Array }[];
}

export function parseVcDomain(r: BinaryReader, baseAddress: number, langStrings: string[], internalPresentations: RawPresentation[], warnings: string[]): RawDomain {
  r.seek(baseAddress);
  const f = new Bitflags(r.readUInt16());
  const qualifier = r.readBitflagString(f, baseAddress);
  const nameId = r.readBitflagInt32(f, -1);
  const descriptionId = r.readBitflagInt32(f, -1);
  const readServiceName = r.readBitflagString(f, baseAddress);
  const writeServiceName = r.readBitflagString(f, baseAddress);
  const fragmentCount = r.readBitflagInt32(f);
  const fragmentTableOffset = r.readBitflagInt32(f) + baseAddress;
  const dumpSize = r.readBitflagInt32(f);
  const defaultStringCount = r.readBitflagInt32(f);
  const stringTableOffset = r.readBitflagInt32(f);
  // Unk1 (int16) follows, unused

  const fragments: RawFragment[] = [];
  for (let i = 0; i < fragmentCount; i++) {
    fragments.push(parseVcFragment(r, fragmentTableOffset, i, internalPresentations, warnings));
  }

  const defaults: { label: string; dump: Uint8Array }[] = [];
  if (defaultStringCount > 0) {
    const tableBase = stringTableOffset + baseAddress;
    for (let i = 0; i < defaultStringCount; i++) {
      r.seek(tableBase + i * 4);
      const off = r.readInt32();
      const strBase = tableBase + off;
      r.seek(strBase);
      const sf = new Bitflags(r.readUInt16());
      r.readBitflagInt32(sf, -1);                  // nameUsuallyAbsent
      const offsetToBlob = r.readBitflagInt32(sf);
      const blobSize = r.readBitflagInt32(sf);
      const valueTypeId = r.readBitflagInt32(sf, -1);
      r.readBitflagString(sf, strBase);            // noIdeaStr1
      r.readBitflagInt32(sf, -1);                  // noIdea2
      r.readBitflagInt16(sf);                      // noIdea3
      r.readBitflagString(sf, strBase);            // noIdeaStr2
      let blob = new Uint8Array(0);
      if (blobSize > 0) { r.seek(strBase + offsetToBlob); blob = r.readBytes(blobSize).slice(); } // copy: retained in model
      // reference resolves valueType via GetString (-> "" when out of range); usually the literal "default"
      defaults.push({ label: valueTypeId >= 0 ? (langStrings[valueTypeId] ?? "") : "", dump: blob });
    }
  }
  return { qualifier, nameId, descriptionId, readServiceName, writeServiceName, dumpSize, fragments, defaults };
}
