import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildEditorPack, chaptersCsv, creditsDocument, folderOpenCommand, timeNarration, toSrt, wantsGrokPreview, wantsRoughPreview } from "../src/studio/handoff";
import { writeToneWav } from "../src/studio/media";
import type { NarrationTake } from "../src/studio/pacing";

const dirs: string[] = [];

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

const takes: NarrationTake[] = [
  { type: "narration", text: "one two three four five", chapterId: "open", chapterTitle: "Open" },
  { type: "silence", seconds: 1.6, kind: "chapter", where: "Night" },
  { type: "call", text: "And it is in", chapterId: "night", chapterTitle: "Night" },
  { type: "narration", text: "six seven eight nine ten", chapterId: "night", chapterTitle: "Night" },
];

describe("editor handoff", () => {
  it("times chapters from word counts against the measured duration", () => {
    const events = timeNarration(takes, 60);
    const open = events.find((event) => event.kind === "chapter" && event.label === "Open");
    const night = events.find((event) => event.kind === "chapter" && event.label === "Night");
    const gap = events.find((event) => event.kind === "pause" && event.label === "Gap between chapters");
    const speech = 60 - 1.6;
    const openEnd = (5 / 14) * speech;
    expect(open?.start).toBeCloseTo(0, 5);
    expect(open?.end).toBeCloseTo(openEnd, 5);
    expect(gap?.start).toBeCloseTo(openEnd, 5);
    expect(gap?.end).toBeCloseTo(openEnd + 1.6, 5);
    expect(night?.start).toBeCloseTo(openEnd + 1.6, 5);
    expect(night?.end).toBeCloseTo(60, 5);
    const csv = chaptersCsv(events, "estimated");
    expect(csv.split("\n")[0]).toBe("kind,label,start,end,method,text");
    expect(csv).toContain("estimated");
    expect(csv).toContain("And it is in");
  });

  it("writes an SRT cue with comma milliseconds", () => {
    const srt = toSrt([{ start: 0, end: 2.5, text: "Hello there." }]);
    expect(srt).toBe("1\n00:00:00,000 --> 00:00:02,500\nHello there.\n");
  });

  it("puts photo, music and source lines in the credits", () => {
    const text = creditsDocument({
      photos: [{ credit: "Photo: Jane Doe / Wikimedia Commons / CC BY-SA 4.0", pageUrl: "https://commons.wikimedia.org/wiki/File:Ground.jpg", licence: "CC BY-SA 4.0" }],
      music: { title: "Night", artist: "Ada", source: "Openverse", licence: "CC BY 4.0", attribution: '"Night" by Ada is licensed under CC BY 4.0.' },
      sources: [{ publisher: "Desk", title: "The page", url: "https://news.example/page" }],
      metadata: { title: "How the week turned", description: "One story.", tags: ["Manchester City"] },
    });
    expect(text).toContain("Photo: Jane Doe / Wikimedia Commons / CC BY-SA 4.0");
    expect(text).toContain('"Night" by Ada is licensed under CC BY 4.0.');
    expect(text).toContain("https://news.example/page");
    expect(text).toContain("How the week turned");
  });

  it("packs the files and the zip without calling Grok", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "fk-pack-"));
    dirs.push(root);
    const narration = path.join(root, "audio.wav");
    writeToneWav(narration, 1.2);
    const pack = await buildEditorPack({
      jobRoot: root,
      version: 1,
      title: "The week",
      duration: 60,
      narrationFile: narration,
      takes,
      timingMethod: "estimated",
      shots: [
        { number: 1, narration: "The open", picture: "A title card", rights: "original_graphic", seconds: 10 },
        { number: 2, narration: "The match", picture: "The night itself", rights: "needs_licensed_footage", seconds: 20 },
      ],
      photos: [],
      clips: [],
      music: null,
      thumbnails: [],
      sources: [{ publisher: "Desk", title: "Note", url: "https://news.example/note" }],
      metadata: null,
    });
    for (const name of ["EDITOR-BRIEF.md", "CREDITS.txt", "chapters.csv", "chapters.txt", "script.md", "script.pdf", "shot-list.csv", "shot-list.md", "captions/narration.srt", "captions/narration.vtt", "narration/narration.wav"]) {
      expect(pack.files, name).toContain(name);
    }
    expect(readFileSync(path.join(root, pack.folder, "shot-list.md"), "utf8")).toContain("editor must source");
    expect(readFileSync(path.join(root, pack.folder, "script.pdf")).subarray(0, 5).toString()).toBe("%PDF-");
    const listing = execFileSync("unzip", ["-l", path.join(root, pack.zip)], { encoding: "utf8" });
    expect(listing).toContain("EDITOR-BRIEF.md");
    expect(listing).toContain("narration.srt");
    expect(wantsRoughPreview(undefined, null)).toBe(false);
    expect(wantsGrokPreview(undefined, null, undefined)).toBe(false);
    expect(wantsGrokPreview(undefined, "rough-preview")).toBe(false);
    expect(folderOpenCommand("/tmp/pack", "darwin").command).toBe("open");
  });
});
