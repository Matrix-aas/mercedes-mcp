// packages/knowledge/src/enrichment/cost.ts
export const PRICES: Record<string, { inPerM: number; outPerM: number }> = {
  "gpt-5.5": { inPerM: 5, outPerM: 30 },
  "gpt-5.4": { inPerM: 2.5, outPerM: 15 },
};

const SYS_PROMPT_TOK = 700;     // amortized per request
const UNITS_PER_REQUEST = 20;
const INPUT_TOK_PER_UNIT = 60;  // measured median ~44, round up

export interface CostInput { units: number; model: string; outTokPerUnit?: number; batched?: boolean; }
export interface CostEstimate { usd: number; inputTok: number; outputTok: number; requests: number; }

export function estimateCost({ units, model, outTokPerUnit = 350, batched = false }: CostInput): CostEstimate {
  const price = PRICES[model] ?? PRICES["gpt-5.5"]!;
  const requests = Math.ceil(units / UNITS_PER_REQUEST);
  const inputTok = requests * SYS_PROMPT_TOK + units * INPUT_TOK_PER_UNIT;
  const outputTok = units * outTokPerUnit;
  const mult = batched ? 0.5 : 1;
  const usd = ((inputTok / 1e6) * price.inPerM + (outputTok / 1e6) * price.outPerM) * mult;
  return { usd: Number(usd.toFixed(4)), inputTok, outputTok, requests };
}
