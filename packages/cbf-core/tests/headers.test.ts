import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { BinaryReader } from "../src/binary-reader";
import { parseCffHeader } from "../src/cff-header";
import { parseCtfHeader, getString } from "../src/ctf";

const MED177 = new Uint8Array(readFileSync(resolve(import.meta.dir, "../../../cbf/MED177.cbf")));

test("CFF header parses with version >= 400 and >= 1 ECU", () => {
  const r = new BinaryReader(MED177);
  const cff = parseCffHeader(r);
  expect(cff.caesarVersion).toBeGreaterThanOrEqual(400);
  expect(cff.ecuCount).toBeGreaterThanOrEqual(1);
});

test("CTF languages parse and resolve strings", () => {
  const r = new BinaryReader(MED177);
  const cff = parseCffHeader(r);
  const ctf = parseCtfHeader(r, cff.baseAddress + cff.ctfOffset, cff.cffHeaderSize);
  expect(ctf.languages.length).toBeGreaterThanOrEqual(1);
  const lang = ctf.languages[0]!;
  expect(lang.strings.length).toBeGreaterThan(0);
  // out-of-range and negative ids resolve to ""
  expect(getString(lang.strings, -1)).toBe("");
  // The CTF table holds resolved DESCRIPTIONS (qualifiers like "Sound_Design" are inline
  // strings in the binary structs, not CTF entries). Assert a known description resolves.
  expect(lang.strings.includes("Sound Design")).toBe(true);
  expect(lang.strings.some((s) => s.toLowerCase().includes("sounddesign aktiviert"))).toBe(true);
});
