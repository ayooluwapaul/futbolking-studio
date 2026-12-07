import { describe, expect, it } from "vitest";
import { approvedRerunNotice, dependents } from "../src/studio/pipeline";
import { STAGE_LABEL } from "../src/studio/types";

describe("approved stage rerun notice", () => {
  it("names every later stage that goes back for approval", () => {
    const notice = approvedRerunNotice("clips", "regenerate");
    expect(notice.startsWith("Regenerating Clips.")).toBe(true);
    for (const key of dependents("clips")) expect(notice).toContain(STAGE_LABEL[key]);
    expect(notice).toContain("Video");
    expect(notice).toContain("Final package");
    expect(notice).not.toContain("ElevenLabs");
    expect(approvedRerunNotice("package", "restart")).toContain("No later stage depends on this one.");
    expect(approvedRerunNotice("storyboard", "request_revision")).toContain("Revising Storyboard.");
  });

  it("warns that script and audio spend ElevenLabs characters", () => {
    for (const stage of ["script", "audio"] as const) {
      const notice = approvedRerunNotice(stage, "regenerate");
      expect(notice).toContain("This will spend ElevenLabs characters and re-record the narration.");
    }
    expect(approvedRerunNotice("clips", "restart")).not.toContain("ElevenLabs");
  });
});
