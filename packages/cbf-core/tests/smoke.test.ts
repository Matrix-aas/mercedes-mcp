import { expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { parseCbf } from "../src/index";

const cbfDir = resolve(import.meta.dir, "../../../cbf");
const files = readdirSync(cbfDir).filter((f) => f.toLowerCase().endsWith(".cbf"));

test("all CBFs parse without throwing", () => {
  expect(files.length).toBe(21);
  for (const f of files) {
    const bytes = new Uint8Array(readFileSync(resolve(cbfDir, f)));
    const cbf = parseCbf(bytes, f);
    expect(cbf.ecus.length).toBeGreaterThanOrEqual(1);
  }
});

test("eis_204 is diagnostic-only: parses with zero coding domains", () => {
  const cbf = parseCbf(new Uint8Array(readFileSync(resolve(cbfDir, "eis_204.cbf"))), "eis_204.cbf");
  const totalDomains = cbf.ecus.reduce((n, e) => n + e.codingDomains.length, 0);
  expect(totalDomains).toBe(0);
});

test("pts_212 and VGSNAG2 expose multiple coding domains", () => {
  for (const f of ["pts_212.cbf", "VGSNAG2.CBF"]) {
    const cbf = parseCbf(new Uint8Array(readFileSync(resolve(cbfDir, f))), f);
    const totalDomains = cbf.ecus.reduce((n, e) => n + e.codingDomains.length, 0);
    expect(totalDomains).toBeGreaterThan(1);
  }
});
