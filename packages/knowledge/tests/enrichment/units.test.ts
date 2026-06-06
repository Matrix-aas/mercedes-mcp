// packages/knowledge/tests/enrichment/units.test.ts
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseCbf } from "@mercedes-mcp/cbf-core";
import { buildRecords } from "../../src/records";
import { contentHashOf, isGroundable, buildEnrichmentUnits } from "../../src/enrichment/units";

const cbf = parseCbf(new Uint8Array(readFileSync(resolve(import.meta.dir, "../../../../cbf/MED177.cbf"))), "MED177.cbf");
const records = buildRecords([cbf]);

test("contentHashOf is stable and ignores value-label order", () => {
  const a = contentHashOf("Emotionsstart", ["b aktiv", "a nicht aktiv"]);
  const b = contentHashOf("Emotionsstart", ["a nicht aktiv", "b aktiv"]);
  expect(a).toBe(b);
  expect(a).not.toBe(contentHashOf("Sound_Design", ["b aktiv", "a nicht aktiv"]));
});

test("isGroundable rejects empty-value + echoed-description units", () => {
  expect(isGroundable({ valueLabels: [], fragmentQualifier: "X", fragmentDescription: "X" })).toBe(false);
  expect(isGroundable({ valueLabels: [], fragmentQualifier: "X", fragmentDescription: "" })).toBe(false);
  expect(isGroundable({ valueLabels: ["a", "b"], fragmentQualifier: "X", fragmentDescription: "" })).toBe(true);
  expect(isGroundable({ valueLabels: [], fragmentQualifier: "X", fragmentDescription: "real meaning" })).toBe(true);
});

test("buildEnrichmentUnits dedups by contentHash, drops ungroundable, truncates labels", () => {
  const { units, skipped } = buildEnrichmentUnits(records);
  // Emotionsstart present once (deduped across variants)
  expect(units.filter((u) => u.fragmentQualifier === "Emotionsstart").length).toBe(1);
  // every unit is groundable and capped at 60 labels
  expect(units.every((u) => u.valueLabels.length <= 60)).toBe(true);
  expect(skipped).toBeGreaterThan(0); // MED177 has ungroundable (empty-value) fragments
  // dedup: fewer units than records
  expect(units.length).toBeLessThan(records.length);
});
