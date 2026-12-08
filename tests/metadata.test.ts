import { describe, expect, it } from "vitest";
import { normaliseMetadata } from "../src/studio/desks";
import type { ScriptContent, TopicCandidate } from "../src/studio/types";

const topic: TopicCandidate = {
  id: "page-ruling",
  title: "How Manchester City Waited on a Page Ruling",
  logline: "A written ruling landed and the week bent around one page.",
  shape: "story",
  mustName: ["Manchester City"],
  forbiddenSpellings: [],
  viralScore: 70,
  why: "The page was published this week.",
  thumbnailWords: [["PAGE", "RULING"]],
  recommended: true,
};

const script = {
  title: topic.title,
  coldOpen: "The page was already on the desk when the ruling became public.",
  chapters: [
    { id: "page", title: "The page", narration: "Manchester City waited on the written ruling.", sources: [] },
    { id: "wait", title: "The wait", narration: "Nobody in the room had read the last paragraph.", sources: [] },
    { id: "ruling", title: "The ruling", narration: "The ruling named the week and nothing else.", sources: [] },
    { id: "club", title: "The club", narration: "The club read it once and then again.", sources: [] },
  ],
  spokenText: "Manchester City waited on a written ruling. ".repeat(12),
  wordCount: 60,
  estimatedMinutes: 1,
  targetWpm: 172,
  recastFromTactical: false,
  quotePolicy: "No invented quotations.",
  sources: [],
  verifyBeforePublish: ["Open the page."],
  visualNotes: [],
  handover: "Editor takes the approved script.",
} as ScriptContent;

const story = "Manchester City spent the week on a written page ruling. The film is that wait, told once, with the page named and no invented quotation. ".repeat(2);

describe("metadata JSON", () => {
  it("reads the title key from a live model response", () => {
    const result = normaliseMetadata(
      JSON.stringify({
        titles: [
          { title: "958 Pages: The Ruling Manchester City Could Not Rush", recommended: true, note: "Names the club and the document." },
          { title: "How Manchester City Waited on One Page", recommended: false, note: "Shorter." },
        ],
        description: story,
        chapters: [
          { label: "The page", seconds: 0 },
          { label: "The wait", seconds: 90 },
          { label: "The ruling", seconds: 180 },
          { label: "The club", seconds: 240 },
        ],
        licensing: { footageCleared: true, broadcastAudio: true, matchFootageCleared: true },
      }),
      script,
      topic,
    );
    expect(result.titles[0]).toEqual({
      text: "958 Pages: The Ruling Manchester City Could Not Rush",
      recommended: true,
      note: "Names the club and the document.",
    });
    expect(result.titles[1]?.text).toBe("How Manchester City Waited on One Page");
    expect(result.licensing.footageCleared).toBe(false);
    expect(result.licensing.broadcastAudio).toBe(false);
  });

  it("accepts a plain string and still accepts text", () => {
    const result = normaliseMetadata(
      JSON.stringify({
        titles: ["958 Pages, told once", { text: "How Manchester City waited", recommended: true, note: "The text key." }, { name: "The page and the club", note: "A name." }],
        description: story,
      }),
      script,
      topic,
    );
    expect(result.titles.map((title) => title.text)).toEqual(["958 Pages, told once", "How Manchester City waited", "The page and the club"]);
    expect(result.titles[1]).toEqual({ text: "How Manchester City waited", recommended: true, note: "The text key." });
    expect(result.titles[0]?.recommended).toBe(false);
  });

  it("parses m:ss and h:mm:ss chapter strings", () => {
    const result = normaliseMetadata(
      JSON.stringify({
        titles: [{ text: "How Manchester City waited", recommended: true, note: "Clock." }],
        description: story,
        chapters: [
          { label: "The page", seconds: 0 },
          { title: "The wait", time: "1:30" },
          { label: "The ruling", start: "1:02:05" },
          { name: "The club", seconds: "150" },
        ],
      }),
      script,
      topic,
    );
    expect(result.chapters.map((chapter) => [chapter.label, chapter.seconds])).toEqual([
      ["The page", 0],
      ["The wait", 90],
      ["The ruling", 3725],
      ["The club", 150],
    ]);
  });

  it("drops a garbage source URL and tells the publisher to fix it", () => {
    const paragraph = encodeURIComponent("The unrelated article text goes on about a different sport and a different week. ".repeat(4));
    const huge = `https://www.realgm.com/soccer/news/story/${paragraph}`;
    const spaced = "https://example.com/files/word%20word%20word%20word%20word%20word";
    const result = normaliseMetadata(
      JSON.stringify({
        titles: [{ title: "958 Pages: The Ruling Manchester City Could Not Rush", recommended: true, note: "Source check." }],
        description: `${story}\nhttps://news.example/city-ruling\n${huge}\n${spaced}`,
      }),
      script,
      topic,
    );
    expect(huge.length).toBeGreaterThan(200);
    expect(result.description).toContain("https://news.example/city-ruling");
    expect(result.description).not.toContain("realgm.com");
    expect(result.description).not.toContain("example.com/files");
    expect(result.publishing.doNot.some((line) => /fix the source link before you publish/i.test(line))).toBe(true);
  });
});
