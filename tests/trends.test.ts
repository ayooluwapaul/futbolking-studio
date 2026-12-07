import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openStudio } from "../src/studio/studio";
import type { ResearchContent, TrendsContent } from "../src/studio/types";
import { briefFromIdea, filterHits, normaliseIdeas, sampleTrends, viralScore, withinWindow, type TrendHit } from "../src/studio/trends";

const dirs: string[] = [];

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

const now = new Date("2026-12-07T12:00:00.000Z");

function hit(url: string, hoursAgo: number): TrendHit {
  return {
    publisher: "Desk",
    title: `Item ${url}`,
    url,
    publishedAt: new Date(now.getTime() - hoursAgo * 60 * 60 * 1000).toISOString(),
    text: "A dated football report.",
    origin: "exa",
  };
}

describe("trend scoring and the window", () => {
  it("caps each part and sums them", () => {
    expect(viralScore({ momentum: 99, recency: 99, demand: 99, fit: 99, evergreen: 99, rights: 99, reach: 99 })).toBe(100);
    expect(viralScore({ momentum: 10, recency: 5, demand: 4, fit: 3, evergreen: 2, rights: 1, reach: 6 })).toBe(31);
    expect(viralScore({ momentum: Number.NaN, recency: -4, demand: 0, fit: 0, evergreen: 0, rights: 0, reach: 0 })).toBe(0);
  });

  it("keeps only dated items inside the window and drops a repeated URL", () => {
    const kept = filterHits([hit("https://a.example/1", 10), hit("https://a.example/1", 10), hit("https://b.example/2", 80), hit("https://c.example/3", -1)], now, 72);
    expect(kept.map((item) => item.url)).toEqual(["https://a.example/1"]);
    expect(withinWindow("not-a-date", now, 72)).toBe(false);
  });

  it("drops an idea that cannot cite two sources from the search", () => {
    const allowed = [hit("https://a.example/1", 2), hit("https://b.example/2", 3)];
    const text = JSON.stringify({
      ideas: [
        {
          id: "one-source",
          title: "A story with only one clipping",
          hook: "This should be thrown out of the list.",
          whyNow: "One page is not enough.",
          breakdown: { momentum: 10, recency: 10, demand: 10, fit: 10, evergreen: 5, rights: 5 },
          shelfLife: "days",
          sources: [{ publisher: "Desk", title: "Only one", url: "https://a.example/1", publishedAt: allowed[0]!.publishedAt }],
        },
        {
          id: "invented",
          title: "A story the model invented",
          hook: "The links are not in the search.",
          whyNow: "Memory filled the gap.",
          breakdown: { momentum: 20, recency: 20, demand: 20, fit: 15, evergreen: 10, rights: 10 },
          shelfLife: "evergreen",
          sources: [
            { publisher: "Nowhere", title: "Made up", url: "https://invented.example/no", publishedAt: allowed[0]!.publishedAt },
            { publisher: "Nowhere", title: "Also made up", url: "https://invented.example/nope", publishedAt: allowed[1]!.publishedAt },
          ],
        },
        {
          id: "kept",
          title: "How the window held two reports",
          hook: "Two dated pages, and nothing else.",
          whyNow: "Both reports landed inside the window.",
          breakdown: { momentum: 40, recency: 3, demand: 2, fit: 4, evergreen: 1, rights: 1 },
          shelfLife: "weeks",
          sources: [
            { publisher: "Desk", title: "First", url: "https://a.example/1", publishedAt: allowed[0]!.publishedAt },
            { publisher: "Desk", title: "Second", url: "https://b.example/2", publishedAt: allowed[1]!.publishedAt },
          ],
        },
      ],
    });
    const ideas = normaliseIdeas(text, allowed, now, 72);
    expect(ideas.map((idea) => idea.id)).toEqual(["kept"]);
    expect(ideas[0]!.score).toBe(20 + 3 + 2 + 4 + 1 + 1);
    expect(ideas[0]!.estimateNote.toLowerCase()).toContain("estimate");
    expect(ideas[0]!.sources).toHaveLength(2);
  });
});

describe("picking an idea", () => {
  it("writes the chosen idea into the brief that research then reads", async () => {
    const dataDir = mkdtempSync(path.join(tmpdir(), "fk-trend-"));
    dirs.push(dataDir);
    const app = openStudio({
      dataDir,
      media: "fast",
      sleep: async () => {},
      fetchImpl: (async () => {
        throw new Error("mock mode called the network");
      }) as typeof fetch,
    });
    const created = app.createJob({ focus: "", windowHours: 72, mode: "mock" });
    expect(created.job.brief.length).toBeGreaterThan(0);
    let state = created;
    for (let i = 0; i < 6 && state.stages.trends.status !== "awaiting_approval"; i += 1) {
      state = await app.tick(created.job.id);
    }
    const trends = state.versions.find((item) => item.stage === "trends")!.content as TrendsContent;
    expect(trends.sample).toBe(true);
    expect(trends.ideas.length).toBeGreaterThanOrEqual(8);
    expect(trends.note.toLowerCase()).toContain("not");
    const idea = trends.ideas.find((item) => item.id === "suarez-2014")!;
    expect(idea.sources.length).toBeGreaterThanOrEqual(2);
    await app.act(created.job.id, { action: "approve", stage: "trends", chosenTopicId: idea.id, actor: "Owner" });
    const picked = app.getJob(created.job.id)!;
    expect(picked.job.brief).toBe(briefFromIdea(idea));
    expect(picked.job.title).toBe(idea.title);
    state = picked;
    for (let i = 0; i < 6 && state.stages.research.status !== "awaiting_approval"; i += 1) {
      state = await app.tick(created.job.id);
    }
    const research = state.versions.find((item) => item.stage === "research")!.content as ResearchContent;
    expect(research.summary).toContain("Liverpool");
    expect(state.job.brief).toContain(idea.sources[0]!.url);
    app.close();
  });
});
