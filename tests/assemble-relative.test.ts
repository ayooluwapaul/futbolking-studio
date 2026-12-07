import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { illustrateGrokClips } from "../src/studio/grok-video";
import { concatFileLine, ensureDir, mediaDuration, stitchProgramme, trimFfmpegError, writeToneWav } from "../src/studio/media";
import { renderCard } from "../src/studio/poster";
import { writeFileSync } from "node:fs";

const ffmpegReady = spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status === 0 && spawnSync("ffprobe", ["-version"], { stdio: "ignore" }).status === 0;
const scratch = mkdtempSync(path.join(tmpdir(), "fk-rel-"));
let previous = "";

beforeAll(() => {
  previous = process.cwd();
  process.chdir(scratch);
});

afterAll(() => {
  if (previous) process.chdir(previous);
  rmSync(scratch, { recursive: true, force: true });
});

describe("ffmpeg paths", () => {
  it("writes an absolute concat entry and trims the ffmpeg banner", () => {
    const line = concatFileLine("data/jobs/FK/video/card-1.mp4");
    expect(line.startsWith("file '")).toBe(true);
    expect(line).toContain(path.resolve("data/jobs/FK/video/card-1.mp4"));
    expect(line).not.toBe("file 'data/jobs/FK/video/card-1.mp4'");
    const noisy = Object.assign(new Error("Command failed: ffmpeg -y -f concat\nffmpeg version 6.1\nconfiguration: --enable-gpl\nImpossible to open 'data/jobs/FK/video/card-1.mp4'"), {
      stderr: "ffmpeg version 6.1 Copyright\nbuilt with gcc\nconfiguration: --enable-gpl --enable-version3\nlibavutil      58. 29.100\nImpossible to open 'data/jobs/FK/video/card-1.mp4'\nError opening input: No such file",
    });
    const trimmed = trimFfmpegError(noisy);
    expect(trimmed).toContain("Impossible to open");
    expect(trimmed).not.toContain("configuration:");
    expect(trimmed).not.toContain("ffmpeg version");
  });

  it("assembles cards, a clip, a Ken Burns still and ducked music from a relative data dir", async () => {
    if (!ffmpegReady) return;
    const root = path.join("data", "jobs", "FK-REL");
    ensureDir(root);
    const card = path.join(root, "card.png");
    const still = path.join(root, "still.png");
    const clip = path.join(root, "clip.mp4");
    const narration = path.join(root, "narration.wav");
    const music = path.join(root, "bed.mp3");
    const output = path.join(root, "programme.mp4");
    writeFileSync(card, renderCard("THE WEEK", "A relative path"));
    writeFileSync(still, renderCard("THE GROUND", "Ken Burns"));
    writeToneWav(narration, 3);
    await run("ffmpeg", ["-y", "-f", "lavfi", "-i", "color=c=0x224466:s=640x360:d=2,fps=24", "-c:v", "libx264", "-pix_fmt", "yuv420p", clip]);
    await run("ffmpeg", ["-y", "-f", "lavfi", "-i", "sine=frequency=220:duration=3", "-c:a", "libmp3lame", music]);
    await stitchProgramme({
      frames: [
        { png: card, seconds: 0.6 },
        { png: still, seconds: 0.8, kenBurns: true },
      ],
      clips: [{ file: clip, seconds: 0.7 }],
      audio: narration,
      bed: music,
      bedKind: "music",
      output,
      maxSeconds: 2,
    });
    const list = readFileSync(path.join(root, "segments.txt"), "utf8");
    expect(list).toContain(path.resolve(root));
    expect(list).not.toMatch(/file 'data\//);
    const duration = await mediaDuration(output);
    expect(duration).toBeGreaterThan(1);
    expect(duration).toBeLessThan(3);
  });

  it("reuses a finished Grok clip from a relative job folder without calling xAI", async () => {
    if (!ffmpegReady) return;
    const root = path.join("data", "jobs", "FK-GROK");
    ensureDir(path.join(root, "video"));
    const cached = path.join(root, "video", "broll-v1-1.mp4");
    await run("ffmpeg", ["-y", "-f", "lavfi", "-i", "color=c=black:s=320x180:d=1", "-c:v", "libx264", "-pix_fmt", "yuv420p", cached]);
    const result = await illustrateGrokClips({
      root,
      version: 1,
      prompts: ["an illustrated street"],
      sleep: async () => {
        throw new Error("xAI was polled");
      },
      fetchImpl: (async () => {
        throw new Error("xAI was called");
      }) as typeof fetch,
    });
    expect(result.files).toHaveLength(1);
    expect(result.files[0]?.absolute.endsWith("broll-v1-1.mp4")).toBe(true);
    expect(result.notes).toEqual([]);
  });
});

function run(command: string, args: string[]) {
  const result = spawnSync(command, args, { stdio: "pipe" });
  if (result.status !== 0) throw new Error(result.stderr.toString().split("\n").slice(-8).join("\n"));
}
