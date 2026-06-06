// scripts/enrich-pilot.ts
// Manual MED177 enrichment pilot. Default provider = Codex (ChatGPT subscription; NO API key needed).
// NEVER run in bun test. Usage: bun scripts/enrich-pilot.ts [--limit N] [--provider codex|openai]
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseCbf } from "@mercedes-mcp/cbf-core";
import { buildRecords, buildEnrichmentUnits, generateEnrichments, EnrichmentCache, OpenAIEnricher, CodexEnricher } from "@mercedes-mcp/knowledge";
import type { Enricher } from "@mercedes-mcp/knowledge";

const root = resolve(import.meta.dir, "..");
const argv = process.argv;
const arg = (flag: string) => argv.find((_a, i) => argv[i - 1] === flag);
const limit = Number(arg("--limit") ?? "999"); // default: all groundable MED177 units
const provider = arg("--provider") === "openai" ? "openai" : "codex";

const cbfDir = join(root, "cbf");
const file = parseCbf(new Uint8Array(await readFile(join(cbfDir, "MED177.cbf"))), "MED177.cbf");
const { units, skipped } = buildEnrichmentUnits(buildRecords([file]));
const sample = units.slice(0, limit);
console.error(`MED177: ${units.length} groundable units (${skipped} skipped). provider=${provider}. Enriching first ${sample.length}.`);

let enricher: Enricher;
if (provider === "openai") {
  const key = process.env.OPENAI_API_KEY;
  if (!key) { console.error("OPENAI_API_KEY missing (needed only for --provider openai)"); process.exit(2); }
  enricher = new OpenAIEnricher({ apiKey: key, model: "gpt-5.5" });
} else {
  enricher = new CodexEnricher({ model: "gpt-5.5" }); // ChatGPT subscription — free, no key, no cost cap
}

const cache = await EnrichmentCache.open(join(root, "packages/knowledge/data/enrichment.json"), enricher.id);
// No maxSpendUsd: the codex subscription is free; --limit bounds the openai path.
await generateEnrichments(sample, enricher, cache, { onProgress: (d, t) => console.error(`  ${d}/${t} (${Math.round((d / Math.max(1, t)) * 100)}%)`) });
await cache.save();
for (const u of sample.slice(0, 5)) console.error(JSON.stringify({ q: u.fragmentQualifier, e: cache.get(u.contentHash) }, null, 2));
console.error(`Cache (${cache.size} entries, id=${enricher.id}) updated. Review, then \`git add packages/knowledge/data/enrichment.json\`.`);
