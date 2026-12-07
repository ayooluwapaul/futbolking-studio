import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MAX_TREND_PASSES } from "../src/lib/trends/bigClubs";
import { askForJson, parseIdeasDocument, parseModelJson } from "../src/studio/model-json";
import { deskModel, modelVendor } from "../src/studio/models";
import { anthropicMaxTokens } from "../src/studio/providers";
import { openStudio } from "../src/studio/studio";

const dirs: string[] = [];

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe("model JSON", () => {
  it("repairs an unescaped quote, a missing comma, a code fence, and trailing prose", () => {
    const quoted = parseIdeasDocument('{"ideas":[{"title":"How "the" deal happened","hook":"A real hook.","whyNow":"Today."}]}');
    expect(quoted.ideas[0]?.title).toBe('How "the" deal happened');

    const commas = parseModelJson('{"ideas":[{"title":"One"} {"title":"Two"}]}') as { ideas: { title: string }[] };
    expect(commas.ideas.map((idea) => idea.title)).toEqual(["One", "Two"]);

    const fenced = parseIdeasDocument('Here is the list:\n```json\n{"ideas":[{"title":"Fenced"}]}\n```\nLet me know if you want more.');
    expect(fenced.ideas[0]?.title).toBe("Fenced");

    const trailed = parseIdeasDocument('Sure. {"ideas":[{"title":"Trailing"}]} Thanks.');
    expect(trailed.ideas[0]?.title).toBe("Trailing");
  });

  it("keeps complete ideas when the array is cut off", () => {
    const text = '{"ideas":[{"id":"kept","title":"The night Liverpool agreed","hook":"Long enough hook.","whyNow":"The report landed today."},{"id":"cut","title":"Brok';
    const parsed = parseIdeasDocument(text);
    expect(parsed.ideas.map((idea) => idea.id)).toContain("kept");
    expect(parsed.ideas.some((idea) => idea.title?.startsWith("Brok"))).toBe(false);
  });

  it("asks once for a repair, then says where the raw output went", async () => {
    const dataDir = mkdtempSync(path.join(tmpdir(), "fk-json-"));
    dirs.push(dataDir);
    const calls: { url: string; body: string }[] = [];
    const fetchImpl = (async (url: string | URL, init?: RequestInit) => {
      const body = String(init?.body ?? "");
      calls.push({ url: String(url), body });
      const broken = !body.includes("could not be parsed");
      const text = broken ? "this is not json" : '{"ideas":[{"title":"Repaired Liverpool story","hook":"Enough.","whyNow":"Today."}]}';
      return {
        ok: true,
        json: async () => ({
          content: [{ type: "text", text }],
          usage: { input_tokens: 10, output_tokens: 20 },
        }),
      } as Response;
    }) as typeof fetch;
    const previous = process.env.ANTHROPIC_API_KEY;
    process.env.ANTHROPIC_API_KEY = "test-key";
    delete process.env.STUDIO_TRENDS_MODEL;
    delete process.env.STUDIO_LLM_MODEL;
    delete process.env.LLM_BASE_URL;
    try {
      const fixed = await askForJson({
        config: { mode: "live", fetchImpl, faults: { llm: 0 }, sleep: async () => {} },
        system: "desk",
        user: "Find ideas",
        kind: "trends",
        dataDir,
        jobId: "FK-TEST",
        stage: "trends",
        read: (text) => parseIdeasDocument(text),
      });
      expect(fixed.value.ideas[0]?.title).toBe("Repaired Liverpool story");
      expect(calls).toHaveLength(2);
      expect(calls[0]?.body).toContain("record_ideas");
      expect(JSON.parse(calls[0]!.body).tool_choice).toEqual({ type: "auto" });
      expect(calls[0]?.body).toContain(String(anthropicMaxTokens("trends")));
      expect(JSON.parse(calls[0]!.body).thinking).toEqual({ type: "adaptive" });
      expect(JSON.parse(calls[0]!.body).output_config).toEqual({ effort: "medium" });
      const raw = readFileSync(path.join(dataDir, "jobs", "FK-TEST", "debug", "trends-attempt-1.txt"), "utf8");
      expect(raw).toContain("this is not json");

      calls.length = 0;
      const always = (async () =>
        ({
          ok: true,
          json: async () => ({ content: [{ type: "text", text: "not json" }], usage: { input_tokens: 1, output_tokens: 1 } }),
        }) as Response) as typeof fetch;
      await expect(
        askForJson({
          config: { mode: "live", fetchImpl: always, faults: { llm: 0 }, sleep: async () => {} },
          system: "desk",
          user: "Find ideas",
          kind: "trends",
          dataDir,
          jobId: "FK-BAD",
          stage: "trends",
          read: (text) => parseIdeasDocument(text),
        }),
      ).rejects.toThrow(/unreadable output; raw response saved to jobs\/FK-BAD\/debug\/trends-attempt-1\.txt.*anthropic \/ claude-fable-5-2/);
    } finally {
      if (previous === undefined) delete process.env.ANTHROPIC_API_KEY;
      else process.env.ANTHROPIC_API_KEY = previous;
    }
  });

  it("uses Claude Fable 5.2 on Anthropic for trend scout unless a desk override is set", () => {
    const trends = process.env.STUDIO_TRENDS_MODEL;
    const shared = process.env.STUDIO_LLM_MODEL;
    delete process.env.STUDIO_TRENDS_MODEL;
    delete process.env.STUDIO_LLM_MODEL;
    expect(deskModel("trends")).toBe("claude-fable-5-2");
    expect(modelVendor(deskModel("trends"))).toBe("anthropic");
    expect(MAX_TREND_PASSES).toBe(3);
    if (trends === undefined) delete process.env.STUDIO_TRENDS_MODEL;
    else process.env.STUDIO_TRENDS_MODEL = trends;
    if (shared === undefined) delete process.env.STUDIO_LLM_MODEL;
    else process.env.STUDIO_LLM_MODEL = shared;
  });

  it("does not keep searching after the pass cap when ideas stay thin", async () => {
    const dataDir = mkdtempSync(path.join(tmpdir(), "fk-cap-"));
    dirs.push(dataDir);
    let calls = 0;
    const app = openStudio({
      dataDir,
      media: "fast",
      sleep: async () => {},
      fetchImpl: (async () => {
        calls += 1;
        throw new Error("live search should not run in mock");
      }) as typeof fetch,
    });
    const created = app.createJob({ mode: "mock", focus: "Liverpool" });
    for (let i = 0; i < 4 && app.getJob(created.job.id)!.stages.trends.status !== "awaiting_approval"; i += 1) {
      await app.tick(created.job.id);
    }
    expect(app.getJob(created.job.id)!.stages.trends.status).toBe("awaiting_approval");
    expect(calls).toBe(0);
    expect(MAX_TREND_PASSES).toBeLessThan(10);
    app.close();
  });
});
