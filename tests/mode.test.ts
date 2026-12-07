import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { assertInstalledDependencies } from "../src/studio/deps";
import { stageProgress } from "../src/studio/pipeline";
import { detectedKeyNames, effectiveStudioMode } from "../src/studio/providers";
import { STAGE_KEYS } from "../src/studio/types";

describe("studio mode", () => {
  it("treats only the literal live value as live", () => {
    expect(effectiveStudioMode("live")).toBe("live");
    expect(effectiveStudioMode("mock")).toBe("mock");
    expect(effectiveStudioMode(undefined)).toBe("mock");
    expect(effectiveStudioMode("")).toBe("mock");
  });

  it("lists key names and never values", () => {
    const previous = process.env.ANTHROPIC_API_KEY;
    process.env.ANTHROPIC_API_KEY = "secret-value";
    const names = detectedKeyNames();
    expect(names).toContain("ANTHROPIC_API_KEY");
    expect(names.join(" ")).not.toContain("secret-value");
    if (previous === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = previous;
  });

  it("does not force mock from studio.sh", () => {
    const script = readFileSync("studio.sh", "utf8");
    expect(script).not.toContain("STUDIO_MODE:-mock");
    expect(script).not.toContain("export STUDIO_MODE");
  });

  it("installs when the lockfile changes", () => {
    const script = readFileSync("studio.sh", "utf8");
    expect(script).toContain("Installing new packages…");
    expect(script).toContain("node_modules/.studio-lock-hash");
    expect(script).toContain("shasum -a 256");
    expect(script).toContain("sha256sum");
    expect(script).toContain("npm install");
  });

  it("tells you to run npm install when a dependency is missing", () => {
    expect(() => assertInstalledDependencies()).not.toThrow();
    const dir = mkdtempSync(path.join(tmpdir(), "fk-deps-"));
    try {
      writeFileSync(path.join(dir, "package.json"), JSON.stringify({ dependencies: { "package-that-is-not-installed": "1.0.0" } }));
      expect(() => assertInstalledDependencies(dir)).toThrow(/npm install/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("reports the first unfinished stage as the current one", () => {
    const stages = Object.fromEntries(STAGE_KEYS.map((key) => [key, { status: "pending" }]));
    stages.trends = { status: "approved" };
    stages.research = { status: "awaiting_approval" };
    const progress = stageProgress(stages);
    expect(progress.label).toBe("Research");
    expect(progress.index).toBe(2);
    expect(progress.total).toBe(STAGE_KEYS.length);
  });
});
