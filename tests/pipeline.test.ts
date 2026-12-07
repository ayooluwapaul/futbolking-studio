import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openStudio, type Studio } from "../src/studio/studio";
import type { JobState, QaContent, ScriptContent, StageKey } from "../src/studio/types";
import { StudioError } from "../src/studio/types";

const dirs: string[] = [];

function studio(): Studio {
  const dataDir = mkdtempSync(path.join(tmpdir(), "fk-"));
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
  while (dirs.length) {
    rmSync(dirs.pop()!, { recursive: true, force: true });
  }
});

async function untilSettled(app: Studio, id: string): Promise<JobState> {
  let state = app.getJob(id)!;
  for (let i = 0; i < 8; i += 1) {
    if (state.job.status !== "queued" && state.job.status !== "running") return state;
    state = await app.tick(id);
  }
  throw new Error(`still ${state.job.status}`);
}

const ORDER: { stage: StageKey; extra?: Record<string, unknown> }[] = [
  { stage: "trends", extra: { chosenTopicId: "salah-wait" } },
  { stage: "research" },
  { stage: "script" },
  { stage: "audio" },
  { stage: "storyboard" },
  { stage: "clips" },
  { stage: "thumbnail_concepts", extra: { favouriteConceptId: "concepts-1" } },
  { stage: "video" },
  { stage: "thumbnail" },
  { stage: "metadata" },
  { stage: "qa" },
  { stage: "package", extra: { packageAck: true } },
];

async function approveThrough(app: Studio, id: string, until: StageKey) {
  for (const step of ORDER) {
    const state = await untilSettled(app, id);
    expect(state.stages[step.stage].status, step.stage).toBe("awaiting_approval");
    if (step.stage === "clips") {
      const version = state.versions.find((item) => item.stage === "clips" && item.version === state.stages.clips.currentVersion);
      const clips = (version?.content as { clips: { id: string }[] }).clips;
      for (const clip of clips) {
        await app.act(id, { action: "decide_clip", stage: "clips", clipId: clip.id, clipDecision: "approve", actor: "Owner" });
      }
      const photos = (version?.content as { photos?: { id: string }[] }).photos ?? [];
      for (const photo of photos) {
        await app.act(id, { action: "decide_photo", stage: "clips", photoId: photo.id, photoDecision: "approve", actor: "Owner" });
      }
    }
    await app.act(id, { action: "approve", stage: step.stage, actor: "Owner", ...step.extra });
    if (step.stage === until) return;
  }
}

describe("FutbolKing pipeline", () => {
  it("walks every gate to a package and never publishes", async () => {
    const app = studio();
    const created = app.createJob({ demo: true });
    await approveThrough(app, created.job.id, "package");
    const done = app.getJob(created.job.id)!;
    expect(done.job.status).toBe("ready");
    expect(done.job.packageAck).toBe(true);
    expect(done.history.filter((item) => item.action === "approve")).toHaveLength(12);
    expect(done.history.map((item) => item.action)).not.toContain("publish");
    const script = done.versions.find((item) => item.stage === "script")!.content as ScriptContent;
    expect(script.wordCount).toBeGreaterThan(2060);
    expect(script.wordCount).toBeLessThan(2580);
    expect(script.spokenText).not.toMatch(/[“”"]/);
    const zip = done.versions.find((item) => item.stage === "package")!.assets[0]!.path;
    const listing = execFileSync("unzip", ["-l", app.assetPath(done.job.id, zip)!], { encoding: "utf8" });
    for (const name of ["script.md", "licensing.md", "publishing.md", "README.txt", "qa.json", "credits.md"]) {
      expect(listing).toContain(name);
    }
    expect(listing).toContain(".wav");
    expect(listing).toContain("EDITOR-BRIEF.md");
    expect(listing).toContain(".png");
    await expect(app.act(done.job.id, { action: "approve", stage: "package", packageAck: true })).rejects.toThrow();
    app.close();
  });

  it("does not treat silence or another tick as approval", async () => {
    const app = studio();
    const created = app.createJob({ demo: true });
    const waiting = await untilSettled(app, created.job.id);
    const costs = waiting.costs.length;
    const revision = waiting.job.checkpointRevision;
    for (let i = 0; i < 4; i += 1) await app.tick(created.job.id);
    const again = app.getJob(created.job.id)!;
    expect(again.stages.trends.status).toBe("awaiting_approval");
    expect(again.stages.trends.approvedVersion).toBeNull();
    expect(again.costs).toHaveLength(costs);
    expect(again.job.status).toBe("awaiting_approval");
    expect(again.job.checkpointRevision).toBeGreaterThanOrEqual(revision);
    app.close();
  });

  it("survives a restart while it is waiting", async () => {
    const dataDir = mkdtempSync(path.join(tmpdir(), "fk-"));
    dirs.push(dataDir);
    const first = openStudio({ dataDir, media: "fast", sleep: async () => {} });
    const created = first.createJob({ demo: true });
    await untilSettled(first, created.job.id);
    const costs = first.getJob(created.job.id)!.costs.length;
    first.close();
    const second = openStudio({ dataDir, media: "fast", sleep: async () => {} });
    const loaded = second.getJob(created.job.id)!;
    expect(loaded.stages.trends.status).toBe("awaiting_approval");
    expect(loaded.costs).toHaveLength(costs);
    await second.act(created.job.id, { action: "approve", stage: "trends", chosenTopicId: "salah-wait" });
    const next = await untilSettled(second, created.job.id);
    expect(next.stages.research.status).toBe("awaiting_approval");
    expect(next.costs.length).toBe(costs + 1);
    second.close();
  });

  it("invalidates later stages when an approved script changes", async () => {
    const app = studio();
    const id = app.createJob({ demo: true }).job.id;
    await approveThrough(app, id, "audio");
    const before = app.getJob(id)!;
    expect(before.stages.audio.status).toBe("approved");
    await app.act(id, {
      action: "request_revision",
      stage: "script",
      feedback: "Hold longer on the Chelsea bench. Do not add a quotation.",
    });
    const revised = await untilSettled(app, id);
    expect(revised.stages.script.status).toBe("awaiting_approval");
    expect(revised.stages.script.currentVersion).toBe(2);
    expect(revised.stages.audio.approvedVersion).toBeNull();
    expect(revised.stages.audio.status).toBe("invalidated");
    expect(revised.stages.video.approvedVersion).toBeNull();
    expect(revised.stages.video.currentVersion).toBeNull();
    const audioVersions = revised.versions.filter((item) => item.stage === "audio");
    expect(audioVersions).toHaveLength(1);
    await app.act(id, { action: "approve", stage: "script" });
    const resubmitted = await untilSettled(app, id);
    expect(resubmitted.stages.audio.status).toBe("awaiting_approval");
    expect(resubmitted.stages.audio.approvedVersion).toBeNull();
    expect(resubmitted.versions.filter((item) => item.stage === "audio").length).toBeGreaterThan(1);
    app.close();
  });

  it("pauses without spending another call, and cancel sticks", async () => {
    const app = studio();
    const id = app.createJob({ demo: true }).job.id;
    const waiting = await untilSettled(app, id);
    const costs = waiting.costs.length;
    await app.act(id, { action: "pause" });
    await app.tick(id);
    expect(app.getJob(id)!.job.status).toBe("paused");
    expect(app.getJob(id)!.costs).toHaveLength(costs);
    await expect(
      app.act(id, { action: "request_revision", stage: "research", feedback: "Try a different angle please." }),
    ).rejects.toBeInstanceOf(StudioError);
    await app.act(id, { action: "resume" });
    await app.act(id, { action: "cancel" });
    const cancelled = await app.tick(id);
    expect(cancelled.job.status).toBe("cancelled");
    expect(cancelled.stages.trends.status).not.toBe("awaiting_approval");
    app.close();
  });

  it("sends a later stage back to the script", async () => {
    const app = studio();
    const id = app.createJob({ demo: true }).job.id;
    await approveThrough(app, id, "video");
    await app.act(id, { action: "reject", stage: "video", toStage: "script", feedback: "The cold open is still too tidy." });
    const sent = await untilSettled(app, id);
    expect(sent.stages.script.status).toBe("awaiting_approval");
    expect(sent.stages.script.approvedVersion).toBeNull();
    expect(sent.stages.video.approvedVersion).toBeNull();
    expect(sent.history.some((item) => item.action === "reject" && item.toStage === "script")).toBe(true);
    app.close();
  });

  it("refuses a clean QA approval when a check fails, and refuses the package without the tick", async () => {
    const app = studio();
    const id = app.createJob({ demo: true }).job.id;
    await approveThrough(app, id, "qa");
    const ready = await untilSettled(app, id);
    expect(ready.stages.package.status).toBe("awaiting_approval");
    const report = ready.versions.find((item) => item.stage === "qa")!.content as QaContent;
    expect(report.checks.some((check) => check.id === "no-publish")).toBe(true);
    await expect(app.act(id, { action: "approve", stage: "package", packageAck: false })).rejects.toThrow(/confirmation/i);
    app.close();
  });

  it("records retries and then fails cleanly", async () => {
    const dataDir = mkdtempSync(path.join(tmpdir(), "fk-"));
    dirs.push(dataDir);
    const app = openStudio({ dataDir, media: "fast", sleep: async () => {}, faults: { llm: 2 } });
    const id = app.createJob({ demo: true }).job.id;
    const state = await untilSettled(app, id);
    expect(state.stages.trends.status).toBe("awaiting_approval");
    expect(state.events.some((event) => event.message.includes("recovered"))).toBe(true);
    app.close();

    const failing = openStudio({ dataDir: mkdtempSync(path.join(tmpdir(), "fk-")), media: "fast", sleep: async () => {}, faults: { llm: 6 } });
    dirs.push(failing.dataDir);
    const failId = failing.createJob({ demo: true }).job.id;
    const failed = await untilSettled(failing, failId);
    expect(failed.stages.trends.status).toBe("failed");
    expect(failed.job.status).toBe("needs_attention");
    expect(failed.stages.script.approvedVersion).toBeNull();
    failing.close();
  });

  it("refuses live mode when no model key is set", () => {
    const previous = process.env.ANTHROPIC_API_KEY;
    const openai = process.env.OPENAI_API_KEY;
    const base = process.env.LLM_BASE_URL;
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.LLM_BASE_URL;
    const app = studio();
    expect(() => app.createJob({ brief: "A story about a winger who was left on the bench.", mode: "live" })).toThrow(/Live mode/);
    app.close();
    if (previous) process.env.ANTHROPIC_API_KEY = previous;
    if (openai) process.env.OPENAI_API_KEY = openai;
    if (base) process.env.LLM_BASE_URL = base;
  });
});
