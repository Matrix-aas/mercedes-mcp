// packages/knowledge/src/enrichment/progress.ts
// Pure progress/ETA formatting for the enrichment run. Time is injected (caller passes Date.now()),
// so this is fully deterministic and unit-testable offline.

/** Compact human duration: "45s", "10m", "1h02m". Rounds to whole seconds/minutes. */
export function formatDuration(secs: number): string {
  const s = Math.max(0, Math.round(secs));
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return `${h}h${String(mm).padStart(2, "0")}m`;
}

/** Tracks enrichment progress across batches and renders a per-tick status line with the duration of
 *  the batch just finished and a smoothed ETA. ETA uses a moving window of the last few batches so a
 *  single slow/fast batch doesn't whipsaw the estimate.
 *  The rate is computed over all `done` units (enriched + any skipped/failed), so the ETA is an
 *  approximation — a run with many zero-cost skips or slow failed batches will skew it slightly. */
export class EnrichProgressReporter {
  private lastMs: number;
  private lastDone = 0;
  /** Recent (secs, units) batches; the moving window the ETA rate is computed from. */
  private readonly recent: { secs: number; units: number }[] = [];
  private static readonly WINDOW = 5;

  constructor(private readonly startMs: number) {
    this.lastMs = startMs;
  }

  /** Record progress (done/total of the to-enrich set) at time `nowMs`; return the status line. */
  tick(done: number, total: number, nowMs: number): string {
    const batchSecs = (nowMs - this.lastMs) / 1000;
    const batchUnits = done - this.lastDone;
    this.lastMs = nowMs;
    this.lastDone = done;
    if (batchUnits > 0) {
      this.recent.push({ secs: batchSecs, units: batchUnits });
      if (this.recent.length > EnrichProgressReporter.WINDOW) this.recent.shift();
    }

    const remaining = Math.max(0, total - done);
    const pct = total > 0 ? Math.round((done / total) * 100) : 100;
    const elapsedSecs = (nowMs - this.startMs) / 1000;

    const winSecs = this.recent.reduce((a, b) => a + b.secs, 0);
    const winUnits = this.recent.reduce((a, b) => a + b.units, 0);
    const secsPerUnit = winUnits > 0 ? winSecs / winUnits : 0;
    const etaSecs = secsPerUnit * remaining;

    // Batch duration stays in raw seconds (directly comparable batch-to-batch, matching the existing
    // log style) so a slow outlier is obvious; ETA/elapsed use the coarse human format.
    return `${done}/${total} (${pct}%) · batch ${Math.round(batchSecs)}s/${batchUnits}u · ` +
      `ETA ~${formatDuration(etaSecs)} · left ${remaining}u · elapsed ${formatDuration(elapsedSecs)}`;
  }
}
