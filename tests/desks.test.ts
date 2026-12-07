import { describe, expect, it } from "vitest";
import { loadSkill } from "../src/studio/skills";
import { deskModel, imageModel, videoModel, voiceModel } from "../src/studio/models";
import { illustrativePrompt, mockFactCheck, selectBroll } from "../src/studio/desks";
import { buildStoryboard, buildScript } from "../src/studio/content";

describe("desk skills and model defaults", () => {
  it("loads a house brief for every desk", () => {
    for (const name of ["trends", "research", "script", "factcheck", "voice", "storyboard", "clips", "thumbnail", "metadata", "editor", "qa"]) {
      const text = loadSkill(name);
      expect(text.length).toBeGreaterThan(200);
      expect(text.toLowerCase()).not.toContain("co-authored-by");
    }
    expect(loadSkill("script")).toMatch(/165/);
    expect(loadSkill("script")).toMatch(/30/);
    expect(loadSkill("thumbnail")).toMatch(/two or three/i);
    expect(loadSkill("editor")).toMatch(/15 seconds/);
    expect(loadSkill("editor")).toMatch(/cannot/i);
    expect(loadSkill("qa")).toMatch(/do not call a model/i);
  });

  it("defaults each desk to the quality-first model", () => {
    expect(deskModel("trends")).toBe("claude-fable-5-2");
    expect(deskModel("research")).toBe("claude-fable-5-2");
    expect(deskModel("script")).toBe("claude-fable-5-2");
    expect(deskModel("factcheck")).toBe("gemini-4-neon");
    expect(deskModel("storyboard")).toBe("claude-fable-5-2");
    expect(deskModel("clips")).toBe("claude-fable-5-2");
    expect(deskModel("metadata")).toBe("claude-fable-5-2");
    expect(imageModel()).toBe("gpt-image-2.6-sunburst");
    expect(voiceModel()).toBe("eleven_v4");
    expect(videoModel()).toBe("grok-imagine-video-1.5");
    expect(mockFactCheck().verdict).toBe("pass");
  });

  it("asks Grok only for original graphics, and not for a real face", () => {
    const script = buildScript(
      {
        id: "salah-wait",
        title: "How Liverpool Lost Mohamed Salah to Chelsea, Then Won Him Back",
        logline: "A wait.",
        shape: "story",
        mustName: ["Mohamed Salah", "Liverpool"],
        forbiddenSpellings: ["Mohammed Salah"],
        viralScore: 80,
        why: "story",
        thumbnailWords: [["ONE", "CALL"]],
        recommended: true,
      },
      null,
      false,
    );
    const board = buildStoryboard(script);
    const chosen = selectBroll(board);
    expect(chosen.length).toBeGreaterThan(0);
    expect(chosen.every((shot) => shot.rights === "original_graphic")).toBe(true);
    expect(chosen.length).toBeLessThanOrEqual(2);
    const prompt = illustrativePrompt("Mohamed Salah at Liverpool, crest in the corner");
    expect(prompt.toLowerCase()).not.toContain("mohamed salah");
    expect(prompt.toLowerCase()).toContain("no real person's likeness");
  });
});
