import type { ClipRisk, SourcedClip, StoryboardContent } from "./types";

export type ClipQuery = {
  beat: string;
  query: string;
  kind: "stock" | "off_field" | "news" | "match";
};

const MATCH = /premier league|champions league|\bucl\b|serie a|la liga|bundesliga|ligue 1|match broadcast|sky sports|tnt sports|bein sports|live match|highlights|full match|\bgoal\b/i;
const NEWS = /interview|press conference|\bnews\b|sky news|\bbbc\b|\bcnn\b|talksport/i;
const OFFICIAL = /official|club account|player account|\bverified\b/i;

export function clipWindow(minRaw = process.env.CLIP_MIN_SECONDS, maxRaw = process.env.CLIP_MAX_SECONDS): { min: number; max: number } {
  const min = bounded(minRaw, 3);
  const max = bounded(maxRaw, 8);
  return { min: Math.min(min, max), max: Math.max(min, max) };
}

function bounded(raw: string | undefined, fallback: number): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(8, Math.max(3, parsed));
}

export function trimClip(durationSeconds: number, window = { min: 3, max: 8 }): { seconds: number; usable: boolean; reason: string } {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return { seconds: 0, usable: false, reason: "The file has no duration, so it is not used." };
  }
  if (durationSeconds < window.min) {
    return {
      seconds: round(durationSeconds),
      usable: false,
      reason: `Shorter than ${window.min} seconds. A clip that short is not used.`,
    };
  }
  const seconds = round(Math.min(durationSeconds, window.max));
  return {
    seconds,
    usable: true,
    reason: `Kept at ${seconds} seconds, inside ${window.min} to ${window.max}. Source audio is muted. The clip sits under the narration.`,
  };
}

export function labelRisk(input: { licence: string; platform: string; title: string; queryKind: string; uploader: string }): { risk: ClipRisk; reason: string } {
  const licence = input.licence.toLowerCase();
  if (licence.includes("pexels") || licence.includes("pixabay") || licence.includes("licensed stock")) {
    return { risk: "low", reason: "Licensed stock. The source audio is still muted, and the clip still sits under the narration." };
  }
  const hay = `${input.title} ${input.queryKind} ${input.uploader} ${input.platform}`;
  if (MATCH.test(hay) || input.queryKind === "match") {
    return {
      risk: "high",
      reason: "Match broadcast or a competition picture (Premier League, Champions League, and the rest). High risk. Reject it unless you hold a licence. Nothing here is done to hide it from a matcher.",
    };
  }
  if (NEWS.test(hay) || input.queryKind === "news") {
    return { risk: "medium", reason: "News or interview footage. Medium risk. It plays under the narration with the source muted." };
  }
  if (OFFICIAL.test(hay) || input.queryKind === "off_field") {
    return { risk: "low", reason: "Off-field or an official social post. Low risk. Source audio is muted." };
  }
  return { risk: "medium", reason: "Online footage that is not licensed stock. Treated as medium risk until you say otherwise." };
}

export function creditsFor(clips: SourcedClip[]): string {
  const chosen = clips.filter((clip) => clip.decision === "approve");
  if (!chosen.length) return "No sourced clips were approved. The preview uses original illustrations only.";
  return chosen
    .map((clip) => `${clip.platform}: ${clip.title} — ${clip.uploader} — ${clip.sourceUrl} — ${clip.licence} — downloaded ${clip.downloadedAt}`)
    .join("\n");
}

export function queriesFromStoryboard(board: StoryboardContent): ClipQuery[] {
  return board.shots.slice(0, 4).map((shot) => {
    const picture = `${shot.picture} ${shot.narration}`;
    if (MATCH.test(picture)) return { beat: shot.chapterId, query: shot.picture.slice(0, 80), kind: "match" as const };
    if (NEWS.test(picture)) return { beat: shot.chapterId, query: shot.picture.slice(0, 80), kind: "news" as const };
    if (shot.rights === "original_graphic") return { beat: shot.chapterId, query: shot.picture.slice(0, 90), kind: "stock" as const };
    return { beat: shot.chapterId, query: "footballer airport arrival press conference", kind: "off_field" as const };
  });
}

export function normaliseClipQueries(text: string): ClipQuery[] {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Clip search JSON was missing.");
  const parsed = JSON.parse(text.slice(start, end + 1)) as { queries?: { beat?: string; query?: string; kind?: string }[] };
  const queries = (parsed.queries ?? [])
    .map((item) => ({
      beat: String(item.beat ?? "beat"),
      query: String(item.query ?? "").trim(),
      kind: asKind(item.kind),
    }))
    .filter((item) => item.query.length > 2)
    .slice(0, 6);
  if (!queries.length) throw new Error("Clip search JSON had no queries.");
  return queries;
}

export function platformFromUrl(url: string): string {
  const host = url.toLowerCase();
  if (host.includes("pexels.com")) return "pexels";
  if (host.includes("pixabay.com")) return "pixabay";
  if (host.includes("youtube.com") || host.includes("youtu.be")) return "youtube";
  if (host.includes("instagram.com")) return "instagram";
  if (host.includes("x.com") || host.includes("twitter.com")) return "x";
  return "web";
}

function asKind(value: string | undefined): ClipQuery["kind"] {
  if (value === "stock" || value === "news" || value === "match" || value === "off_field") return value;
  return "off_field";
}

function round(n: number): number {
  return Math.round(n * 10) / 10;
}
