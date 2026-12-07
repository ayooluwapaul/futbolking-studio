import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  audioMagic,
  mediaDuration,
  narrationSeconds,
  pictureBudget,
  planPicture,
  requireDuration,
} from "../src/studio/media";
import { openStudio } from "../src/studio/studio";
import type { AudioContent } from "../src/studio/types";

const dirs: string[] = [];

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

function mp3File(dir: string, name: string, seconds: number): string {
  const file = path.join(dir, name);
  execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", `sine=frequency=440:duration=${seconds}`, "-c:a", "libmp3lame", "-b:a", "128k", file], {
    stdio: "ignore",
  });
  return file;
}

describe("narration duration", () => {
  it("measures an mp3 even when the file is named wav", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "fk-mp3-"));
    dirs.push(dir);
    const mp3 = mp3File(dir, "narration.mp3", 1.6);
    const namedWav = path.join(dir, "narration-v1.wav");
    writeFileSync(namedWav, readFileSync(mp3));
    expect(audioMagic(namedWav)).toBe("mp3");
    const duration = await mediaDuration(namedWav);
    expect(duration).toBeGreaterThan(1.2);
    expect(duration).toBeLessThan(2.2);
    expect(await narrationSeconds(null, namedWav)).toBeCloseTo(duration, 1);
  });

  it("fails clearly when the file cannot be measured", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "fk-empty-"));
    dirs.push(dir);
    const file = path.join(dir, "notes.txt");
    writeFileSync(file, "not audio");
    await expect(requireDuration(file, "Audio")).rejects.toThrow(/ffprobe could not read it/);
    await expect(narrationSeconds(null, file)).rejects.toThrow(/nothing was re-recorded/);
    expect(() => pictureBudget("full", Number(null))).toThrow(/length is missing/);
  });

  it("plans a full-length picture by extending and cycling cards", () => {
    expect(pictureBudget("fast", 840)).toBe(2);
    expect(pictureBudget("full", 840)).toBe(840);
    const planned = planPicture([{ seconds: 4 }, { seconds: 4 }], [{ seconds: 2 }], 20);
    const total = planned.reduce((sum, item) => sum + item.seconds, 0);
    expect(total).toBeCloseTo(20, 1);
    expect(planned.filter((item) => item.kind === "frame").length).toBeGreaterThan(2);
    expect(planned.some((item) => item.kind === "clip")).toBe(true);
  });

  it("saves ElevenLabs audio as mp3 and records the measured length", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "fk-voice-"));
    dirs.push(dir);
    const sample = readFileSync(mp3File(dir, "sample.mp3", 1.5));
    const previous = process.env.ELEVENLABS_API_KEY;
    const anthropic = process.env.ANTHROPIC_API_KEY;
    const factcheck = process.env.STUDIO_FACTCHECK_MODEL;
    const base = process.env.LLM_BASE_URL;
    process.env.ELEVENLABS_API_KEY = "test-key";
    process.env.ANTHROPIC_API_KEY = "test-key";
    process.env.STUDIO_FACTCHECK_MODEL = "claude-fable-5-2";
    delete process.env.LLM_BASE_URL;
    const pack = scriptJson();
    const fetchImpl = (async (url: string | URL) => {
      const address = String(url);
      if (address.includes("pronunciation-dictionaries")) {
        return { ok: false, status: 404, text: async () => "{}", json: async () => ({}) } as Response;
      }
      if (address.includes("text-to-speech")) {
        expect(address).toContain("output_format=mp3_44100_128");
        return { ok: true, status: 200, arrayBuffer: async () => sample.buffer.slice(sample.byteOffset, sample.byteOffset + sample.byteLength) } as Response;
      }
      return { ok: true, status: 200, json: async () => ({ content: [{ type: "text", text: pack }], usage: { input_tokens: 1, output_tokens: 1 } }), text: async () => pack } as Response;
    }) as typeof fetch;
    const app = openStudio({ dataDir: dir, media: "full", sleep: async () => {}, fetchImpl });
    try {
      const created = app.createJob({ mode: "live", ownBrief: true, brief: "How Manchester City waited on a written page ruling this week." });
      let state = created;
      for (let i = 0; i < 6 && state.stages.research.status !== "awaiting_approval" && state.stages.research.status !== "failed"; i += 1) {
        state = await app.tick(created.job.id);
      }
      expect(state.stages.research.status, state.stages.research.error ?? "").toBe("awaiting_approval");
      await app.act(created.job.id, { action: "approve", stage: "research", actor: "Owner" });
      for (let i = 0; i < 6 && state.stages.script.status !== "awaiting_approval" && state.stages.script.status !== "failed"; i += 1) {
        state = await app.tick(created.job.id);
      }
      expect(state.stages.script.status, state.stages.script.error ?? "").toBe("awaiting_approval");
      await app.act(created.job.id, { action: "approve", stage: "script", actor: "Owner" });
      for (let i = 0; i < 4 && state.stages.audio.status !== "awaiting_approval"; i += 1) state = await app.tick(created.job.id);
      expect(state.stages.audio.status, state.stages.audio.error ?? "").toBe("awaiting_approval");
      const audio = state.versions.find((item) => item.stage === "audio")!;
      expect(audio.assets[0]?.path.endsWith(".mp3")).toBe(true);
      const content = audio.content as AudioContent;
      expect(content.fileSeconds).toBeGreaterThan(1);
      expect(content.programmeSeconds).toBeCloseTo(content.fileSeconds, 1);
      expect(content.spokenWpm).toBeGreaterThan(0);
      expect(content.sampleRate).toBe(44100);
    } finally {
      app.close();
      if (previous === undefined) delete process.env.ELEVENLABS_API_KEY;
      else process.env.ELEVENLABS_API_KEY = previous;
      if (anthropic === undefined) delete process.env.ANTHROPIC_API_KEY;
      else process.env.ANTHROPIC_API_KEY = anthropic;
      if (factcheck === undefined) delete process.env.STUDIO_FACTCHECK_MODEL;
      else process.env.STUDIO_FACTCHECK_MODEL = factcheck;
      if (base === undefined) delete process.env.LLM_BASE_URL;
      else process.env.LLM_BASE_URL = base;
    }
  });
});

function scriptJson(): string {
  return JSON.stringify({
    summary: "Manchester City waited on a written ruling.",
    topics: [{ id: "owner-brief", title: "How Manchester City waited", logline: "A page and a ruling.", shape: "story", mustName: ["Manchester City"], forbiddenSpellings: [], viralScore: 10, why: "The page is the story.", thumbnailWords: [["PAGE", "RULING"]], recommended: true }],
    coldOpen: "The page was already on the desk when Manchester City's ruling became public and the room went quiet.",
    chapters: [{ id: "page", title: "The page", narration: "Manchester City waited." }],
    spokenText: "Manchester City waited on the written ruling. ".repeat(8),
    sources: [1, 2, 3, 4].map((number) => ({ publisher: "Desk", title: `Note ${number}`, date: "Today", url: `https://news.example/${number}`, note: "Page." })),
    verdict: "pass",
    findings: [{ claim: "The page is the story.", detail: "The brief names it.", status: "pass" }],
  });
}
