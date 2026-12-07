import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { countWords } from "./text";

const exec = promisify(execFile);

export function ensureDir(dir: string) {
  mkdirSync(dir, { recursive: true });
}

export function writeToneWav(file: string, seconds = 1.2, sampleRate = 22050) {
  const frames = Math.round(sampleRate * seconds);
  const data = Buffer.alloc(frames * 2);
  for (let i = 0; i < frames; i += 1) {
    const sample = Math.round(Math.sin((2 * Math.PI * 196 * i) / sampleRate) * 1200);
    data.writeInt16LE(sample, i * 2);
  }
  writeFileSync(file, wavHeader(data, sampleRate));
}

export function wavDuration(file: string): number {
  const buf = readFileSync(file);
  if (buf.length < 44) return 0;
  const rate = buf.readUInt32LE(24);
  const channels = buf.readUInt16LE(22);
  const bits = buf.readUInt16LE(34);
  const dataBytes = buf.length - 44;
  const seconds = dataBytes / (rate * channels * (bits / 8));
  return Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
}

export function audioMagic(file: string): "wav" | "mp3" | "unknown" {
  const buf = readFileSync(file).subarray(0, 12);
  if (buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WAVE") return "wav";
  if (buf.length >= 3 && buf.toString("ascii", 0, 3) === "ID3") return "mp3";
  if (buf.length >= 2 && buf[0] === 0xff && (buf[1]! & 0xe0) === 0xe0) return "mp3";
  return "unknown";
}

export async function mediaDuration(file: string): Promise<number> {
  try {
    const probed = await exec(
      "ffprobe",
      ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file],
      { encoding: "utf8" },
    );
    const stdout = typeof probed === "string" ? probed : probed.stdout;
    const seconds = Number(String(stdout).trim());
    if (Number.isFinite(seconds) && seconds > 0) return seconds;
  } catch {
    /* ffprobe missing or the file is not a media container */
  }
  if (audioMagic(file) === "wav") return wavDuration(file);
  return 0;
}

export async function requireDuration(file: string, stage: "Audio" | "Video"): Promise<number> {
  const seconds = await mediaDuration(file);
  if (seconds > 0) return seconds;
  if (stage === "Audio") {
    throw new Error(
      "The narration file has no measurable length. ffprobe could not read it, so this stage was not approved. Install ffprobe (it comes with ffmpeg: brew install ffmpeg) and retry Audio.",
    );
  }
  throw new Error(
    "The approved narration has no measurable length. ffprobe could not read the audio file, so nothing was re-recorded. Install ffprobe (brew install ffmpeg) and retry Video.",
  );
}

export async function narrationSeconds(stored: number | null | undefined, file: string): Promise<number> {
  const given = typeof stored === "number" ? stored : Number(stored);
  if (Number.isFinite(given) && given > 0) return given;
  return requireDuration(file, "Video");
}

export function pictureBudget(media: "fast" | "full", narrationSeconds: number): number {
  if (!Number.isFinite(narrationSeconds) || narrationSeconds <= 0) {
    throw new Error("The narration length is missing, so the picture length was not guessed.");
  }
  return media === "fast" ? 2 : narrationSeconds;
}

export function planPicture(
  frames: { seconds: number }[],
  clips: { seconds: number }[],
  totalSeconds: number,
): { kind: "frame" | "clip"; index: number; seconds: number }[] {
  if (!frames.length || !Number.isFinite(totalSeconds) || totalSeconds <= 0) return [];
  const planned: { kind: "frame" | "clip"; index: number; seconds: number }[] = [];
  let budget = totalSeconds;
  let frameCursor = 0;
  let clipCursor = 0;
  while (budget >= 0.35 && planned.length < 800) {
    const frame = frames[frameCursor % frames.length]!;
    const frameSeconds = Number(frame.seconds);
    if (!Number.isFinite(frameSeconds) || frameSeconds <= 0) break;
    const take = Math.min(frameSeconds, budget);
    planned.push({ kind: "frame", index: frameCursor % frames.length, seconds: take });
    budget -= take;
    frameCursor += 1;
    if (clips.length && budget >= 0.5) {
      const clip = clips[clipCursor % clips.length]!;
      const clipSeconds = Number(clip.seconds);
      if (Number.isFinite(clipSeconds) && clipSeconds > 0) {
        const clipTake = Math.min(clipSeconds, budget);
        planned.push({ kind: "clip", index: clipCursor % clips.length, seconds: clipTake });
        budget -= clipTake;
        clipCursor += 1;
      }
    }
  }
  return planned;
}

function wavHeader(pcm: Buffer, sampleRate: number): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export async function speakWithEspeak(text: string, file: string, speed: number): Promise<number> {
  const scriptFile = `${file}.txt`;
  writeFileSync(scriptFile, text);
  await exec("espeak-ng", ["-v", "en-gb-x-rp", "-p", "26", "-s", String(speed), "-w", file, "-f", scriptFile]);
  return wavDuration(file);
}

export async function assembleVideo(options: {
  frames: { png: string; seconds: number }[];
  audio: string;
  output: string;
  maxSeconds?: number;
  bed?: string;
}) {
  const dir = path.dirname(options.output);
  ensureDir(dir);
  const list = path.join(dir, "frames.txt");
  const lines: string[] = [];
  const planned = planPicture(options.frames, [], options.maxSeconds ?? options.frames.reduce((sum, frame) => sum + frame.seconds, 0));
  const frames = planned.flatMap((item) => {
    const frame = options.frames[item.index];
    return frame ? [{ ...frame, seconds: item.seconds }] : [];
  });
  if (!frames.length) throw new Error("No frames to assemble.");
  for (const frame of frames) {
    lines.push(`file '${frame.png.replace(/'/g, "'\\''")}'`);
    lines.push(`duration ${frame.seconds.toFixed(3)}`);
  }
  lines.push(`file '${frames[frames.length - 1]!.png.replace(/'/g, "'\\''")}'`);
  writeFileSync(list, lines.join("\n"));
  const duration = String(Math.max(1, options.maxSeconds ?? frames.reduce((sum, frame) => sum + frame.seconds, 0)));
  const args = ["-y", "-f", "concat", "-safe", "0", "-i", list, "-i", options.audio];
  if (options.bed) args.push("-i", options.bed);
  args.push(
    "-t",
    duration,
    "-filter_complex",
    options.bed
      ? "[0:v]scale=1920:1080:flags=neighbor[v];[1:a][2:a]amix=inputs=2:duration=first:weights='1 0.12'[a]"
      : "[0:v]scale=1920:1080:flags=neighbor[v];[1:a]anull[a]",
    "-map",
    "[v]",
    "-map",
    "[a]",
    "-c:v",
    "libx264",
    "-tune",
    "stillimage",
    "-pix_fmt",
    "yuv420p",
    "-r",
    "12",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    options.output,
  );
  await exec("ffmpeg", args);
}

export async function stitchProgramme(options: {
  frames: { png: string; seconds: number }[];
  clips: { file: string; seconds: number }[];
  audio: string;
  output: string;
  maxSeconds?: number;
  bed?: string;
}) {
  const dir = path.dirname(options.output);
  ensureDir(dir);
  const planned = planPicture(options.frames, options.clips, options.maxSeconds ?? options.frames.reduce((sum, frame) => sum + frame.seconds, 0));
  const segments: string[] = [];
  for (const [index, item] of planned.entries()) {
    if (item.kind === "frame") {
      const frame = options.frames[item.index];
      if (!frame) continue;
      const segment = path.join(dir, `card-${index + 1}.mp4`);
      await exec("ffmpeg", [
        "-y",
        "-loop",
        "1",
        "-i",
        frame.png,
        "-t",
        item.seconds.toFixed(3),
        "-vf",
        "scale=1920:1080,format=yuv420p",
        "-r",
        "12",
        "-c:v",
        "libx264",
        "-an",
        segment,
      ]);
      segments.push(segment);
    } else {
      const clip = options.clips[item.index];
      if (!clip) continue;
      const clipSegment = path.join(dir, `clip-${index + 1}.mp4`);
      await exec("ffmpeg", [
        "-y",
        "-i",
        clip.file,
        "-t",
        item.seconds.toFixed(3),
        "-vf",
        "scale=1920:1080,format=yuv420p",
        "-r",
        "12",
        "-c:v",
        "libx264",
        "-an",
        clipSegment,
      ]);
      segments.push(clipSegment);
    }
  }
  if (!segments.length) throw new Error("No picture to assemble.");
  const list = path.join(dir, "segments.txt");
  writeFileSync(list, segments.map((file) => `file '${file.replace(/'/g, "'\\''")}'`).join("\n"));
  const joined = path.join(dir, "picture.mp4");
  await exec("ffmpeg", ["-y", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", joined]);
  const args = ["-y", "-i", joined, "-i", options.audio];
  if (options.bed) args.push("-i", options.bed);
  args.push(
    "-t",
    String(Math.max(1, options.maxSeconds ?? planned.reduce((sum, item) => sum + item.seconds, 0))),
    "-filter_complex",
    options.bed ? "[1:a][2:a]amix=inputs=2:duration=first:weights='1 0.12'[a]" : "[1:a]anull[a]",
    "-map",
    "0:v",
    "-map",
    "[a]",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    options.output,
  );
  await exec("ffmpeg", args);
}

export async function writePlaceholderClip(file: string, seconds: number) {
  await exec("ffmpeg", [
    "-y",
    "-f",
    "lavfi",
    "-i",
    `color=c=0x1c140c:s=640x360:d=${Math.max(3, Math.min(8, seconds))}`,
    "-an",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-r",
    "12",
    file,
  ]);
}

export async function trimMutedClip(input: string, output: string, seconds: number) {
  await exec("ffmpeg", [
    "-y",
    "-i",
    input,
    "-t",
    String(Math.max(0.5, seconds)),
    "-an",
    "-vf",
    "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-r",
    "24",
    output,
  ]);
}

export async function writeOriginalBed(file: string, seconds: number) {
  await exec("ffmpeg", [
    "-y",
    "-f",
    "lavfi",
    "-i",
    `sine=frequency=110:duration=${Math.max(1, Math.round(seconds))}`,
    "-f",
    "lavfi",
    "-i",
    `sine=frequency=165:duration=${Math.max(1, Math.round(seconds))}`,
    "-filter_complex",
    "amix=inputs=2:duration=first,volume=0.2",
    "-c:a",
    "pcm_s16le",
    file,
  ]);
}

export function measuredWpm(words: number, seconds: number): number {
  if (seconds <= 0) return 0;
  return Math.round(words / (seconds / 60));
}

export function estimateChars(text: string): number {
  return countWords(text) > 0 ? text.replace(/\s+/g, " ").trim().length : 0;
}
