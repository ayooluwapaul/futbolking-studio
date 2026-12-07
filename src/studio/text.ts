import { createHash, randomBytes } from "node:crypto";

export const TARGET_WPM = 172;
export const WPM_MIN = 165;
export const WPM_MAX = 180;
export const MIN_MINUTES = 12;
export const MAX_MINUTES = 15;

export function tokenize(text: string): string[] {
  return text.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) ?? [];
}

/** Pause markers and call wrappers are not spoken and do not count as words. */
export function stripPacingMarkers(text: string): string {
  return text
    .replace(/\[pause:(?:short|medium|long)\]/gi, " ")
    .replace(/\[\/?call\]/gi, " ")
    .replace(/\[(?:short pause|long pause|pause|excited)\]/gi, " ")
    .replace(/<break\b[^>]*\/?>/gi, " ");
}

export function countWords(text: string): number {
  return tokenize(stripPacingMarkers(text)).length;
}

export function minutesAt(words: number, wpm = TARGET_WPM): number {
  return words / wpm;
}

export function programmeSeconds(words: number, wpm = TARGET_WPM): number {
  return Math.round((words / wpm) * 60);
}

export function spokenFromParts(coldOpen: string, chapters: { narration: string }[]): string {
  return [coldOpen.trim(), ...chapters.map((chapter) => chapter.narration.trim())]
    .filter(Boolean)
    .join("\n\n");
}

export function stripForSpeech(text: string): string {
  return text
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/[“”]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function formatClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${m}:${ss.padStart(2, "0")}`;
}

export function toVtt(spoken: string, wpm = TARGET_WPM): string {
  const sentences = stripPacingMarkers(spoken)
    .split(/(?<=[.!?])\s+/)
    .map((line) => line.trim())
    .filter(Boolean);
  let cursor = 0;
  const cues: string[] = ["WEBVTT", ""];
  sentences.forEach((sentence, index) => {
    const words = Math.max(1, countWords(sentence));
    const dur = (words / wpm) * 60;
    const start = cursor;
    const end = cursor + dur;
    cursor = end;
    cues.push(String(index + 1));
    cues.push(`${vttStamp(start)} --> ${vttStamp(end)}`);
    cues.push(sentence);
    cues.push("");
  });
  return cues.join("\n");
}

function vttStamp(total: number): string {
  const ms = Math.round(total * 1000);
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const milli = ms % 1000;
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)}.${pad(milli, 3)}`;
}

export function sha256(bytes: Buffer | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function nowIso(now = new Date()): string {
  return now.toISOString();
}

export function makeId(prefix: string): string {
  return `${prefix}_${randomBytes(6).toString("hex")}`;
}

export function jobCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(6);
  let code = "FK-";
  for (let i = 0; i < 6; i += 1) code += alphabet[bytes[i]! % alphabet.length];
  return code;
}

const CLICKBAIT = [/you won.?t believe/i, /shocking/i, /gone wrong/i, /must watch/i, /\bexposed\b/i];

const PRONUNCIATION: [string, string][] = [
  ["Mohamed Salah", "Mo-ham-med Sa-lah"],
  ["Jürgen Klopp", "Yur-gen Klopp"],
  ["Fiorentina", "Fee-or-en-tee-na"],
  ["Basyoun", "Bas-yoon"],
  ["Gharbia", "Gar-bee-ah"],
  ["Bernabéu", "Bear-na-bay-oo"],
  ["Bernabeu", "Bear-na-bay-oo"],
  ["Stamford Bridge", "Stam-ford Bridge"],
];

export function pronounce(text: string): { spoken: string; guide: { written: string; spoken: string }[] } {
  let spoken = text;
  const guide: { written: string; spoken: string }[] = [];
  for (const [written, phonetic] of PRONUNCIATION) {
    if (!spoken.includes(written)) continue;
    spoken = spoken.split(written).join(phonetic);
    guide.push({ written, spoken: phonetic });
  }
  return { spoken, guide };
}

export function isClickbait(title: string): boolean {
  return CLICKBAIT.some((pattern) => pattern.test(title));
}

export function titleHasNames(title: string, mustName: string[]): boolean {
  const hay = title.toLowerCase();
  return mustName.every((name) => hay.includes(name.toLowerCase()));
}

export function findForbidden(text: string, forbidden: string[]): string[] {
  const hay = text.toLowerCase();
  return forbidden.filter((item) => hay.includes(item.toLowerCase()));
}
