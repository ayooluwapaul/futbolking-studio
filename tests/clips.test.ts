import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { clipWindow, creditsFor, labelRisk, trimClip } from "../src/studio/clips";
import { openStudio, type Studio } from "../src/studio/studio";
import type { ClipsContent, StageKey, VideoContent } from "../src/studio/types";

const dirs: string[] = [];

function studio(): Studio {
  const dataDir = mkdtempSync(path.join(tmpdir(), "fk-clips-"));
  dirs.push(dataDir);
  return openStudio({
    dataDir,
    media: "fast",
    sleep: async () => {},
    fetchImpl: (async () => {
      throw new Error("mock mode called the network");
    }) as typeof fetch,
  });
}

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

async function untilSettled(app: Studio, id: string) {
  let state = app.getJob(id)!;
  for (let i = 0; i < 8; i += 1) {
    if (state.job.status !== "queued" && state.job.status !== "running") return state;
    state = await app.tick(id);
  }
  throw new Error(`still ${state.job.status}`);
}

const ORDER: StageKey[] = ["trends", "research", "script", "audio", "storyboard", "clips"];

async function approveTo(app: Studio, id: string, until: StageKey) {
  for (const stage of ORDER) {
    const state = await untilSettled(app, id);
    expect(state.stages[stage].status, stage).toBe("awaiting_approval");
    if (stage === "clips") {
      const content = state.versions.find((item) => item.stage === "clips")!.content as ClipsContent;
      for (const clip of content.clips) {
        const decision = clip.risk === "high" ? "reject" : "approve";
        await app.act(id, { action: "decide_clip", stage: "clips", clipId: clip.id, clipDecision: decision, actor: "Owner" });
      }
      for (const photo of content.photos ?? []) {
        await app.act(id, { action: "decide_photo", stage: "clips", photoId: photo.id, photoDecision: "reject", actor: "Owner" });
      }
    }
    await app.act(id, {
      action: "approve",
      stage,
      actor: "Owner",
      ...(stage === "trends" ? { chosenTopicId: "salah-wait" } : {}),
    });
    if (stage === until) return;
  }
}

describe("clip rules", () => {
  it("trims online clips into the 3 to 8 second window and drops anything shorter", () => {
    expect(trimClip(2, { min: 3, max: 8 }).usable).toBe(false);
    expect(trimClip(3, { min: 3, max: 8 })).toMatchObject({ usable: true, seconds: 3 });
    expect(trimClip(40, { min: 3, max: 8 })).toMatchObject({ usable: true, seconds: 8 });
    expect(trimClip(0, { min: 3, max: 8 }).usable).toBe(false);
    expect(clipWindow()).toEqual({ min: 3, max: 8 });
  });

  it("labels stock and off-field low, news medium, and match broadcasts high", () => {
    expect(labelRisk({ licence: "Pexels Licence", platform: "pexels", title: "stadium", queryKind: "stock", uploader: "Ada" }).risk).toBe("low");
    expect(labelRisk({ licence: "Pixabay Content Licence", platform: "pixabay", title: "crowd", queryKind: "stock", uploader: "Bo" }).risk).toBe("low");
    expect(
      labelRisk({
        licence: "Platform terms, not a stock licence",
        platform: "youtube",
        title: "airport arrival",
        queryKind: "off_field",
        uploader: "official club account",
      }).risk,
    ).toBe("low");
    expect(
      labelRisk({
        licence: "Platform terms, not a stock licence",
        platform: "youtube",
        title: "press conference",
        queryKind: "news",
        uploader: "BBC Sport",
      }).risk,
    ).toBe("medium");
    expect(
      labelRisk({
        licence: "Platform terms, not a stock licence",
        platform: "youtube",
        title: "Premier League highlights",
        queryKind: "off_field",
        uploader: "Sky Sports",
      }).risk,
    ).toBe("high");
    expect(
      labelRisk({
        licence: "Platform terms, not a stock licence",
        platform: "youtube",
        title: "night",
        queryKind: "match",
        uploader: "fan channel",
      }).risk,
    ).toBe("high");
  });

  it("credits only the clips a person approved", () => {
    const text = creditsFor([
      {
        id: "a",
        beat: "cold",
        query: "stadium",
        file: "clips/a.mp4",
        sourceUrl: "https://www.pexels.com/video/1",
        uploader: "Ada",
        platform: "pexels",
        licence: "Pexels Licence",
        downloadedAt: "2026-12-03T00:00:00.000Z",
        durationSeconds: 4,
        sourceAudio: "muted",
        risk: "low",
        riskReason: "stock",
        decision: "approve",
        title: "Stadium dusk",
      },
      {
        id: "b",
        beat: "match",
        query: "goal",
        file: "clips/b.mp4",
        sourceUrl: "https://youtube.com/watch?v=1",
        uploader: "Sky",
        platform: "youtube",
        licence: "Platform terms, not a stock licence",
        downloadedAt: "2026-12-03T00:00:00.000Z",
        durationSeconds: 6,
        sourceAudio: "muted",
        risk: "high",
        riskReason: "broadcast",
        decision: "reject",
        title: "Premier League highlights",
      },
    ]);
    expect(text).toContain("https://www.pexels.com/video/1");
    expect(text).not.toContain("youtube.com");
  });

  it("refuses to approve the gate while a clip is undecided, and a later change clears the edit", async () => {
    const app = studio();
    const id = app.createJob({ demo: true }).job.id;
    await approveTo(app, id, "storyboard");
    const waiting = await untilSettled(app, id);
    expect(waiting.stages.clips.status).toBe("awaiting_approval");
    await expect(app.act(id, { action: "approve", stage: "clips", actor: "Owner" })).rejects.toThrow(/Decide every clip/);
    const content = waiting.versions.find((item) => item.stage === "clips")!.content as ClipsContent;
    expect(content.clips.length).toBeGreaterThan(0);
    expect(content.clips.every((clip) => clip.sourceAudio === "muted")).toBe(true);
    for (const clip of content.clips) {
      await app.act(id, {
        action: "decide_clip",
        stage: "clips",
        clipId: clip.id,
        clipDecision: clip.risk === "high" ? "reject" : "approve",
        actor: "Owner",
      });
    }
    for (const photo of content.photos ?? []) {
      await app.act(id, { action: "decide_photo", stage: "clips", photoId: photo.id, photoDecision: "reject", actor: "Owner" });
    }
    await app.act(id, { action: "approve", stage: "clips", actor: "Owner" });
    const cut = await untilSettled(app, id);
    expect(cut.stages.video.status).toBe("awaiting_approval");
    const video = cut.versions.find((item) => item.stage === "video")!.content as VideoContent;
    const approvedIds = content.clips.filter((clip) => clip.risk !== "high").map((clip) => clip.id);
    expect(video.sourcedClips?.map((clip) => clip.id)).toEqual(approvedIds);
    expect(video.sourcedClips?.some((clip) => clip.risk === "high")).toBe(false);
    await app.act(id, { action: "request_revision", stage: "clips", feedback: "Drop the stadium exterior and keep the arrival.", actor: "Owner" });
    const cleared = await untilSettled(app, id);
    expect(cleared.stages.clips.status).toBe("awaiting_approval");
    expect(cleared.stages.video.approvedVersion).toBeNull();
    expect(cleared.stages.video.status).toBe("invalidated");
    app.close();
  });
});