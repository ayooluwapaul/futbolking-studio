/** Quality-first defaults, chosen 3 December 2026. Override any desk with its env var. */

const DEFAULTS = {
  trends: "claude-fable-5-2",
  research: "claude-fable-5-2",
  script: "claude-fable-5-2",
  factcheck: "gemini-4-neon",
  storyboard: "claude-fable-5-2",
  clips: "claude-fable-5-2",
  thumbnail: "claude-fable-5-2",
  metadata: "claude-fable-5-2",
} as const;

const ENV: Record<keyof typeof DEFAULTS, string> = {
  trends: "STUDIO_TRENDS_MODEL",
  research: "STUDIO_RESEARCH_MODEL",
  script: "STUDIO_SCRIPT_MODEL",
  factcheck: "STUDIO_FACTCHECK_MODEL",
  storyboard: "STUDIO_STORYBOARD_MODEL",
  clips: "STUDIO_CLIPS_MODEL",
  thumbnail: "STUDIO_THUMBNAIL_MODEL",
  metadata: "STUDIO_METADATA_MODEL",
};

export type DeskKind = keyof typeof DEFAULTS;

export function deskModel(kind: string): string {
  const key = kind as DeskKind;
  const specific = key in ENV ? process.env[ENV[key]] : undefined;
  if (specific?.trim()) return specific.trim();
  if (process.env.STUDIO_LLM_MODEL?.trim() && key !== "factcheck") return process.env.STUDIO_LLM_MODEL.trim();
  if (key in DEFAULTS) return DEFAULTS[key];
  return process.env.STUDIO_LLM_MODEL?.trim() || DEFAULTS.script;
}

export function imageModel(): string {
  return process.env.STUDIO_IMAGE_MODEL?.trim() || "gpt-image-2.6-sunburst";
}

export function voiceModel(): string {
  return process.env.ELEVENLABS_MODEL?.trim() || "eleven_v4";
}

export function videoModel(): string {
  return process.env.XAI_VIDEO_MODEL?.trim() || "grok-imagine-video-1.5";
}

export type ModelVendor = "anthropic" | "google" | "openai" | "xai" | "other";

export function modelVendor(model: string): ModelVendor {
  const name = model.toLowerCase();
  if (name.startsWith("claude")) return "anthropic";
  if (name.startsWith("gemini")) return "google";
  if (name.startsWith("gpt") || name.startsWith("o1") || name.startsWith("o3") || name.startsWith("o4")) return "openai";
  if (name.startsWith("grok")) return "xai";
  return "other";
}
