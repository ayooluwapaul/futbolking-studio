import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { chooseCommonsHit, creditLine, licenceAllowed } from "../src/studio/commons";
import { kenBurnsFilter } from "../src/studio/media";
import { duckingFilter, pickTrack, planMusic, readMusicLibrary, selectMusic, type MusicTrack } from "../src/studio/music";
import { chooseOpenverseTrack, openverseLicenceAllowed, openverseSearchUrl, resolveOpenverseTrack } from "../src/studio/openverse";
import { CALL_VOICE, NARRATION_VOICE, callProviderText, callVoiceId, chapterPlan, speechCacheKey, toProviderSpeech } from "../src/studio/pacing";
import { countWords, stripPacingMarkers, toVtt } from "../src/studio/text";

const dirs: string[] = [];

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  delete process.env.ELEVENLABS_CALL_VOICE_ID;
});

describe("pacing marks", () => {
  it("converts markers for Eleven v4 and strips them from captions and word counts", () => {
    const raw = "Hold the picture. [pause:short] Then the reveal. [pause:medium] [call]And the shirt stays on the peg.[/call] [pause:long]";
    expect(toProviderSpeech("Hold. [pause:short] Wait. [pause:medium] Stop. [pause:long]", "eleven_v4")).toBe(
      "Hold. [short pause] Wait. [pause] Stop. [long pause]",
    );
    expect(toProviderSpeech("Hold. [pause:medium]", "eleven_multilingual_v2")).toBe('Hold. <break time="1.0s" />');
    expect(toProviderSpeech("Hold. [pause:short]", "eleven_flash_v2")).toContain('<break time="0.4s" />');
    expect(callProviderText("And it is in.", "eleven_v4")).toBe("[excited] And it is in.");
    expect(callProviderText("And it is in.", "eleven_multilingual_v2")).toBe("And it is in.");
    const stripped = stripPacingMarkers(raw);
    expect(stripped).not.toMatch(/pause|call|excited/i);
    expect(stripped).toContain("And the shirt stays on the peg.");
    expect(countWords("[pause:short] [pause:medium] one two")).toBe(2);
    expect(toVtt(raw, 160)).not.toMatch(/\[pause|\[call|\[excited|<break/);
    expect(toVtt(raw, 160)).toContain("And the shirt stays on the peg.");
  });

  it("keeps call lines off the narration voice and caches identical pieces", () => {
    const plan = chapterPlan({
      coldOpen: "The room went quiet. [pause:medium]",
      spokenText: "",
      chapters: [
        {
          id: "night",
          title: "The night",
          narration: "He waited. [call]And it is in.[/call] [pause:long] Then the ground answered.",
        },
      ],
    });
    const narration = plan.takes.filter((take) => take.type === "narration").map((take) => (take.type === "narration" ? take.text : ""));
    expect(narration.join(" ")).not.toContain("And it is in.");
    expect(plan.takes.some((take) => take.type === "call" && take.text === "And it is in.")).toBe(true);
    expect(plan.takes.some((take) => take.type === "silence" && take.kind === "chapter")).toBe(true);
    expect(plan.takes.some((take) => take.type === "silence" && take.kind === "long")).toBe(true);
    expect(plan.marks.some((mark) => mark.kind === "call")).toBe(true);
    expect(plan.marks.some((mark) => mark.kind === "medium")).toBe(true);
    const key = speechCacheKey({ model: "eleven_v4", voiceId: "voice", settings: NARRATION_VOICE, text: "same" });
    expect(key).toBe(speechCacheKey({ model: "eleven_v4", voiceId: "voice", settings: NARRATION_VOICE, text: "same" }));
    expect(key).not.toBe(speechCacheKey({ model: "eleven_v4", voiceId: "voice", settings: CALL_VOICE, text: "same" }));
    expect(CALL_VOICE.stability).toBeLessThan(NARRATION_VOICE.stability);
    expect(CALL_VOICE.style).toBeGreaterThan(NARRATION_VOICE.style);
    process.env.ELEVENLABS_CALL_VOICE_ID = "call-voice";
    expect(callVoiceId()).toBe("call-voice");
  });
});

describe("music bed", () => {
  it("builds a ducking graph and falls back when the folder is empty", () => {
    const graph = duckingFilter(90);
    expect(graph).toContain("sidechaincompress");
    expect(graph).toContain("afade=t=in");
    expect(graph).toContain("afade=t=out");
    expect(graph).toContain("aloop");
    expect(graph).toContain("-22dB");
    const emptyLive = planMusic({ mode: "live", media: "full", tracks: [], mood: "reflective", seed: "job" });
    expect(emptyLive.bed).toBe("none");
    expect(emptyLive.note).toMatch(/No music track/);
    expect(emptyLive.note).toMatch(/not a tone/);
    const emptyMock = planMusic({ mode: "mock", media: "full", tracks: [], mood: "reflective", seed: "job" });
    expect(emptyMock.bed).toBe("tone");
    expect(planMusic({ mode: "live", media: "fast", tracks: [], mood: "reflective", seed: "job" }).bed).toBe("none");
  });

  it("picks the track whose mood matches the storyboard", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "fk-music-"));
    dirs.push(dir);
    writeFileSync(path.join(dir, "night.mp3"), "not-read");
    writeFileSync(path.join(dir, "drive.wav"), "not-read");
    writeFileSync(
      path.join(dir, "tracks.json"),
      JSON.stringify({
        tracks: [
          { file: "night.mp3", title: "Night", artist: "Ada", source: "YouTube Audio Library", licence: "YouTube Audio Library", mood: "reflective" },
          { file: "drive.wav", title: "Drive", artist: "Bo", source: "Epidemic Sound", licence: "Channel licence", mood: "driving" },
        ],
      }),
    );
    const tracks = readMusicLibrary(dir);
    expect(tracks).toHaveLength(2);
    expect(pickTrack(tracks, "driving", "job")?.title).toBe("Drive");
    const plan = planMusic({ mode: "live", media: "full", tracks, mood: "reflective", seed: "job" });
    expect(plan.bed).toBe("music");
    expect(plan.track?.file.endsWith("night.mp3")).toBe(true);
    expect(plan.credit).toBe("Music: Night — Ada — YouTube Audio Library — YouTube Audio Library");
    const rotated = pickTrack(
      tracks.map((track) => ({ ...track, mood: "" })) as MusicTrack[],
      "",
      "job",
    );
    expect(rotated).toBeTruthy();
  });

  it("uses the music folder before Openverse and rejects NC and ND", () => {
    const local: MusicTrack = {
      file: "/music/night.mp3",
      title: "Night",
      artist: "Ada",
      source: "YouTube Audio Library",
      licence: "YouTube Audio Library",
      mood: "reflective",
    };
    const remote: MusicTrack = {
      file: "/cache/bed.mp3",
      id: "openverse-1",
      title: "Bed",
      artist: "Bo",
      source: "Openverse",
      licence: "CC BY 4.0",
      mood: "documentary instrumental",
      attribution: '"Bed" by Bo is licensed under CC BY 4.0. To view a copy of this license, visit https://creativecommons.org/licenses/by/4.0/.',
      sourceUrl: "https://example.com/bed",
    };
    const folderFirst = selectMusic({ local: [local], fetched: remote, mode: "live", media: "full", mood: "reflective", seed: "job" });
    expect(folderFirst.track?.title).toBe("Night");
    expect(folderFirst.track?.source).not.toBe("Openverse");
    const fallback = selectMusic({ local: [], fetched: remote, mode: "live", media: "full", mood: "reflective", seed: "job" });
    expect(fallback.bed).toBe("music");
    expect(fallback.track?.source).toBe("Openverse");
    expect(fallback.credit).toBe(remote.attribution);
    expect(selectMusic({ local: [], fetched: null, mode: "live", media: "full", mood: "reflective", seed: "job" }).bed).toBe("none");
    expect(openverseLicenceAllowed("by")).toBe(true);
    expect(openverseLicenceAllowed("by-sa")).toBe(true);
    expect(openverseLicenceAllowed("cc0")).toBe(true);
    expect(openverseLicenceAllowed("pdm")).toBe(true);
    expect(openverseLicenceAllowed("by-nc")).toBe(false);
    expect(openverseLicenceAllowed("by-nc-sa")).toBe(false);
    expect(openverseLicenceAllowed("by-nd")).toBe(false);
    expect(openverseLicenceAllowed("by-nc-nd")).toBe(false);
    expect(openverseSearchUrl("tension")).toContain("license_type=commercial%2Cmodification");
    const chosen = chooseOpenverseTrack([
      hit({ id: "short", title: "Short bed", duration: 30_000, license: "by" }),
      hit({ id: "vocal", title: "Vocal theme", duration: 200_000, license: "by", tags: [{ name: "vocals" }] }),
      hit({ id: "nc", title: "No commercial", duration: 240_000, license: "by-nc" }),
      hit({ id: "keep", title: "Long bed", duration: 180_000, license: "by-sa" }),
    ]);
    expect(chosen?.id).toBe("keep");
    expect(chooseOpenverseTrack([hit({ id: "keep", title: "Long bed", duration: 180_000, license: "by" })], ["keep"])).toBeNull();
  });

  it("reuses a cached Openverse file instead of downloading it again", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "fk-ov-"));
    dirs.push(dir);
    let downloads = 0;
    const fetchImpl = (async (url: string | URL) => {
      const address = String(url);
      if (address.includes("/v1/audio/")) {
        return json({ results: [hit({ id: "cached-bed", title: "Cached bed", duration: 150_000, license: "cc0" })] });
      }
      downloads += 1;
      return { ok: true, status: 200, arrayBuffer: async () => Uint8Array.from([0, 1, 2, 3]).buffer } as Response;
    }) as typeof fetch;
    const first = await resolveOpenverseTrack({ cacheDir: dir, mood: "ambient", fetchImpl, sleep: async () => {} });
    const second = await resolveOpenverseTrack({ cacheDir: dir, mood: "ambient", fetchImpl, sleep: async () => {} });
    expect(first?.attribution).toContain("Cached bed");
    expect(second?.file).toBe(first?.file);
    expect(downloads).toBe(1);
  });
});

describe("Commons stills", () => {
  it("accepts CC BY-SA and rejects non-free, and formats the credit", () => {
    expect(licenceAllowed("CC BY-SA 4.0")).toBe(true);
    expect(licenceAllowed("CC BY 4.0")).toBe(true);
    expect(licenceAllowed("CC0")).toBe(true);
    expect(licenceAllowed("Public domain")).toBe(true);
    expect(licenceAllowed("CC BY-NC-SA 4.0")).toBe(false);
    expect(licenceAllowed("CC BY-ND 4.0")).toBe(false);
    expect(licenceAllowed("Non-free")).toBe(false);
    expect(licenceAllowed("")).toBe(false);
    expect(creditLine({ author: "Jane Doe", licence: "CC BY-SA 4.0" })).toBe("Photo: Jane Doe / Wikimedia Commons / CC BY-SA 4.0");
    const chosen = chooseCommonsHit({
      query: {
        pages: {
          "1": page("File:Crest.svg", "CC BY-SA 4.0", "Jane Doe", "https://upload.example/crest.svg"),
          "2": page("File:Agency.jpg", "CC BY-SA 4.0", "Getty Images", "https://upload.example/agency.jpg"),
          "3": page("File:Fair.jpg", "Non-free", "Someone", "https://upload.example/fair.jpg"),
          "4": page("File:Ground.jpg", "CC BY-SA 4.0", "Jane Doe", "https://upload.example/ground.jpg"),
        },
      },
    });
    expect(chosen?.title).toBe("Ground.jpg");
    expect(chosen?.licence).toBe("CC BY-SA 4.0");
    expect(kenBurnsFilter(8)).toContain("zoompan");
  });
});

function hit(input: { id: string; title: string; duration: number; license: string; tags?: { name: string }[] }) {
  return {
    id: input.id,
    title: input.title,
    url: `https://cdn.example/${input.id}.mp3`,
    foreign_landing_url: `https://example.com/${input.id}`,
    creator: "Bo",
    license: input.license,
    license_version: "4.0",
    license_url: "https://creativecommons.org/licenses/by/4.0/",
    attribution: `"${input.title}" by Bo is licensed under ${input.license}.`,
    duration: input.duration,
    tags: input.tags ?? [{ name: "instrumental" }],
    genres: ["ambient"],
    filetype: "mp3",
  };
}

function json(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as Response;
}

function page(title: string, licence: string, artist: string, url: string) {
  return {
    title,
    imageinfo: [
      {
        thumburl: url,
        descriptionurl: `https://commons.wikimedia.org/wiki/${encodeURIComponent(title)}`,
        mime: title.endsWith(".svg") ? "image/svg+xml" : "image/jpeg",
        extmetadata: {
          LicenseShortName: { value: licence },
          LicenseUrl: { value: "https://creativecommons.org/licenses/by-sa/4.0" },
          Artist: { value: artist },
          Credit: { value: artist },
        },
      },
    ],
  };
}
