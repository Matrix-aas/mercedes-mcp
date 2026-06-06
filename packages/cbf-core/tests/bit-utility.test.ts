import { expect, test } from "bun:test";
import { byteArrayToBitArray, bitArrayToByteArray, bytesToHex, bytesFromHex } from "../src/bit-utility";

test("byteArrayToBitArray is little-endian (LSB first)", () => {
  expect(Array.from(byteArrayToBitArray(new Uint8Array([0x01])))).toEqual([1, 0, 0, 0, 0, 0, 0, 0]);
  expect(Array.from(byteArrayToBitArray(new Uint8Array([0x80])))).toEqual([0, 0, 0, 0, 0, 0, 0, 1]);
  expect(Array.from(byteArrayToBitArray(new Uint8Array([0xa5])))).toEqual([1, 0, 1, 0, 0, 1, 0, 1]);
});

test("bit/byte round-trip (LE)", () => {
  const bytes = new Uint8Array([0x00, 0x12, 0xff, 0xa5]);
  expect(Array.from(bitArrayToByteArray(byteArrayToBitArray(bytes)))).toEqual(Array.from(bytes));
});

test("hex helpers", () => {
  expect(bytesToHex(new Uint8Array([0x0a, 0xff]))).toBe("0AFF");
  expect(Array.from(bytesFromHex("0AFF"))).toEqual([0x0a, 0xff]);
});
