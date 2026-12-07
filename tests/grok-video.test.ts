import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { grokFallbackNote, grokVideoStatus, illustrateGrokClips, nextPollDelay, pollGrokRequest } from "../src/studio/grok-video";

const dirs: string[] = [];

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe("Grok Imagine polling", () => {
  it("keeps polling past 80 seconds and backs off from 2s toward 10s", async () => {
    let t = 0;
    const sleeps: number[] = [];
    const result = await pollGrokRequest({
      requestId: "slow",
      waitMs: 120_000,
      now: () => t,
      sleep: async (ms) => {
        sleeps.push(ms);
        t += ms;
      },
      fetchImpl: (async () => json(t < 90_000 ? { status: "pending", progress: 40 } : { status: "done", video: { url: "https://cdn.example/slow.mp4" } })) as typeof fetch,
    });
    expect(result).toEqual({ status: "done", url: "https://cdn.example/slow.mp4" });
    expect(t).toBeGreaterThan(80_000);
    expect(sleeps[0]).toBe(2000);
    expect(sleeps.some((ms) => ms === 10_000)).toBe(true);
    expect(nextPollDelay(0)).toBe(2000);
    expect(nextPollDelay(10_000)).toBe(10_000);
    expect(grokVideoStatus({ status: "expired" })).toEqual({ kind: "expired" });
    expect(grokVideoStatus({ status: "failed", error: { message: "rejected" } })).toEqual({ kind: "failed", detail: "rejected" });
    expect(grokVideoStatus({ status: "pending", progress: 12 })).toEqual({ kind: "pending", progress: 12 });
  });

  it("resumes a saved request id and does not start another generation", async () => {
    const root = temp();
    mkdirSync(path.join(root, "video"), { recursive: true });
    const ledger = path.join(root, "video", "grok-v1.json");
    writeFileSync(
      ledger,
      JSON.stringify({
        version: 1,
        clips: [{ index: 1, requestId: "already", relative: "video/broll-v1-1.mp4", prompt: "old", status: "pending" }],
      }),
    );
    const calls: string[] = [];
    const lines: string[] = [];
    let t = 0;
    const result = await illustrateGrokClips({
      root,
      version: 1,
      prompts: ["a quiet illustrated street"],
      now: () => t,
      sleep: async (ms) => {
        t += ms;
      },
      waitMs: 30_000,
      isReady: async () => false,
      onProgress: (message) => lines.push(message),
      fetchImpl: (async (url: string | URL, init?: RequestInit) => {
        const address = String(url);
        calls.push(`${init?.method ?? "GET"} ${address}`);
        if (address.includes("generations")) throw new Error("started a new generation");
        if (address.endsWith("/videos/already")) {
          return json(t < 3_000 ? { status: "pending", progress: 20 } : { status: "done", video: { url: "https://cdn.example/already.mp4" } });
        }
        return { ok: true, status: 200, arrayBuffer: async () => Uint8Array.from([1, 2, 3, 4]).buffer } as Response;
      }) as typeof fetch,
    });
    expect(calls.some((call) => call.includes("generations"))).toBe(false);
    expect(calls.some((call) => call.includes("/videos/already"))).toBe(true);
    expect(result.files).toHaveLength(1);
    expect(result.notes).toEqual([]);
    expect(lines.some((line) => line.includes("clip 1 of 1") && line.includes("waiting"))).toBe(true);
    const saved = JSON.parse(readFileSync(ledger, "utf8")) as { clips: { requestId?: string; status: string }[] };
    expect(saved.clips[0]?.requestId).toBe("already");
    expect(saved.clips[0]?.status).toBe("done");
  });

  it("reuses a clip that is already on disk", async () => {
    const root = temp();
    const result = await illustrateGrokClips({
      root,
      version: 4,
      prompts: ["already drawn"],
      isReady: async () => true,
      sleep: async () => {
        throw new Error("a cached clip should not be polled");
      },
      fetchImpl: (async () => {
        throw new Error("a cached clip should not call Grok Imagine");
      }) as typeof fetch,
    });
    expect(result.files).toHaveLength(1);
    expect(result.notes).toEqual([]);
    expect(result.files[0]?.absolute.endsWith("broll-v4-1.mp4")).toBe(true);
  });

  it("starts both generations before either one is polled", async () => {
    const root = temp();
    let posts = 0;
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let t = 0;
    const result = await Promise.race([
      illustrateGrokClips({
        root,
        version: 2,
        prompts: ["first drawing", "second drawing"],
        now: () => t,
        sleep: async (ms) => {
          t += ms;
        },
        waitMs: 30_000,
        isReady: async () => false,
        fetchImpl: (async (url: string | URL) => {
          const address = String(url);
          if (address.includes("generations")) {
            posts += 1;
            const mine = posts;
            if (posts === 2) release();
            await gate;
            return json({ request_id: `req-${mine}` });
          }
          if (address.includes("/videos/req-")) {
            const id = address.split("/").pop();
            const ledger = JSON.parse(readFileSync(path.join(root, "video", "grok-v2.json"), "utf8")) as { clips: { requestId?: string }[] };
            expect(ledger.clips.some((clip) => clip.requestId === id)).toBe(true);
            return json({ status: "done", video: { url: `https://cdn.example/${id}.mp4` } });
          }
          return { ok: true, status: 200, arrayBuffer: async () => Uint8Array.from([9, 9]).buffer } as Response;
        }) as typeof fetch,
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("the two clips were not started together")), 1000)),
    ]);
    expect(posts).toBe(2);
    expect(result.files).toHaveLength(2);
    expect(result.notes).toEqual([]);
  });

  it("keeps the cut when a clip times out and says a still was used", async () => {
    const root = temp();
    let t = 0;
    const result = await illustrateGrokClips({
      root,
      version: 3,
      prompts: ["one", "two"],
      now: () => t,
      sleep: async (ms) => {
        t += ms;
      },
      waitMs: 5_000,
      isReady: async () => false,
      fetchImpl: (async (url: string | URL, init?: RequestInit) => {
        const address = String(url);
        if (address.includes("generations")) {
          const body = JSON.parse(String(init?.body ?? "{}")) as { prompt?: string };
          return json({ request_id: body.prompt === "one" ? "ok-clip" : "slow-clip" });
        }
        if (address.endsWith("/videos/ok-clip")) return json({ status: "done", video: { url: "https://cdn.example/ok.mp4" } });
        if (address.includes("cdn.example")) return { ok: true, status: 200, arrayBuffer: async () => Uint8Array.from([4]).buffer } as Response;
        return json({ status: "pending", progress: 10 });
      }) as typeof fetch,
    });
    expect(result.files).toHaveLength(1);
    expect(result.notes).toContain(grokFallbackNote(2, "timeout"));
    expect(result.notes.some((note) => note.includes("timed out, used a still instead"))).toBe(true);
  });
});

function temp(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "fk-grok-"));
  dirs.push(dir);
  return dir;
}

function json(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as Response;
}
