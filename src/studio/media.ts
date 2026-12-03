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
  const rate = buf.readUInt32LE(24);
  const channels = buf.readUInt16LE(22);
  const bits = buf.readUInt16LE(34);
  const dataBytes = buf.length - 44;
  return dataBytes / (rate * channels * (bits / 8));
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
  let budget = options.maxSeconds ?? Number.POSITIVE_INFINITY;
  const frames = options.frames.filter((frame) => budget > 0.2).map((frame) => {
    const seconds = Math.min(frame.seconds, budget);
    budget -= seconds;
    return { ...frame, seconds };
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
    "-shortest",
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
  const segments: string[] = [];
  let budget = options.maxSeconds ?? 90;
  let clipIndex = 0;
  for (const [index, frame] of options.frames.entries()) {
    if (budget < 0.4) break;
    const seconds = Math.min(frame.seconds, budget);
    budget -= seconds;
    const segment = path.join(dir, `card-${index + 1}.mp4`);
    await exec("ffmpeg", [
      "-y",
      "-loop",
      "1",
      "-i",
      frame.png,
      "-t",
      seconds.toFixed(3),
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
    const clip = options.clips[clipIndex];
    if (clip && budget > 1) {
      const take = Math.min(clip.seconds, budget);
      budget -= take;
      const clipSegment = path.join(dir, `clip-${clipIndex + 1}.mp4`);
      await exec("ffmpeg", [
        "-y",
        "-i",
        clip.file,
        "-t",
        take.toFixed(3),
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
      clipIndex += 1;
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
    String(Math.max(1, options.maxSeconds ?? 90)),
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
    "-shortest",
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
