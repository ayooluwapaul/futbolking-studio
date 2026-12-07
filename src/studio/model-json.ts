import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { jsonrepair } from "jsonrepair";
import { z } from "zod";
import { completeText, OutputBudgetError, type ProviderConfig, type Usage } from "./providers";

const ideaSchema = z.object({
  id: z.string().optional(),
  title: z.string().optional(),
  hook: z.string().optional(),
  whyNow: z.string().optional(),
  shelfLife: z.string().optional(),
  confidence: z.string().optional(),
  breakdown: z
    .object({
      momentum: z.coerce.number().optional(),
      recency: z.coerce.number().optional(),
      demand: z.coerce.number().optional(),
      fit: z.coerce.number().optional(),
      evergreen: z.coerce.number().optional(),
      rights: z.coerce.number().optional(),
      reach: z.coerce.number().optional(),
    })
    .optional(),
  sources: z
    .array(
      z.object({
        publisher: z.string().optional(),
        title: z.string().optional(),
        url: z.string().optional(),
        publishedAt: z.string().optional(),
      }),
    )
    .optional(),
  subjects: z
    .array(
      z.object({
        name: z.string().optional(),
        kind: z.string().optional(),
        role: z.string().optional(),
        breakout: z.string().optional(),
      }),
    )
    .optional(),
});

const ideasDocument = z.object({
  ideas: z.array(ideaSchema),
});

export type IdeasDocument = z.infer<typeof ideasDocument>;

/** Strip fences and prose, parse, repair, then keep any complete ideas from a cut-off array. */
export function parseModelJson(text: string): unknown {
  const stripped = stripFences(text).trim();
  const slice = outermost(stripped);
  const attempts = unique([slice, stripped, escapeInteriorQuotes(slice)]);
  let last = "The model did not return JSON.";
  for (const candidate of attempts) {
    if (!candidate.trim()) continue;
    try {
      return JSON.parse(candidate);
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
    try {
      return JSON.parse(jsonrepair(candidate));
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
  }
  const salvaged = salvageIdeas(stripped);
  if (salvaged) return salvaged;
  throw new Error(last);
}

export function extractJson(text: string): unknown {
  const value = parseModelJson(text);
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("The model did not return a JSON object.");
  }
  return value;
}

export function parseIdeasDocument(text: string): IdeasDocument {
  const value = parseModelJson(text);
  const wrapped = Array.isArray(value) ? { ideas: value } : value;
  const parsed = ideasDocument.safeParse(wrapped);
  if (!parsed.success) throw new Error("Trend JSON did not match the ideas schema.");
  return parsed.data;
}

export async function askForJson<T>(options: {
  config: ProviderConfig;
  system: string;
  user: string;
  kind: string;
  dataDir: string;
  jobId: string;
  stage: string;
  read: (text: string) => T;
}): Promise<{ value: T; usages: Usage[] }> {
  let first: { text: string; usage: Usage };
  try {
    first = await completeText(options.config, options.system, options.user, options.kind);
  } catch (error) {
    if (error instanceof OutputBudgetError) {
      saveDebug(options.dataDir, options.jobId, options.stage, debugBody(error.usage, error.raw));
      throw error;
    }
    throw error;
  }
  if (blankModelJson(first.text)) {
    saveDebug(options.dataDir, options.jobId, options.stage, debugBody(first.usage, first.text));
    throw new OutputBudgetError(budgetHint(options.kind, first.usage), first.usage, first.text);
  }
  try {
    return { value: options.read(first.text), usages: [first.usage] };
  } catch (error) {
    if (first.usage.stopReason === "max_tokens") {
      saveDebug(options.dataDir, options.jobId, options.stage, debugBody(first.usage, first.text));
      throw new OutputBudgetError(budgetHint(options.kind, first.usage), first.usage, first.text);
    }
    const firstFile = saveDebug(options.dataDir, options.jobId, options.stage, debugBody(first.usage, first.text));
    const reason = error instanceof Error ? error.message : String(error);
    const repair = await completeText(
      options.config,
      "You repair JSON. Return one valid JSON object and nothing else. No markdown fence, no commentary, no trailing comma.",
      `The previous output from ${first.usage.provider} / ${first.usage.model} could not be parsed.\nParse error: ${reason}\n\nBroken output:\n${first.text.slice(0, 24000)}\n\nReturn the same information as valid JSON only.`,
      options.kind,
    );
    if (blankModelJson(repair.text)) {
      const emptyFile = saveDebug(options.dataDir, options.jobId, options.stage, debugBody(repair.usage, repair.text));
      throw new Error(`The repair returned no usable JSON. Not using an empty object. Raw response saved to ${firstFile} and ${emptyFile}.`);
    }
    try {
      return { value: options.read(repair.text), usages: [first.usage, repair.usage] };
    } catch (again) {
      const secondFile = saveDebug(options.dataDir, options.jobId, options.stage, debugBody(repair.usage, repair.text));
      const model = `${repair.usage.provider} / ${repair.usage.model}`;
      const saved = [firstFile, secondFile].join(" and ");
      const detail = again instanceof Error ? again.message : String(again);
      const name = options.stage === "trends" ? "trend" : options.stage;
      throw new Error(
        `The ${name} model returned unreadable output; raw response saved to ${saved}. Model: ${model}. ${detail}`,
      );
    }
  }
}

function blankModelJson(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.length === 0 || trimmed === "{}" || trimmed === "[]";
}

function budgetHint(kind: string, usage: Usage): string {
  const env = kind === "script-revision" ? "STUDIO_SCRIPT_MAX_TOKENS" : `STUDIO_${kind.toUpperCase().replace(/-/g, "_")}_MAX_TOKENS`;
  return `Claude used its whole output budget thinking; raise ${env} or lower effort. stop_reason=${usage.stopReason ?? "unknown"}. thinking_tokens=${usage.thinkingTokens ?? 0}. output_tokens=${usage.outputTokens}.`;
}

function debugBody(usage: Usage | undefined, text: string): string {
  if (!usage) return text;
  return `stop_reason=${usage.stopReason ?? "unknown"}\nthinking_tokens=${usage.thinkingTokens ?? 0}\noutput_tokens=${usage.outputTokens}\n\n${text}`;
}

function saveDebug(dataDir: string, jobId: string, stage: string, text: string): string {
  const dir = path.join(dataDir, "jobs", jobId, "debug");
  mkdirSync(dir, { recursive: true });
  let file = "";
  for (let n = 1; n < 40; n += 1) {
    const candidate = path.join(dir, `${stage}-attempt-${n}.txt`);
    try {
      writeFileSync(candidate, text, { flag: "wx" });
      file = candidate;
      break;
    } catch {
      /* that attempt number is already on disk */
    }
  }
  if (!file) {
    file = path.join(dir, `${stage}-attempt-extra.txt`);
    writeFileSync(file, text);
  }
  return path.relative(dataDir, file);
}

function stripFences(text: string): string {
  return text.replace(/```(?:json|JSON)?/g, "").replace(/```/g, "");
}

function outermost(text: string): string {
  const objectAt = text.indexOf("{");
  const arrayAt = text.indexOf("[");
  const start = objectAt < 0 ? arrayAt : arrayAt < 0 ? objectAt : Math.min(objectAt, arrayAt);
  if (start < 0) return text;
  const close = text[start] === "{" ? "}" : "]";
  const end = text.lastIndexOf(close);
  if (end <= start) return text.slice(start);
  return text.slice(start, end + 1);
}

function escapeInteriorQuotes(input: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]!;
    if (!inString) {
      out += ch;
      if (ch === '"') inString = true;
      continue;
    }
    if (escaped) {
      out += ch;
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      out += ch;
      escaped = true;
      continue;
    }
    if (ch === '"') {
      const rest = input.slice(i + 1).trimStart();
      const next = rest[0];
      if (next === undefined || next === "," || next === "}" || next === "]" || next === ":") {
        out += '"';
        inString = false;
      } else out += '\\"';
      continue;
    }
    if (ch === "\n") {
      out += "\\n";
      continue;
    }
    out += ch;
  }
  return out;
}

function salvageIdeas(text: string): { ideas: unknown[] } | null {
  const marker = text.indexOf('"ideas"');
  const from = marker >= 0 ? text.slice(text.indexOf("[", marker) + 1) : text;
  const ideas = completeValues(marker >= 0 ? from : text);
  return ideas.length ? { ideas } : null;
}

function completeValues(text: string): unknown[] {
  const found: unknown[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "{") {
      if (depth === 0) start = i;
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        const slice = text.slice(start, i + 1);
        try {
          found.push(JSON.parse(slice));
        } catch {
          try {
            found.push(JSON.parse(jsonrepair(slice)));
          } catch {
            /* leave the broken object out */
          }
        }
        start = -1;
      }
    }
  }
  return found;
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}
