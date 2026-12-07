import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { Agent, fetch as undiciFetch } from "undici";
import { deskModel, imageModel, modelVendor, videoModel } from "./models";
import { imageUsd, quoteLlm, ttsUsd, videoUsd } from "./pricing";

export type Usage = {
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  characters: number;
  images: number;
  seconds?: number;
  estimatedUsd: number;
  detail: string;
  stopReason?: string;
  thinkingTokens?: number;
};

export type FetchLike = typeof fetch;

export type ProviderConfig = {
  mode: "mock" | "live";
  fetchImpl: FetchLike;
  faults: { llm: number };
  sleep: (ms: number) => Promise<void>;
};

const QUALITY_TOKENS: Record<string, { input: number; output: number }> = {
  research: { input: 8000, output: 3000 },
  script: { input: 12000, output: 5000 },
  "script-revision": { input: 10000, output: 4500 },
  factcheck: { input: 10000, output: 1500 },
  storyboard: { input: 8000, output: 2500 },
  thumbnail: { input: 5000, output: 1500 },
  metadata: { input: 7000, output: 2000 },
  qa: { input: 6000, output: 900 },
};

export function mockLlmUsage(kind: keyof typeof QUALITY_TOKENS | string): Usage {
  const tokens = QUALITY_TOKENS[kind] ?? { input: 4000, output: 1500 };
  const model = deskModel(kind === "script-revision" ? "script" : kind);
  const vendor = modelVendor(model);
  const priced = quoteLlm(model, tokens.input, tokens.output);
  return {
    provider: vendor === "other" ? "language-model" : vendor,
    model,
    inputTokens: tokens.input,
    outputTokens: tokens.output,
    characters: 0,
    images: 0,
    estimatedUsd: round(priced),
    detail: `Quality-first estimate for ${model}. Mock mode did not call the model and did not charge this.`,
  };
}

export function mockVoiceUsage(characters: number): Usage {
  return {
    provider: "elevenlabs",
    model: process.env.ELEVENLABS_MODEL?.trim() || "eleven_v4",
    inputTokens: 0,
    outputTokens: 0,
    characters,
    images: 0,
    estimatedUsd: round(ttsUsd(characters)),
    detail: "Quality-first estimate at $0.08 per 1,000 characters for Eleven v4. Mock mode used a local British voice and did not charge this.",
  };
}

export function mockImageUsage(images: number): Usage {
  const model = imageModel();
  return {
    provider: "image",
    model,
    inputTokens: 0,
    outputTokens: 0,
    characters: 0,
    images,
    estimatedUsd: round(imageUsd(images)),
    detail: `Working estimate of $0.20 an image for ${model}. Sunburst is token-billed, so confirm the invoice. Mock mode painted original posters locally and did not charge this.`,
  };
}

export function videoUsage(seconds: number, charged: boolean): Usage {
  const model = videoModel();
  return {
    provider: "xai",
    model,
    inputTokens: 0,
    outputTokens: 0,
    characters: 0,
    images: 0,
    seconds,
    estimatedUsd: round(videoUsd(seconds, "1080p")),
    detail: charged
      ? `grok-imagine-video-1.5 at 1080p, $0.25 a second, ${seconds} seconds. Estimate from the published list, not an invoice.`
      : "Grok Imagine was not called. The cut is title cards. The $0.25 a second is what 1080p would have cost.",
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

export class ProviderRequestError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ProviderRequestError";
    this.status = status;
  }
}

export function fatalClientStatus(status: number): boolean {
  return status === 400 || status === 401 || status === 403 || status === 404;
}

export async function throwProviderError(response: Response, name: string): Promise<never> {
  let detail = "";
  try {
    const raw = await response.text();
    const body = JSON.parse(raw) as { error?: { message?: string } | string; message?: string };
    if (typeof body.error === "string") detail = body.error;
    else if (body.error && typeof body.error.message === "string") detail = body.error.message;
    else if (typeof body.message === "string") detail = body.message;
  } catch {
    detail = "";
  }
  const message = detail ? `${name} returned ${response.status}: ${detail}` : `${name} returned ${response.status}.`;
  throw new ProviderRequestError(message, response.status);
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
      if (error instanceof ProviderRequestError && fatalClientStatus(error.status)) throw error;
      if (error instanceof OutputBudgetError) throw error;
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
    google: Boolean(process.env.GEMINI_API_KEY),
    xai: Boolean(process.env.XAI_API_KEY),
    elevenlabs: Boolean(process.env.ELEVENLABS_API_KEY),
    fal: Boolean(process.env.FAL_KEY),
    exa: Boolean(process.env.EXA_API_KEY),
    tavily: Boolean(process.env.TAVILY_API_KEY),
    pexels: Boolean(process.env.PEXELS_API_KEY),
    pixabay: Boolean(process.env.PIXABAY_API_KEY),
    youtube: Boolean(process.env.YOUTUBE_API_KEY),
    llmBase: Boolean(process.env.LLM_BASE_URL),
    piper: Boolean(process.env.PIPER_BIN),
  };
}

const KEY_NAMES = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  google: "GEMINI_API_KEY",
  xai: "XAI_API_KEY",
  elevenlabs: "ELEVENLABS_API_KEY",
  fal: "FAL_KEY",
  exa: "EXA_API_KEY",
  tavily: "TAVILY_API_KEY",
  pexels: "PEXELS_API_KEY",
  pixabay: "PIXABAY_API_KEY",
  youtube: "YOUTUBE_API_KEY",
  llmBase: "LLM_BASE_URL",
  piper: "PIPER_BIN",
} as const;

export function effectiveStudioMode(value = process.env.STUDIO_MODE): "mock" | "live" {
  return value === "live" ? "live" : "mock";
}

export function detectedKeyNames(): string[] {
  const present = providerPresence();
  return (Object.keys(KEY_NAMES) as (keyof typeof KEY_NAMES)[]).filter((key) => present[key]).map((key) => KEY_NAMES[key]);
}

export function toolPresence() {
  return {
    ffmpeg: hasBin("ffmpeg"),
    ytdlp: hasBin("yt-dlp"),
  };
}

function hasBin(name: string) {
  try {
    execFileSync("which", [name], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

export function assertLiveCredentials() {
  const present = providerPresence();
  if (!present.anthropic && !present.openai && !present.google && !present.xai && !present.llmBase) {
    throw new Error(
      "Live mode needs a language model. The quality stack uses ANTHROPIC_API_KEY for Claude Fable 5.2 and GEMINI_API_KEY for the fact-check. OPENAI_API_KEY, XAI_API_KEY, or LLM_BASE_URL also open a live job. Mock mode needs nothing.",
    );
  }
}

type ChatResult = { text: string; usage: Usage };

/** Non-Anthropic desks. Anthropic budgets are separate because thinking shares max_tokens. */
export const TREND_MAX_OUTPUT_TOKENS = 16000;

/**
 * Accepted Anthropic output_config.effort values for adaptive thinking.
 * low, medium, high, xhigh, and max. Anything else is sent as medium.
 * A 400 that names effort is retried once at medium.
 */
export const ANTHROPIC_EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type AnthropicEffort = (typeof ANTHROPIC_EFFORTS)[number];

const DEFAULT_EFFORT: Record<string, AnthropicEffort> = {
  research: "high",
  script: "high",
  "script-revision": "high",
  factcheck: "medium",
  trends: "medium",
  storyboard: "medium",
  thumbnail: "medium",
  metadata: "medium",
  clips: "medium",
};

const ANTHROPIC_TOKEN_CAP = 128000;

function deskEnvName(kind: string): string {
  if (kind === "script-revision") return "SCRIPT";
  return kind.toUpperCase().replace(/-/g, "_");
}

export function anthropicEffort(kind: string): AnthropicEffort {
  const specific = process.env[`STUDIO_EFFORT_${deskEnvName(kind)}`];
  const shared = process.env.STUDIO_ANTHROPIC_EFFORT;
  const raw = (specific?.trim() || shared?.trim() || DEFAULT_EFFORT[kind] || "medium").toLowerCase();
  return (ANTHROPIC_EFFORTS as readonly string[]).includes(raw) ? (raw as AnthropicEffort) : "medium";
}

export function anthropicMaxTokens(kind: string): number {
  const specific = Number(process.env[`STUDIO_${deskEnvName(kind)}_MAX_TOKENS`]);
  const shared = Number(process.env.STUDIO_ANTHROPIC_MAX_TOKENS);
  const chosen = Number.isFinite(specific) && specific >= 1024 ? specific : Number.isFinite(shared) && shared >= 1024 ? shared : 0;
  const fallback = kind === "script" || kind === "script-revision" ? 64000 : 32000;
  return Math.min(ANTHROPIC_TOKEN_CAP, Math.round(chosen || fallback));
}

function maxOutputTokens(kind: string): number {
  if (kind === "trends") return TREND_MAX_OUTPUT_TOKENS;
  if (kind === "script" || kind === "script-revision") return 12000;
  return 8000;
}

function lowerEffort(effort: AnthropicEffort): AnthropicEffort {
  const order: AnthropicEffort[] = ["max", "xhigh", "high", "medium", "low"];
  const index = order.indexOf(effort);
  return order[Math.min(order.length - 1, index + 1)] ?? "low";
}

export class OutputBudgetError extends Error {
  readonly usage: Usage;
  readonly raw: string;

  constructor(message: string, usage: Usage, raw: string) {
    super(message);
    this.name = "OutputBudgetError";
    this.usage = usage;
    this.raw = raw;
  }
}

const TREND_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["ideas"],
  properties: {
    ideas: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "title", "hook", "whyNow", "breakdown", "shelfLife", "confidence", "sources", "subjects", "breakout"],
        properties: {
          id: { type: "string" },
          title: { type: "string" },
          hook: { type: "string" },
          whyNow: { type: "string" },
          shelfLife: { type: "string", enum: ["days", "weeks", "evergreen"] },
          confidence: { type: "string" },
          breakout: { type: "string" },
          breakdown: {
            type: "object",
            additionalProperties: false,
            required: ["momentum", "recency", "demand", "fit", "evergreen", "rights", "reach"],
            properties: {
              momentum: { type: "number" },
              recency: { type: "number" },
              demand: { type: "number" },
              fit: { type: "number" },
              evergreen: { type: "number" },
              rights: { type: "number" },
              reach: { type: "number" },
            },
          },
          sources: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["publisher", "title", "url", "publishedAt"],
              properties: {
                publisher: { type: "string" },
                title: { type: "string" },
                url: { type: "string" },
                publishedAt: { type: "string" },
              },
            },
          },
          subjects: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["name", "kind", "role", "breakout"],
              properties: {
                name: { type: "string" },
                kind: { type: "string", enum: ["club", "nation", "league", "competition", "player", "manager"] },
                role: { type: "string", enum: ["primary", "opponent", "linked"] },
                breakout: { type: "string" },
              },
            },
          },
        },
      },
    },
  },
} as const;

const GEMINI_TREND_SCHEMA = {
  type: "OBJECT",
  properties: {
    ideas: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          id: { type: "STRING" },
          title: { type: "STRING" },
          hook: { type: "STRING" },
          whyNow: { type: "STRING" },
          shelfLife: { type: "STRING" },
          confidence: { type: "STRING" },
          breakdown: {
            type: "OBJECT",
            properties: {
              momentum: { type: "NUMBER" },
              recency: { type: "NUMBER" },
              demand: { type: "NUMBER" },
              fit: { type: "NUMBER" },
              evergreen: { type: "NUMBER" },
              rights: { type: "NUMBER" },
              reach: { type: "NUMBER" },
            },
          },
          sources: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                publisher: { type: "STRING" },
                title: { type: "STRING" },
                url: { type: "STRING" },
                publishedAt: { type: "STRING" },
              },
            },
          },
          subjects: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                name: { type: "STRING" },
                kind: { type: "STRING" },
                role: { type: "STRING" },
                breakout: { type: "STRING" },
              },
            },
          },
        },
      },
    },
  },
};

export async function completeText(config: ProviderConfig, system: string, user: string, kind: string): Promise<ChatResult> {
  if (config.mode === "mock") {
    return { text: "", usage: mockLlmUsage(kind) };
  }
  const model = deskModel(kind);
  if (process.env.LLM_BASE_URL) {
    return openaiCompatible(config, process.env.LLM_BASE_URL, system, user, kind, model);
  }
  const vendor = modelVendor(model);
  if (vendor === "anthropic") return anthropic(config, system, user, kind, model);
  if (vendor === "google") return gemini(config, system, user, kind, model);
  if (vendor === "xai") return openaiCompatible(config, "https://api.x.ai/v1", system, user, kind, model);
  if (vendor === "openai") return openaiCompatible(config, "https://api.openai.com/v1", system, user, kind, model);
  throw new Error(`No adapter for model ${model}. Set STUDIO_${kind.toUpperCase()}_MODEL to a Claude, Gemini, GPT, or Grok model, or set LLM_BASE_URL.`);
}

const anthropicAgent = new Agent({
  headersTimeout: 15 * 60 * 1000,
  bodyTimeout: 15 * 60 * 1000,
  connectTimeout: 30_000,
});

async function anthropic(config: ProviderConfig, system: string, user: string, kind: string, model: string): Promise<ChatResult> {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new Error(`${kind} is set to ${model}, which needs ANTHROPIC_API_KEY.`);
  }
  let effort = anthropicEffort(kind);
  let maxTokens = anthropicMaxTokens(kind);
  let clamped = false;
  let effortFallback = false;
  let budgetRetry = false;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await anthropicFetch(config, anthropicBody(kind, model, system, user, effort, maxTokens));
    if (!response.ok) {
      const failure = await providerFailure(response, "Anthropic");
      if (failure.status === 400 && /max_tokens/i.test(failure.message) && !clamped) {
        clamped = true;
        maxTokens = Math.max(4096, Math.floor(maxTokens / 2));
        continue;
      }
      if (failure.status === 400 && /effort/i.test(failure.message) && !effortFallback) {
        effortFallback = true;
        effort = "medium";
        continue;
      }
      throw new ProviderRequestError(failure.message, failure.status);
    }
    const streamed = await readAnthropicMessage(response);
    const text = streamed.visible;
    const usage = anthropicUsage(kind, model, streamed);
    if (streamed.stopReason === "max_tokens" && !budgetRetry) {
      budgetRetry = true;
      effort = lowerEffort(effort);
      maxTokens = Math.min(ANTHROPIC_TOKEN_CAP, maxTokens * 2);
      continue;
    }
    if (streamed.stopReason === "max_tokens") {
      throw new OutputBudgetError(budgetMessage(kind, streamed), usage, text);
    }
    return { text, usage };
  }
  throw new Error(`Anthropic could not complete ${kind}.`);
}

function anthropicBody(kind: string, model: string, system: string, user: string, effort: AnthropicEffort, maxTokens: number) {
  return JSON.stringify({
    model,
    max_tokens: maxTokens,
    stream: true,
    thinking: { type: "adaptive" },
    output_config: { effort },
    system,
    messages: [
      {
        role: "user",
        content:
          kind === "trends"
            ? `${user}\n\nCall the record_ideas tool with the ideas. If you do not call a tool, return only the JSON object.`
            : user,
      },
    ],
    ...(kind === "trends"
      ? {
          tools: [
            {
              name: "record_ideas",
              description: "Record the football video ideas as JSON.",
              input_schema: TREND_JSON_SCHEMA,
            },
          ],
          tool_choice: { type: "auto" },
        }
      : {}),
  });
}

async function anthropicFetch(config: ProviderConfig, body: string): Promise<Response> {
  const init = {
    method: "POST" as const,
    headers: {
      "content-type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY ?? "",
      "anthropic-version": "2023-06-01",
    },
    body,
    signal: AbortSignal.timeout(15 * 60 * 1000),
  };
  if (config.fetchImpl === globalThis.fetch) {
    return (await undiciFetch("https://api.anthropic.com/v1/messages", {
      ...init,
      dispatcher: anthropicAgent,
    })) as unknown as Response;
  }
  return config.fetchImpl("https://api.anthropic.com/v1/messages", init);
}

function budgetMessage(kind: string, streamed: AnthropicStream): string {
  return `Claude used its whole output budget thinking; raise ${maxTokenEnv(kind)} or lower effort. stop_reason=${streamed.stopReason}. thinking_tokens=${streamed.thinkingTokens}. output_tokens=${streamed.outputTokens}.`;
}

function maxTokenEnv(kind: string): string {
  return `STUDIO_${deskEnvName(kind)}_MAX_TOKENS`;
}

function anthropicUsage(kind: string, model: string, streamed: AnthropicStream): Usage {
  const usage = usageFor(kind, "anthropic", model, streamed.inputTokens, streamed.outputTokens);
  usage.stopReason = streamed.stopReason ?? undefined;
  usage.thinkingTokens = streamed.thinkingTokens;
  usage.detail = `${usage.detail} stop_reason=${streamed.stopReason ?? "unknown"}. thinking_tokens=${streamed.thinkingTokens}. output_tokens=${streamed.outputTokens}.`;
  return usage;
}

async function gemini(config: ProviderConfig, system: string, user: string, kind: string, model: string): Promise<ChatResult> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error(`${kind} is set to ${model}, which needs GEMINI_API_KEY. Or set STUDIO_FACTCHECK_MODEL to a Claude model if that is the key you have.`);
  }
  const response = await config.fetchImpl(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": process.env.GEMINI_API_KEY,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: {
          maxOutputTokens: maxOutputTokens(kind),
          ...(kind === "trends" ? { responseMimeType: "application/json", responseSchema: GEMINI_TREND_SCHEMA } : {}),
        },
      }),
    },
  );
  if (!response.ok) await throwProviderError(response, "Gemini");
  const body = (await response.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  };
  const text = body.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("\n") ?? "";
  return {
    text,
    usage: usageFor(
      kind,
      "google",
      model,
      body.usageMetadata?.promptTokenCount ?? 0,
      body.usageMetadata?.candidatesTokenCount ?? 0,
    ),
  };
}

async function openaiCompatible(
  config: ProviderConfig,
  base: string,
  system: string,
  user: string,
  kind: string,
  model: string,
): Promise<ChatResult> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (base.includes("openai.com")) {
    if (!process.env.OPENAI_API_KEY) throw new Error(`${kind} is set to ${model}, which needs OPENAI_API_KEY.`);
    headers.authorization = `Bearer ${process.env.OPENAI_API_KEY}`;
  } else if (base.includes("x.ai")) {
    if (!process.env.XAI_API_KEY) throw new Error(`${kind} is set to ${model}, which needs XAI_API_KEY.`);
    headers.authorization = `Bearer ${process.env.XAI_API_KEY}`;
  } else if (process.env.LLM_API_KEY) {
    headers.authorization = `Bearer ${process.env.LLM_API_KEY}`;
  }
  const response = await config.fetchImpl(`${base.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model,
      max_tokens: maxOutputTokens(kind),
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      ...(kind === "trends" && (base.includes("openai.com") || base.includes("x.ai"))
        ? {
            response_format: {
              type: "json_schema",
              json_schema: { name: "trend_ideas", strict: true, schema: TREND_JSON_SCHEMA },
            },
          }
        : {}),
    }),
  });
  if (!response.ok) await throwProviderError(response, "Language model");
  const body = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const local = Boolean(process.env.LLM_BASE_URL) && base === process.env.LLM_BASE_URL;
  const provider = base.includes("openai.com") ? "openai" : base.includes("x.ai") ? "xai" : "openai-compatible";
  const inputTokens = body.usage?.prompt_tokens ?? 0;
  const outputTokens = body.usage?.completion_tokens ?? 0;
  return {
    text: body.choices?.[0]?.message?.content ?? "",
    usage: local
      ? {
          provider,
          model,
          inputTokens,
          outputTokens,
          characters: 0,
          images: 0,
          estimatedUsd: 0,
          detail: `Live call via ${base} for ${kind}. Cost is whatever that server bills. The studio does not invent a price for a local model.`,
        }
      : usageFor(kind, provider, model, inputTokens, outputTokens),
  };
}

export async function searchWeb(config: ProviderConfig, query: string): Promise<{ notes: string; usage: Usage | null }> {
  if (config.mode === "mock") return { notes: "", usage: null };
  if (process.env.EXA_API_KEY) return exaSearch(config, query);
  if (process.env.TAVILY_API_KEY) return tavilySearch(config, query);
  return { notes: "", usage: null };
}

async function exaSearch(config: ProviderConfig, query: string): Promise<{ notes: string; usage: Usage }> {
  const response = await config.fetchImpl("https://api.exa.ai/search", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": process.env.EXA_API_KEY ?? "" },
    body: JSON.stringify({
      query,
      type: "auto",
      numResults: 6,
      contents: { text: { maxCharacters: 900 } },
    }),
  });
  if (!response.ok) await throwProviderError(response, "Exa");
  const body = (await response.json()) as { results?: { title?: string; url?: string; text?: string }[] };
  const notes = (body.results ?? [])
    .map((result, index) => `${index + 1}. ${result.title ?? ""} ${result.url ?? ""}\n${result.text ?? ""}`)
    .join("\n\n");
  return {
    notes,
    usage: {
      provider: "exa",
      model: "exa-search",
      inputTokens: 0,
      outputTokens: 0,
      characters: 0,
      images: 0,
      estimatedUsd: 0.01,
      detail: "One Exa search. About a cent. Confirm the current Exa price. The citations are the results, not a summary the model invented.",
    },
  };
}

async function tavilySearch(config: ProviderConfig, query: string): Promise<{ notes: string; usage: Usage }> {
  const response = await config.fetchImpl("https://api.tavily.com/search", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      api_key: process.env.TAVILY_API_KEY,
      query,
      max_results: 6,
      search_depth: "advanced",
    }),
  });
  if (!response.ok) await throwProviderError(response, "Tavily");
  const body = (await response.json()) as { results?: { title?: string; url?: string; content?: string }[] };
  const notes = (body.results ?? [])
    .map((result, index) => `${index + 1}. ${result.title ?? ""} ${result.url ?? ""}\n${result.content ?? ""}`)
    .join("\n\n");
  return {
    notes,
    usage: {
      provider: "tavily",
      model: "tavily-advanced",
      inputTokens: 0,
      outputTokens: 0,
      characters: 0,
      images: 0,
      estimatedUsd: 0.016,
      detail: "One advanced Tavily search, their published credit rate. Exa is the default when EXA_API_KEY is set.",
    },
  };
}

const IMAGE_SAFETY =
  " Original illustration, not a photograph of a real footballer, no named player's face, no club crest, no league badge, no sponsor logo.";

export async function generateImage(config: ProviderConfig, prompt: string): Promise<Buffer> {
  const model = imageModel();
  const safe = `${prompt}${IMAGE_SAFETY}`;
  if (model.startsWith("gpt-image") && process.env.OPENAI_API_KEY) {
    const response = await config.fetchImpl("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ model, prompt: safe, size: "1536x1024" }),
    });
    if (!response.ok) await throwProviderError(response, "Image model");
    const body = (await response.json()) as { data?: { b64_json?: string }[] };
    const b64 = body.data?.[0]?.b64_json;
    if (!b64) throw new Error("Image model returned no picture.");
    return Buffer.from(b64, "base64");
  }
  if (process.env.FAL_KEY) {
    const endpoint = falEndpoint(model);
    const response = await config.fetchImpl(`https://fal.run/${endpoint}`, {
      method: "POST",
      headers: { authorization: `Key ${process.env.FAL_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ prompt: safe, image_size: "landscape_16_9" }),
    });
    if (!response.ok) await throwProviderError(response, "Image model");
    const body = (await response.json()) as { images?: { url?: string }[]; image?: { url?: string } };
    const url = body.images?.[0]?.url ?? body.image?.url;
    if (!url) throw new Error("Image model returned no picture.");
    const image = await config.fetchImpl(url);
    if (!image.ok) await throwProviderError(image, "Image download");
    return Buffer.from(await image.arrayBuffer());
  }
  throw new Error("Live thumbnails need OPENAI_API_KEY for GPT Image, or FAL_KEY. Mock mode paints original posters without a key.");
}

function falEndpoint(model: string): string {
  if (model === "gpt-image-2.6-sunburst") return "openai/gpt-image-2.6/sunburst/text-to-image";
  if (model === "ideogram-4.6") return "ideogram/v4.6";
  if (model === "flux-pro" || model === "fal-ai/flux-pro") return "fal-ai/flux-pro";
  return model.includes("/") ? model : `fal-ai/${model}`;
}

export async function generateIllustrativeClip(
  config: ProviderConfig,
  prompt: string,
  file: string,
): Promise<Usage> {
  if (!process.env.XAI_API_KEY) throw new Error("Illustrative clips need XAI_API_KEY.");
  const model = videoModel();
  const duration = 6;
  const started = await config.fetchImpl("https://api.x.ai/v1/videos/generations", {
    method: "POST",
    headers: {
      authorization: `Bearer ${process.env.XAI_API_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model,
      prompt,
      duration,
      aspect_ratio: "16:9",
      resolution: "1080p",
    }),
  });
  if (!started.ok) await throwProviderError(started, "Grok Imagine");
  const startBody = (await started.json()) as { request_id?: string };
  if (!startBody.request_id) throw new Error("Grok Imagine returned no request id.");
  for (let attempt = 0; attempt < 40; attempt += 1) {
    await config.sleep(2000);
    const polled = await config.fetchImpl(`https://api.x.ai/v1/videos/${startBody.request_id}`, {
      headers: { authorization: `Bearer ${process.env.XAI_API_KEY}` },
    });
    if (!polled.ok) await throwProviderError(polled, "Grok Imagine poll");
    const body = (await polled.json()) as { status?: string; video?: { url?: string }; error?: string };
    if (body.status === "failed") throw new Error(body.error || "Grok Imagine failed to make the clip.");
    if (body.status === "done" && body.video?.url) {
      const video = await config.fetchImpl(body.video.url);
      if (!video.ok) await throwProviderError(video, "Grok Imagine download");
      writeFileSync(file, Buffer.from(await video.arrayBuffer()));
      return videoUsage(duration, true);
    }
  }
  throw new Error("Grok Imagine did not finish within the wait. Retry the video stage. The narration was not published.");
}

function usageFor(kind: string, provider: string, model: string, inputTokens: number, outputTokens: number): Usage {
  const known = quoteLlm(model, inputTokens, outputTokens);
  return {
    provider,
    model,
    inputTokens,
    outputTokens,
    characters: 0,
    images: 0,
    estimatedUsd: round(known),
    detail: known
      ? `Live call, ${kind}. Estimate from the published list price, not an invoice.`
      : `Live call, ${kind}, on ${model}. This model is not in the price table, so the estimate is $0 rather than a made-up rate.`,
  };
}

type AnthropicStream = {
  visible: string;
  stopReason: string | null;
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
};

async function readAnthropicMessage(response: Response): Promise<AnthropicStream> {
  const contentType = response.headers?.get?.("content-type") ?? "";
  if (response.body && contentType.includes("text/event-stream")) {
    return readAnthropicSse(response.body);
  }
  const body = (await response.json()) as {
    content?: { type?: string; text?: string; input?: unknown }[];
    stop_reason?: string | null;
    usage?: { input_tokens?: number; output_tokens?: number; output_tokens_details?: { thinking_tokens?: number } };
  };
  return {
    visible: anthropicText(body.content),
    stopReason: body.stop_reason ?? null,
    inputTokens: body.usage?.input_tokens ?? 0,
    outputTokens: body.usage?.output_tokens ?? 0,
    thinkingTokens: body.usage?.output_tokens_details?.thinking_tokens ?? 0,
  };
}

async function readAnthropicSse(body: ReadableStream<Uint8Array>): Promise<AnthropicStream> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  const streamed: AnthropicStream = { visible: "", stopReason: null, inputTokens: 0, outputTokens: 0, thinkingTokens: 0 };
  let text = "";
  let toolJson = "";
  const take = (block: string) => {
    const data = block
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .join("");
    if (!data || data === "[DONE]") return;
    let event: {
      type?: string;
      message?: { usage?: { input_tokens?: number } };
      delta?: { type?: string; text?: string; partial_json?: string; stop_reason?: string | null };
      usage?: { output_tokens?: number; output_tokens_details?: { thinking_tokens?: number } };
    };
    try {
      event = JSON.parse(data) as typeof event;
    } catch {
      return;
    }
    if (event.type === "message_start") streamed.inputTokens = event.message?.usage?.input_tokens ?? streamed.inputTokens;
    if (event.type === "content_block_delta") {
      if (event.delta?.type === "text_delta" && event.delta.text) text += event.delta.text;
      if (event.delta?.type === "input_json_delta" && event.delta.partial_json) toolJson += event.delta.partial_json;
    }
    if (event.type === "message_delta") {
      streamed.stopReason = event.delta?.stop_reason ?? streamed.stopReason;
      streamed.outputTokens = event.usage?.output_tokens ?? streamed.outputTokens;
      streamed.thinkingTokens = event.usage?.output_tokens_details?.thinking_tokens ?? streamed.thinkingTokens;
    }
  };
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    pending += decoder.decode(chunk.value, { stream: true });
    const blocks = pending.split(/\n\n/);
    pending = blocks.pop() ?? "";
    for (const block of blocks) take(block);
  }
  if (pending.trim()) take(pending);
  const tool = toolJson.trim();
  streamed.visible = tool && tool !== "{}" ? tool : text;
  return streamed;
}

async function providerFailure(response: Response, name: string): Promise<{ status: number; message: string }> {
  let detail = "";
  try {
    const raw = await response.text();
    const body = JSON.parse(raw) as { error?: { message?: string } | string; message?: string };
    if (typeof body.error === "string") detail = body.error;
    else if (body.error && typeof body.error.message === "string") detail = body.error.message;
    else if (typeof body.message === "string") detail = body.message;
  } catch {
    detail = "";
  }
  return { status: response.status, message: detail ? `${name} returned ${response.status}: ${detail}` : `${name} returned ${response.status}.` };
}

function anthropicText(content: { type?: string; text?: string; input?: unknown }[] | undefined): string {
  const blocks = content ?? [];
  const tool = blocks.find((part) => part.type === "tool_use" && part.input !== undefined && part.input !== null);
  if (tool?.input !== undefined) return JSON.stringify(tool.input);
  return blocks
    .filter((part) => part.type !== "thinking" && part.type !== "redacted_thinking")
    .map((part) => (part.type === "text" || !part.type ? part.text ?? "" : ""))
    .filter(Boolean)
    .join("\n");
}

function round(n: number): number {
  return Math.round(n * 10000) / 10000;
}
