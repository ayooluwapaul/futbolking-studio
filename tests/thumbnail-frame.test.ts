import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { frameStoredThumbnails, frameYoutubeThumbnail, imageSize, YOUTUBE_THUMB_BYTES } from "../src/studio/thumbnail-frame";
import type { AssetRef, ThumbnailContent } from "../src/studio/types";

const ffmpegReady = spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status === 0;
const dirs: string[] = [];

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe("YouTube thumbnail frame", () => {
  it("crops a 1536x1024 image and a square image to 1280x720 under 2 MB", async () => {
    if (!ffmpegReady) return;
    const dir = temp();
    const wide = path.join(dir, "wide.png");
    const square = path.join(dir, "square.png");
    paint(wide, 1536, 1024);
    paint(square, 900, 900);
    await frameYoutubeThumbnail(wide, path.join(dir, "wide.jpg"), path.join(dir, "wide-raw.png"));
    await frameYoutubeThumbnail(square, path.join(dir, "square.jpg"), path.join(dir, "square-raw.png"));
    expect(await imageSize(path.join(dir, "wide.jpg"))).toEqual({ width: 1280, height: 720 });
    expect(await imageSize(path.join(dir, "square.jpg"))).toEqual({ width: 1280, height: 720 });
    expect(statSync(path.join(dir, "wide.jpg")).size).toBeLessThan(YOUTUBE_THUMB_BYTES);
    expect(statSync(path.join(dir, "square.jpg")).size).toBeLessThan(YOUTUBE_THUMB_BYTES);
    expect(await imageSize(path.join(dir, "wide-raw.png"))).toEqual({ width: 1536, height: 1024 });
  });

  it("converts a stored thumbnail without calling an image provider", async () => {
    if (!ffmpegReady) return;
    const root = temp();
    const relative = "thumbs/concepts-v1-1.png";
    const source = path.join(root, relative);
    paint(source, 1536, 1024);
    const content: ThumbnailContent = {
      phase: "concepts",
      direction: "One figure.",
      likenessNote: "Original.",
      nicheNote: "One subject.",
      handover: "Finals follow.",
      variants: [{ id: "concepts-1", label: "Concept 1", overlayWords: ["PAGE", "RULING"], subjectCount: 1, file: relative, prompt: "poster" }],
    };
    const assets: AssetRef[] = [{ path: relative, kind: "image", bytes: 10, label: "Concept 1" }];
    const changed = await frameStoredThumbnails(root, [{ stage: "thumbnail_concepts", content, assets }]);
    expect(changed).toBe(true);
    expect(content.variants[0]?.file).toBe("thumbs/concepts-v1-1.jpg");
    expect(assets[0]?.path).toBe("thumbs/concepts-v1-1.jpg");
    expect(await imageSize(path.join(root, "thumbs/concepts-v1-1.jpg"))).toEqual({ width: 1280, height: 720 });
    expect(statSync(path.join(root, "thumbs/concepts-v1-1.jpg")).size).toBeLessThan(YOUTUBE_THUMB_BYTES);
    expect(await imageSize(path.join(root, "thumbs/concepts-v1-1-raw.png"))).toEqual({ width: 1536, height: 1024 });
    const again = await frameStoredThumbnails(root, [{ stage: "thumbnail_concepts", content, assets }]);
    expect(again).toBe(false);
    expect(frameStoredThumbnails.toString()).not.toMatch(/openai|fal\.run|generateImage/i);
  });
});

function temp(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "fk-thumb-"));
  dirs.push(dir);
  return dir;
}

function paint(file: string, width: number, height: number) {
  mkdirSync(path.dirname(file), { recursive: true });
  const result = spawnSync(
    "ffmpeg",
    ["-y", "-f", "lavfi", "-i", `color=c=0x224466:s=${width}x${height}:d=1`, "-frames:v", "1", file],
    { stdio: "pipe" },
  );
  if (result.status !== 0) throw new Error(result.stderr.toString().split("\n").slice(-6).join("\n"));
}
