import { execFile } from "node:child_process";
import { copyFileSync, existsSync, statSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { trimFfmpegError } from "./media";
import type { AssetRef, ThumbnailContent } from "./types";

const exec = promisify(execFile);

export const YOUTUBE_THUMB_WIDTH = 1280;
export const YOUTUBE_THUMB_HEIGHT = 720;
export const YOUTUBE_THUMB_BYTES = 2 * 1024 * 1024;

/** Cover 1280×720, then crop toward the upper-middle so overlay words stay in frame. */
export const YOUTUBE_THUMB_FILTER =
  "scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720:(iw-1280)/2:(ih-720)*35/100";

const JPEG_QUALITY = [2, 4, 6, 8, 12, 18, 24, 31];

export const YOUTUBE_FRAME_PROMPT =
  " Compose for a 16:9 widescreen frame. Keep the overlay words and the single subject inside the central safe area. Leave a clear margin at the top and the bottom, because the picture is cropped from 3:2. Keep the bottom-right corner empty, because YouTube's timestamp covers it.";

type FramedVersion = {
  stage: string;
  content: unknown;
  assets: AssetRef[];
};

export async function frameYoutubeThumbnail(source: string, jpg: string, raw: string): Promise<void> {
  if (!existsSync(raw)) {
    if (path.resolve(source) !== path.resolve(raw) && source.toLowerCase().endsWith(".png")) copyFileSync(source, raw);
    else await runFfmpeg(["-y", "-i", source, "-frames:v", "1", raw]);
  }
  const input = existsSync(raw) ? raw : source;
  for (const quality of JPEG_QUALITY) {
    await runFfmpeg(["-y", "-i", input, "-vf", YOUTUBE_THUMB_FILTER, "-frames:v", "1", "-q:v", String(quality), jpg]);
    if (statSync(jpg).size <= YOUTUBE_THUMB_BYTES) return;
  }
}

export async function imageSize(file: string): Promise<{ width: number; height: number } | null> {
  try {
    const probed = await exec(
      "ffprobe",
      ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", path.resolve(file)],
      { encoding: "utf8" },
    );
    const stdout = typeof probed === "string" ? probed : probed.stdout;
    const [width, height] = String(stdout).trim().split(",").map(Number);
    if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
    return { width: width!, height: height! };
  } catch {
    return null;
  }
}

export async function isYoutubeThumbnail(file: string): Promise<boolean> {
  if (!existsSync(file) || statSync(file).size > YOUTUBE_THUMB_BYTES) return false;
  const size = await imageSize(file);
  return size?.width === YOUTUBE_THUMB_WIDTH && size.height === YOUTUBE_THUMB_HEIGHT;
}

/** Fit stored thumbnail files to 1280×720. Never calls an image provider. */
export async function frameStoredThumbnails(jobRoot: string, versions: FramedVersion[], force = false): Promise<boolean> {
  let changed = false;
  for (const version of versions) {
    if (version.stage !== "thumbnail" && version.stage !== "thumbnail_concepts") continue;
    const content = version.content as ThumbnailContent;
    if (!content?.variants) continue;
    for (const variant of content.variants) {
      if (!variant.file) continue;
      const current = path.join(jobRoot, variant.file);
      if (!existsSync(current)) continue;
      const stem = variant.file.replace(/\.(png|jpe?g)$/i, "");
      const jpgRel = `${stem}.jpg`;
      const rawRel = `${stem}-raw.png`;
      const jpg = path.join(jobRoot, jpgRel);
      const raw = path.join(jobRoot, rawRel);
      if (!force && existsSync(jpg) && (await isYoutubeThumbnail(jpg))) {
        if (variant.file !== jpgRel) {
          retarget(version.assets, variant.file, jpgRel, statSync(jpg).size);
          variant.file = jpgRel;
          changed = true;
        }
        continue;
      }
      if (!force && variant.file.endsWith(".jpg") && (await isYoutubeThumbnail(current))) continue;
      await frameYoutubeThumbnail(current, jpg, raw);
      retarget(version.assets, variant.file, jpgRel, statSync(jpg).size);
      variant.file = jpgRel;
      changed = true;
    }
  }
  return changed;
}

function retarget(assets: AssetRef[], from: string, to: string, bytes: number) {
  for (const asset of assets) {
    if (asset.path === from) {
      asset.path = to;
      asset.bytes = bytes;
    }
  }
}

async function runFfmpeg(args: string[]) {
  try {
    await exec("ffmpeg", args, { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
  } catch (error) {
    throw new Error(trimFfmpegError(error));
  }
}
