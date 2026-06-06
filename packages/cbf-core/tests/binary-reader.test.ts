import { expect, test } from "bun:test";
import { BinaryReader, Bitflags } from "../src/binary-reader";

test("LE integer reads", () => {
  const r = new BinaryReader(new Uint8Array([0x01, 0x00, 0x00, 0x00, 0x80]));
  expect(r.readInt32()).toBe(1);
  expect(r.readInt8()).toBe(-128); // 0x80 as signed byte
});

test("Bitflags consumes LSB first", () => {
  // register 0b101 => first field present, second absent, third present
  const f = new Bitflags(0b101);
  expect(f.next()).toBe(true);
  expect(f.next()).toBe(false);
  expect(f.next()).toBe(true);
  expect(f.next()).toBe(false);
});

test("bitflag-gated int32 with default when flag clear", () => {
  // flags = 0b10 (LSB=0 -> first read skipped/default, second present)
  const r = new BinaryReader(new Uint8Array([0x2a, 0x00, 0x00, 0x00]));
  const f = new Bitflags(0b10);
  expect(r.readBitflagInt32(f, -1)).toBe(-1); // flag clear -> default, no bytes consumed
  expect(r.readBitflagInt32(f, -1)).toBe(0x2a); // flag set -> reads 4 bytes
});

test("readStringAt reads null-terminated UTF-8 at offset+base and restores cursor", () => {
  // bytes: [pos0..] then at offset 4 a string "ab\0"
  const buf = new Uint8Array([0xde, 0xad, 0xbe, 0xef, 0x61, 0x62, 0x00]);
  const r = new BinaryReader(buf);
  r.seek(2);
  expect(r.readStringAt(4, 0)).toBe("ab");
  expect(r.position).toBe(2); // cursor restored
});
