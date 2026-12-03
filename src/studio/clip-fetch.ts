import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { creditsFor, labelRisk, platformFromUrl, trimClip, type ClipQuery } from "./clips";
import { trimMutedClip } from "./media";
import type { FetchLike } from "./providers";
import type { SourcedClip } from "./types";

const exec = promisify(execFile);

type Hit = {
  title: string;
  url: string;
  downloadUrl: string;
  uploader: string;
  platform: string;
  licence: string;
  duration: number;
  query: ClipQuery;
};

export async function gatherLiveClips(options: {
  fetchImpl: FetchLike;
  queries: ClipQuery[];
  directory: string;
  window: { min: number; max: number };
  now: string;
}): Promise<SourcedClip[]> {
  mkdirSync(path.join(options.directory, "clips"), { recursive: true });
  const hits: Hit[] = [];
  for (const query of options.queries) {
    if (query.kind === "stock" && process.env.PEXELS_API_KEY) hits.push(...(await pexels(options.fetchImpl, query)));
    if (query.kind === "stock" && process.env.PIXABAY_API_KEY) hits.push(...(await pixabay(options.fetchImpl, query)));
    if (query.kind !== "stock") hits.push(...(await youtubeSearch(query)));
  }
  const clips: SourcedClip[] = [];
  for (const [index, hit] of hits.slice(0, 6).entries()) {
    const trim = trimClip(hit.duration, options.window);
    if (!trim.usable) continue;
    const relative = `clips/clip-${index + 1}.mp4`;
    const destination = path.join(options.directory, relative);
    const raw = path.join(options.directory, `clips/raw-${index + 1}`);
    const saved = await download(options.fetchImpl, hit, raw);
    await trimMutedClip(saved, destination, trim.seconds);
    const risk = labelRisk({
      licence: hit.licence,
      platform: hit.platform,
      title: hit.title,
      queryKind: hit.query.kind,
      uploader: hit.uploader,
    });
    clips.push({
      id: `clip-${index + 1}`,
      beat: hit.query.beat,
      query: hit.query.query,
      file: relative,
      sourceUrl: hit.url,
      uploader: hit.uploader,
      platform: hit.platform,
      licence: hit.licence,
      downloadedAt: options.now,
      durationSeconds: trim.seconds,
      sourceAudio: "muted",
      risk: risk.risk,
      riskReason: `${risk.reason} ${trim.reason}`,
      decision: "undecided",
      title: hit.title,
    });
  }
  return clips;
}

export function creditsBlock(clips: SourcedClip[]): string {
  return creditsFor(clips);
}

async function pexels(fetchImpl: FetchLike, query: ClipQuery): Promise<Hit[]> {
  const response = await fetchImpl(`https://api.pexels.com/videos/search?query=${encodeURIComponent(query.query)}&per_page=2`, {
    headers: { authorization: process.env.PEXELS_API_KEY ?? "" },
  });
  if (!response.ok) throw new Error(`Pexels returned ${response.status}.`);
  const body = (await response.json()) as {
    videos?: { url?: string; duration?: number; user?: { name?: string }; video_files?: { link?: string; width?: number }[] }[];
  };
  return (body.videos ?? []).slice(0, 1).flatMap((video) => {
    const file = [...(video.video_files ?? [])].filter((item) => item.link).sort((a, b) => (a.width ?? 0) - (b.width ?? 0))[0];
    if (!file?.link || !video.url) return [];
    return [
      {
        title: query.query,
        url: video.url,
        downloadUrl: file.link,
        uploader: video.user?.name || "Pexels contributor",
        platform: "pexels",
        licence: "Pexels Licence",
        duration: video.duration ?? 0,
        query,
      },
    ];
  });
}

async function pixabay(fetchImpl: FetchLike, query: ClipQuery): Promise<Hit[]> {
  const response = await fetchImpl(
    `https://pixabay.com/api/videos/?key=${encodeURIComponent(process.env.PIXABAY_API_KEY ?? "")}&q=${encodeURIComponent(query.query)}&per_page=3`,
  );
  if (!response.ok) throw new Error(`Pixabay returned ${response.status}.`);
  const body = (await response.json()) as {
    hits?: { pageURL?: string; duration?: number; user?: string; videos?: Record<string, { url?: string; width?: number }> }[];
  };
  return (body.hits ?? []).slice(0, 1).flatMap((hit) => {
    const files = Object.values(hit.videos ?? {}).filter((item) => item.url);
    files.sort((a, b) => (a.width ?? 0) - (b.width ?? 0));
    const file = files[0];
    if (!file?.url || !hit.pageURL) return [];
    return [
      {
        title: query.query,
        url: hit.pageURL,
        downloadUrl: file.url,
        uploader: hit.user || "Pixabay contributor",
        platform: "pixabay",
        licence: "Pixabay Content Licence",
        duration: hit.duration ?? 0,
        query,
      },
    ];
  });
}

async function youtubeSearch(query: ClipQuery): Promise<Hit[]> {
  try {
    await exec("yt-dlp", ["--version"]);
  } catch {
    throw new Error("yt-dlp is not installed. On a Mac: brew install yt-dlp. Online clips need it. Stock clips do not.");
  }
  const dumped = await exec("yt-dlp", ["--dump-single-json", "--no-playlist", "--skip-download", `ytsearch1:${query.query}`], { encoding: "utf8" });
  const stdout = typeof dumped === "string" ? dumped : dumped.stdout;
  const parsed = JSON.parse(stdout) as { title?: string; webpage_url?: string; uploader?: string; duration?: number; url?: string; entries?: { title?: string; webpage_url?: string; url?: string; uploader?: string; duration?: number }[] };
  const entry = parsed.entries?.[0] ?? parsed;
  const page = entry.webpage_url || entry.url;
  if (!page) return [];
  return [
    {
      title: entry.title || query.query,
      url: page,
      downloadUrl: page,
      uploader: entry.uploader || "unknown channel",
      platform: platformFromUrl(page),
      licence: "Platform terms, not a stock licence",
      duration: entry.duration ?? 0,
      query,
    },
  ];
}

async function download(fetchImpl: FetchLike, hit: Hit, rawPath: string): Promise<string> {
  if (hit.platform === "pexels" || hit.platform === "pixabay") {
    const response = await fetchImpl(hit.downloadUrl);
    if (!response.ok) throw new Error(`${hit.platform} download returned ${response.status}.`);
    const bytes = Buffer.from(await response.arrayBuffer());
    const { writeFileSync } = await import("node:fs");
    const file = `${rawPath}.mp4`;
    writeFileSync(file, bytes);
    return file;
  }
  const dir = mkdtempSync(path.join(tmpdir(), "fk-clip-"));
  const template = path.join(dir, "source.%(ext)s");
  await exec("yt-dlp", [
    "--no-playlist",
    "--download-sections",
    "*0-8",
    "-f",
    "bv*[height<=720]/b[height<=720]/b",
    "-o",
    template,
    hit.url,
  ]);
  const { readdirSync } = await import("node:fs");
  const found = readdirSync(dir).find((name) => name.startsWith("source."));
  if (!found) throw new Error(`yt-dlp saved nothing for ${hit.url}.`);
  const saved = `${rawPath}${path.extname(found) || ".mp4"}`;
  renameSync(path.join(dir, found), saved);
  return saved;
}
