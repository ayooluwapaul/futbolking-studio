import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { MusicTrack } from "./music";

export const OPENVERSE_USER_AGENT = "FutbolKingStudio/1.0 (music bed; local production desk)";
const MIN_DURATION_MS = 120_000;
const ALLOWED = new Set(["cc0", "pdm", "by", "by-sa"]);

const SEARCH_WORD: Record<string, string> = {
  tense: "tension",
  tension: "tension",
  warm: "ambient",
  ambient: "ambient",
  reflective: "documentary",
  documentary: "documentary",
  driving: "epic",
  epic: "epic",
  quiet: "ambient",
  cinematic: "cinematic",
};

const VOCAL = /\b(vocal|vocals|voice|singing|sung|lyrics|lyric|choir|rap|speech|singer)\b/i;

type Tag = { name?: string };

export type OpenverseHit = {
  id?: string;
  title?: string;
  url?: string;
  foreign_landing_url?: string;
  creator?: string;
  license?: string;
  license_version?: string;
  license_url?: string;
  source?: string;
  attribution?: string;
  duration?: number;
  filetype?: string;
  genres?: string[];
  tags?: Tag[];
};

type CachedTrack = {
  id: string;
  title: string;
  creator: string;
  licence: string;
  licenseCode: string;
  licenceUrl: string;
  sourceUrl: string;
  attribution: string;
  file: string;
  durationMs: number;
  mood: string;
  vocals: boolean;
};

let lastCall = 0;
let tokenCache: { value: string; until: number } | null = null;

export function openverseLicenceAllowed(license: string | null | undefined): boolean {
  const name = String(license ?? "").trim().toLowerCase();
  if (!name || name.includes("nc") || name.includes("nd")) return false;
  return ALLOWED.has(name);
}

export function openverseQuery(mood: string): string {
  const word = SEARCH_WORD[mood.trim().toLowerCase()] ?? (mood.trim() || "documentary");
  return `${word} instrumental`;
}

export function openverseSearchUrl(mood: string, page = 1): string {
  const params = new URLSearchParams({
    q: openverseQuery(mood),
    license_type: "commercial,modification",
    category: "music",
    mature: "false",
    page_size: "20",
    page: String(page),
  });
  return `https://api.openverse.org/v1/audio/?${params}`;
}

export function licenceLabel(license: string, version?: string): string {
  const name = license.trim().toLowerCase();
  const base = name === "cc0" ? "CC0" : name === "pdm" ? "PDM" : name === "by-sa" ? "CC BY-SA" : name === "by" ? "CC BY" : license.toUpperCase();
  return version?.trim() ? `${base} ${version.trim()}` : base;
}

export function chooseOpenverseTrack(results: OpenverseHit[], skipIds: string[] = []): OpenverseHit | null {
  const skipped = new Set(skipIds);
  const allowed = results.filter((hit) => {
    if (!hit.id || !hit.url || skipped.has(hit.id)) return false;
    if (!openverseLicenceAllowed(hit.license)) return false;
    if (hasVocals(hit)) return false;
    return true;
  });
  const long = allowed.filter((hit) => (hit.duration ?? 0) >= MIN_DURATION_MS);
  return long[0] ?? allowed.sort((a, b) => (b.duration ?? 0) - (a.duration ?? 0))[0] ?? null;
}

export async function resolveOpenverseTrack(options: {
  cacheDir: string;
  mood: string;
  skipIds?: string[];
  fetchImpl: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}): Promise<MusicTrack | null> {
  const skipIds = options.skipIds ?? [];
  mkdirSync(options.cacheDir, { recursive: true });
  const cached = readCache(options.cacheDir).find((item) => cacheMatches(item, options.mood, skipIds));
  if (cached) return trackFromCache(options.cacheDir, cached);
  const token = await openverseToken(options.fetchImpl, options.sleep);
  for (const page of [1, 2]) {
    await polite(options.sleep);
    let payload: { results?: OpenverseHit[] } | null = null;
    try {
      const response = await options.fetchImpl(openverseSearchUrl(options.mood, page), { headers: openverseHeaders(token) });
      if (response.status === 429 || !response.ok) break;
      payload = (await response.json()) as { results?: OpenverseHit[] };
    } catch {
      break;
    }
    const hit = chooseOpenverseTrack(payload?.results ?? [], skipIds);
    if (!hit?.id || !hit.url) continue;
    const existing = readCache(options.cacheDir).find((item) => item.id === hit.id);
    if (existing && existsSync(cacheFile(options.cacheDir, existing.file))) return trackFromCache(options.cacheDir, existing);
    await polite(options.sleep);
    try {
      const fileResponse = await options.fetchImpl(hit.url, { headers: { "user-agent": OPENVERSE_USER_AGENT } });
      if (!fileResponse.ok) return null;
      const record = await writeCache(options.cacheDir, hit, options.mood, Buffer.from(await fileResponse.arrayBuffer()));
      return trackFromCache(options.cacheDir, record);
    } catch {
      return null;
    }
  }
  return null;
}

export function openverseHeaders(token?: string | null): Record<string, string> {
  return {
    "user-agent": OPENVERSE_USER_AGENT,
    accept: "application/json",
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  };
}

function hasVocals(hit: OpenverseHit): boolean {
  const tags = (hit.tags ?? []).map((tag) => tag.name ?? "").join(" ");
  const genres = (hit.genres ?? []).join(" ");
  return VOCAL.test(`${hit.title ?? ""} ${tags} ${genres}`);
}

function cacheMatches(item: CachedTrack, mood: string, skipIds: string[]): boolean {
  if (skipIds.includes(item.id) || item.vocals) return false;
  if (!openverseLicenceAllowed(item.licenseCode)) return false;
  if (item.durationMs < MIN_DURATION_MS) return false;
  const want = openverseQuery(mood).split(" ")[0] ?? "";
  return item.mood.toLowerCase().includes(want) || item.mood.toLowerCase().includes(mood.toLowerCase());
}

function readCache(dir: string): CachedTrack[] {
  if (!existsSync(dir)) return [];
  const records: CachedTrack[] = [];
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".json")) continue;
    try {
      const parsed = JSON.parse(readFileSync(cacheFile(dir, name), "utf8")) as CachedTrack;
      if (parsed?.id && parsed.file && existsSync(cacheFile(dir, parsed.file))) records.push(parsed);
    } catch {
      /* skip a broken sidecar */
    }
  }
  return records;
}

async function writeCache(dir: string, hit: OpenverseHit, mood: string, bytes: Buffer): Promise<CachedTrack> {
  const extension = hit.filetype?.includes("wav") ? "wav" : "mp3";
  const file = `${hit.id}.${extension}`;
  writeFileSync(cacheFile(dir, file), bytes);
  const record: CachedTrack = {
    id: hit.id!,
    title: hit.title?.trim() || "Untitled",
    creator: hit.creator?.trim() || "Unknown creator",
    licence: licenceLabel(hit.license ?? "", hit.license_version),
    licenseCode: (hit.license ?? "").trim().toLowerCase(),
    licenceUrl: hit.license_url?.trim() || "",
    sourceUrl: hit.foreign_landing_url?.trim() || hit.url || "",
    attribution: hit.attribution?.trim() || "",
    file,
    durationMs: hit.duration ?? 0,
    mood: openverseQuery(mood),
    vocals: false,
  };
  writeFileSync(cacheFile(dir, `${hit.id}.json`), JSON.stringify(record, null, 2));
  return record;
}

function trackFromCache(dir: string, item: CachedTrack): MusicTrack {
  return {
    id: item.id,
    file: cacheFile(dir, item.file),
    title: item.title,
    artist: item.creator,
    source: "Openverse",
    licence: item.licence,
    mood: item.mood,
    attribution: item.attribution,
    sourceUrl: item.sourceUrl,
    licenceUrl: item.licenceUrl,
  };
}

async function openverseToken(fetchImpl: typeof fetch, sleep?: (ms: number) => Promise<void>): Promise<string | null> {
  const id = process.env.OPENVERSE_CLIENT_ID?.trim();
  const secret = process.env.OPENVERSE_CLIENT_SECRET?.trim();
  if (!id || !secret) return null;
  if (tokenCache && tokenCache.until > Date.now()) return tokenCache.value;
  await polite(sleep);
  try {
    const body = new URLSearchParams({ grant_type: "client_credentials", client_id: id, client_secret: secret });
    const response = await fetchImpl("https://api.openverse.org/v1/auth_tokens/token/", {
      method: "POST",
      headers: { "user-agent": OPENVERSE_USER_AGENT, "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body,
    });
    if (!response.ok) return null;
    const parsed = (await response.json()) as { access_token?: string; expires_in?: number };
    if (!parsed.access_token) return null;
    tokenCache = { value: parsed.access_token, until: Date.now() + Math.max(60, (parsed.expires_in ?? 3600) - 60) * 1000 };
    return parsed.access_token;
  } catch {
    return null;
  }
}

function cacheFile(dir: string, name: string): string {
  return path.join(/*turbopackIgnore: true*/ dir, path.basename(name));
}

async function polite(sleep?: (ms: number) => Promise<void>) {
  const wait = 1100 - (Date.now() - lastCall);
  if (wait > 0) {
    if (sleep) await sleep(wait);
    else await new Promise((resolve) => setTimeout(resolve, wait));
  }
  lastCall = Date.now();
}
