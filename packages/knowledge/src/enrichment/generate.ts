// packages/knowledge/src/enrichment/generate.ts
import type { Enricher, EnrichmentUnit, Enrichment, EnrichProgress } from "./types";
import type { EnrichmentCache } from "./cache";
import { estimateCost } from "./cost";

export interface GenerateOptions {
  maxSpendUsd?: number;          // hard pre-call cap (sync path stops between batches)
  model?: string;
  batchSize?: number;            // units per enricher.enrich() call (default 20)
  /** Retries per failed batch before skipping it (default 4). Makes unattended overnight runs survive
   *  transient enricher errors (rate limits, network blips) instead of aborting the whole job. */
  maxRetries?: number;
  /** Base backoff in ms (default 4000); doubles each retry. Used for transient (non-timeout) failures. */
  retryBaseMs?: number;
  /** Fixed backoff in ms after a CodexTimeoutError (default 60000). A hang means codex was killed, so a
   *  short exponential retry is pointless — pause ~1 min to let the subscription's throttle ease. */
  timeoutRetryMs?: number;
  onProgress?: EnrichProgress;
  /** Non-fatal diagnostics (retries, skipped batches). The library never console.logs — the caller
   *  routes these to stderr. */
  onWarn?: (msg: string) => void;
  /** Injectable sleep seam (tests record requested delays instead of actually waiting). */
  sleepImpl?: (ms: number) => Promise<void>;
}
export interface GenerateResult { enriched: number; fromCache: number; skipped: number; failed: number; stoppedForBudget: boolean; }

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Enrich only units missing from the committed cache; checkpoint after each batch; honor maxSpend.
 *  Resilient: a batch that errors is retried with exponential backoff, and on persistent failure it is
 *  SKIPPED (counted in `failed`) rather than aborting the run — the committed cache makes a later re-run
 *  pick up exactly the units that didn't make it. */
export async function generateEnrichments(units: EnrichmentUnit[], enricher: Enricher, cache: EnrichmentCache, opts: GenerateOptions): Promise<GenerateResult> {
  const batchSize = opts.batchSize ?? 20;
  const model = opts.model ?? "gpt-5.5";
  const maxRetries = opts.maxRetries ?? 4;
  const retryBaseMs = opts.retryBaseMs ?? 4000;
  const timeoutRetryMs = opts.timeoutRetryMs ?? 60_000;
  const sleepFn = opts.sleepImpl ?? sleep;
  const missing = units.filter((u) => !cache.has(u.contentHash));
  const fromCache = units.length - missing.length;
  let enriched = 0, skipped = 0, failed = 0, stoppedForBudget = false;

  for (let i = 0; i < missing.length; i += batchSize) {
    if (opts.maxSpendUsd !== undefined) {
      // Conservative PRE-batch gate: projects cost through the end of the next batch. The input-token
      // term is an approximation (it re-derives request count over cumulative units), but output
      // dominates ~96% of cost, so the cap never under-estimates enough to overspend a batch.
      const projected = estimateCost({ units: enriched + Math.min(batchSize, missing.length - i), model });
      if (projected.usd > opts.maxSpendUsd) { stoppedForBudget = true; break; }
    }
    const batch = missing.slice(i, i + batchSize);

    // Retry the batch with exponential backoff; skip it (don't abort) if it keeps failing.
    let results: (Enrichment | null)[] | undefined;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try { results = await enricher.enrich(batch); break; }
      catch (e) {
        const err = e as Error;
        const isTimeout = err.name === "CodexTimeoutError";
        if (attempt === maxRetries) {
          opts.onWarn?.(`batch @${i} failed after ${maxRetries + 1} attempts — skipping ${batch.length} units (a re-run will retry them): ${err.message}`);
        } else {
          // A hang (timeout) means codex was killed → back off a fixed ~1 min; transient errors get the
          // quick exponential retry.
          const delay = isTimeout ? timeoutRetryMs : retryBaseMs * 2 ** attempt;
          opts.onWarn?.(isTimeout
            ? `batch @${i} TIMED OUT (attempt ${attempt + 1}/${maxRetries + 1}); codex killed, retrying in ${Math.round(delay / 1000)}s`
            : `batch @${i} attempt ${attempt + 1}/${maxRetries + 1} failed (${err.message}); retrying in ${Math.round(delay / 1000)}s`);
          await sleepFn(delay);
        }
      }
    }
    if (!results) { failed += batch.length; continue; } // persistent failure → skip, keep going

    const got = results;
    batch.forEach((u, j) => {
      const r = got[j];
      if (r) { cache.set(u.contentHash, r); enriched++; } else { skipped++; }
    });
    await cache.save();                       // checkpoint: each batch persisted immediately
    opts.onProgress?.(enriched + skipped + failed, missing.length);
  }
  return { enriched, fromCache, skipped, failed, stoppedForBudget };
}
