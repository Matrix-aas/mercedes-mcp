// packages/knowledge/tests/enrichment/progress.test.ts
import { expect, test } from "bun:test";
import { EnrichProgressReporter, formatDuration } from "../../src/enrichment/progress";

test("formatDuration renders seconds, minutes and hours compactly", () => {
  expect(formatDuration(0)).toBe("0s");
  expect(formatDuration(45)).toBe("45s");
  expect(formatDuration(59)).toBe("59s");
  expect(formatDuration(320)).toBe("5m");
  expect(formatDuration(600)).toBe("10m");
  expect(formatDuration(3720)).toBe("1h02m");
  expect(formatDuration(7200)).toBe("2h00m");
});

test("tick reports done/total, per-batch duration, remaining and an ETA", () => {
  const r = new EnrichProgressReporter(1_000_000);
  // 20 of 100 units done, 80s after start.
  const line = r.tick(20, 100, 1_000_000 + 80_000);
  expect(line).toContain("20/100");
  expect(line).toContain("(20%)");
  expect(line).toContain("batch 80s");     // this batch took 80s
  expect(line).toContain("20u");           // for 20 units
  expect(line).toContain("left 80u");      // 80 units remaining
  // recent rate = 80s/20u = 4s/u → eta = 4 * 80 = 320s = "5m"
  expect(line).toContain("ETA ~5m");
});

test("ETA smooths over recent batches, not just the last one", () => {
  const r = new EnrichProgressReporter(0);
  r.tick(10, 110, 10_000);                 // batch 1: 10s / 10u
  const line = r.tick(20, 110, 40_000);    // batch 2: 30s / 10u
  expect(line).toContain("batch 30s");
  // smoothed rate = (10+30)s / (10+10)u = 2s/u → eta = 2 * 90 = 180s = "3m"
  // (last-batch-only would be 3s/u → 270s → "5m"; this proves the moving window is used)
  expect(line).toContain("ETA ~3m");
});

test("at completion ETA and remaining are zero", () => {
  const r = new EnrichProgressReporter(0);
  const line = r.tick(50, 50, 5_000);
  expect(line).toContain("50/50");
  expect(line).toContain("(100%)");
  expect(line).toContain("left 0u");
  expect(line).toContain("ETA ~0s");
});
