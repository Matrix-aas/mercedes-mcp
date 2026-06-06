// packages/knowledge/src/enrichment/schema.ts
// Shared JSON Schema for the batch enrichment response.
// Used by:
//  - OpenAIEnricher: response_format: { type: "json_schema", json_schema: {...} }
//  - CodexEnricher: --output-schema <tempFile>

export const ENRICHMENT_JSON_SCHEMA = {
  type: "object",
  properties: {
    results: {
      type: "array",
      items: {
        type: "object",
        required: [
          "literalMeaning",
          "synonyms",
          "valueGlosses",
          "enthusiastEffect",
          "confidence",
          "uncertain",
        ],
        properties: {
          literalMeaning: {
            type: "string",
            description: "Short English literal meaning of this coding fragment.",
          },
          synonyms: {
            type: "object",
            required: ["de", "en", "ru"],
            properties: {
              de: { type: "array", items: { type: "string" } },
              en: { type: "array", items: { type: "string" } },
              ru: { type: "array", items: { type: "string" } },
            },
            additionalProperties: false,
          },
          valueGlosses: {
            type: "array",
            description: "One concise gloss per selectable value label sent in the input.",
            items: {
              type: "object",
              required: ["value", "gloss"],
              properties: {
                value: { type: "string" },
                gloss: { type: "string" },
              },
              additionalProperties: false,
            },
          },
          enthusiastEffect: {
            // Nullable via the type-array form. `oneOf`/`anyOf` are REJECTED by structured outputs
            // (codex `--output-schema` and OpenAI strict json_schema) — keep it as type:[...] .
            type: ["string", "null"],
            description: "Well-known enthusiast effect (e.g. exhaust pop), or null if none/uncertain.",
          },
          confidence: {
            type: "string",
            enum: ["high", "medium", "low"],
          },
          uncertain: { type: "boolean" },
        },
        additionalProperties: false,
      },
    },
  },
  required: ["results"],
  additionalProperties: false,
} as const;

export type EnrichmentJsonSchema = typeof ENRICHMENT_JSON_SCHEMA;
