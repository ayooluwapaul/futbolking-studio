import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ensureDir, mediaDuration } from "./media";
import { videoModel } from "./models";
import type { FetchLike } from "./providers";

export type GrokPollResult =
  | { status: "done"; url: string }
  | { status: "failed"; detail: string }
  | { status: "expired" }
  | { status: "timeout" };

type LedgerClip = {
  index: number;
  requestId?: string;
  relative: string;
  prompt: string;
  status: "pending" | "done" | "failed" | "expired" | "timeout" | "cached";
};

type Ledger = { version: number; clips: LedgerClip[] };

export function videoWaitMs(raw = process.env.STUDIO_VIDEO_WAIT_SECONDS): number {
  const parsed = Number(raw);
  const seconds = Number.isFinite(parsed) && parsed > 0 ? parsed : 600;
  return Math.min(20 * 60, Math.max(30, seconds)) * 1000;
}

/** First wait is 2s. Each later wait is a second longer, up to 10s. */
export function nextPollDelay(previousMs: number): number {
  if (previousMs <= 0) return 2000;
  return Math.min(10_000, previousMs + 1000);
}

export function grokProgressLine(index: number, total: number, elapsedMs: number, progress?: number): string {
  const seconds = Math.max(0, Math.round(elapsedMs / 1000));
  const waited = seconds < 60 ? `${seconds}s` : `${Math.max(1, Math.round(seconds / 60))}m`;
  const pct = typeof progress === "number" && Number.isFinite(progress) ? `, ${Math.round(progress)}%` : "";
  return `Grok Imagine clip ${index} of ${total}, waiting ${waited}${pct}`;
}

export function grokFallbackNote(index: number, reason: "timeout" | "expired" | "failed" | "start"): string {
  if (reason === "timeout") return `Grok Imagine clip ${index} timed out, used a still instead.`;
  if (reason === "expired") return `Grok Imagine clip ${index} expired, used a still instead.`;
  if (reason === "start") return `Grok Imagine clip ${index} could not be started, used a still instead.`;
  return `Grok Imagine clip ${index} failed, used a still instead.`;
}

export function grokVideoStatus(body: unknown): { kind: "pending"; progress?: number } | { kind: "done"; url: string } | { kind: "failed"; detail: string } | { kind: "expired" } | { kind: "unknown" } {
  const record = (body ?? {}) as {
    status?: string;
    progress?: number;
    video?: { url?: string };
    response?: { video?: { url?: string } };
    error?: { message?: string } | string;
  };
  const status = String(record.status ?? "").toLowerCase();
  const url = record.video?.url || record.response?.video?.url;
  if (status === "done" && url) return { kind: "done", url };
  if (status === "expired") return { kind: "expired" };
  if (status === "failed") return { kind: "failed", detail: errorText(record.error) || "Grok Imagine failed to make the clip." };
  if (status === "pending" || status === "") return { kind: "pending", progress: record.progress };
  return { kind: "unknown" };
}

export async function pollGrokRequest(options: {
  requestId: string;
  fetchImpl: FetchLike;
  sleep: (ms: number) => Promise<void>;
  waitMs?: number;
  now?: () => number;
  onWait?: (elapsedMs: number, progress?: number) => void;
}): Promise<GrokPollResult> {
  const now = options.now ?? Date.now;
  const waitMs = options.waitMs ?? videoWaitMs();
  const start = now();
  let delay = 0;
  while (now() - start < waitMs) {
    delay = nextPollDelay(delay);
    const remaining = waitMs - (now() - start);
    if (remaining <= 0) break;
    await options.sleep(Math.min(delay, remaining));
    let body: unknown;
    try {
      const polled = await options.fetchImpl(`https://api.x.ai/v1/videos/${options.requestId}`, {
        headers: { authorization: `Bearer ${process.env.XAI_API_KEY ?? ""}` },
      });
      if (!polled.ok && polled.status !== 202) {
        if (polled.status === 404) return { status: "expired" };
        options.onWait?.(now() - start);
        continue;
      }
      body = await polled.json();
    } catch {
      options.onWait?.(now() - start);
      continue;
    }
    const read = grokVideoStatus(body);
    if (read.kind === "pending" || read.kind === "unknown") {
      options.onWait?.(now() - start, read.kind === "pending" ? read.progress : undefined);
      continue;
    }
    if (read.kind === "done") return { status: "done", url: read.url };
    if (read.kind === "expired") return { status: "expired" };
    return { status: "failed", detail: read.detail };
  }
  return { status: "timeout" };
}

export async function illustrateGrokClips(options: {
  root: string;
  version: number;
  prompts: string[];
  fetchImpl: FetchLike;
  sleep: (ms: number) => Promise<void>;
  now?: () => number;
  waitMs?: number;
  onProgress?: (message: string) => void;
  isReady?: (file: string) => Promise<boolean>;
}): Promise<{ files: { absolute: string; seconds: number; model: string }[]; notes: string[] }> {
  const total = options.prompts.length;
  ensureDir(path.join(options.root, "video"));
  const ledgerFile = path.join(options.root, "video", `grok-v${options.version}.json`);
  const ledger = loadLedger(ledgerFile, options.version);
  const isReady = options.isReady ?? (async (file: string) => existsSync(file) && (await mediaDuration(file)) > 0.5);
  const files: { absolute: string; seconds: number; model: string }[] = [];
  const notes: string[] = [];
  let writeChain = Promise.resolve();
  const persist = (clip: LedgerClip) => {
    writeChain = writeChain.then(() => {
      const current = loadLedger(ledgerFile, options.version);
      const rest = current.clips.filter((item) => item.index !== clip.index);
      current.clips = [...rest, clip].sort((a, b) => a.index - b.index);
      writeFileSync(ledgerFile, JSON.stringify(current, null, 2));
    });
    return writeChain;
  };

  await Promise.all(
    options.prompts.map(async (prompt, offset) => {
      const index = offset + 1;
      const relative = `video/broll-v${options.version}-${index}.mp4`;
      const absolute = path.join(options.root, relative);
      const prior = ledger.clips.find((item) => item.index === index);
      if (await isReady(absolute)) {
        await persist({ index, requestId: prior?.requestId, relative, prompt, status: "cached" });
        files.push({ absolute, seconds: 6, model: videoModel() });
        return;
      }
      let requestId = prior?.requestId;
      if (!requestId) {
        try {
          const started = await options.fetchImpl("https://api.x.ai/v1/videos/generations", {
            method: "POST",
            headers: {
              authorization: `Bearer ${process.env.XAI_API_KEY ?? ""}`,
              "content-type": "application/json",
            },
            body: JSON.stringify({
              model: videoModel(),
              prompt,
              duration: 6,
              aspect_ratio: "16:9",
              resolution: "1080p",
            }),
          });
          if (!started.ok) {
            notes.push(grokFallbackNote(index, "start"));
            return;
          }
          const startBody = (await started.json()) as { request_id?: string };
          if (!startBody.request_id) {
            notes.push(grokFallbackNote(index, "start"));
            return;
          }
          requestId = startBody.request_id;
        } catch {
          notes.push(grokFallbackNote(index, "start"));
          return;
        }
      }
      await persist({ index, requestId, relative, prompt, status: "pending" });
      options.onProgress?.(`Grok Imagine clip ${index} of ${total} started.`);
      let lastLine = "";
      const polled = await pollGrokRequest({
        requestId,
        fetchImpl: options.fetchImpl,
        sleep: options.sleep,
        waitMs: options.waitMs,
        now: options.now,
        onWait: (elapsedMs, progress) => {
          const line = grokProgressLine(index, total, elapsedMs, progress);
          if (line === lastLine) return;
          lastLine = line;
          options.onProgress?.(line);
        },
      });
      if (polled.status !== "done") {
        const reason = polled.status === "failed" ? "failed" : polled.status;
        await persist({ index, requestId, relative, prompt, status: reason === "failed" ? "failed" : reason });
        notes.push(grokFallbackNote(index, reason));
        return;
      }
      try {
        const video = await options.fetchImpl(polled.url);
        if (!video.ok) {
          notes.push(grokFallbackNote(index, "failed"));
          return;
        }
        writeFileSync(absolute, Buffer.from(await video.arrayBuffer()));
        await persist({ index, requestId, relative, prompt, status: "done" });
        files.push({ absolute, seconds: 6, model: videoModel() });
      } catch {
        notes.push(grokFallbackNote(index, "failed"));
      }
    }),
  );
  await writeChain;
  notes.sort();
  files.sort((a, b) => a.absolute.localeCompare(b.absolute));
  return { files, notes };
}

function loadLedger(file: string, version: number): Ledger {
  if (!existsSync(file)) return { version, clips: [] };
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as Ledger;
    return { version, clips: Array.isArray(parsed.clips) ? parsed.clips : [] };
  } catch {
    return { version, clips: [] };
  }
}

function errorText(error: { message?: string } | string | undefined): string {
  if (!error) return "";
  if (typeof error === "string") return error;
  return error.message ?? "";
}
