// packages/knowledge/src/enrichment/units.ts
import { createHash } from "node:crypto";
import type { FragmentRecord } from "../records";
import type { EnrichmentUnit } from "./types";

const MAX_LABELS = 60;

/** Stable content key: qualifier + sorted unique value labels. CBF/ecu/domain-independent. */
export function contentHashOf(fragmentQualifier: string, valueLabels: string[]): string {
  const v = [...new Set(valueLabels)].sort();
  return createHash("sha256").update(JSON.stringify({ q: fragmentQualifier.trim(), v })).digest("hex");
}

/** A unit has grounding signal unless it has no values AND no real description. */
export function isGroundable(r: { valueLabels: string[]; fragmentQualifier: string; fragmentDescription: string }): boolean {
  if (r.valueLabels.length > 0) return true;
  const desc = r.fragmentDescription.trim();
  return desc.length > 0 && desc !== r.fragmentQualifier.trim();
}

/** Collapse records to unique groundable enrichment units (one per contentHash). */
export function buildEnrichmentUnits(records: FragmentRecord[]): { units: EnrichmentUnit[]; skipped: number } {
  const byHash = new Map<string, EnrichmentUnit>();
  let skipped = 0;
  for (const r of records) {
    if (!isGroundable(r)) { skipped++; continue; }
    const hash = contentHashOf(r.fragmentQualifier, r.valueLabels);
    if (byHash.has(hash)) continue;
    byHash.set(hash, {
      contentHash: hash,
      fragmentQualifier: r.fragmentQualifier, fragmentName: r.fragmentName, fragmentDescription: r.fragmentDescription,
      domainQualifier: r.domainQualifier, domainName: r.domainName, ecuQualifier: r.ecuQualifier,
      valueLabels: r.valueLabels.slice(0, MAX_LABELS),
      bitLen: r.bitLen, unparseable: r.unparseable,
    });
  }
  return { units: [...byHash.values()], skipped };
}
