// packages/knowledge/src/lexical-index.ts
import MiniSearch from "minisearch";
import type { ScoredId } from "./vector-store";

export interface LexicalDoc { id: string; indexText: string; }

// English function words (plus the enum-state noise "on"/"off") that carry no coding meaning and
// otherwise create spurious lexical hits — e.g. a natural-language query's "on" matching the token
// "on" split out of "Country_ON" in country-coding value labels, which floated unrelated fragments to
// the top and (via the lexical-presence signal) falsely marked them confident. German content words and
// negations ("nicht"/"kein") are deliberately NOT included — they are load-bearing in the data.
const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "been", "by", "for", "from", "has", "have", "how", "i",
  "in", "into", "is", "it", "its", "me", "my", "of", "on", "off", "or", "that", "the", "their", "them",
  "then", "there", "they", "this", "to", "was", "we", "were", "what", "when", "where", "which", "will",
  "with", "would", "you", "your",
]);

function processTerm(term: string): string | null {
  const t = term.toLowerCase();
  return STOPWORDS.has(t) ? null : t; // null → dropped from both indexing and querying
}

export class LexicalIndex {
  private mini: MiniSearch<LexicalDoc>;
  constructor(docs: LexicalDoc[]) {
    // processTerm applies to BOTH indexing and search tokenization, so stopwords never enter the index
    // and never match at query time.
    this.mini = new MiniSearch<LexicalDoc>({ fields: ["indexText"], storeFields: [], idField: "id", processTerm });
    this.mini.addAll(docs);
  }
  /** `exact: true` disables fuzzy + prefix matching, so only literal token matches count. Used to drive
   *  the confidence signal: a fuzzy/typo near-match must never look like a confident lexical hit. */
  search(query: string, topK: number, allowedIds?: Set<string>, exact = false): ScoredId[] {
    const opts: Record<string, unknown> = exact ? { combineWith: "OR" } : { fuzzy: 0.2, prefix: true, combineWith: "OR" };
    if (allowedIds) opts.filter = (r: { id: unknown }) => allowedIds.has(String(r.id)); // scope BEFORE ranking
    return this.mini
      .search(query, opts)
      .slice(0, topK)
      .map((r) => ({ id: String(r.id), score: r.score }));
  }
}
