// packages/cbf-core/src/container.ts
// Port of reference/CaesarSuite/Caesar/CaesarContainer.cs:27-56,192-247
import { BinaryReader } from "./binary-reader";
import { parseStubHeader } from "./stub-header";
import { parseCffHeader, type CffHeader } from "./cff-header";
import { parseCtfHeader, type CtfHeader } from "./ctf";
import { parseEcuAt, type EcuParse } from "./ecu";

export interface ContainerParse { stub: ReturnType<typeof parseStubHeader>; cff: CffHeader; ctf: CtfHeader; ecus: EcuParse[]; warnings: string[]; }

/**
 * @param warnings non-fatal conditions sink (threaded down to fragment parsing)
 * @param cursor   optional out-param; its `position` is kept in sync with the reader so callers can
 *                 report the failing offset if a read throws.
 */
export function parseContainer(bytes: Uint8Array, warnings: string[] = [], cursor?: { position: number }): ContainerParse {
  const stub = parseStubHeader(bytes, warnings);
  const r = new BinaryReader(bytes);
  if (cursor) Object.defineProperty(cursor, "position", { get: () => r.position, configurable: true });
  const cff = parseCffHeader(r);
  if (cff.ctfOffset === 0) throw new Error("CBF has no CTF header");
  const ctf = parseCtfHeader(r, cff.baseAddress + cff.ctfOffset, cff.cffHeaderSize);
  const langStrings = ctf.languages[0]?.strings ?? [];
  const ecuTableOffset = cff.ecuOffset + cff.baseAddress;
  const ecus: EcuParse[] = [];
  for (let i = 0; i < cff.ecuCount; i++) {
    r.seek(ecuTableOffset + i * 4);
    const off = r.readInt32();
    ecus.push(parseEcuAt(r, ecuTableOffset + off, cff, langStrings, warnings));
  }
  return { stub, cff, ctf, ecus, warnings };
}
