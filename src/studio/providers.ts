import { llmUsd, ttsUsd, type LlmModelId, QUALITY_LLM } from "./pricing";

export type Usage = {
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  characters: number;
  images: number;
  estimatedUsd: number;
  detail: string;
};

export type FetchLike = typeof fetch;

export type ProviderConfig = {
  mode: "mock" | "live";
  fetchImpl: FetchLike;
  faults: { llm: number };
  sleep: (ms: number) => Promise<void>;
};

const QUALITY_TOKENS: Record<string, { input: number; output: number }> = {
  research: { input: 6500, output: 2800 },
  script: { input: 9000, output: 4200 },
  "script-revision": { input: 8000, output: 3800 },
  metadata: { input: 7000, output: 1800 },
  qa: { input: 6000, output: 900 },
};

export function mockLlmUsage(kind: keyof typeof QUALITY_TOKENS | string): Usage {
  const tokens = QUALITY_TOKENS[kind] ?? { input: 4000, output: 1500 };
  return {
    provider: "anthropic",
    model: QUALITY_LLM,
    inputTokens: tokens.input,
    outputTokens: tokens.output,
    characters: 0,
    images: 0,
    estimatedUsd: round(llmUsd(QUALITY_LLM, tokens.input, tokens.output)),
    detail: "Quality-first estimate for Claude Opus 5.5. Mock mode did not call the model and did not charge this.",
  };
}

export function mockVoiceUsage(characters: number): Usage {
  return {
    provider: "elevenlabs",
    model: "eleven_multilingual_v2",
    inputTokens: 0,
    outputTokens: 0,
    characters,
    images: 0,
    estimatedUsd: round(ttsUsd(characters)),
    detail: "Quality-first estimate at $0.08 per 1,000 characters. Mock mode used a local British voice and did not charge this.",
  };
}

export function mockImageUsage(images: number): Usage {
  return {
    provider: "image",
    model: "premium-still",
    inputTokens: 0,
    outputTokens: 0,
    characters: 0,
    images,
    estimatedUsd: round(images * 0.08),
    detail: "Budget of $0.08 an image for a premium stills model. Mock mode painted original posters locally and did not charge this.",
  };
}

export function localUsage(detail: string): Usage {
  return {
    provider: "local",
    model: "none",
    inputTokens: 0,
    outputTokens: 0,
    characters: 0,
    images: 0,
    estimatedUsd: 0,
    detail,
  };
}

export async function withRetry<T>(config: ProviderConfig, label: string, fn: () => Promise<T>): Promise<{ value: T; attempts: number }> {
  let last: unknown;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      if (config.faults.llm > 0) {
        config.faults.llm -= 1;
        throw new Error(`Injected failure on ${label}.`);
      }
      const value = await fn();
      return { value, attempts: attempt };
    } catch (error) {
      last = error;
      if (attempt === 3) break;
      await config.sleep(attempt === 1 ? 50 : 100);
    }
  }
  const message = last instanceof Error ? last.message : String(last);
  throw new Error(`${label} failed after 3 attempts. ${message}`);
}

export function providerPresence() {
  return {
    anthropic: Boolean(process.env.ANTHROPIC_API_KEY),
    openai: Boolean(process.env.OPENAI_API_KEY),
    elevenlabs: Boolean(process.env.ELEVENLABS_API_KEY),
    fal: Boolean(process.env.FAL_KEY),
    tavily: Boolean(process.env.TAVILY_API_KEY),
    llmBase: Boolean(process.env.LLM_BASE_URL),
    piper: Boolean(process.env.PIPER_BIN),
  };
}

export function assertLiveCredentials() {
  const present = providerPresence();
  if (!present.anthropic && !present.openai && !present.llmBase) {
    throw new Error(
      "Live mode needs a language model. Set ANTHROPIC_API_KEY, OPENAI_API_KEY, or LLM_BASE_URL for a local OpenAI-compatible server. Mock mode needs nothing.",
    );
  }
}

type ChatResult = { text: string; usage: Usage };

export async function completeText(config: ProviderConfig, system: string, user: string, kind: string): Promise<ChatResult> {
  if (config.mode === "mock") {
    return { text: "", usage: mockLlmUsage(kind) };
  }
  const present = providerPresence();
  if (process.env.LLM_BASE_URL) {
    return openaiCompatible(config, process.env.LLM_BASE_URL, system, user, kind);
  }
  if (present.anthropic) return anthropic(config, system, user, kind);
  if (present.openai) return openaiCompatible(config, "https://api.openai.com/v1", system, user, kind);
  throw new Error("No language-model credential is configured.");
}

async function anthropic(config: ProviderConfig, system: string, user: string, kind: string): Promise<ChatResult> {
  const model = (process.env.STUDIO_LLM_MODEL || "claude-opus-5-5") as LlmModelId;
  const response = await config.fetchImpl("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY ?? "",
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: 8000,
      system,
      messages: [{ role: "user", content: user }],
    }),
  });
  if (!response.ok) throw new Error(`Anthropic returned ${response.status}.`);
  const body = (await response.json()) as {
    content?: { text?: string }[];
    usage?: { input_tokens?: number; output_tokens?: number };
  };
  const text = body.content?.map((part) => part.text ?? "").join("\n") ?? "";
  const inputTokens = body.usage?.input_tokens ?? 0;
  const outputTokens = body.usage?.output_tokens ?? 0;
  const priced = model in { "claude-opus-5-5": 1, "claude-sonnet-5-5": 1, "claude-haiku-5-5": 1 } ? (model as LlmModelId) : "claude-opus-5-5";
  return {
    text,
    usage: {
      provider: "anthropic",
      model,
      inputTokens,
      outputTokens,
      characters: 0,
      images: 0,
      estimatedUsd: round(llmUsd(priced, inputTokens, outputTokens)),
      detail: `Live call, ${kind}. Estimate from the published list price, not an invoice.`,
    },
  };
}

async function openaiCompatible(config: ProviderConfig, base: string, system: string, user: string, kind: string): Promise<ChatResult> {
  const model = process.env.STUDIO_LLM_MODEL || "gpt-4.1";
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (process.env.OPENAI_API_KEY && base.includes("openai.com")) headers.authorization = `Bearer ${process.env.OPENAI_API_KEY}`;
  if (process.env.LLM_API_KEY) headers.authorization = `Bearer ${process.env.LLM_API_KEY}`;
  const response = await config.fetchImpl(`${base.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });
  if (!response.ok) throw new Error(`Language model returned ${response.status}.`);
  const body = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  return {
    text: body.choices?.[0]?.message?.content ?? "",
    usage: {
      provider: base.includes("openai.com") ? "openai" : "openai-compatible",
      model,
      inputTokens: body.usage?.prompt_tokens ?? 0,
      outputTokens: body.usage?.completion_tokens ?? 0,
      characters: 0,
      images: 0,
      estimatedUsd: 0,
      detail: `Live call via ${base} for ${kind}. Cost is whatever that server bills. The studio does not invent a price for a local model.`,
    },
  };
}

export async function searchWeb(config: ProviderConfig, query: string): Promise<string> {
  if (config.mode === "mock" || !process.env.TAVILY_API_KEY) return "";
  const response = await config.fetchImpl("https://api.tavily.com/search", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      api_key: process.env.TAVILY_API_KEY,
      query,
      max_results: 5,
      search_depth: "advanced",
    }),
  });
  if (!response.ok) throw new Error(`Search returned ${response.status}.`);
  const body = (await response.json()) as { results?: { title?: string; url?: string; content?: string }[] };
  return (body.results ?? [])
    .map((result, index) => `${index + 1}. ${result.title ?? ""} ${result.url ?? ""}\n${result.content ?? ""}`)
    .join("\n\n");
}

export function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("The model did not return a JSON object.");
  return JSON.parse(text.slice(start, end + 1));
}

function round(n: number): number {
  return Math.round(n * 10000) / 10000;
}
