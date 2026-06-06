// packages/knowledge/src/library.ts
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseCbf, type CbfFile, type CodingFragment, type CodingDomain, decodeCoding, type DecodeResult } from "@mercedes-mcp/cbf-core";
import { buildRecords, type FragmentRecord } from "./records";
import { type Embedder, type ProgressFn } from "./embedder";
import { VectorStore } from "./vector-store";
import { LexicalIndex } from "./lexical-index";
import { reciprocalRankFusion } from "./fusion";
import { EmbeddingCache } from "./cache";
import { Glossary } from "./enrichment/glossary";
import { EnrichmentCache } from "./enrichment/cache";
import { attachOverlay } from "./enrichment/overlay";
import { CURATED_ENTRIES } from "./enrichment/glossary-data";
import type { CuratedEntry } from "./enrichment/types";
import { computeConfidence, type ConfidenceSignals } from "./confidence";
import { collapseHits } from "./collapse";
import { buildAmbiguityIndex, lookupAmbiguity, type AmbiguityIndex, type Ambiguity } from "./ambiguity";
import { contentHashOf } from "./enrichment/units";
import type { Enrichment } from "./enrichment/types";
import { ENRICH_PROMPT_VERSION } from "./enrichment/openai";

export interface LoadOptions {
  embedder: Embedder;
  cacheDir: string;
  /** When false, never embed at load time: throw if any record text is missing from the cache.
   *  Lets the server start from cache instantly without ever surprise-loading the model. Default true. */
  buildIfMissing?: boolean;
  /** Reports embedding progress (texts done / total) while building missing vectors. */
  onProgress?: ProgressFn;
  /** Curated overlay entries. Defaults to the committed CURATED_ENTRIES; pass [] to disable. */
  glossaryEntries?: CuratedEntry[];
  /** Path to the committed write-once enrichment cache JSON. Defaults to the package data file. */
  enrichmentFile?: string;
  /** Enricher id whose entries to load from the cache.
   *  Default: the current active id `codex:gpt-5.5:${ENRICH_PROMPT_VERSION}`.
   *  C1: callers (stdio.ts, http.ts, cli.ts) must pass the active id explicitly so the loaded
   *  cache matches what the enricher wrote. */
  enricherId?: string;
}
export interface SearchOptions { cbf?: string; ecu?: string; topK?: number; }
export type SearchHit = FragmentRecord & { score: number; confidence: number; lowConfidence: boolean; signals?: ConfidenceSignals; variantCount?: number; ambiguous?: Ambiguity };
export interface EcuSummary { cbfName: string; ecuQualifier: string; ecuName: string; variantCount: number; domainCount: number; }

const CONFIDENCE_FLOOR = 0.45; // below this, a hit is flagged lowConfidence. Tuned on MED177 (e5).

export class Library {
  private constructor(
    private readonly files: CbfFile[],
    private readonly records: FragmentRecord[],
    private readonly byId: Map<string, FragmentRecord>,
    private readonly lexical: LexicalIndex,
    private readonly vectors: VectorStore,
    private readonly embedder: Embedder,
    private readonly ambiguity: AmbiguityIndex,
  ) {}

  static async load(cbfDir: string, opts: LoadOptions): Promise<Library> {
    const names = (await readdir(cbfDir)).filter((f) => f.toLowerCase().endsWith(".cbf"));
    const files: CbfFile[] = [];
    for (const name of names.sort()) {
      const bytes = new Uint8Array(await readFile(join(cbfDir, name)));
      files.push(parseCbf(bytes, name));
    }
    const records = buildRecords(files);
    const byId = new Map(records.map((r) => [r.id, r]));
    const ambiguity = buildAmbiguityIndex(records);

    // Attach the overlay (offline). Curated ground truth is always on; the committed LLM enrichment cache
    // is loaded ONLY when the caller explicitly passes `enrichmentFile` (serve / build-index / dev CLI).
    // Callers that omit it (the test suite) get curated-only, so tests stay deterministic regardless of
    // what an enrichment run has written to packages/knowledge/data/enrichment.json.
    const glossary = new Glossary(opts.glossaryEntries ?? CURATED_ENTRIES);
    const enricherId = opts.enricherId ?? `codex:gpt-5.5:${ENRICH_PROMPT_VERSION}`;
    const enrCache = opts.enrichmentFile
      ? await EnrichmentCache.open(opts.enrichmentFile, enricherId)
      : EnrichmentCache.empty(enricherId);
    attachOverlay(records, glossary, enrCache);

    // embeddings (cache-backed, batch the misses)
    const cache = await EmbeddingCache.open(opts.cacheDir, opts.embedder.id);
    // dedupe by enrichedIndexText (records can share identical text → one embed, one cache key)
    const missingTexts = [...new Set(records.map((r) => r.enrichedIndexText).filter((t) => !cache.get(t)))];
    if (missingTexts.length > 0) {
      if (opts.buildIfMissing === false) {
        throw new Error(
          `Embedding index not built: ${missingTexts.length} record texts are not in the cache for embedder "${opts.embedder.id}". ` +
          `Run the build-index command first (mercedes-mcp build-index).`,
        );
      }
      const fresh = await opts.embedder.embed(missingTexts, "passage", opts.onProgress);
      missingTexts.forEach((t, i) => cache.set(t, fresh[i]!));
      await cache.save();
    }
    const vectors = new VectorStore(opts.embedder.dimension);
    // Invariant: `missingTexts` is unique(record enrichedIndexTexts) minus already-cached, and all of
    // them were just set, so the cache is total over every record's enrichedIndexText — `get(...)!` is never undefined.
    for (const r of records) vectors.add(r.id, cache.get(r.enrichedIndexText)!);

    const lexical = new LexicalIndex(records.map((r) => ({ id: r.id, indexText: r.enrichedIndexText })));
    return new Library(files, records, byId, lexical, vectors, opts.embedder, ambiguity);
  }

  async search(query: string, opts: SearchOptions = {}): Promise<SearchHit[]> {
    // An empty/whitespace query has no signal: lexical returns nothing and the embedder produces a
    // degenerate vector that would surface arbitrary records all tied at score 0. Return [] instead
    // of presenting meaningless "hits" (the Phase 3 MCP server passes user input straight through).
    if (!query.trim()) return [];
    const topK = opts.topK ?? 15;
    const pool = topK * 4; // over-fetch from each ranker so RRF has depth before truncating to topK
    // Scope BEFORE ranking so topK is filled from in-scope candidates (not filtered post-hoc, which
    // could drop all in-scope hits out of the pool and silently return fewer than topK).
    let allowed: Set<string> | undefined;
    if (opts.cbf || opts.ecu) {
      allowed = new Set(
        this.records
          .filter((r) => (!opts.cbf || r.cbfName === opts.cbf) && (!opts.ecu || r.ecuQualifier === opts.ecu))
          .map((r) => r.id),
      );
    }
    const lex = this.lexical.search(query, pool, allowed);
    // Exact (non-fuzzy) lexical hits drive the confidence floor: a real query shares literal terms with
    // its target, whereas gibberish only fuzzy-matches. Using the fuzzy list here would let nonsense
    // queries look "confident" (a fuzzy near-match on an enriched fragment). Ranking still uses `lex`.
    const lexExact = this.lexical.search(query, pool, allowed, true);
    const [qVec] = await this.embedder.embed([query], "query");
    const vec = this.vectors.search(qVec!, pool, allowed);
    const fused = reciprocalRankFusion([lex, vec], 60);
    const hits: SearchHit[] = [];
    for (const { id, score } of fused) {
      const rec = this.byId.get(id);
      if (!rec) continue;
      const { value: confidence, signals } = computeConfidence(id, lexExact, vec, fused, (hid) => this.byId.get(hid)?.fragmentQualifier ?? hid);
      hits.push({ ...rec, score, confidence, lowConfidence: confidence < CONFIDENCE_FLOOR, signals });
    }
    // C1: collapse per-variant duplicates (one row per fragment, families unioned) BEFORE truncating, so
    // topK counts distinct fragments. The fused pool is bounded by `pool = topK*4` per ranker, so walking
    // it all is cheap. Records/index/vectors/cache untouched — this is presentation only.
    const collapsed = collapseHits(hits).slice(0, topK);
    for (const h of collapsed) {
      const amb = this.getAmbiguity(h.cbfName, h.ecuQualifier, h.bitPos, h.fragmentQualifier);
      if (amb) h.ambiguous = amb;
    }
    return collapsed;
  }

  listEcus(): EcuSummary[] {
    const out: EcuSummary[] = [];
    for (const cbf of this.files) for (const ecu of cbf.ecus)
      out.push({ cbfName: cbf.fileName, ecuQualifier: ecu.qualifier, ecuName: ecu.name, variantCount: ecu.variants.length, domainCount: ecu.codingDomains.length });
    return out;
  }

  listVariants(cbfName: string, ecuQualifier: string): string[] {
    const ecu = this.findEcu(cbfName, ecuQualifier);
    return ecu ? ecu.variants.map((v) => v.qualifier) : [];
  }

  // Domain qualifiers are NOT unique within an ECU — the global pool can hold several domains with
  // the same qualifier, one per variant family, each with a different fragment set. When a
  // `variantQualifier` is given, resolve precisely via that variant's `domainRefs` (indices into
  // `ecu.codingDomains`); otherwise (or if the variant has no matching domain) fall back to first-match.
  getDomain(cbfName: string, ecuQualifier: string | undefined, domainQualifier: string, variantQualifier?: string): CodingDomain | undefined {
    const cbf = this.files.find((f) => f.fileName === cbfName);
    if (!cbf) return undefined;
    for (const ecu of cbf.ecus) {
      if (ecuQualifier && ecu.qualifier !== ecuQualifier) continue;
      if (variantQualifier) {
        const v = ecu.variants.find((vv) => vv.qualifier === variantQualifier);
        if (v) for (const idx of v.domainRefs) {
          const d = ecu.codingDomains[idx];
          if (d && d.qualifier === domainQualifier) return d; // precise: this variant's instance
        }
        // variant named but no matching domain in it → fall through to first-match
      }
      const d = ecu.codingDomains.find((dd) => dd.qualifier === domainQualifier);
      if (d) return d;
    }
    return undefined;
  }

  getFragment(cbfName: string, ecuQualifier: string | undefined, domainQualifier: string, fragmentQualifier: string, variantQualifier?: string): CodingFragment | undefined {
    return this.getDomain(cbfName, ecuQualifier, domainQualifier, variantQualifier)?.fragments.find((fr) => fr.qualifier === fragmentQualifier);
  }

  /** Resolve the FragmentRecord for a specific fragment (variant-aware, same path as getFragment).
   *  Domain qualifiers are NOT unique within an ECU — always pass variant when available.
   *  byId is keyed by a record id that includes domainIndex (not cheaply reconstructable), so we scan
   *  records for the one matching cbf/ecu/domain/fragment with the same value-content hash. */
  private resolveRecord(cbfName: string, ecuQualifier: string | undefined, domainQualifier: string, fragmentQualifier: string, variantQualifier?: string): FragmentRecord | undefined {
    const frag = this.getFragment(cbfName, ecuQualifier, domainQualifier, fragmentQualifier, variantQualifier);
    if (!frag) return undefined;
    const valueLabels = frag.subfragments.map((sf) => sf.label).filter((l) => l.length > 0);
    const hash = contentHashOf(frag.qualifier, valueLabels);
    return this.records.find((r) =>
      r.cbfName === cbfName &&
      (ecuQualifier === undefined || r.ecuQualifier === ecuQualifier) &&
      r.domainQualifier === domainQualifier &&
      r.fragmentQualifier === fragmentQualifier &&
      contentHashOf(r.fragmentQualifier, r.valueLabels) === hash
    );
  }

  /** Variant-aware enrichment for a specific fragment. */
  getFragmentEnrichment(cbfName: string, ecuQualifier: string | undefined, domainQualifier: string, fragmentQualifier: string, variantQualifier?: string): Enrichment | undefined {
    return this.resolveRecord(cbfName, ecuQualifier, domainQualifier, fragmentQualifier, variantQualifier)?.enrichment;
  }

  /** Variant-aware curated overlay entry for a specific fragment. */
  getFragmentCurated(cbfName: string, ecuQualifier: string | undefined, domainQualifier: string, fragmentQualifier: string, variantQualifier?: string): CuratedEntry | undefined {
    return this.resolveRecord(cbfName, ecuQualifier, domainQualifier, fragmentQualifier, variantQualifier)?.curated;
  }

  /** Structural ambiguity for a fragment (shares its bit with other qualifiers, or varies by variant). */
  getAmbiguity(cbfName: string, ecuQualifier: string, bitPos: number, fragmentQualifier: string): Ambiguity | undefined {
    return lookupAmbiguity(this.ambiguity, cbfName, ecuQualifier, bitPos, fragmentQualifier);
  }

  decode(cbfName: string, ecuQualifier: string | undefined, domainQualifier: string, codingBytes: Uint8Array, variantQualifier?: string): DecodeResult[] | undefined {
    const d = this.getDomain(cbfName, ecuQualifier, domainQualifier, variantQualifier);
    return d ? decodeCoding(d, codingBytes) : undefined;
  }

  get cbfFiles(): readonly CbfFile[] { return this.files; }

  private findEcu(cbfName: string, ecuQualifier: string) {
    return this.files.find((f) => f.fileName === cbfName)?.ecus.find((e) => e.qualifier === ecuQualifier);
  }
}
