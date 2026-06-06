import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { BinaryReader } from "../src/binary-reader";
import { parseCffHeader } from "../src/cff-header";
import { parseCtfHeader } from "../src/ctf";
import { parseEcuAt } from "../src/ecu";

function loadMed177Ecu() {
  const bytes = new Uint8Array(readFileSync(resolve(import.meta.dir, "../../../cbf/MED177.cbf")));
  const r = new BinaryReader(bytes);
  const cff = parseCffHeader(r);
  const ctf = parseCtfHeader(r, cff.baseAddress + cff.ctfOffset, cff.cffHeaderSize);
  const lang = ctf.languages[0]!;
  const ecuTableOffset = cff.ecuOffset + cff.baseAddress;
  r.seek(ecuTableOffset);
  const ecuEntryOffset = r.readInt32();
  return parseEcuAt(r, ecuTableOffset + ecuEntryOffset, cff, lang.strings, []);
}

test("MED177 ECU exposes global VC domains incl. VCD_Implizite_Variantenkodierung", () => {
  const ecu = loadMed177Ecu();
  expect(ecu.globalVcDomains.length).toBeGreaterThan(0);
  const names = ecu.globalVcDomains.map((d) => d.qualifier);
  expect(names).toContain("VCD_Implizite_Variantenkodierung");
  expect(ecu.globalPresentations.length).toBeGreaterThan(0);
  expect(ecu.variants.length).toBeGreaterThan(0);
});
