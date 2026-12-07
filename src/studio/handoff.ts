import { execFile } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import type { NarrationTake } from "./pacing";
import { countWords, stripPacingMarkers } from "./text";

const exec = promisify(execFile);

export type TimedEvent = {
  kind: "chapter" | "pause" | "call";
  label: string;
  text: string;
  start: number;
  end: number;
};

type Piece = {
  kind: "speech" | "pause" | "call";
  chapterTitle: string;
  text: string;
  words: number;
  fixed?: number;
};

export function wantsRoughPreview(env = process.env.STUDIO_ROUGH_PREVIEW, feedback?: string | null): boolean {
  return env === "1" || /rough-preview/i.test(feedback ?? "");
}

export function wantsGrokPreview(env = process.env.STUDIO_GROK_PREVIEW, feedback?: string | null, rough = process.env.STUDIO_ROUGH_PREVIEW): boolean {
  return wantsRoughPreview(rough, feedback) && env === "1";
}

export function folderOpenCommand(folder: string, platform = process.platform): { command: string; args: string[] } {
  if (platform === "darwin") return { command: "open", args: [folder] };
  if (platform === "win32") return { command: "explorer", args: [folder] };
  return { command: "xdg-open", args: [folder] };
}

export function formatTimecode(seconds: number): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const milli = ms % 1000;
  const pad = (n: number, width = 2) => String(n).padStart(width, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)}.${pad(milli, 3)}`;
}

export function timeNarration(takes: NarrationTake[], duration: number): TimedEvent[] {
  const pieces = piecesFromTakes(takes);
  const total = Math.max(0, duration);
  const fixed = pieces.reduce((sum, piece) => sum + (piece.fixed ?? 0), 0);
  const words = pieces.reduce((sum, piece) => sum + piece.words, 0);
  const pauseScale = fixed > total && fixed > 0 ? total / fixed : 1;
  const speechBudget = fixed > total ? 0 : Math.max(0, total - fixed);
  const perWord = words > 0 ? speechBudget / words : 0;
  const events: TimedEvent[] = [];
  let cursor = 0;
  let chapterTitle = "";
  let chapterStart = 0;
  let chapterText: string[] = [];
  const closeChapter = (end: number) => {
    if (!chapterTitle) return;
    events.push({
      kind: "chapter",
      label: chapterTitle,
      text: chapterText.join(" ").trim(),
      start: chapterStart,
      end,
    });
    chapterTitle = "";
    chapterText = [];
  };
  for (const piece of pieces) {
    const length = piece.fixed != null ? piece.fixed * pauseScale : piece.words * perWord;
    const start = cursor;
    const end = cursor + length;
    if (piece.kind === "pause" && piece.text === "chapter") {
      closeChapter(start);
      events.push({ kind: "pause", label: pauseLabel(piece.text), text: "", start, end });
      cursor = end;
      continue;
    }
    if (piece.chapterTitle !== chapterTitle) {
      closeChapter(start);
      chapterTitle = piece.chapterTitle;
      chapterStart = start;
    }
    if (piece.kind === "pause") {
      events.push({ kind: "pause", label: pauseLabel(piece.text), text: "", start, end });
    } else if (piece.kind === "call") {
      events.push({ kind: "call", label: piece.text, text: piece.text, start, end });
      chapterText.push(piece.text);
    } else if (piece.text.trim()) {
      chapterText.push(stripPacingMarkers(piece.text));
    }
    cursor = end;
  }
  closeChapter(cursor);
  if (events.length && total > 0) {
    const last = events[events.length - 1]!;
    last.end = total;
  }
  return events;
}

export function chaptersCsv(events: TimedEvent[], method: "elevenlabs" | "estimated"): string {
  const rows = ["kind,label,start,end,method,text"];
  for (const event of events) {
    rows.push([event.kind, csv(event.label), formatTimecode(event.start), formatTimecode(event.end), method, csv(event.text)].join(","));
  }
  return `${rows.join("\n")}\n`;
}

export function chaptersTxt(events: TimedEvent[], method: "elevenlabs" | "estimated"): string {
  const methodLine = method === "elevenlabs"
    ? "Timing method: ElevenLabs with-timestamps, saved with the narration. This pack did not call ElevenLabs again."
    : "Timing method: estimated from word counts per chapter and the measured duration. ElevenLabs was not called again, so no characters were spent.";
  const lines = [methodLine, ""];
  for (const event of events) {
    lines.push(`${formatTimecode(event.start)}–${formatTimecode(event.end)}  ${event.kind.toUpperCase()}  ${event.label}`);
  }
  return `${lines.join("\n")}\n`;
}

export function toSrt(cues: { start: number; end: number; text: string }[]): string {
  return cues
    .filter((cue) => cue.text.trim())
    .map((cue, index) => `${index + 1}\n${srtStamp(cue.start)} --> ${srtStamp(cue.end)}\n${cue.text.trim()}\n`)
    .join("\n");
}

export function creditsDocument(input: {
  photos: { credit: string; pageUrl?: string; licence?: string }[];
  music?: { title: string; artist: string; source: string; licence: string; attribution?: string; sourceUrl?: string } | null;
  sources: { publisher: string; title: string; url: string }[];
  metadata?: { title: string; description: string; tags: string[] } | null;
}): string {
  const lines = ["CREDITS", ""];
  if (input.metadata) {
    lines.push(`Title: ${input.metadata.title}`, "", input.metadata.description.trim(), "", `Tags: ${input.metadata.tags.join(", ")}`, "");
  } else {
    lines.push("Metadata has not been approved yet. Paste the title, description and tags after that gate.", "");
  }
  lines.push("Photos");
  if (!input.photos.length) lines.push("No Commons photo was approved.");
  for (const photo of input.photos) {
    lines.push([photo.credit, photo.licence, photo.pageUrl].filter(Boolean).join(" — "));
  }
  lines.push("", "Music");
  if (!input.music) lines.push("No music track was selected.");
  else lines.push(input.music.attribution || `Music: ${input.music.title} — ${input.music.artist} — ${input.music.source} — ${input.music.licence}${input.music.sourceUrl ? ` — ${input.music.sourceUrl}` : ""}`);
  lines.push("", "Sources");
  for (const source of input.sources) lines.push(`${source.publisher} — ${source.title} — ${source.url}`);
  lines.push("", "The narration is original. Do not add broadcast commentary.");
  return `${lines.join("\n")}\n`;
}

export function shotListMarkdown(shots: PackShot[]): string {
  const lines = ["# Shot list", "", "Shots marked **needs licensed footage** are not in this pack. The editor must source them.", ""];
  for (const shot of shots) {
    lines.push(`## ${shot.number}. ${formatTimecode(shot.start)}–${formatTimecode(shot.end)}`);
    lines.push("", shot.narration || "(no narration line)", "", `Picture: ${shot.picture}`, `Asset: ${shot.asset || "none supplied"}`, `Rights: ${shot.rightsLabel}`, "");
  }
  return `${lines.join("\n")}\n`;
}

export function shotListCsv(shots: PackShot[]): string {
  const rows = ["number,in,out,narration,picture,asset,rights"];
  for (const shot of shots) {
    rows.push([shot.number, formatTimecode(shot.start), formatTimecode(shot.end), csv(shot.narration), csv(shot.picture), csv(shot.asset), csv(shot.rightsLabel)].join(","));
  }
  return `${rows.join("\n")}\n`;
}

export type PackShot = {
  number: number;
  start: number;
  end: number;
  narration: string;
  picture: string;
  asset: string;
  rights: "original" | "cc" | "needs_licensed_footage";
  rightsLabel: string;
};

export function rightsLabel(rights: PackShot["rights"]): string {
  if (rights === "needs_licensed_footage") return "Needs licensed footage the editor must source. It is not in this pack.";
  if (rights === "cc") return "CC with credit. Use the matching line in CREDITS.txt.";
  return "Original studio graphic. No third-party footage.";
}

export function editorBrief(input: { title: string; seconds: number; calls: string[]; method: string }): string {
  const minutes = Math.max(1, Math.round(input.seconds / 60));
  return [
    `# Editor brief: ${input.title}`,
    "",
    "FutbolKing is a British documentary channel. The read is unhurried, in the tradition of a commentator who lets a sentence land. Big clubs and the players at them are the subject. Do not speed the narration up.",
    "",
    `Target length: about ${minutes} minute${minutes === 1 ? "" : "s"}, matching the narration file. Timing method: ${input.method}.`,
    "",
    "## Pacing",
    "",
    "The chapter sheet lists every pause and every call. A short pause is a breath. A medium pause is a beat before a reveal. A long pause, and the gap between chapters, should be felt.",
    "",
    input.calls.length ? `Call lines, written for this film and not quoted from a broadcast: ${input.calls.join(" | ")}` : "This script has no call lines.",
    "",
    "## Copyright",
    "",
    "- No broadcast footage, and no agency photo (Getty, PA, Goal, premierleague.com), unless you hold a licence.",
    "- Credit every Creative Commons image on screen and in the description. The line is in CREDITS.txt.",
    "- No club crest or league logo as a standalone graphic.",
    "- Shots marked needs licensed footage are the editor's to find. The studio did not supply them.",
    "",
    "## Checklist",
    "",
    "- [ ] Narration plays at the recorded pace.",
    "- [ ] Pauses and call lines land where the chapter sheet says.",
    "- [ ] Every needs-licensed shot has a picture you can actually use.",
    "- [ ] Every CC photo carries its credit.",
    "- [ ] Music licence is the one in the music folder.",
    "- [ ] Captions match the narration.",
    "- [ ] Export the finished film and upload it on the Video gate.",
    "",
  ].join("\n");
}

export function textPdf(title: string, body: string): Buffer {
  const lines = [title, ""].concat(wrap(body, 90));
  const pages: string[][] = [];
  for (let index = 0; index < lines.length; index += 48) pages.push(lines.slice(index, index + 48));
  if (!pages.length) pages.push([title]);
  const objects: string[] = [];
  objects[1] = "";
  objects[2] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  const pageIds: number[] = [];
  let id = 3;
  for (const page of pages) {
    const contentId = id++;
    const pageId = id++;
    pageIds.push(pageId);
    const commands = ["BT", "/F1 11 Tf", "50 800 Td", "14 TL"];
    page.forEach((line, index) => {
      if (index) commands.push("T*");
      commands.push(`(${pdfEscape(line)}) Tj`);
    });
    commands.push("ET");
    const stream = commands.join("\n");
    objects[contentId] = `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`;
    objects[pageId] = `<< /Type /Page /Parent 1 0 R /MediaBox [0 0 595 842] /Contents ${contentId} 0 R /Resources << /Font << /F1 2 0 R >> >> >>`;
  }
  const catalogId = id++;
  objects[1] = `<< /Type /Pages /Count ${pageIds.length} /Kids [${pageIds.map((pageId) => `${pageId} 0 R`).join(" ")}] >>`;
  objects[catalogId] = "<< /Type /Catalog /Pages 1 0 R >>";
  const chunks = ["%PDF-1.4\n"];
  const offsets: number[] = [];
  for (let objectId = 1; objectId <= catalogId; objectId += 1) {
    offsets[objectId] = chunks.join("").length;
    chunks.push(`${objectId} 0 obj\n${objects[objectId]}\nendobj\n`);
  }
  const xref = chunks.join("").length;
  chunks.push(`xref\n0 ${catalogId + 1}\n0000000000 65535 f \n`);
  for (let objectId = 1; objectId <= catalogId; objectId += 1) chunks.push(`${String(offsets[objectId]).padStart(10, "0")} 00000 n \n`);
  chunks.push(`trailer << /Size ${catalogId + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return Buffer.from(chunks.join(""), "binary");
}

export async function buildEditorPack(options: BuildPackOptions): Promise<BuiltPack> {
  const folder = path.join(options.jobRoot, "handoff", `v${options.version}`);
  mkdirSync(folder, { recursive: true });
  const warnings: string[] = [];
  const method = options.timingMethod;
  const events = timeNarration(options.takes, options.duration);
  writeFileSync(path.join(folder, "chapters.csv"), chaptersCsv(events, method));
  writeFileSync(path.join(folder, "chapters.txt"), chaptersTxt(events, method));
  const scriptBody = scriptMarkdown(events);
  writeFileSync(path.join(folder, "script.md"), scriptBody);
  writeFileSync(path.join(folder, "script.pdf"), textPdf(options.title, scriptBody));
  const shots = placeShots(options.shots, options.photos, events, options.duration);
  writeFileSync(path.join(folder, "shot-list.csv"), shotListCsv(shots));
  writeFileSync(path.join(folder, "shot-list.md"), shotListMarkdown(shots));
  mkdirSync(path.join(folder, "captions"), { recursive: true });
  const cues = events.filter((event) => event.kind !== "pause" && event.text.trim()).map((event) => ({ start: event.start, end: event.end, text: event.text }));
  writeFileSync(path.join(folder, "captions", "narration.srt"), toSrt(cues));
  writeFileSync(path.join(folder, "captions", "narration.vtt"), toVttCues(cues));
  writeFileSync(path.join(folder, "CREDITS.txt"), creditsDocument({
    photos: options.photos,
    music: options.music,
    sources: options.sources,
    metadata: options.metadata,
  }));
  writeFileSync(path.join(folder, "EDITOR-BRIEF.md"), editorBrief({
    title: options.title,
    seconds: options.duration,
    calls: events.filter((event) => event.kind === "call").map((event) => event.text),
    method: method === "elevenlabs" ? "ElevenLabs with-timestamps" : "estimated from word counts and measured duration",
  }));
  mkdirSync(path.join(folder, "narration"), { recursive: true });
  const wav = path.join(folder, "narration", "narration.wav");
  const mp3 = path.join(folder, "narration", "narration.mp3");
  await writeNarration(options.narrationFile, wav, mp3, warnings);
  copyAssets(folder, options, warnings);
  if (!options.metadata) warnings.push("Metadata has not been approved yet. CREDITS.txt has no title or tags.");
  const finalCut = path.join(options.jobRoot, "handoff", "final.mp4");
  if (!existsFile(finalCut)) warnings.push("The editor's finished film has not been uploaded.");
  const zipAbs = path.join(options.jobRoot, "handoff", `editor-pack-v${options.version}.zip`);
  await exec("zip", ["-qr", zipAbs, "."], { cwd: folder });
  const relativeFolder = path.relative(options.jobRoot, folder);
  return {
    folder: relativeFolder,
    zip: path.relative(options.jobRoot, zipAbs),
    files: listRelative(folder),
    warnings,
    timingMethod: method,
    absoluteFolder: folder,
  };
}

export type BuildPackOptions = {
  jobRoot: string;
  version: number;
  title: string;
  duration: number;
  narrationFile: string;
  takes: NarrationTake[];
  timingMethod: "elevenlabs" | "estimated";
  shots: { number: number; narration: string; picture: string; rights: "original_graphic" | "needs_licensed_footage"; seconds: number }[];
  photos: { file: string; credit: string; pageUrl?: string; licence?: string; shot?: number }[];
  clips: { file: string; title: string }[];
  music: { file: string; title: string; artist: string; source: string; licence: string; attribution?: string; sourceUrl?: string } | null;
  thumbnails: { file: string; label: string }[];
  sources: { publisher: string; title: string; url: string }[];
  metadata: { title: string; description: string; tags: string[] } | null;
};

export type BuiltPack = {
  folder: string;
  zip: string;
  files: string[];
  warnings: string[];
  timingMethod: "elevenlabs" | "estimated";
  absoluteFolder: string;
};

function piecesFromTakes(takes: NarrationTake[]): Piece[] {
  const pieces: Piece[] = [];
  for (const take of takes) {
    if (take.type === "silence") {
      pieces.push({ kind: "pause", chapterTitle: take.where, text: take.kind, words: 0, fixed: take.seconds });
      continue;
    }
    if (take.type === "call") {
      pieces.push({ kind: "call", chapterTitle: take.chapterTitle, text: take.text, words: Math.max(1, countWords(take.text)) });
      continue;
    }
    const parts = take.text.split(/(\[pause:(?:short|medium|long)\])/i);
    for (const part of parts) {
      const pause = part.match(/^\[pause:(short|medium|long)\]$/i);
      if (pause) {
        const kind = pause[1]!.toLowerCase() as "short" | "medium" | "long";
        const seconds = kind === "short" ? 0.4 : kind === "medium" ? 1 : 1.8;
        pieces.push({ kind: "pause", chapterTitle: take.chapterTitle, text: kind, words: 0, fixed: seconds });
      } else if (part.trim()) {
        pieces.push({ kind: "speech", chapterTitle: take.chapterTitle, text: part.trim(), words: Math.max(1, countWords(part)) });
      }
    }
  }
  return pieces;
}

function pauseLabel(kind: string): string {
  if (kind === "chapter") return "Gap between chapters";
  if (kind === "short") return "Short breath";
  if (kind === "medium") return "Medium pause";
  if (kind === "long") return "Long pause";
  return kind;
}

function placeShots(shots: BuildPackOptions["shots"], photos: BuildPackOptions["photos"], events: TimedEvent[], duration: number): PackShot[] {
  const chapters = events.filter((event) => event.kind === "chapter");
  const span = duration / Math.max(1, shots.length);
  return shots.map((shot, index) => {
    const chapter = chapters[index];
    const photo = photos.find((item) => item.shot === shot.number);
    const rights = shot.rights === "needs_licensed_footage" ? "needs_licensed_footage" : photo ? "cc" : "original";
    return {
      number: shot.number,
      start: chapter?.start ?? index * span,
      end: chapter?.end ?? Math.min(duration, (index + 1) * span),
      narration: shot.narration,
      picture: shot.picture,
      asset: photo ? path.basename(photo.file) : "",
      rights,
      rightsLabel: rightsLabel(rights),
    };
  });
}

function scriptMarkdown(events: TimedEvent[]): string {
  const lines = ["# Timed script", ""];
  for (const event of events) {
    if (event.kind === "chapter") lines.push(`## ${formatTimecode(event.start)} ${event.label}`, "", event.text, "");
    else if (event.kind === "call") lines.push(`**Call** ${formatTimecode(event.start)} ${event.text}`, "");
    else lines.push(`*[pause]* ${formatTimecode(event.start)} ${event.label}`, "");
  }
  return `${lines.join("\n")}\n`;
}

function toVttCues(cues: { start: number; end: number; text: string }[]): string {
  const lines = ["WEBVTT", ""];
  cues.forEach((cue, index) => {
    lines.push(String(index + 1), `${formatTimecode(cue.start)} --> ${formatTimecode(cue.end)}`, cue.text, "");
  });
  return `${lines.join("\n")}\n`;
}

async function writeNarration(source: string, wav: string, mp3: string, warnings: string[]) {
  try {
    await exec("ffmpeg", ["-y", "-i", path.resolve(source), "-c:a", "pcm_s16le", "-ar", "44100", path.resolve(wav)]);
  } catch {
    warnings.push("The lossless WAV could not be made. The original narration file is still in the audio stage.");
    if (existsFile(source)) copyFileSync(source, wav);
  }
  if (source.toLowerCase().endsWith(".mp3")) {
    copyFileSync(source, mp3);
    return;
  }
  try {
    await exec("ffmpeg", ["-y", "-i", path.resolve(source), "-c:a", "libmp3lame", "-b:a", "128k", path.resolve(mp3)]);
  } catch {
    warnings.push("An mp3 copy of the narration was not made.");
  }
}

function copyAssets(folder: string, options: BuildPackOptions, warnings: string[]) {
  const photosDir = path.join(folder, "photos");
  const clipsDir = path.join(folder, "clips");
  const musicDir = path.join(folder, "music");
  const thumbsDir = path.join(folder, "thumbnails");
  mkdirSync(photosDir, { recursive: true });
  mkdirSync(clipsDir, { recursive: true });
  mkdirSync(musicDir, { recursive: true });
  mkdirSync(thumbsDir, { recursive: true });
  const photoLines: string[] = [];
  if (!options.photos.length) warnings.push("No approved Commons photo. The editor has no stills from the studio.");
  for (const photo of options.photos) {
    if (!existsFile(photo.file)) {
      warnings.push(`Photo missing on disk: ${photo.credit}`);
      continue;
    }
    const name = path.basename(photo.file);
    copyFileSync(photo.file, path.join(photosDir, name));
    photoLines.push(`${name}: ${photo.credit}`);
  }
  writeFileSync(path.join(photosDir, "CREDITS.txt"), photoLines.join("\n") + "\n");
  if (!options.clips.length) warnings.push("No approved clip was copied. Licensed match pictures are not included.");
  for (const clip of options.clips) {
    if (!existsFile(clip.file)) continue;
    copyFileSync(clip.file, path.join(clipsDir, path.basename(clip.file)));
  }
  if (!options.music) warnings.push("No music track. The editor can lay a licensed track, or leave the film dry.");
  else if (existsFile(options.music.file)) {
    copyFileSync(options.music.file, path.join(musicDir, path.basename(options.music.file)));
    writeFileSync(path.join(musicDir, "LICENCE.txt"), creditsDocument({ photos: [], music: options.music, sources: [], metadata: null }));
  }
  if (!options.thumbnails.length) warnings.push("No thumbnail has been approved yet.");
  for (const thumb of options.thumbnails) {
    if (!existsFile(thumb.file)) continue;
    copyFileSync(thumb.file, path.join(thumbsDir, `${thumb.label.replace(/\s+/g, "-").toLowerCase()}-${path.basename(thumb.file)}`));
  }
}

function csv(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

function srtStamp(total: number): string {
  return formatTimecode(total).replace(".", ",");
}

function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    if (!paragraph.trim()) {
      lines.push("");
      continue;
    }
    let line = "";
    for (const word of paragraph.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (next.length > width) {
        if (line) lines.push(line);
        line = word;
      } else line = next;
    }
    if (line) lines.push(line);
  }
  return lines;
}

function pdfEscape(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function existsFile(file: string): boolean {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

function listRelative(folder: string, prefix = ""): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...listRelative(path.join(folder, entry.name), rel));
    else out.push(rel);
  }
  return out;
}
