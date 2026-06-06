// Manual, opt-in smoke check for the REAL multilingual embedder (e5 via @huggingface/transformers).
//
// This is NOT a test — `bun test` never runs it, so the test suite stays offline/instant.
// Run it deliberately when you want to validate cross-lingual retrieval quality or measure speed:
//
//   bun run packages/knowledge/scripts/embed-smoke.ts            # embed MED177, RU query -> Sound_Design
//   bun run packages/knowledge/scripts/embed-smoke.ts --limit 5  # tiny: just time model load + 5 texts
//   bun run packages/knowledge/scripts/embed-smoke.ts --timeout 120
//
// It is self-bounded: a hard timeout exits the process so it can never hang the machine.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseCbf } from "@mercedes-mcp/cbf-core";
import { buildRecords } from "../src/records";
import { TransformersEmbedder } from "../src/embedder";
import { VectorStore } from "../src/vector-store";

function arg(name: string, dflt: number): number {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? Number(process.argv[i + 1]) : dflt;
}

const LIMIT = arg("limit", 0); // 0 = all MED177 records
const TIMEOUT_S = arg("timeout", 180);

const hardStop = setTimeout(() => {
  console.error(`\n[embed-smoke] hard timeout after ${TIMEOUT_S}s — exiting so the machine is never tied up.`);
  process.exit(2);
}, TIMEOUT_S * 1000);

async function main() {
  const cbfPath = resolve(import.meta.dir, "../../../cbf/MED177.cbf");
  const cbf = parseCbf(new Uint8Array(readFileSync(cbfPath)), "MED177.cbf");
  let records = buildRecords([cbf]);
  if (LIMIT > 0) {
    // keep the Sound_Design record in the sample so the cross-lingual assertion is meaningful
    const sd = records.find((r) => r.fragmentQualifier === "Sound_Design");
    records = records.slice(0, LIMIT);
    if (sd && !records.includes(sd)) records[records.length - 1] = sd;
  }
  console.log(`[embed-smoke] embedding ${records.length} MED177 records (q8, batched)…`);

  // Pin the model cache to the repo's `.models/` (same place build-index uses) so we don't download twice.
  const modelCacheDir = resolve(import.meta.dir, "../../../.models");
  const embedder = new TransformersEmbedder({ modelCacheDir });
  console.log(`[embed-smoke] embedder id: ${embedder.id}; modelDir: ${modelCacheDir}`);

  const tLoad = performance.now();
  let firstBatch = true;
  const vecs = await embedder.embed(records.map((r) => r.indexText), "passage", (done, total) => {
    if (firstBatch) { console.log(`[embed-smoke] model loaded + first batch in ${((performance.now() - tLoad) / 1000).toFixed(1)}s`); firstBatch = false; }
    process.stdout.write(`\r[embed-smoke] embedded ${done}/${total}   `);
  });
  const elapsed = (performance.now() - tLoad) / 1000;
  console.log(`\n[embed-smoke] embedded ${records.length} passages in ${elapsed.toFixed(1)}s (${(elapsed / records.length * 1000).toFixed(0)} ms/text)`);

  const store = new VectorStore(embedder.dimension);
  records.forEach((r, i) => store.add(r.id, vecs[i]!));

  for (const query of ["отстрелы выхлоп звук двигателя", "exhaust pops sound", "Soundgenerator"]) {
    const [q] = await embedder.embed([query], "query");
    const top = store.search(q!, 5);
    console.log(`\n[query] ${query}`);
    for (const hit of top) {
      const r = records.find((x) => x.id === hit.id)!;
      console.log(`  ${hit.score.toFixed(3)}  ${r.fragmentQualifier}  (${r.domainQualifier})`);
    }
  }

  const sd = records.find((r) => r.fragmentQualifier === "Sound_Design");
  if (sd) {
    const [q] = await embedder.embed(["отстрелы выхлоп звук двигателя"], "query");
    const top20 = store.search(q!, 20).map((h) => h.id);
    const rank = top20.indexOf(sd.id);
    console.log(`\n[result] Sound_Design rank for RU query: ${rank >= 0 ? `#${rank + 1}` : "NOT in top 20"}`);
  }
  clearTimeout(hardStop);
}

main().catch((e) => { console.error(e); clearTimeout(hardStop); process.exit(1); });
