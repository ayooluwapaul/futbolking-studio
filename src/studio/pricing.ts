/** Published list prices used for estimates. Confirm before you buy. Dated 2 December 2026. */
export const PRICE_AS_OF = "2026-12-02";

export const LLM_PRICES = {
  "claude-opus-5-5": { inputPerM: 4, outputPerM: 20, label: "Claude Opus 5.5" },
  "claude-sonnet-5-5": { inputPerM: 2, outputPerM: 10, label: "Claude Sonnet 5.5" },
  "claude-haiku-5-5": { inputPerM: 0.1, outputPerM: 0.5, label: "Claude Haiku 5.5" },
  "local-oss": { inputPerM: 0, outputPerM: 0, label: "Local open-source model" },
} as const;

export type LlmModelId = keyof typeof LLM_PRICES;

export const TTS_PRICES = {
  eleven_quality: { perThousandChars: 0.08, label: "ElevenLabs quality model (v3 / v4 / Multilingual v2)" },
  espeak: { perThousandChars: 0, label: "Local espeak-ng mock" },
  piper: { perThousandChars: 0, label: "Local Piper" },
} as const;

export const IMAGE_PRICES = {
  premium: { perImage: 0.08, label: "Premium stills model (budget rate)" },
  local: { perImage: 0, label: "Local poster painter" },
} as const;

export function llmUsd(model: LlmModelId, inputTokens: number, outputTokens: number): number {
  const price = LLM_PRICES[model];
  return (inputTokens / 1_000_000) * price.inputPerM + (outputTokens / 1_000_000) * price.outputPerM;
}

export function ttsUsd(chars: number, rate = TTS_PRICES.eleven_quality.perThousandChars): number {
  return (chars / 1000) * rate;
}

export function imageUsd(count: number, rate = IMAGE_PRICES.premium.perImage): number {
  return count * rate;
}

export const QUALITY_LLM: LlmModelId = "claude-opus-5-5";
