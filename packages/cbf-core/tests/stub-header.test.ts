import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseStubHeader, STUB_HEADER_SIZE } from "../src/stub-header";

const MED177 = new Uint8Array(readFileSync(resolve(import.meta.dir, "../../../cbf/MED177.cbf")));

test("parses MED177 stub header fields", () => {
  const h = parseStubHeader(MED177);
  expect(h.cbfName).toBe("MED177");
  expect(h.translatorVersion.startsWith("04.00")).toBe(true);
  expect(h.language.length).toBeGreaterThan(0);
  expect(STUB_HEADER_SIZE).toBe(0x410);
});
