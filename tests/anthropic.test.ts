import { afterEach, describe, expect, it } from "vitest";
import { parseIdeasDocument } from "../src/studio/model-json";
import { completeText, withRetry } from "../src/studio/providers";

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
});
