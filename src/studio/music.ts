import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export type MusicTrack = {
  file: string;
  title: string;
  artist: string;
  source: string;
  licence: string;
  mood: string;
  id?: string;
  /** Exact credit line, used for Openverse attribution. */
  attribution?: string;
  sourceUrl?: string;
  licenceUrl?: string;
};

export type MusicBed = "none" | "tone" | "music";

export type MusicPlan = {
  track: MusicTrack | null;
  bed: MusicBed;
  note: string;
  credit: string | null;
};

/** Level the ducked bed sits at while someone is speaking. */
export const MUSIC_UNDER_SPEECH_DB = -22;

const MOODS = ["tense", "warm", "reflective", "driving", "quiet", "cinematic", "documentary", "tension", "epic", "ambient"];

export function musicDirectory(): string {
  const override = process.env.STUDIO_MUSIC_DIR?.trim();
  if (override) return override;
  return path.join(process.cwd(), "music");
}

export function readMusicLibrary(dir: string): MusicTrack[] {
  if (!existsSync(dir)) return [];
  const meta = readSidecar(path.join(dir, "tracks.json"));
  const files = readdirSync(dir).filter((name) => /\.(mp3|wav|m4a)$/i.test(name));
  return files.map((name) => {
    const side = meta.find((item) => item.file === name);
    return {
      file: path.join(dir, name),
      title: side?.title?.trim() || name.replace(/\.[^.]+$/, ""),
      artist: side?.artist?.trim() || "Unknown artist",
      source: side?.source?.trim() || "music folder",
      licence: side?.licence?.trim() || "The owner is responsible for the licence.",
      mood: side?.mood?.trim() || "",
    };
  });
}

export function moodFromSoundtrack(text: string, explicit?: string): string {
  const named = explicit?.trim().toLowerCase();
  if (named && MOODS.includes(named)) return named;
  const found = MOODS.find((mood) => text.toLowerCase().includes(mood));
  return found ?? "reflective";
}

export function pickTrack(tracks: MusicTrack[], mood: string, seed: string, skipIds: string[] = []): MusicTrack | null {
  if (!tracks.length) return null;
  const skipped = new Set(skipIds);
  const pool = tracks.filter((track) => !skipped.has(track.id ?? track.file));
  const usable = pool.length ? pool : tracks;
  const want = mood.trim().toLowerCase();
  if (want) {
    const match = usable.find((track) => track.mood.toLowerCase().includes(want));
    if (match) return match;
  }
  const index = [...seed].reduce((sum, char) => sum + char.charCodeAt(0), 0) % usable.length;
  return usable[index] ?? usable[0]!;
}

/** Local files win. Openverse is only passed in when the folder had nothing usable. */
export function selectMusic(input: {
  local: MusicTrack[];
  fetched: MusicTrack | null;
  mode: "mock" | "live";
  media: "fast" | "full";
  mood: string;
  seed: string;
  skipIds?: string[];
}): MusicPlan {
  const tracks = input.local.length ? input.local : input.fetched ? [input.fetched] : [];
  return planMusic({
    mode: input.mode,
    media: input.media,
    tracks,
    mood: input.mood,
    seed: input.seed,
    skipIds: input.skipIds,
  });
}

export function planMusic(input: {
  mode: "mock" | "live";
  media: "fast" | "full";
  tracks: MusicTrack[];
  mood: string;
  seed: string;
  skipIds?: string[];
}): MusicPlan {
  if (input.media === "fast") {
    return {
      track: null,
      bed: "none",
      note: "The fast cut is a short picture test and does not lay a score under it.",
      credit: null,
    };
  }
  const track = pickTrack(input.tracks, input.mood, input.seed, input.skipIds);
  if (track) {
    const credit = track.attribution?.trim() || `Music: ${track.title} — ${track.artist} — ${track.source} — ${track.licence}`;
    return {
      track,
      bed: "music",
      note: `Music under the narration is ${track.title} by ${track.artist} (${track.source}, ${track.licence}), ducked under the voice and rising in the gaps.`,
      credit,
    };
  }
  if (input.mode === "live") {
    return {
      track: null,
      bed: "none",
      note: "No music track in music/. This cut has narration only, not a tone. Add mp3, wav, or m4a files to the music folder and retry Video.",
      credit: null,
    };
  }
  return {
    track: null,
    bed: "tone",
    note: "The music folder is empty, so this mock cut uses the original tone. A live cut would stay silent rather than hum.",
    credit: null,
  };
}

/**
 * Speech is input 1, the music file is input 2.
 * The quiet copy stays at -22 dB. A louder copy is sidechain-compressed by the voice,
 * so the bed rises in the gaps and between chapters. The file loops and fades.
 */
export function duckingFilter(seconds: number): string {
  const length = Math.max(1, seconds);
  const fadeOut = Math.max(2, length - 2.5);
  return [
    `[2:a]aloop=loop=-1:size=2147483647,atrim=0:${length.toFixed(2)},afade=t=in:st=0:d=2,afade=t=out:st=${fadeOut.toFixed(2)}:d=2.5,asplit=2[quiet][lift]`,
    `[quiet]volume=${MUSIC_UNDER_SPEECH_DB}dB[under]`,
    `[lift]volume=-12dB[gapsrc]`,
    `[gapsrc][1:a]sidechaincompress=threshold=0.02:ratio=12:attack=20:release=400[gaps]`,
    `[under][gaps]amix=inputs=2:normalize=0[music]`,
    `[1:a][music]amix=inputs=2:duration=first:normalize=0[a]`,
  ].join(";");
}

type Sidecar = {
  file?: string;
  title?: string;
  artist?: string;
  source?: string;
  licence?: string;
  mood?: string;
};

function readSidecar(file: string): Sidecar[] {
  if (!existsSync(file)) return [];
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as { tracks?: Sidecar[] };
    return Array.isArray(parsed.tracks) ? parsed.tracks.filter((item) => item && typeof item.file === "string") : [];
  } catch {
    return [];
  }
}
