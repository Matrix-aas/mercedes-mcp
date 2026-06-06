import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseCbf, valueOptions, decodeCoding } from "../src/index";

const cbf = parseCbf(new Uint8Array(readFileSync(resolve(import.meta.dir, "../../../cbf/MED177.cbf"))), "MED177.cbf");
const ecu = cbf.ecus[0]!;
const domain = ecu.codingDomains.find((d) => d.qualifier === "VCD_Implizite_Variantenkodierung")!;

test("valueOptions returns labelled subfragments for Sound_Design", () => {
  const sound = domain.fragments.find((fr) => fr.qualifier === "Sound_Design")!;
  const opts = valueOptions(sound);
  expect(opts.length).toBeGreaterThan(0);
  expect(opts.some((o) => o.label.toLowerCase().includes("aktiv"))).toBe(true);
});

test("decodeCoding round-trips the domain default blob (reference: Sound_Design)", () => {
  // For the reference domain this assertion must be specific and non-skippable: a non-empty
  // default blob MUST exist, and decoding it must resolve Sound_Design to its default label.
  const def = domain.defaults.find((d) => d.dump.length > 0);
  expect(def).toBeDefined();

  const decoded = decodeCoding(domain, def!.dump);
  const parseable = decoded.filter((d) => !d.fragment.unparseable);
  // every parseable, enum-bearing fragment in a default blob should resolve to a known subfragment
  const enumFrags = parseable.filter((d) => d.fragment.subfragments.length > 0);
  expect(enumFrags.length).toBeGreaterThan(0);
  expect(enumFrags.every((d) => d.matched !== null)).toBe(true);

  // The default blob encodes the "not activated" state for Sound_Design.
  const sound = decoded.find((d) => d.fragment.qualifier === "Sound_Design")!;
  expect(sound.matched).not.toBeNull();
  expect(sound.matched!.label).toBe("Sounddesign nicht aktiviert");
});
