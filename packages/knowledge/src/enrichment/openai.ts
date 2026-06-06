// packages/knowledge/src/enrichment/openai.ts
import type { Enricher, EnrichmentUnit, Enrichment, EnrichProgress } from "./types";
import { ENRICHMENT_JSON_SCHEMA } from "./schema";

export const ENRICH_PROMPT_VERSION = "p2";

const SYSTEM = [
  "You are a senior Mercedes-Benz ECU variant-coding engineer.",
  "For each coding fragment you receive, produce EXACTLY one JSON result object.",
  "Rules:",
  "1. literalMeaning: SHORT English meaning (never German-only).",
  "2. synonyms.de (German), synonyms.en (English), synonyms.ru (Russian): all THREE must be",
  "   NON-EMPTY arrays of search terms (at least one term each — translate if needed; never empty).",
  "3. valueGlosses: for EVERY value label in the fragment's 'values' list, include one {value, gloss}",
  "   pair — the 'value' must echo the label exactly, 'gloss' must be a concise English explanation",
  "   (e.g. 'ISG = integrated starter-generator variant').",
  "4. enthusiastEffect: a known enthusiast effect (e.g. exhaust pop) or null if none/uncertain.",
  "5. confidence: 'high' | 'medium' | 'low'.",
  "6. uncertain: true when meaning or effect is speculative.",
  "NEVER invent meanings. When unsure: enthusiastEffect=null, confidence='low', uncertain=true.",
].join(" ");

export function buildBatchPrompt(units: EnrichmentUnit[]): { system: string; user: string } {
  const items = units.map((u, i) => ({
    i, qualifier: u.fragmentQualifier, name: u.fragmentName, description: u.fragmentDescription,
    domain: u.domainQualifier, ecu: u.ecuQualifier, values: u.valueLabels,
  }));
  return {
    system: SYSTEM,
    user: `Enrich these ${units.length} fragments. Return {"results":[...]} with one object per input in order.\n${JSON.stringify(items)}`,
  };
}

export function parseEnrichmentResponse(content: string, expected: number): Enrichment[] {
  const parsed = JSON.parse(content) as { results?: unknown[] };
  const results = parsed.results;
  if (!Array.isArray(results) || results.length !== expected) throw new Error(`expected ${expected} results, got ${Array.isArray(results) ? results.length : "none"}`);
  return results.map((r) => {
    const o = r as Partial<Enrichment> & { valueGlosses?: { value: string; gloss: string }[] };
    return {
      literalMeaning: String(o.literalMeaning ?? ""),
      synonyms: { de: o.synonyms?.de ?? [], en: o.synonyms?.en ?? [], ru: o.synonyms?.ru ?? [] },
      enthusiastEffect: o.enthusiastEffect ?? null,
      // validate the union at the boundary: a malformed model value (e.g. "very high") becomes "low".
      confidence: o.confidence === "high" || o.confidence === "medium" || o.confidence === "low" ? o.confidence : "low",
      uncertain: o.uncertain ?? true,
      source: "llm" as const,
      valueGlosses: Array.isArray(o.valueGlosses) ? o.valueGlosses : [],
    };
  });
}

export interface OpenAIEnricherOptions { apiKey: string; model?: string; batchSize?: number; fetchImpl?: typeof fetch; }

/** Live enricher. Only used by build-index --enrich; never in bun test. */
export class OpenAIEnricher implements Enricher {
  readonly id: string;
  private readonly model: string;
  private readonly batchSize: number;
  private readonly doFetch: typeof fetch;
  constructor(private readonly opts: OpenAIEnricherOptions) {
    this.model = opts.model ?? "gpt-5.5";
    this.batchSize = opts.batchSize ?? 20;
    this.doFetch = opts.fetchImpl ?? fetch;
    this.id = `openai:${this.model}:${ENRICH_PROMPT_VERSION}`;
  }

  async enrich(units: EnrichmentUnit[], onProgress?: EnrichProgress): Promise<(Enrichment | null)[]> {
    const out: Enrichment[] = [];
    for (let i = 0; i < units.length; i += this.batchSize) {
      const batch = units.slice(i, i + this.batchSize);
      const { system, user } = buildBatchPrompt(batch);
      const res = await this.doFetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${this.opts.apiKey}` },
        body: JSON.stringify({
          model: this.model,
          messages: [{ role: "system", content: system }, { role: "user", content: user }],
          response_format: {
            type: "json_schema",
            json_schema: {
              name: "enrichment_batch",
              strict: true,
              schema: ENRICHMENT_JSON_SCHEMA,
            },
          },
        }),
      });
      if (!res.ok) throw new Error(`OpenAI ${res.status}: ${await res.text()}`);
      const data = await res.json() as { choices?: { message?: { content?: string } }[] };
      const content = data.choices?.[0]?.message?.content;
      if (typeof content !== "string") throw new Error(`OpenAI response had no message content (choices=${data.choices?.length ?? 0})`);
      out.push(...parseEnrichmentResponse(content, batch.length));
      onProgress?.(Math.min(i + this.batchSize, units.length), units.length);
    }
    return out;
  }
}
