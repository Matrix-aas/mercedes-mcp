// packages/knowledge/tests/enrichment/cost.test.ts
import { expect, test } from "bun:test";
import { estimateCost, PRICES } from "../../src/enrichment/cost";

test("estimateCost is output-dominated and halves under batch", () => {
  const sync = estimateCost({ units: 1000, model: "gpt-5.5", outTokPerUnit: 350, batched: false });
  // 1000*350=350k out * $30/1M = $10.5 + small input
  expect(sync.usd).toBeGreaterThan(10);
  expect(sync.usd).toBeLessThan(13);
  const batch = estimateCost({ units: 1000, model: "gpt-5.5", outTokPerUnit: 350, batched: true });
  expect(batch.usd).toBeLessThan(sync.usd * 0.6); // ~half
  expect(PRICES["gpt-5.5"]!.outPerM).toBe(30);
});
