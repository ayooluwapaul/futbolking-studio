import { writeFileSync } from "node:fs";
import path from "node:path";
import { renderCard } from "./poster";
import type { CommonsPhoto } from "./types";
import { ensureDir } from "./media";

export const COMMONS_USER_AGENT = "FutbolKingStudio/1.0 (football documentary stills; local production desk)";

const AGENCY = /getty|premierleague\.com|goal\.com|\bpa images\b|press association|shutterstock|\breuters\b|associated press/i;
const LOGO = /\b(crest|logo|badge|wordmark|emblem)\b/i;

let lastCommonsCall = 0;

export function licenceAllowed(name: string | null | undefined): boolean {
  if (!name?.trim()) return false;
  const normalised = name.trim().toLowerCase().replace(/\s+/g, " ");
  if (/non-?free|fair use|all rights reserved|copyrighted/.test(normalised)) return false;
  if (/(?:^|[^a-z])nc(?:[^a-z]|$)|(?:^|[^a-z])nd(?:[^a-z]|$)|-nc|-nd/.test(normalised)) return false;
  if (normalised === "cc0" || normalised.startsWith("cc0 ") || normalised.startsWith("cc zero")) return true;
  if (normalised.startsWith("public domain") || normalised === "pd") return true;
  if (normalised.startsWith("cc by-sa") || normalised.startsWith("cc by sa")) return true;
  if (normalised.startsWith("cc by")) return true;
  return false;
}

export function creditLine(photo: { author: string; licence: string }): string {
  return `Photo: ${photo.author} / Wikimedia Commons / ${photo.licence}`;
}

export function stillSubject(picture: string): string | null {
  const cleaned = picture
    .replace(/archive intention for/gi, "")
    .replace(/chapter card:/gi, "")
    .replace(/title card:/gi, "")
    .replace(/illustrated|original poster|no club crest|one figure|replace only with footage you have licensed\.?/gi, "")
    .replace(/[^A-Za-z0-9' -]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length < 3 || LOGO.test(cleaned)) return null;
  return cleaned.slice(0, 80);
}

export function commonsSearchUrl(subject: string): string {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    generator: "search",
    gsrsearch: `filetype:bitmap ${subject}`,
    gsrnamespace: "6",
    gsrlimit: "8",
    prop: "imageinfo",
    iiprop: "url|extmetadata|mime|size",
    iiurlwidth: "1600",
    origin: "*",
  });
  return `https://commons.wikimedia.org/w/api.php?${params}`;
}

export type CommonsHit = {
  title: string;
  author: string;
  licence: string;
  licenceUrl: string;
  pageUrl: string;
  downloadUrl: string;
  mime: string;
};

export function chooseCommonsHit(payload: unknown): CommonsHit | null {
  const pages = pagesOf(payload);
  for (const page of pages) {
    const info = page.imageinfo?.[0];
    if (!info) continue;
    const title = String(page.title ?? "");
    if (title.toLowerCase().endsWith(".svg")) continue;
    const licence = plain(info.extmetadata?.LicenseShortName?.value);
    const author = plainAuthor(info.extmetadata?.Artist?.value);
    const credit = plain(info.extmetadata?.Credit?.value);
    const pageUrl = String(info.descriptionurl ?? "");
    const downloadUrl = String(info.thumburl || info.url || "");
    if (!downloadUrl || !pageUrl.startsWith("https://commons.wikimedia.org/")) continue;
    if (!licenceAllowed(licence)) continue;
    if (LOGO.test(title) || LOGO.test(credit)) continue;
    if (AGENCY.test(`${title} ${author} ${credit} ${pageUrl}`)) continue;
    return {
      title: title.replace(/^File:/, ""),
      author,
      licence,
      licenceUrl: plain(info.extmetadata?.LicenseUrl?.value) || "https://commons.wikimedia.org/wiki/Commons:Licensing",
      pageUrl,
      downloadUrl,
      mime: String(info.mime ?? "image/jpeg"),
    };
  }
  return null;
}

export function stillCredits(photos: CommonsPhoto[]): string {
  const chosen = photos.filter((photo) => photo.decision === "approve");
  if (!chosen.length) return "";
  return chosen.map((photo) => `${photo.credit} — ${photo.pageUrl} — ${photo.licenceUrl}`).join("\n");
}

export function mockStills(
  shots: { number: number; picture: string; rights: string }[],
  root: string,
  version: number,
): CommonsPhoto[] {
  const chosen = shots.filter((shot) => shot.rights === "needs_licensed_footage" && stillSubject(shot.picture)).slice(0, 2);
  const dir = path.join(root, "stills");
  ensureDir(dir);
  return chosen.map((shot, index) => {
    const relative = `stills/mock-v${version}-${index + 1}.png`;
    writeFileSync(path.join(root, relative), renderCard(stillSubject(shot.picture)!.slice(0, 18), "Mock stand-in"));
    return {
      id: `photo-${index + 1}`,
      shot: shot.number,
      subject: stillSubject(shot.picture)!,
      file: relative,
      title: "Mock stand-in",
      author: "Studio",
      licence: "Original studio graphic",
      licenceUrl: "",
      pageUrl: "",
      sourceUrl: "",
      credit: "Mock stand-in. No Wikimedia Commons file was downloaded.",
      decision: "undecided",
    };
  });
}

export async function fetchCommonsStills(options: {
  shots: { number: number; picture: string; rights: string }[];
  root: string;
  version: number;
  fetchImpl: typeof fetch;
}): Promise<{ photos: CommonsPhoto[]; skipped: string[] }> {
  const shots = options.shots.filter((shot) => shot.rights === "needs_licensed_footage" && stillSubject(shot.picture)).slice(0, 4);
  const photos: CommonsPhoto[] = [];
  const skipped: string[] = [];
  const dir = path.join(options.root, "stills");
  ensureDir(dir);
  for (const [index, shot] of shots.entries()) {
    const subject = stillSubject(shot.picture)!;
    await politeCommons();
    let payload: unknown;
    try {
      const response = await options.fetchImpl(commonsSearchUrl(subject), {
        headers: { "user-agent": COMMONS_USER_AGENT, accept: "application/json" },
      });
      if (!response.ok) {
        skipped.push(`${subject}: Commons returned ${response.status}.`);
        continue;
      }
      payload = await response.json();
    } catch {
      skipped.push(`${subject}: Commons could not be reached.`);
      continue;
    }
    const hit = chooseCommonsHit(payload);
    if (!hit) {
      skipped.push(`${subject}: no freely licensed photo (CC0, public domain, CC BY, or CC BY-SA).`);
      continue;
    }
    await politeCommons();
    try {
      const fileResponse = await options.fetchImpl(hit.downloadUrl, { headers: { "user-agent": COMMONS_USER_AGENT } });
      if (!fileResponse.ok) {
        skipped.push(`${subject}: the file could not be downloaded.`);
        continue;
      }
      const extension = hit.mime.includes("png") ? "png" : "jpg";
      const relative = `stills/commons-v${options.version}-${index + 1}.${extension}`;
      writeFileSync(path.join(options.root, relative), Buffer.from(await fileResponse.arrayBuffer()));
      photos.push({
        id: `photo-${index + 1}`,
        shot: shot.number,
        subject,
        file: relative,
        title: hit.title,
        author: hit.author,
        licence: hit.licence,
        licenceUrl: hit.licenceUrl,
        pageUrl: hit.pageUrl,
        sourceUrl: hit.downloadUrl,
        credit: creditLine({ author: hit.author, licence: hit.licence }),
        decision: "undecided",
      });
    } catch {
      skipped.push(`${subject}: the file could not be saved.`);
    }
  }
  return { photos, skipped };
}

async function politeCommons() {
  const wait = 400 - (Date.now() - lastCommonsCall);
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastCommonsCall = Date.now();
}

function plainAuthor(value: string | undefined): string {
  const text = plain(value);
  return text.slice(0, 120) || "Unknown author";
}

function plain(value: string | undefined): string {
  return String(value ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

type ImageInfo = {
  thumburl?: string;
  url?: string;
  descriptionurl?: string;
  mime?: string;
  extmetadata?: {
    LicenseShortName?: { value?: string };
    LicenseUrl?: { value?: string };
    Artist?: { value?: string };
    Credit?: { value?: string };
  };
};

function pagesOf(payload: unknown): { title?: string; imageinfo?: ImageInfo[] }[] {
  const query = (payload as { query?: { pages?: Record<string, { title?: string; imageinfo?: ImageInfo[] }> } } | null)?.query;
  if (!query?.pages) return [];
  return Object.values(query.pages);
}
