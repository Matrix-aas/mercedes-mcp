// packages/server/src/tools.ts
// Pure tool logic over a Library instance (dependency-injected → testable offline with HashEmbedder).
// Each function returns a plain JS object that the MCP layer serializes to JSON text.
import { z } from "zod";
import type { Library, SearchHit } from "@mercedes-mcp/knowledge";
import { valueOptions, bytesFromHex, type CodingFragment } from "@mercedes-mcp/cbf-core";
import type { Enrichment, Ambiguity, ConfidenceSignals } from "@mercedes-mcp/knowledge";

// ---------- shapes ----------
export interface EcuRow { cbf: string; ecu: string; name: string; variants: number; domains: number; }
export interface SearchRow {
  cbf: string; ecu: string; domain: string; fragment: string; description: string;
  values: string[]; bitPos: number; bitLen: number;
  // F5: ITT/0x340 fragments have bitLen:0 and no real values — the LLM must be able to tell them
  // apart from a togglable coding.
  unparseable: boolean;
  variants: string[]; score: number;
  confidence: number; lowConfidence: boolean;
  /** Short English meaning from enrichment (present when the fragment has been enriched). */
  meaning?: string;
  /** C1: number of variant families this single row represents (its `variants` are the union). */
  variantCount?: number;
  /** C2: structural ambiguity — shares its bit with other qualifiers, or varies across variants. */
  ambiguous?: Ambiguity;
  /** C4: names what `confidence` is — search relevance, NOT certainty of meaning. */
  confidenceKind: "search-relevance";
  /** C4: the raw signals `confidence` was built from. */
  signals?: ConfidenceSignals;
}
export interface FragmentCard {
  cbf: string; ecu: string; domain: string;
  // F1: the variant (when one was supplied) whose family this card was resolved within.
  variant?: string;
  fragment: string; name: string; description: string; unit: string;
  bitPos: number; bitLen: number; unparseable: boolean;
  readAccessLevel: number; writeAccessLevel: number; values: string[];
  // NOTE: numeric `scales` are intentionally omitted in v1 — enum fragments dominate; `unit` is included.
  /** Short English meaning from enrichment (present when the fragment has been enriched). */
  meaning?: string;
  /** Per-value glosses from enrichment: one concise gloss per selectable value label. */
  valueGlosses?: Enrichment["valueGlosses"];
  /** The headline real-world effect of this coding for an enthusiast (e.g. "exhaust pop on startup").
   *  Curated ground truth wins; falls back to the (often speculative) LLM enthusiastEffect. */
  enthusiastEffect?: string;
  /** Curated risk / safety note (present only when curated), e.g. catalyst stress from overrun pops. */
  risk?: string;
  /** C2: structural ambiguity (shares its bit with other qualifiers, or varies by variant). */
  ambiguous?: Ambiguity;
  /** C5: curated cross-fragment relations & caveats (present only when curated). */
  relatedFragments?: string[];
  antagonisticWith?: string[];
  doesNotDo?: string;
  commonMisconception?: string;
}

// F7: tightened enable heuristic — dropped the weak tokens (ein/on/ja/yes) that false-positive across languages.
const ENABLE_RE = /\b(aktiv|aktiviert|aktivieren|active|enabled?|eingeschaltet)\b/i;
// A negated label like "Sounddesign NICHT aktiviert" also contains "aktiviert"; without this guard the
// enable heuristic would pick the DISABLE value (the exact §5 reference case). Reject negated labels.
const NEGATE_RE = /\b(nicht|kein(e|er|s)?|inaktiv|deaktiv\w*|ohne|aus|abgeschaltet|disabled?|off|not)\b/i;

// F4: value-list labels are filtered consistently (no blank entries) everywhere they're produced.
function labelsOf(frag: CodingFragment): string[] {
  return valueOptions(frag).map((o) => o.label).filter((l) => l.length > 0);
}

// ---------- input schemas (ZodRawShape for registerTool) ----------
export const schemas = {
  list_ecus: {},
  list_variants: { cbf: z.string(), ecu: z.string() },
  search: { query: z.string(), cbf: z.string().optional(), ecu: z.string().optional(), topK: z.number().int().positive().max(50).optional() },
  // F1: variant disambiguates same-qualifier domains within an ECU.
  get_domain: { cbf: z.string(), ecu: z.string().optional(), domain: z.string(), variant: z.string().optional() },
  get_fragment: { cbf: z.string(), ecu: z.string().optional(), domain: z.string(), fragment: z.string(), variant: z.string().optional() },
  suggest_for_intent: { intent: z.string(), cbf: z.string().optional(), ecu: z.string().optional() },
  decode_coding: { cbf: z.string(), ecu: z.string().optional(), domain: z.string(), hex: z.string(), variant: z.string().optional() },
};

// ---------- logic ----------
export function listEcus(lib: Library): EcuRow[] {
  return lib.listEcus().map((e) => ({ cbf: e.cbfName, ecu: e.ecuQualifier, name: e.ecuName, variants: e.variantCount, domains: e.domainCount }));
}

export function listVariants(lib: Library, a: { cbf: string; ecu: string }): string[] {
  return lib.listVariants(a.cbf, a.ecu);
}

function hitToRow(h: SearchHit): SearchRow {
  const row: SearchRow = {
    cbf: h.cbfName, ecu: h.ecuQualifier, domain: h.domainQualifier, fragment: h.fragmentQualifier,
    description: h.fragmentDescription || h.fragmentName,
    values: h.valueLabels, // already filtered for empty labels in records.ts
    bitPos: h.bitPos, bitLen: h.bitLen, unparseable: h.unparseable,
    variants: h.variantQualifiers, score: Number(h.score.toFixed(4)),
    confidence: Number(h.confidence.toFixed(4)), lowConfidence: h.lowConfidence,
    confidenceKind: "search-relevance",
  };
  if (h.enrichment?.literalMeaning) row.meaning = h.enrichment.literalMeaning;
  if (typeof h.variantCount === "number") row.variantCount = h.variantCount;
  if (h.ambiguous) row.ambiguous = h.ambiguous;
  if (h.signals) row.signals = h.signals;
  return row;
}

export async function search(lib: Library, a: { query: string; cbf?: string; ecu?: string; topK?: number }): Promise<SearchRow[]> {
  const hits = await lib.search(a.query, { cbf: a.cbf, ecu: a.ecu, topK: a.topK ?? 15 });
  return hits.map(hitToRow);
}

function cardOf(lib: Library, cbf: string, ecu: string | undefined, domain: string, variant: string | undefined, frag: CodingFragment): FragmentCard {
  // resolve the ecu qualifier for display if not given
  const ecuQ = ecu ?? lib.cbfFiles.find((f) => f.fileName === cbf)?.ecus.find((e) => e.codingDomains.some((d) => d.qualifier === domain))?.qualifier ?? "";
  const card: FragmentCard = {
    cbf, ecu: ecuQ, domain, fragment: frag.qualifier, name: frag.name, description: frag.description,
    unit: frag.presentation?.unit ?? "", bitPos: frag.bitPos, bitLen: frag.bitLen, unparseable: frag.unparseable,
    readAccessLevel: frag.readAccessLevel, writeAccessLevel: frag.writeAccessLevel,
    values: labelsOf(frag),
  };
  if (variant) card.variant = variant; // F1: record the resolved variant family when supplied
  // Thread variant for variant-aware lookup (domain qualifiers are not unique within an ECU). Curated
  // ground truth wins field-by-field over the (sometimes speculative) LLM enrichment; LLM fills the gaps.
  const enr = lib.getFragmentEnrichment(cbf, ecu, domain, frag.qualifier, variant);
  const cur = lib.getFragmentCurated(cbf, ecu, domain, frag.qualifier, variant);
  const meaning = cur?.meaning ?? enr?.literalMeaning;
  if (meaning) card.meaning = meaning;
  const glosses = (cur?.valueGlosses?.length ? cur.valueGlosses : undefined) ?? (enr?.valueGlosses?.length ? enr.valueGlosses : undefined);
  if (glosses) card.valueGlosses = glosses;
  const effect = cur?.enthusiastEffect ?? enr?.enthusiastEffect ?? undefined;
  if (effect) card.enthusiastEffect = effect;
  if (cur?.risk) card.risk = cur.risk;
  // ecuQ is best-effort resolved and can be "" if the domain couldn't be tied to an ecu; the ambiguity
  // index is keyed by cbf|ecu, so only look it up when we actually have a concrete ecu.
  if (ecuQ) {
    const amb = lib.getAmbiguity(cbf, ecuQ, frag.bitPos, frag.qualifier);
    if (amb) card.ambiguous = amb;
  }
  if (cur?.relatedFragments?.length) card.relatedFragments = cur.relatedFragments;
  if (cur?.antagonisticWith?.length) card.antagonisticWith = cur.antagonisticWith;
  if (cur?.doesNotDo) card.doesNotDo = cur.doesNotDo;
  if (cur?.commonMisconception) card.commonMisconception = cur.commonMisconception;
  return card;
}

export function getDomain(lib: Library, a: { cbf: string; ecu?: string; domain: string; variant?: string }) {
  const d = lib.getDomain(a.cbf, a.ecu, a.domain, a.variant);
  if (!d) return { error: `Domain "${a.domain}" not found in ${a.cbf}${a.ecu ? "/" + a.ecu : ""}` };
  return {
    domain: d.qualifier, name: d.name, description: d.description, dumpSize: d.dumpSize,
    fragments: d.fragments.map((f) => ({
      fragment: f.qualifier, name: f.name, description: f.description,
      bitPos: f.bitPos, bitLen: f.bitLen, unparseable: f.unparseable,
      values: labelsOf(f), // F4: consistent filtering
    })),
  };
}

export function getFragment(lib: Library, a: { cbf: string; ecu?: string; domain: string; fragment: string; variant?: string }): FragmentCard | null {
  const f = lib.getFragment(a.cbf, a.ecu, a.domain, a.fragment, a.variant);
  return f ? cardOf(lib, a.cbf, a.ecu, a.domain, a.variant, f) : null;
}

export async function suggestForIntent(lib: Library, a: { intent: string; cbf?: string; ecu?: string }) {
  const hits = await lib.search(a.intent, { cbf: a.cbf, ecu: a.ecu, topK: 8 });
  if (hits.length === 0) return { best: null, recommendedValue: null, method: "label-heuristic" as const, caveats: [] as string[], confident: false, alternatives: [] as SearchRow[], note: "No matching coding found. Try rephrasing or naming the ECU/block." };
  const top = hits[0]!;
  if (top.lowConfidence) {
    return { best: null, recommendedValue: null, method: "label-heuristic" as const, caveats: [] as string[], confident: false, alternatives: hits.map(hitToRow),
      note: "No confident match. The top candidates are weak — try naming the ECU/block or rephrasing." };
  }
  // F1: pass the hit's own variant so the returned card matches the hit's family. `variantQualifiers` may
  // be [] (a domain no variant references) → `variantQualifiers[0]` is undefined, which getFragment treats
  // as "no variant" and falls back to first-match resolution. Safe.
  const best = getFragment(lib, { cbf: top.cbfName, ecu: top.ecuQualifier, domain: top.domainQualifier, fragment: top.fragmentQualifier, variant: top.variantQualifiers[0] });
  const recommendedValue = best?.values.find((v) => ENABLE_RE.test(v) && !NEGATE_RE.test(v)) ?? null;
  // C3: surface curated caveats so "this does not achieve your goal" can be returned (e.g. fuel cut-off
  // for an "increase pops" intent). `best` is resolved within ONE family; `caveats` are family-agnostic.
  const cur = lib.getFragmentCurated(top.cbfName, top.ecuQualifier, top.domainQualifier, top.fragmentQualifier, top.variantQualifiers[0]);
  const caveats: string[] = [];
  if (cur?.doesNotDo) caveats.push(cur.doesNotDo);
  if (cur?.commonMisconception) caveats.push(cur.commonMisconception);
  return {
    best, recommendedValue, method: "label-heuristic" as const, caveats, confident: true,
    alternatives: hits.slice(1).map(hitToRow),
    note: "'best' is the top search hit; 'recommendedValue' (method: label-heuristic) is its first value label that looks like an 'enable' state — NOT a check that enabling achieves the intent. Read `caveats` and verify against the user's actual goal before advising.",
  };
}

export function decodeCoding(lib: Library, a: { cbf: string; ecu?: string; domain: string; hex: string; variant?: string }) {
  // Validate up front: bytesFromHex only checks length, so non-hex chars (parseInt → NaN → 0) would
  // silently corrupt the dump. Reject anything that isn't whitespace-separated hex digits.
  const clean = a.hex.replace(/\s+/g, "");
  if (clean.length === 0 || !/^[0-9a-fA-F]+$/.test(clean)) return { error: `Invalid hex: "${a.hex}"` };
  let bytes: Uint8Array;
  try { bytes = bytesFromHex(clean); } catch (e) { return { error: `Invalid hex: ${(e as Error).message}` }; }
  const res = lib.decode(a.cbf, a.ecu, a.domain, bytes, a.variant);
  if (!res) return { error: `Domain "${a.domain}" not found in ${a.cbf}${a.ecu ? "/" + a.ecu : ""}` };
  // F6: distinguish unparseable / under-length dump / no-match instead of collapsing to matched:null.
  return {
    values: res.map((r) => ({
      fragment: r.fragment.qualifier,
      value: r.matched?.label ?? null,
      matched: r.matched !== null,
      unparseable: r.fragment.unparseable,
      truncated: !r.fragment.unparseable && r.fragment.bitLen > 0 && r.rawBits.length < r.fragment.bitLen,
      bitPos: r.fragment.bitPos, bitLen: r.fragment.bitLen,
    })),
  };
}
