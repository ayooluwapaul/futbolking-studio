import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { askForJson, parseIdeasDocument } from "../src/studio/model-json";
import { anthropicEffort, anthropicMaxTokens, completeText, withRetry } from "../src/studio/providers";

const previousKey = process.env.ANTHROPIC_API_KEY;
const previousBase = process.env.LLM_BASE_URL;
const previousTrends = process.env.STUDIO_TRENDS_MODEL;
const previousShared = process.env.STUDIO_LLM_MODEL;

afterEach(() => {
  restore("ANTHROPIC_API_KEY", previousKey);
  restore("LLM_BASE_URL", previousBase);
  restore("STUDIO_TRENDS_MODEL", previousTrends);
  restore("STUDIO_LLM_MODEL", previousShared);
});

function restore(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

function liveConfig(fetchImpl: typeof fetch) {
  return { mode: "live" as const, fetchImpl, faults: { llm: 0 }, sleep: async () => {} };
}

describe("Anthropic trend scout", () => {
  it("surfaces a 400 message and does not retry it", async () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    delete process.env.LLM_BASE_URL;
    delete process.env.STUDIO_TRENDS_MODEL;
    delete process.env.STUDIO_LLM_MODEL;
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return {
        ok: false,
        status: 400,
        text: async () =>
          JSON.stringify({
            type: "error",
            error: { type: "invalid_request_error", message: 'tool_choice: type "tool" and "any" are not supported for this model.' },
          }),
      } as Response;
    }) as typeof fetch;
    await expect(
      withRetry(liveConfig(fetchImpl), "Trend scout", () => completeText(liveConfig(fetchImpl), "desk", "Find ideas", "trends")),
    ).rejects.toThrow('Anthropic returned 400: tool_choice: type "tool" and "any" are not supported for this model.');
    expect(calls).toBe(1);
  });

  it("reads text that follows a thinking block and ignores the thinking block", async () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    delete process.env.LLM_BASE_URL;
    delete process.env.STUDIO_TRENDS_MODEL;
    const fetchImpl = (async (_url: string | URL, init?: RequestInit) => {
      const sent = JSON.parse(String(init?.body));
      expect(sent.tool_choice).toEqual({ type: "auto" });
      expect(sent.tools?.[0]?.name).toBe("record_ideas");
      return {
        ok: true,
        status: 200,
        json: async () => ({
          content: [
            { type: "thinking", thinking: "", signature: "sig" },
            { type: "text", text: '{"ideas":[{"title":"From the text block","hook":"Enough.","whyNow":"Today."}]}' },
          ],
          usage: { input_tokens: 3, output_tokens: 4 },
        }),
      } as Response;
    }) as typeof fetch;
    const result = await completeText(liveConfig(fetchImpl), "desk", "Find ideas", "trends");
    expect(parseIdeasDocument(result.text).ideas[0]?.title).toBe("From the text block");
    expect(result.text).not.toContain("signature");
  });

  it("reads a tool_use input that follows a thinking block", async () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    delete process.env.LLM_BASE_URL;
    delete process.env.STUDIO_TRENDS_MODEL;
    const fetchImpl = (async () =>
      ({
        ok: true,
        status: 200,
        json: async () => ({
          content: [
            { type: "thinking", thinking: "", signature: "sig" },
            { type: "redacted_thinking", data: "hidden" },
            { type: "tool_use", name: "record_ideas", input: { ideas: [{ title: "From the tool", hook: "Enough.", whyNow: "Today." }] } },
          ],
          usage: { input_tokens: 3, output_tokens: 4 },
        }),
      }) as Response) as typeof fetch;
    const result = await completeText(liveConfig(fetchImpl), "desk", "Find ideas", "trends");
    expect(parseIdeasDocument(result.text).ideas[0]?.title).toBe("From the tool");
    expect(result.text).not.toContain("hidden");
  });

  it("does not send a tool to any other desk", async () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    delete process.env.LLM_BASE_URL;
    delete process.env.STUDIO_RESEARCH_MODEL;
    const fetchImpl = (async (_url: string | URL, init?: RequestInit) => {
      const sent = JSON.parse(String(init?.body));
      expect(sent.tools).toBeUndefined();
      expect(sent.tool_choice).toBeUndefined();
      return {
        ok: true,
        status: 200,
        json: async () => ({ content: [{ type: "text", text: "{}" }], usage: { input_tokens: 1, output_tokens: 1 } }),
      } as Response;
    }) as typeof fetch;
    await completeText(liveConfig(fetchImpl), "desk", "Research the brief", "research");
  });

  it("retries a thinking-only max_tokens response instead of repairing it", async () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    delete process.env.LLM_BASE_URL;
    delete process.env.STUDIO_EFFORT_SCRIPT;
    delete process.env.STUDIO_ANTHROPIC_EFFORT;
    delete process.env.STUDIO_SCRIPT_MAX_TOKENS;
    const bodies: string[] = [];
    const fetchImpl = (async (_url: string | URL, init?: RequestInit) => {
      bodies.push(String(init?.body ?? ""));
      return sse("", "max_tokens", 64000, 64000);
    }) as typeof fetch;
    const dataDir = mkdtempSync(path.join(tmpdir(), "fk-budget-"));
    try {
      await expect(
        askForJson({
          config: liveConfig(fetchImpl),
          system: "desk",
          user: "Write the film",
          kind: "script",
          dataDir,
          jobId: "FK-BUDGET",
          stage: "script",
          read: (text) => {
            if (!text.includes("coldOpen")) throw new Error("Script JSON was missing the narration");
            return text;
          },
        }),
      ).rejects.toThrow(/whole output budget thinking/);
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
    expect(bodies).toHaveLength(2);
    expect(bodies.every((body) => !body.includes("could not be parsed"))).toBe(true);
    const first = JSON.parse(bodies[0]!);
    const second = JSON.parse(bodies[1]!);
    expect(first.thinking).toEqual({ type: "adaptive" });
    expect(first.output_config).toEqual({ effort: "high" });
    expect(first.max_tokens).toBe(anthropicMaxTokens("script"));
    expect(first.stream).toBe(true);
    expect(second.output_config.effort).toBe("medium");
    expect(second.max_tokens).toBe(128000);
    expect(anthropicEffort("research")).toBe("high");
    expect(anthropicEffort("trends")).toBe("medium");
  });

  it("parses streamed text that follows thinking deltas", async () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    delete process.env.LLM_BASE_URL;
    delete process.env.STUDIO_ANTHROPIC_EFFORT;
    const fetchImpl = (async () =>
      sse(
        `event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text: '{"ideas":[{"title":"Streamed city story"}]}' } })}\n\n`,
        "end_turn",
        12,
        40,
      )) as typeof fetch;
    const result = await completeText(liveConfig(fetchImpl), "desk", "Find ideas", "trends");
    expect(parseIdeasDocument(result.text).ideas[0]?.title).toBe("Streamed city story");
    expect(result.usage.thinkingTokens).toBe(12);
    expect(result.usage.stopReason).toBe("end_turn");
    expect(result.text).not.toContain("planning");
  });
});

function sse(middle: string, stop: string, thinkingTokens: number, outputTokens: number): Response {
  const raw = [
    `event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", delta: { type: "thinking_delta", thinking: "planning" } })}\n\n`,
    middle,
    `event: message_delta\ndata: ${JSON.stringify({ type: "message_delta", delta: { stop_reason: stop }, usage: { output_tokens: outputTokens, output_tokens_details: { thinking_tokens: thinkingTokens } } })}\n\n`,
  ].join("");
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(raw));
      controller.close();
    },
  });
  return {
    ok: true,
    status: 200,
    headers: new Headers({ "content-type": "text/event-stream" }),
    body: stream,
  } as Response;
}
