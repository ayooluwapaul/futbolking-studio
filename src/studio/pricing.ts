/** Published list prices used for estimates. Confirm before you buy. Dated 3 December 2026. */
export const PRICE_AS_OF = "2026-12-03";

export const LLM_PRICES = {
  "claude-fable-5-2": { inputPerM: 8, outputPerM: 40, label: "Claude Fable 5.2" },
  "claude-opus-5-5": { inputPerM: 4, outputPerM: 20, label: "Claude Opus 5.5" },
  "claude-sonnet-5-5": { inputPerM: 2, outputPerM: 10, label: "Claude Sonnet 5.5" },
  "claude-haiku-5-5": { inputPerM: 0.1, outputPerM: 0.5, label: "Claude Haiku 5.5" },
  "gemini-4-neon": { inputPerM: 3, outputPerM: 15, label: "Gemini 4 Neon" },
  "gpt-6.2-astra": { inputPerM: 8, outputPerM: 40, label: "GPT-6.2 Astra" },
  "local-oss": { inputPerM: 0, outputPerM: 0, label: "Local open-source model" },
} as const;

export type LlmModelId = keyof typeof LLM_PRICES;

export const TTS_PRICES = {
  eleven_quality: { perThousandChars: 0.08, label: "ElevenLabs quality model (v4 / v3 / Multilingual v2)" },
  espeak: { perThousandChars: 0, label: "Local espeak-ng mock" },
  piper: { perThousandChars: 0, label: "Local Piper" },
} as const;

export const IMAGE_PRICES = {
  "gpt-image-2.6-sunburst": { perImage: 0.2, label: "GPT Image 2.6 Sunburst, landscape poster, working estimate" },
  premium: { perImage: 0.2, label: "Premium stills model (budget rate)" },
  local: { perImage: 0, label: "Local poster painter" },
} as const;

/** grok-imagine-video-1.5, published 24 November 2026. Per second of output. */
export const GROK_VIDEO_PER_SECOND: Record<string, number> = {
  "480p": 0.08,
  "720p": 0.14,
  "1080p": 0.25,
};

export function llmUsd(model: LlmModelId, inputTokens: number, outputTokens: number): number {
  const price = LLM_PRICES[model];
  return (inputTokens / 1_000_000) * price.inputPerM + (outputTokens / 1_000_000) * price.outputPerM;
}

export function ttsUsd(chars: number, rate = TTS_PRICES.eleven_quality.perThousandChars): number {
  return (chars / 1000) * rate;
}

export function imageUsd(count: number, rate = IMAGE_PRICES["gpt-image-2.6-sunburst"].perImage): number {
  return count * rate;
}

export function videoUsd(seconds: number, resolution = "1080p"): number {
  const rate = GROK_VIDEO_PER_SECOND[resolution] ?? GROK_VIDEO_PER_SECOND["1080p"];
  return seconds * rate;
}

export function quoteLlm(model: string, inputTokens: number, outputTokens: number): number {
  if (model in LLM_PRICES) return llmUsd(model as LlmModelId, inputTokens, outputTokens);
  return 0;
}

export const QUALITY_LLM: LlmModelId = "claude-fable-5-2";
