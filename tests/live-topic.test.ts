import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { writePlaceholderClip } from "../src/studio/media";
import { openStudio, type Studio } from "../src/studio/studio";
import type { MetadataContent, ResearchContent, ScriptContent, StoryboardContent, ThumbnailContent, TrendsContent } from "../src/studio/types";

const dirs: string[] = [];
const IDEA = "man-city-958-page-ruling";
const envKeys = ["ANTHROPIC_API_KEY", "EXA_API_KEY", "PIXABAY_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY", "XAI_API_KEY", "YOUTUBE_API_KEY", "PEXELS_API_KEY", "TAVILY_API_KEY", "LLM_BASE_URL", "STUDIO_TRENDS_MODEL", "STUDIO_LLM_MODEL", "STUDIO_FACTCHECK_MODEL", "STUDIO_SCRIPT_MODEL"] as const;
const saved: Record<string, string | undefined> = {};

afterEach(() => {
  for (const key of envKeys) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

function rememberEnv() {
  for (const key of envKeys) saved[key] = process.env[key];
}

describe("live topic from trend scout", () => {
  it("carries a new idea through the desks and lets a failed script be retried", async () => {
    rememberEnv();
    process.env.ANTHROPIC_API_KEY = "test-key";
    process.env.EXA_API_KEY = "test-key";
    process.env.PIXABAY_API_KEY = "test-key";
    process.env.OPENAI_API_KEY = "test-key";
    process.env.STUDIO_FACTCHECK_MODEL = "claude-fable-5-2";
    delete process.env.GEMINI_API_KEY;
    delete process.env.XAI_API_KEY;
    delete process.env.YOUTUBE_API_KEY;
    delete process.env.PEXELS_API_KEY;
    delete process.env.TAVILY_API_KEY;
    delete process.env.LLM_BASE_URL;
    delete process.env.STUDIO_TRENDS_MODEL;
    delete process.env.STUDIO_LLM_MODEL;

    const dataDir = mkdtempSync(path.join(tmpdir(), "fk-live-"));
    dirs.push(dataDir);
    const clipFile = path.join(dataDir, "seed.mp4");
    await writePlaceholderClip(clipFile, 4);
    const clipBytes = readFileSync(clipFile);
    const publishedAt = new Date().toISOString();
    const sources = [
      { publisher: "Desk", title: "Manchester City and the written ruling", url: "https://news.example/city-1", publishedAt },
      { publisher: "Desk", title: "The page that followed the ruling", url: "https://news.example/city-2", publishedAt },
    ];
    let scriptFailures = 3;
    const fetchImpl = (async (url: string | URL, init?: RequestInit) => {
      const address = String(url);
      const body = String(init?.body ?? "");
      if (address.includes("api.exa.ai")) {
        return json({
          results: sources.map((source) => ({ title: source.title, url: source.url, publishedDate: source.publishedAt, text: "Manchester City received a written ruling." })),
        });
      }
      if (address.includes("reddit.com") || address.includes("trends.google.com")) return fail(404, "skipped");
      if (address.includes("pixabay.com/api")) {
        return json({
          hits: [{ pageURL: "https://pixabay.com/videos/city-desk", duration: 6, user: "Desk contributor", videos: { tiny: { url: "https://cdn.example/city-clip.mp4", width: 640 } } }],
        });
      }
      if (address.includes("cdn.example/city-clip.mp4")) {
        return { ok: true, status: 200, arrayBuffer: async () => clipBytes.buffer.slice(clipBytes.byteOffset, clipBytes.byteOffset + clipBytes.byteLength) } as Response;
      }
      if (address.includes("api.openai.com/v1/images")) {
        return json({ data: [{ b64_json: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==" }] });
      }
      if (address.includes("api.anthropic.com")) {
        const user = anthropicUser(body);
        if (user.includes("Logline:") && scriptFailures > 0) {
          scriptFailures -= 1;
          return fail(500, "overloaded");
        }
        return json({
          content: [{ type: "text", text: replyFor(user, sources) }],
          usage: { input_tokens: 20, output_tokens: 40 },
        });
      }
      return fail(404, "not used");
    }) as typeof fetch;

    const app = openStudio({ dataDir, media: "fast", sleep: async () => {}, fetchImpl });
    const created = app.createJob({ mode: "live", focus: "Manchester City", windowHours: 72 });
    let state = await settle(app, created.job.id, "trends");
    const trends = version<TrendsContent>(state, "trends");
    expect(trends.ideas.some((idea) => idea.id === IDEA)).toBe(true);
    await app.act(created.job.id, { action: "approve", stage: "trends", chosenTopicId: IDEA, actor: "Owner" });
    state = await settle(app, created.job.id, "research");
    const research = version<ResearchContent>(state, "research");
    expect(research.topics.some((topic) => topic.id === IDEA)).toBe(false);
    expect(research.summary).toContain("Manchester City");
    expect(research.summary.toLowerCase()).not.toContain("salah");
    await app.act(created.job.id, { action: "approve", stage: "research", actor: "Owner" });
    state = await settle(app, created.job.id);
    expect(state.stages.script.status).toBe("failed");
    expect(state.stages.script.error ?? "").not.toMatch(/Unknown topic/);
    expect(state.stages.trends.status).toBe("approved");
    expect(state.stages.research.status).toBe("approved");
    await app.act(created.job.id, { action: "retry", stage: "script", actor: "Owner" });
    state = await settle(app, created.job.id, "script");
    const script = version<ScriptContent>(state, "script");
    expect(script.title).toContain("Manchester City");
    expect(script.spokenText).toContain("Manchester City");
    expect(blob(script).toLowerCase()).not.toContain("salah");
    expect(blob(script).toLowerCase()).not.toContain("mock mode");
    await app.act(created.job.id, { action: "approve", stage: "script", actor: "Owner" });
    state = await settle(app, created.job.id, "storyboard");
    expect(version<StoryboardContent>(state, "storyboard").summary).toContain("Manchester City");
    state = await settle(app, created.job.id, "thumbnail_concepts");
    await app.act(created.job.id, { action: "approve", stage: "storyboard", actor: "Owner" });
    await app.act(created.job.id, { action: "approve", stage: "audio", actor: "Owner" });
    await app.act(created.job.id, { action: "approve", stage: "thumbnail_concepts", favouriteConceptId: "concepts-1", actor: "Owner" });
    state = await settle(app, created.job.id, "clips");
    const clips = version<{ clips: { id: string }[] }>(state, "clips");
    for (const clip of clips.clips) {
      await app.act(created.job.id, { action: "decide_clip", stage: "clips", clipId: clip.id, clipDecision: "approve", actor: "Owner" });
    }
    for (const photo of (clips as { photos?: { id: string }[] }).photos ?? []) {
      await app.act(created.job.id, { action: "decide_photo", stage: "clips", photoId: photo.id, photoDecision: "reject", actor: "Owner" });
    }
    await app.act(created.job.id, { action: "approve", stage: "clips", actor: "Owner" });
    state = await settle(app, created.job.id, "thumbnail");
    expect(version<ThumbnailContent>(state, "thumbnail").likenessNote.toLowerCase()).not.toContain("salah");
    await app.act(created.job.id, { action: "approve", stage: "thumbnail", actor: "Owner" });
    state = await settle(app, created.job.id, "video");
    await app.act(created.job.id, { action: "approve", stage: "video", actor: "Owner" });
    state = await settle(app, created.job.id, "metadata");
    const metadata = version<MetadataContent>(state, "metadata");
    expect(metadata.titles[0]?.text).toContain("Manchester City");
    expect(blob(metadata).toLowerCase()).not.toContain("salah");
    expect(state.events.map((event) => event.message).join(" ")).not.toMatch(/Unknown topic/);
    app.close();
  }, 120000);
});

function replyFor(user: string, sources: { publisher: string; title: string; url: string; publishedAt: string }[]): string {
  if (user.includes("Dated items") || user.includes("record_ideas")) {
    const ideas = [IDEA, "city-2", "city-3", "city-4", "city-5", "city-6", "city-7", "city-8"].map((id, index) => ({
      id,
      title: index === 0 ? "How Manchester City Waited on a Page Ruling" : `How Manchester City read page ${index + 1}`,
      hook: "A written ruling landed and the week bent around one page.",
      whyNow: "The page was published inside this window.",
      breakdown: { momentum: 10, recency: 10, demand: 8, fit: 12, evergreen: 6, rights: 6, reach: 15 },
      shelfLife: "weeks",
      confidence: "Two dated pages name the same ruling.",
      sources,
      subjects: [{ name: "Manchester City", kind: "club", role: "primary", breakout: "" }],
    }));
    return JSON.stringify({ ideas });
  }
  if (user.includes("Search notes")) {
    return JSON.stringify({
      summary: "Manchester City spent the week on a written page ruling. The film is that wait.",
      topics: [{ id: "research-shape", title: "A different research label", logline: "Not the chosen id.", shape: "story", mustName: ["Manchester City"], forbiddenSpellings: [], viralScore: 10, why: "Research offered another label.", thumbnailWords: [["PAGE", "RULING"]], recommended: true }],
      sources: [],
      verifyBeforePublish: ["Open the two news pages."],
      viralAssessment: { score: 70, verdict: "One club, one page.", matchesHits: [], risks: ["Check the date."], evergreen: false },
    });
  }
  if (user.includes("Logline:")) {
    const line = "Manchester City waited on a written ruling and the page that followed changed the week. ";
    return JSON.stringify({
      coldOpen: "The page was already on the desk when the ruling became public, and nobody in the room had read the last paragraph.",
      chapters: [{ id: "page", title: "The page", narration: line.repeat(20) }],
      spokenText: line.repeat(140),
      sources: [1, 2, 3, 4].map((number) => ({ publisher: "Desk", title: `City note ${number}`, date: "This week", url: `https://news.example/note-${number}`, note: "Dated page." })),
    });
  }
  if (user.includes("Spoken narration")) {
    return JSON.stringify({ verdict: "pass", findings: [{ claim: "The ruling is in the research pack.", detail: "The cited pages name the week.", status: "pass" }] });
  }
  if (user.includes("Visual notes:")) {
    return JSON.stringify({ summary: "Shots stay with Manchester City and the page.", shots: [{ chapterId: "page", narration: "The page arrived.", picture: "An empty desk and a printed page", seconds: 6, rights: "original_graphic" }] });
  }
  if (user.includes("Phase:")) {
    return JSON.stringify({
      direction: "One illustrated figure for the Manchester City story.",
      variants: [
        { label: "A", overlayWords: ["PAGE", "RULING"], prompt: "poster" },
        { label: "B", overlayWords: ["CITY", "WAIT"], prompt: "poster" },
        { label: "C", overlayWords: ["THE", "PAGE"], prompt: "poster" },
      ],
    });
  }
  if (user.includes("Approved title on the topic")) {
    const description = "Manchester City waited on a written ruling. This film is that week, told once, with the page named and no invented quotation. ".repeat(3);
    return JSON.stringify({
      titles: [{ text: "How Manchester City Waited on a Page Ruling", recommended: true, note: "Names the club." }],
      description,
      tags: ["Manchester City", "football story"],
      hashtags: ["#ManchesterCity"],
      chapters: [
        { seconds: 0, label: "The page" },
        { seconds: 60, label: "The wait" },
        { seconds: 120, label: "The ruling" },
        { seconds: 180, label: "The club" },
      ],
    });
  }
  if (user.includes("Storyboard:")) {
    return JSON.stringify({ queries: [{ beat: "page", query: "empty press conference table", kind: "stock" }] });
  }
  return JSON.stringify({ ideas: [] });
}

function anthropicUser(body: string): string {
  const parsed = JSON.parse(body) as { messages?: { content?: string }[] };
  return parsed.messages?.[0]?.content ?? "";
}

function json(body: unknown): Response {
  const raw = JSON.stringify(body);
  return { ok: true, status: 200, text: async () => raw, json: async () => JSON.parse(raw) } as Response;
}

function fail(status: number, message: string): Response {
  const raw = JSON.stringify({ error: { message } });
  return { ok: false, status, text: async () => raw, json: async () => JSON.parse(raw) } as Response;
}

async function settle(app: Studio, id: string, stage?: "trends" | "research" | "script" | "storyboard" | "thumbnail_concepts" | "clips" | "thumbnail" | "video" | "metadata") {
  let state = app.getJob(id)!;
  for (let i = 0; i < 8; i += 1) {
    if (stage && state.stages[stage].status === "awaiting_approval") return state;
    if (!stage && state.stages.script.status === "failed") return state;
    if (state.job.status !== "queued" && state.job.status !== "running" && state.job.status !== "needs_attention") return state;
    state = await app.tick(id);
  }
  return state;
}

function version<T>(state: NonNullable<ReturnType<Studio["getJob"]>>, stage: string): T {
  const current = state.stages[stage as keyof typeof state.stages];
  const found = state.versions.find((item) => item.stage === stage && item.version === current.currentVersion);
  if (!found) throw new Error(`missing ${stage}`);
  return found.content as T;
}

function blob(value: unknown): string {
  return JSON.stringify(value);
}
