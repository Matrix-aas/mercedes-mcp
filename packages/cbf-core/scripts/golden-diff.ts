// packages/cbf-core/scripts/golden-diff.ts
//
// Dev-only golden-diff harness. If a Trafo JSON export (MED177.json) sits next to this script,
// it diffs our parsed coding domains/fragments against Trafo's output. When the file is absent
// (the common case — there is no .NET in this environment) it skips cleanly and exits 0.
//
// See GOLDEN.md for how to produce the Trafo JSON on Windows/.NET.
//
// Run: bun scripts/golden-diff.ts

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseCbf } from "../src/index";

const here = import.meta.dir;
const goldenPath = resolve(here, "MED177.json");
const cbfPath = resolve(here, "../../../cbf/MED177.cbf");

if (!existsSync(goldenPath)) {
  console.log("golden file absent — skipped");
  process.exit(0);
}

interface TrafoFragment {
  FragName: string;
  BitPos: number;
  BitLen: number;
  Info?: { Qualifier?: string };
}
interface TrafoDomain {
  VCDName: string;
  DumpSize: number;
  VCDFragments: TrafoFragment[];
}
interface TrafoVariant {
  VariantName: string;
  VarcodingDomains: TrafoDomain[];
}
interface TrafoExport {
  OriginalFile?: string;
  Variants: TrafoVariant[];
}

const golden = JSON.parse(readFileSync(goldenPath, "utf-8")) as TrafoExport;
const cbf = parseCbf(new Uint8Array(readFileSync(cbfPath)), "MED177.cbf");
const ecu = cbf.ecus[0];
if (!ecu) {
  console.error("FAIL: parsed CBF has no ECU");
  process.exit(1);
}

const mismatches: string[] = [];

// Trafo organizes domains per-variant; collapse to a unique set keyed by VCDName + fragment layout.
// We match each Trafo domain against any of our model's domains with the same qualifier, then
// require a fragment with the same resolved name to share BitPos/BitLen.
for (const variant of golden.Variants) {
  for (const tDomain of variant.VarcodingDomains) {
    const candidates = ecu.codingDomains.filter((d) => d.qualifier === tDomain.VCDName);
    if (candidates.length === 0) {
      mismatches.push(`domain ${tDomain.VCDName}: present in Trafo, absent in our parse`);
      continue;
    }
    for (const tFrag of tDomain.VCDFragments) {
      // Find a candidate domain that contains a fragment matching by resolved name.
      const ours = candidates
        .flatMap((d) => d.fragments)
        .find((f) => f.name === tFrag.FragName);
      if (!ours) {
        mismatches.push(`${tDomain.VCDName} -> fragment "${tFrag.FragName}": not found in our parse`);
        continue;
      }
      if (ours.bitPos !== tFrag.BitPos) {
        mismatches.push(`${tDomain.VCDName} -> "${tFrag.FragName}": bitPos ours=${ours.bitPos} trafo=${tFrag.BitPos}`);
      }
      if (ours.bitLen !== tFrag.BitLen) {
        mismatches.push(`${tDomain.VCDName} -> "${tFrag.FragName}": bitLen ours=${ours.bitLen} trafo=${tFrag.BitLen}`);
      }
      const tPresQual = tFrag.Info?.Qualifier;
      if (tPresQual && ours.presentation && ours.presentation.qualifier !== tPresQual) {
        mismatches.push(`${tDomain.VCDName} -> "${tFrag.FragName}": presentation ours=${ours.presentation.qualifier} trafo=${tPresQual}`);
      }
    }
  }
}

if (mismatches.length === 0) {
  console.log(`golden diff OK: ${golden.Variants.length} variant(s) matched against our parse`);
  process.exit(0);
} else {
  console.error(`golden diff found ${mismatches.length} mismatch(es):`);
  for (const m of mismatches.slice(0, 100)) console.error(`  - ${m}`);
  if (mismatches.length > 100) console.error(`  ... and ${mismatches.length - 100} more`);
  process.exit(1);
}
