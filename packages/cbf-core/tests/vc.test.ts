import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseCbf } from "../src/index";

const bytes = new Uint8Array(readFileSync(resolve(import.meta.dir, "../../../cbf/MED177.cbf")));

test("parseCbf surfaces the Sound_Design reference case", () => {
  const cbf = parseCbf(bytes, "MED177.cbf");
  expect(cbf.header.cbfName).toBe("MED177");
  expect(cbf.ecus.length).toBeGreaterThanOrEqual(1);

  const ecu = cbf.ecus[0]!;
  const domain = ecu.codingDomains.find((d) => d.qualifier === "VCD_Implizite_Variantenkodierung");
  expect(domain).toBeDefined();

  const sound = domain!.fragments.find((fr) => fr.qualifier === "Sound_Design");
  expect(sound).toBeDefined();
  expect(sound!.bitLen).toBeGreaterThan(0);

  const labels = sound!.subfragments.map((sf) => sf.label);
  expect(labels.some((l) => l.toLowerCase().includes("aktiv"))).toBe(true);

  // at least one variant references this domain
  const domainIndex = ecu.codingDomains.indexOf(domain!);
  expect(ecu.variants.some((v) => v.domainRefs.includes(domainIndex))).toBe(true);
});
