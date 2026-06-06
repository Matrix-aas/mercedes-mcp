import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseCbf } from "@mercedes-mcp/cbf-core";
import { buildRecords } from "../src/records";

const cbf = parseCbf(new Uint8Array(readFileSync(resolve(import.meta.dir, "../../../cbf/MED177.cbf"))), "MED177.cbf");

test("buildRecords produces one record per fragment with full context", () => {
  const records = buildRecords([cbf]);
  const sound = records.find((r) => r.fragmentQualifier === "Sound_Design");
  expect(sound).toBeDefined();
  expect(sound!.cbfName).toBe("MED177.cbf");
  expect(sound!.domainQualifier).toBe("VCD_Implizite_Variantenkodierung");
  expect(sound!.ecuQualifier.length).toBeGreaterThan(0);
  expect(sound!.valueLabels.some((l) => l.toLowerCase().includes("aktiv"))).toBe(true);
  // index text aggregates the searchable surface
  expect(sound!.indexText).toContain("Sound_Design");
  expect(sound!.indexText).toContain("VCD_Implizite_Variantenkodierung");
  // id is stable and unique
  expect(sound!.id).toBe(records.find((r) => r.id === sound!.id)!.id);
  expect(new Set(records.map((r) => r.id)).size).toBe(records.length);
});

test("variants referencing a domain are attached to its fragments", () => {
  const records = buildRecords([cbf]);
  const sound = records.find((r) => r.fragmentQualifier === "Sound_Design")!;
  expect(sound.variantQualifiers.length).toBeGreaterThan(0);
});
