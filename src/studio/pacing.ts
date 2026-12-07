import { sha256 } from "./text";

export type PauseKind = "short" | "medium" | "long";

export type VoiceSettings = {
  stability: number;
  similarity_boost: number;
  style: number;
  use_speaker_boost: boolean;
};

/** Documentary read: steady, low style. */
export const NARRATION_VOICE: VoiceSettings = {
  stability: 0.62,
  similarity_boost: 0.75,
  style: 0.12,
  use_speaker_boost: true,
};

/** Original call lines only. Lower stability, higher style. Never a cloned commentator. */
export const CALL_VOICE: VoiceSettings = {
  stability: 0.28,
  similarity_boost: 0.7,
  style: 0.78,
  use_speaker_boost: true,
};

export const PAUSE_SECONDS: Record<PauseKind | "chapter", number> = {
  short: 0.4,
  medium: 1,
  long: 1.8,
  chapter: 1.6,
};

export type PacingMark = {
  id: string;
  where: string;
  kind: PauseKind | "chapter" | "call";
  label: string;
};

export type NarrationTake =
  | { type: "narration"; text: string; chapterId: string; chapterTitle: string }
  | { type: "call"; text: string; chapterId: string; chapterTitle: string }
  | { type: "silence"; seconds: number; kind: PauseKind | "chapter"; where: string };

export type ScriptBeatInput = {
  kind?: string;
  text?: string;
  pauseAfter?: string;
};

export type ChapterInput = {
  id: string;
  title: string;
  narration: string;
  beats?: ScriptBeatInput[];
};

const STOCK_VOICE = "onwK4e9ZLuTAKqWW03F9";

export function narrationVoiceId(): string {
  return process.env.ELEVENLABS_VOICE_ID?.trim() || STOCK_VOICE;
}

export function callVoiceId(): string {
  return process.env.ELEVENLABS_CALL_VOICE_ID?.trim() || narrationVoiceId();
}

/** Eleven v3 and v4 do not read SSML break tags. Older models do. */
export function modelPauseMode(model: string): "tags" | "ssml" {
  const name = model.toLowerCase();
  if (name.includes("v3") || name.includes("v4")) return "tags";
  return "ssml";
}

export function toProviderSpeech(text: string, model: string): string {
  const mode = modelPauseMode(model);
  return text
    .replace(/\[pause:(short|medium|long)\]/gi, (_match, kind: string) => pauseToken(kind.toLowerCase() as PauseKind, mode))
    .replace(/\s+/g, " ")
    .trim();
}

export function callProviderText(text: string, model: string): string {
  const spoken = text.replace(/\s+/g, " ").trim();
  if (!spoken) return "";
  if (modelPauseMode(model) === "tags") return `[excited] ${spoken}`;
  return spoken;
}

function pauseToken(kind: PauseKind, mode: "tags" | "ssml"): string {
  if (mode === "tags") {
    if (kind === "short") return "[short pause]";
    if (kind === "long") return "[long pause]";
    return "[pause]";
  }
  return `<break time="${PAUSE_SECONDS[kind].toFixed(1)}s" />`;
}

export function speechCacheKey(input: { model: string; voiceId: string; settings: VoiceSettings; text: string }): string {
  return sha256(JSON.stringify({ model: input.model, voiceId: input.voiceId, settings: input.settings, text: input.text })).slice(0, 24);
}

export function chapterPlan(script: {
  coldOpen: string;
  spokenText?: string;
  chapters: ChapterInput[];
}): { takes: NarrationTake[]; marks: PacingMark[] } {
  const fromChapters = takesFromChapters(script.coldOpen, script.chapters);
  const chapterText = [script.coldOpen, ...script.chapters.map((chapter) => chapter.narration)].join("\n");
  const beatsMarkCalls = script.chapters.some((chapter) => chapter.beats?.some((beat) => beat.kind === "call" || beat.pauseAfter));
  const spoken = script.spokenText ?? "";
  if (!/\[pause:|\[call\]/i.test(chapterText) && !beatsMarkCalls && /\[pause:|\[call\]/i.test(spoken)) {
    return finish(takesFromPlain("narration", "Narration", spoken));
  }
  return finish(fromChapters);
}

function takesFromChapters(coldOpen: string, chapters: ChapterInput[]): NarrationTake[] {
  const takes: NarrationTake[] = [];
  const blocks: { id: string; title: string; text: string }[] = [];
  if (coldOpen.trim()) blocks.push({ id: "cold", title: "Cold open", text: coldOpen });
  for (const chapter of chapters) {
    const text = chapter.beats?.length ? textFromBeats(chapter.beats) : chapter.narration;
    if (text.trim()) blocks.push({ id: chapter.id, title: chapter.title, text });
  }
  blocks.forEach((block, index) => {
    if (index > 0) {
      takes.push({ type: "silence", seconds: PAUSE_SECONDS.chapter, kind: "chapter", where: block.title });
    }
    takes.push(...takesFromPlain(block.id, block.title, block.text));
  });
  return takes;
}

function textFromBeats(beats: ScriptBeatInput[]): string {
  return beats
    .map((beat) => {
      const text = String(beat.text ?? "").trim();
      if (!text) return "";
      const pause = validPause(beat.pauseAfter);
      const marked = pause ? `${text} [pause:${pause}]` : text;
      return beat.kind === "call" ? `[call]${marked}[/call]` : marked;
    })
    .filter(Boolean)
    .join(" ");
}

function takesFromPlain(chapterId: string, title: string, text: string): NarrationTake[] {
  const takes: NarrationTake[] = [];
  const token = /\[pause:(short|medium|long)\]|\[call\]([\s\S]*?)\[\/call\]/gi;
  let last = 0;
  let buffer = "";
  const flush = () => {
    const spoken = buffer.replace(/\s+/g, " ").trim();
    buffer = "";
    if (spoken) takes.push({ type: "narration", text: spoken, chapterId, chapterTitle: title });
  };
  for (const match of text.matchAll(token)) {
    buffer += text.slice(last, match.index);
    last = (match.index ?? 0) + match[0].length;
    const pauseKind = match[1]?.toLowerCase();
    if (pauseKind === "short" || pauseKind === "medium" || pauseKind === "long") {
      if (pauseKind === "long") {
        flush();
        takes.push({ type: "silence", seconds: PAUSE_SECONDS.long, kind: "long", where: title });
      } else {
        buffer += ` [pause:${pauseKind}] `;
      }
    } else {
      flush();
      const callText = String(match[2] ?? "")
        .replace(/\[pause:(?:short|medium|long)\]/gi, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (callText) takes.push({ type: "call", text: callText, chapterId, chapterTitle: title });
    }
  }
  buffer += text.slice(last);
  flush();
  return takes;
}

function finish(takes: NarrationTake[]): { takes: NarrationTake[]; marks: PacingMark[] } {
  const marks: PacingMark[] = [];
  let index = 0;
  for (const take of takes) {
    index += 1;
    if (take.type === "silence") {
      marks.push({
        id: `pace-${index}`,
        where: take.where,
        kind: take.kind,
        label: take.kind === "chapter" ? `Gap before ${take.where}` : `Long pause in ${take.where}`,
      });
    } else if (take.type === "call") {
      marks.push({ id: `pace-${index}`, where: take.chapterTitle, kind: "call", label: take.text });
    } else {
      for (const match of take.text.matchAll(/\[pause:(short|medium)\]/gi)) {
        const kind = match[1]!.toLowerCase() as "short" | "medium";
        marks.push({
          id: `pace-${index}-${marks.length}`,
          where: take.chapterTitle,
          kind,
          label: kind === "short" ? `Breath in ${take.chapterTitle}` : `Pause in ${take.chapterTitle}`,
        });
      }
    }
  }
  return { takes, marks };
}

function validPause(value: string | undefined): PauseKind | undefined {
  if (value === "short" || value === "medium" || value === "long") return value;
  return undefined;
}
