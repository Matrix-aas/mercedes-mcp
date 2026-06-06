// scripts/variant-collapse.ts
//
// OFFLINE analysis: is the per-ECU "variant explosion" pure redundancy that can be
// collapsed into one simpler served structure, or do variants genuinely carry
// different coding (which would make collapsing unsafe)?
//
// Method: walk the normalized model directly (Ecu → Variant.domainRefs →
// CodingDomain → CodingFragment → Subfragment labels). For each variant we build a
// "coding signature" = the SET of (domainQualifier, fragmentQualifier, sorted
// valueLabels) reachable from that variant. Variants of one ECU that share a
// signature are coding-identical; counting DISTINCT signatures per ECU tells us how
// collapsible the ECU is. 1 distinct signature ⇒ fully collapsible.
//
// Pure parseCbf + buildRecords path. No embedder, no model, no network — same
// loading approach as scripts/corpus-stats.ts and scripts/corpus-dedup.ts.
//
// Run: bun scripts/variant-collapse.ts            (from repo root)
import { readdir, readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCbf, type CbfFile } from "../packages/cbf-core/src/index.ts";
import { buildRecords, type FragmentRecord } from "../packages/knowledge/src/index.ts";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const cbfDir = join(repoRoot, "cbf");

// ---- load every CBF exactly as Library.load does (sorted, .cbf case-insensitive) ----
const names = (await readdir(cbfDir)).filter((f) => f.toLowerCase().endsWith(".cbf")).sort();
const files: CbfFile[] = [];
for (const name of names) {
  const bytes = new Uint8Array(await readFile(join(cbfDir, name)));
  files.push(parseCbf(bytes, name));
}
const records: FragmentRecord[] = buildRecords(files);

// ---- canonical, collision-proof keys (length-prefixed so "ab" vs "a","b" differ) ----
function lp(s: string): string { return `${s.length}:${s}`; }
function labelSetKey(labels: string[]): string {
  return [...new Set(labels)].sort().map(lp).join("");
}

// Per-variant coding signature: sorted set of (domainQualifier | fragmentQualifier |
// sorted-unique-valueLabels) over every domain the variant references, every fragment
// in those domains. Empty domainRefs ⇒ empty signature ("").
function variantSignature(ecuDomains: CbfFile["ecus"][number]["codingDomains"], domainRefs: number[]): string {
  const triples: string[] = [];
  for (const ref of domainRefs) {
    const domain = ecuDomains[ref];
    if (!domain) continue; // domainRefs are trusted/unbounded per model.ts; skip OOB defensively
    for (const frag of domain.fragments) {
      const labels = frag.subfragments.map((sf) => sf.label).filter((l) => l.length > 0);
      triples.push(`${lp(domain.qualifier)}${lp(frag.qualifier)}${labelSetKey(labels)}`);
    }
  }
  return [...new Set(triples)].sort().join("");
}

// Substring tags that would indicate a non-coding (bootloader/HW/flash/programming) variant.
const NAME_TAGS = ["BOOT", "HW", "FLASH", "PROG", "SW_", "_CALID", "CALID", "DIAGNOS"];
function tagsIn(s: string): string[] {
  const up = s.toUpperCase();
  return NAME_TAGS.filter((t) => up.includes(t));
}

interface EcuRow {
  cbf: string;
  ecu: string;
  ecuName: string;
  variants: number;
  variantsWithCoding: number;       // domainRefs resolving to ≥1 coding domain w/ ≥1 fragment
  variantsZeroCoding: number;
  distinctCodingSignatures: number; // among ALL variants (incl. empty-signature group)
  distinctNonEmptySignatures: number; // ignoring empty-signature variants
}

const ecuRows: EcuRow[] = [];

// Variant-name pattern collection (global).
const variantNameTagHits: { cbf: string; ecu: string; variantQualifier: string; variantName: string; tags: string[]; hasCoding: boolean; domains: number; fragments: number }[] = [];
const allVariantNames = new Set<string>();
const allVariantQualifiers = new Set<string>();

for (const cbf of files) {
  for (const ecu of cbf.ecus) {
    const sigGroups = new Map<string, number>();        // signature -> #variants
    const nonEmptySigs = new Set<string>();
    let withCoding = 0;
    let zeroCoding = 0;

    for (const v of ecu.variants) {
      allVariantNames.add(v.name);
      allVariantQualifiers.add(v.qualifier);

      // Does this variant reach ANY domain with ANY fragment?
      let domainCount = 0;
      let fragCount = 0;
      for (const ref of v.domainRefs) {
        const d = ecu.codingDomains[ref];
        if (!d) continue;
        domainCount += 1;
        fragCount += d.fragments.length;
      }
      const hasCoding = fragCount > 0;
      if (hasCoding) withCoding += 1; else zeroCoding += 1;

      const sig = variantSignature(ecu.codingDomains, v.domainRefs);
      sigGroups.set(sig, (sigGroups.get(sig) ?? 0) + 1);
      if (sig !== "") nonEmptySigs.add(sig);

      const tags = tagsIn(`${v.qualifier} ${v.name}`);
      if (tags.length > 0) {
        variantNameTagHits.push({
          cbf: cbf.fileName, ecu: ecu.qualifier,
          variantQualifier: v.qualifier, variantName: v.name,
          tags, hasCoding, domains: domainCount, fragments: fragCount,
        });
      }
    }

    ecuRows.push({
      cbf: cbf.fileName,
      ecu: ecu.qualifier,
      ecuName: ecu.name,
      variants: ecu.variants.length,
      variantsWithCoding: withCoding,
      variantsZeroCoding: zeroCoding,
      distinctCodingSignatures: sigGroups.size,
      distinctNonEmptySignatures: nonEmptySigs.size,
    });
  }
}

// ---- summary buckets over the "all variants incl. empty" signature count ----
function bucketize(rows: EcuRow[], key: (r: EcuRow) => number) {
  let one = 0, twoToThree = 0, overThree = 0;
  for (const r of rows) {
    const n = key(r);
    if (n <= 1) one += 1;
    else if (n <= 3) twoToThree += 1;
    else overThree += 1;
  }
  return { fullyCollapsible_1: one, signatures_2to3: twoToThree, signatures_over3: overThree };
}

// ---- headline reduction check ----
const identityKeys = new Set<string>();
for (const r of records) {
  identityKeys.add(`${lp(r.cbfName)}${lp(r.ecuQualifier)}${lp(r.domainQualifier)}${lp(r.fragmentQualifier)}`);
}
const totalRecords = records.length;
const uniqueByEcuDomainFragment = identityKeys.size;

// ---- distinct variant-name "patterns" (collapse trailing digits/variant codes) ----
function namePattern(s: string): string {
  return s
    .replace(/\d+/g, "#")          // collapse digit runs
    .replace(/\s+/g, " ")
    .trim();
}
const namePatternCounts = new Map<string, number>();
for (const cbf of files) for (const ecu of cbf.ecus) for (const v of ecu.variants) {
  const p = namePattern(v.name || v.qualifier);
  namePatternCounts.set(p, (namePatternCounts.get(p) ?? 0) + 1);
}
const topNamePatterns = [...namePatternCounts.entries()]
  .sort((a, b) => b[1] - a[1])
  .slice(0, 40)
  .map(([pattern, count]) => ({ pattern, count }));

// ---- totals ----
const totalVariants = ecuRows.reduce((s, r) => s + r.variants, 0);
const totalVariantsWithCoding = ecuRows.reduce((s, r) => s + r.variantsWithCoding, 0);
const totalVariantsZeroCoding = ecuRows.reduce((s, r) => s + r.variantsZeroCoding, 0);

// ---- assemble report ----
const report = {
  loadedCbfFiles: names.length,
  totalEcus: ecuRows.length,
  totalVariants,
  totalVariantsWithCoding,
  totalVariantsZeroCoding,

  headlineReduction: {
    totalRecords,
    uniqueByEcuDomainFragment,
    variantInflationFactor: Math.round((totalRecords / uniqueByEcuDomainFragment) * 1000) / 1000,
  },

  // Summary buckets — the decision driver. Uses distinctCodingSignatures (all variants).
  collapsibilitySummary_allVariants: bucketize(ecuRows, (r) => r.distinctCodingSignatures),
  // Same but ignoring zero-coding variants (so a single coding shape + many empty variants still counts as collapsible).
  collapsibilitySummary_nonEmptySignaturesOnly: bucketize(ecuRows, (r) => Math.max(1, r.distinctNonEmptySignatures)),

  perEcuTable: ecuRows
    .slice()
    .sort((a, b) => b.distinctCodingSignatures - a.distinctCodingSignatures || b.variants - a.variants)
    .map((r) => ({
      ecu: `${r.cbf} :: ${r.ecu}`,
      ecuName: r.ecuName,
      variants: r.variants,
      variantsWithCoding: r.variantsWithCoding,
      variantsZeroCoding: r.variantsZeroCoding,
      distinctCodingSignatures: r.distinctCodingSignatures,
      distinctNonEmptySignatures: r.distinctNonEmptySignatures,
    })),

  variantNameTagHits: {
    note: `variants whose qualifier+name contains any of: ${NAME_TAGS.join(", ")}`,
    count: variantNameTagHits.length,
    withCoding: variantNameTagHits.filter((h) => h.hasCoding).length,
    withoutCoding: variantNameTagHits.filter((h) => !h.hasCoding).length,
    sample: variantNameTagHits.slice(0, 40),
  },

  distinctVariantNamePatterns: {
    note: "variant display names with digit-runs collapsed to '#'",
    distinctPatterns: namePatternCounts.size,
    distinctRawNames: allVariantNames.size,
    distinctRawQualifiers: allVariantQualifiers.size,
    top40: topNamePatterns,
  },
};

console.log(JSON.stringify(report, null, 2));
