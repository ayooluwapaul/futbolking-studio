import { describe, expect, it } from "vitest";
import { buildMetadata, buildScript, topicById } from "../src/studio/content";
import { imageUsd, llmUsd, ttsUsd } from "../src/studio/pricing";
import { misspellings } from "../src/studio/spell";
import { assessMetadata, assessScript, assessThumbnails } from "../src/studio/standards";
import type { AudioContent, ThumbnailContent } from "../src/studio/types";
import { assessAudio } from "../src/studio/standards";

describe("channel standards", () => {
  it("accepts the Salah film and rejects a vague, misspelt title", () => {
    const topic = topicById("salah-wait");
    const script = buildScript(topic);
    expect(assessScript(script).filter((check) => check.status === "fail")).toEqual([]);
    const meta = buildMetadata(script, topic);
    expect(assessMetadata(meta, topic.mustName, topic.forbiddenSpellings).filter((check) => check.status === "fail")).toEqual([]);
    const bad = {
      ...meta,
      titles: [{ text: "You won't believe this football shock", recommended: true, note: "" }],
    };
    const failed = assessMetadata(bad, topic.mustName, topic.forbiddenSpellings);
    expect(failed.some((check) => check.id === "title-names" && check.status === "fail")).toBe(true);
    expect(failed.some((check) => check.id === "clickbait" && check.status === "fail")).toBe(true);
    const typo = {
      ...meta,
      titles: [{ text: "How Livverpool Lost Mohamed Salah", recommended: true, note: "" }],
    };
    expect(assessMetadata(typo, topic.mustName, topic.forbiddenSpellings).some((check) => check.status === "fail")).toBe(true);
  });

  it("flags rushed narration, broadcast audio and a crowded thumbnail", () => {
    const audio: AudioContent = {
      wordCount: 2200,
      targetWpm: 210,
      spokenWpm: 210,
      programmeSeconds: 628,
      fileSeconds: 628,
      mediaMode: "full",
      voiceLabel: "test",
      voiceNote: "",
      broadcastAudio: true,
      sampleRate: 22050,
      inspiration: "test",
      pronunciations: [],
    };
    const checks = assessAudio(audio);
    expect(checks.find((check) => check.id === "wpm")?.status).toBe("fail");
    expect(checks.find((check) => check.id === "broadcast")?.status).toBe("fail");
    const thumbs: ThumbnailContent = {
      phase: "finals",
      direction: "",
      likenessNote: "original",
      nicheNote: "one face",
      handover: "keep one subject",
      variants: [{ id: "a", label: "Final 1", overlayWords: ["ONE", "FACE", "TOO", "MANY", "WORDS"], subjectCount: 1, prompt: "" }],
    };
    expect(assessThumbnails(thumbs).some((check) => check.status === "fail")).toBe(true);
  });

  it("spellchecks a broken club name and prices the quality stack", () => {
    expect(misspellings("Livverpool beat Chelsee", ["Liverpool"])).toContain("Chelsee");
    expect(llmUsd("claude-opus-5-5", 1_000_000, 0)).toBe(4);
    expect(llmUsd("claude-fable-5-2", 1_000_000, 0)).toBe(8);
    expect(ttsUsd(10_000)).toBeCloseTo(0.8);
    expect(imageUsd(8)).toBeCloseTo(1.6);
  });
});
