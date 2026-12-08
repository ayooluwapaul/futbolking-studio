import { buildMetadata, buildStoryboard, thumbnailDirection } from "./content";
import { moodFromSoundtrack } from "./music";
import { extractJson } from "./model-json";
import type { MetadataContent, ScriptContent, Shot, StoryboardContent, ThumbnailContent, TopicCandidate } from "./types";

export function researchPrompt(brief: string, web: string, feedback: string | null): string {
  return [
    `Brief: ${brief}`,
    "",
    web ? `Search notes:\n${web}` : "Search notes: none. Mark facts unverified.",
    "",
    `Owner feedback: ${feedback ?? "none"}`,
  ].join("\n");
}

export function scriptPrompt(topic: TopicCandidate, brief: string, feedback: string | null): string {
  return [
    `Topic: ${topic.title}`,
    `Logline: ${topic.logline}`,
    `Shape: ${topic.shape}`,
    `Names the title must keep: ${topic.mustName.join(", ")}`,
    `Brief: ${brief}`,
    `Owner feedback: ${feedback ?? "none"}`,
  ].join("\n");
}

export function factcheckPrompt(script: ScriptContent, researchSummary: string): string {
  return [
    `Research summary:\n${researchSummary}`,
    "",
    `Title: ${script.title}`,
    `Cold open:\n${script.coldOpen}`,
    "",
    `Spoken narration:\n${script.spokenText.slice(0, 12000)}`,
    "",
    `Sources already on the script:\n${script.sources.map((source) => `${source.publisher}: ${source.title} ${source.url}`).join("\n") || "none"}`,
  ].join("\n");
}

export function storyboardPrompt(script: ScriptContent, feedback: string | null): string {
  return [
    `Title: ${script.title}`,
    `Cold open:\n${script.coldOpen.slice(0, 1200)}`,
    "",
    script.chapters.map((chapter) => `Chapter ${chapter.id}: ${chapter.title}\n${chapter.narration.slice(0, 500)}`).join("\n\n"),
    "",
    `Visual notes:\n${(script.visualNotes ?? []).join("\n")}`,
    `Owner feedback: ${feedback ?? "none"}`,
  ].join("\n");
}

export function thumbnailPrompt(topic: TopicCandidate, phase: "concepts" | "finals", feedback: string | null, favourite: string | null): string {
  return [
    `Phase: ${phase}`,
    `Story: ${topic.title}`,
    `Suggested words from research: ${topic.thumbnailWords.map((words) => words.join(" ")).join(" | ")}`,
    favourite ? `The owner favoured concept ${favourite}.` : "No favourite yet.",
    `Owner feedback: ${feedback ?? "none"}`,
  ].join("\n");
}

export function metadataPrompt(script: ScriptContent, topic: TopicCandidate, feedback: string | null): string {
  return [
    `Approved title on the topic: ${topic.title}`,
    `Names required: ${topic.mustName.join(", ")}`,
    `Forbidden spellings: ${topic.forbiddenSpellings.join(", ") || "none"}`,
    `Cold open:\n${script.coldOpen.slice(0, 800)}`,
    `Chapters: ${script.chapters.map((chapter) => chapter.title).join(" | ")}`,
    `Word count: ${script.wordCount}`,
    `Sources:\n${script.sources.map((source) => `${source.publisher} — ${source.title} (${source.date}) ${source.url}`).join("\n")}`,
    `Owner feedback: ${feedback ?? "none"}`,
  ].join("\n");
}

export type FactCheck = {
  model: string;
  verdict: "pass" | "fail";
  findings: { claim: string; status: "pass" | "fail" | "warn"; detail: string }[];
};

export function mockFactCheck(): FactCheck {
  return {
    model: "mock",
    verdict: "pass",
    findings: [
      {
        claim: "The demo pack was not sent to a critic model.",
        status: "pass",
        detail: "Mock mode skipped the live fact-check. The house rules still run. A person still reads the dates.",
      },
    ],
  };
}

export function normaliseFactCheck(text: string, model: string): FactCheck {
  const parsed = readObject(text) as Partial<FactCheck>;
  const findings = Array.isArray(parsed.findings) ? parsed.findings : [];
  const clean = findings
    .filter((item) => item && typeof item.claim === "string" && typeof item.detail === "string")
    .map((item) => ({
      claim: item.claim,
      detail: item.detail,
      status: item.status === "fail" || item.status === "warn" ? item.status : "pass" as const,
    }));
  if (!clean.length) throw new Error("Fact-check JSON had no findings.");
  const verdict = parsed.verdict === "fail" || clean.some((item) => item.status === "fail") ? "fail" : "pass";
  return { model, verdict, findings: clean };
}

export function normaliseStoryboard(text: string, script: ScriptContent): StoryboardContent {
  const fallback = buildStoryboard(script);
  const parsed = readObject(text) as Partial<StoryboardContent>;
  const shots = Array.isArray(parsed.shots) ? parsed.shots.filter(isShot).map(cleanShot) : [];
  if (!shots.length) throw new Error("Storyboard JSON had no shots.");
  return {
    summary: typeof parsed.summary === "string" && parsed.summary.trim() ? parsed.summary.trim() : fallback.summary,
    shots,
    footageNote: fallback.footageNote,
    soundtrack: typeof parsed.soundtrack === "string" && parsed.soundtrack.trim() ? parsed.soundtrack.trim() : fallback.soundtrack,
    soundtrackMood: moodFromSoundtrack(
      typeof parsed.soundtrack === "string" ? parsed.soundtrack : fallback.soundtrack,
      typeof parsed.soundtrackMood === "string" ? parsed.soundtrackMood : fallback.soundtrackMood,
    ),
    handover: typeof parsed.handover === "string" ? parsed.handover : fallback.handover,
  };
}

export function normaliseThumbnails(
  text: string,
  topic: TopicCandidate,
  phase: "concepts" | "finals",
): ThumbnailContent {
  const fallback = thumbnailDirection(topic, phase);
  const parsed = readObject(text) as Partial<ThumbnailContent> & { variants?: { label?: string; overlayWords?: unknown; prompt?: string }[] };
  const variants = (parsed.variants ?? [])
    .map((variant, index) => {
      const words = Array.isArray(variant.overlayWords) ? variant.overlayWords.map((word) => String(word).trim()).filter(Boolean) : [];
      if (words.length < 2 || words.length > 3) return null;
      return {
        id: `${phase}-${index + 1}`,
        label: variant.label?.trim() || (phase === "concepts" ? `Concept ${index + 1}` : `Final ${index + 1}`),
        overlayWords: words.slice(0, 3),
        subjectCount: 1 as const,
        prompt: `${variant.prompt ?? `Editorial poster, words: ${words.join(" ")}`}. 16:9 widescreen. One original illustrated figure, not a real footballer, no club crest, no other text. Keep the words and the figure inside the central safe area, with a clear margin at the top and bottom and an empty bottom-right corner.`,
      };
    })
    .filter((variant): variant is ThumbnailContent["variants"][number] => variant != null);
  if (variants.length < 3) throw new Error("Thumbnail JSON needs at least three variants of two or three words.");
  return {
    phase,
    variants: variants.slice(0, 4),
    direction: typeof parsed.direction === "string" ? parsed.direction : fallback.direction,
    likenessNote: fallback.likenessNote,
    nicheNote: typeof parsed.nicheNote === "string" ? parsed.nicheNote : fallback.nicheNote,
    handover: typeof parsed.handover === "string" ? parsed.handover : fallback.handover,
  };
}

export function normaliseMetadata(text: string, script: ScriptContent, topic: TopicCandidate): MetadataContent {
  const fallback = buildMetadata(script, topic);
  const parsed = readObject(text) as Partial<MetadataContent> & { titles?: unknown; chapters?: unknown; licensing?: Record<string, unknown> };
  const titles = readTitles(parsed.titles);
  if (!titles.length) throw new Error("Metadata JSON had no titles.");
  if (!titles.some((title) => title.recommended)) titles[0]!.recommended = true;
  const chapters = readChapters(parsed.chapters);
  const scrubbed = typeof parsed.description === "string" ? scrubDescription(parsed.description) : { text: "", dropped: [] as string[] };
  const description = scrubbed.text.trim().length > 80 ? scrubbed.text.trim() : fallback.description;
  const sourceWarning = scrubbed.dropped.length
    ? `Fix the source link before you publish. ${scrubbed.dropped.length} description URL${scrubbed.dropped.length === 1 ? "" : "s"} looked broken and ${scrubbed.dropped.length === 1 ? "was" : "were"} removed.`
    : "";
  return {
    titles,
    description,
    tags: Array.isArray(parsed.tags) && parsed.tags.length ? parsed.tags.map(String).slice(0, 15) : fallback.tags,
    hashtags: Array.isArray(parsed.hashtags) && parsed.hashtags.length ? parsed.hashtags.map(String).slice(0, 6) : fallback.hashtags,
    chapters: chapters.length >= 4 ? chapters : fallback.chapters,
    publishing: {
      ...fallback.publishing,
      ...(parsed.publishing ?? {}),
      doNot: Array.from(new Set([...(fallback.publishing.doNot ?? []), ...((parsed.publishing?.doNot ?? []) as string[]), ...(sourceWarning ? [sourceWarning] : [])])),
    },
    licensing: {
      ...fallback.licensing,
      ...(parsed.licensing ?? {}),
      broadcastAudio: false,
      footageCleared: false,
      footage: fallback.licensing.footage,
      verdict: fallback.licensing.verdict,
    },
  };
}

function readTitles(raw: unknown): MetadataContent["titles"] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    const text = titleText(item);
    if (!text) return [];
    const record = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    return [{ text, recommended: Boolean(record.recommended), note: typeof record.note === "string" ? record.note : "" }];
  });
}

function titleText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (!value || typeof value !== "object") return "";
  const record = value as Record<string, unknown>;
  for (const key of ["text", "title", "name"]) {
    if (typeof record[key] === "string" && record[key].trim()) return record[key].trim();
  }
  return "";
}

function readChapters(raw: unknown): MetadataContent["chapters"] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const record = item as Record<string, unknown>;
    const label = firstString(record, ["label", "title", "name"]);
    const seconds = firstClock(record, ["seconds", "start", "time"]);
    if (!label || seconds == null) return [];
    return [{ label, seconds }];
  });
}

function firstString(record: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    if (typeof record[key] === "string" && record[key].trim()) return record[key].trim();
  }
  return "";
}

function firstClock(record: Record<string, unknown>, keys: string[]): number | null {
  for (const key of keys) {
    const parsed = parseClock(record[key]);
    if (parsed != null) return parsed;
  }
  return null;
}

function parseClock(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) return value;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  const parts = trimmed.split(":").map((part) => Number(part));
  if (parts.length < 2 || parts.length > 3 || parts.some((part) => !Number.isFinite(part) || part < 0)) return null;
  if (parts.length === 2) return parts[0]! * 60 + parts[1]!;
  return parts[0]! * 3600 + parts[1]! * 60 + parts[2]!;
}

/** A description line that is only a URL, and that URL is too long or stuffed with encoded spaces. */
export function brokenSourceLine(line: string): boolean {
  const trimmed = line.trim().replace(/^[-*]\s*/, "");
  if (!/^https?:\/\//i.test(trimmed)) return false;
  const url = trimmed.replace(/[),.;]+$/, "");
  if (/\s/.test(url)) return false;
  if (url.length > 200) return true;
  const pathStart = url.replace(/^https?:\/\//i, "").indexOf("/");
  const rawPath = pathStart < 0 ? "" : url.replace(/^https?:\/\//i, "").slice(pathStart).split(/[?#]/)[0] ?? "";
  return (rawPath.match(/%20/gi) ?? []).length >= 5;
}

export function scrubDescription(description: string): { text: string; dropped: string[] } {
  const dropped: string[] = [];
  const lines = description.split("\n").filter((line) => {
    if (!brokenSourceLine(line)) return true;
    dropped.push(line.trim());
    return false;
  });
  return { text: lines.join("\n").trim(), dropped };
}

export function illustrativePrompt(picture: string): string {
  const scrubbed = picture.replace(/mohamed salah|salah|klopp|liverpool|chelsea|roma|barcelona|real madrid/gi, "a football story");
  return [
    "Original illustrated scene for a football documentary.",
    "No real person's likeness, no named footballer, no club crest, no league badge, no sponsor logo, no readable shirt name, no on-screen words.",
    "Slow camera. No dialogue.",
    scrubbed,
  ].join(" ");
}

export function selectBroll(board: StoryboardContent): Shot[] {
  return board.shots.filter((shot) => shot.rights === "original_graphic").slice(0, 2);
}

function isShot(value: unknown): value is Shot {
  if (!value || typeof value !== "object") return false;
  const shot = value as Shot;
  return typeof shot.picture === "string" && typeof shot.narration === "string";
}

function cleanShot(shot: Shot, index: number): Shot {
  const rights = shot.rights === "needs_licensed_footage" ? "needs_licensed_footage" : "original_graphic";
  return {
    number: index + 1,
    chapterId: shot.chapterId || "chapter",
    narration: String(shot.narration).slice(0, 180),
    picture: shot.picture,
    seconds: Number.isFinite(shot.seconds) ? shot.seconds : 20,
    rights,
    rightsNote:
      rights === "original_graphic"
        ? "Original illustration. No club crest, no photograph of a real player."
        : "Intention only. The preview does not include this picture. Do not use match footage unless you hold a licence.",
  };
}

function readObject(text: string): object {
  return extractJson(text) as object;
}
