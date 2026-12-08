import { execFile } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import {
  buildMetadata,
  buildScript,
  buildStoryboard,
  composeCustomResearch,
  composeCustomScript,
  demoResearch,
  thumbnailDirection,
  topicById,
} from "./content";
import {
  factcheckPrompt,
  illustrativePrompt,
  metadataPrompt,
  mockFactCheck,
  normaliseFactCheck,
  normaliseMetadata,
  normaliseStoryboard,
  normaliseThumbnails,
  researchPrompt,
  scriptPrompt,
  selectBroll,
  storyboardPrompt,
  thumbnailPrompt,
} from "./desks";
import { loadSkill } from "./skills";
import { illustrateGrokClips } from "./grok-video";
import { buildEditorPack, folderOpenCommand, wantsGrokPreview, wantsRoughPreview } from "./handoff";
import { voiceModel } from "./models";
import { assembleVideo, ensureDir, estimateChars, joinAudio, measuredWpm, mixCrowdUnder, narrationSeconds, pictureBudget, requireDuration, speakWithEspeak, stitchProgramme, wavDuration, writeOriginalBed, writePlaceholderClip, writeSilence, writeToneWav } from "./media";
import { clipWindow, creditsFor, labelRisk, normaliseClipQueries, queriesFromStoryboard, trimClip } from "./clips";
import { gatherLiveClips } from "./clip-fetch";
import { gatherTrends } from "./trend-fetch";
import { collectEditorial, editorialPrompt, MAX_TREND_PASSES, MIN_TREND_IDEAS, searchFocus } from "../lib/trends/bigClubs";
import { askForJson, extractJson } from "./model-json";
import { briefFromIdea, normaliseIdeas, sampleTrends, trendWindowHours } from "./trends";
import { ancestors, dependents } from "./pipeline";
import { renderCard, renderCreditStrip, renderPoster } from "./poster";
import { frameStoredThumbnails, frameYoutubeThumbnail } from "./thumbnail-frame";
import { fetchCommonsStills, mockStills, stillCredits } from "./commons";
import { moodFromSoundtrack, musicDirectory, readMusicLibrary, selectMusic } from "./music";
import { resolveOpenverseTrack } from "./openverse";
import { CALL_VOICE, callProviderText, callVoiceId, chapterPlan, NARRATION_VOICE, narrationVoiceId, speechCacheKey, toProviderSpeech, type VoiceSettings } from "./pacing";
import {
  assertLiveCredentials,
  videoUsage,
  generateImage,
  localUsage,
  mockImageUsage,
  mockLlmUsage,
  mockVoiceUsage,
  detectedKeyNames,
  effectiveStudioMode,
  providerPresence,
  toolPresence,
  searchWeb,
  throwProviderError,
  withRetry,
  type ProviderConfig,
  type Usage,
} from "./providers";
import { openStore } from "./store";
import { assessAudio, assessMetadata, assessScript, assessThumbnails, hardFails, summarise } from "./standards";
import {
  STAGE_AGENT,
  STAGE_DEPS,
  STAGE_KEYS,
  STAGE_LABEL,
  StudioError,
  type ActionInput,
  type AgentId,
  type AssetRef,
  type AudioContent,
  type ClipsContent,
  type CostEntry,
  type Deliverable,
  type DeliverableVersion,
  type JobState,
  type MetadataContent,
  type PackageContent,
  type QaCheck,
  type QaContent,
  type ResearchContent,
  type ScriptContent,
  type StageKey,
  type StageState,
  type StoryboardContent,
  type ThumbnailContent,
  type TopicCandidate,
  type TrendIdea,
  type TrendsContent,
  type VersionSource,
  type VideoContent,
} from "./types";
import {
  TARGET_WPM,
  countWords,
  jobCode,
  makeId,
  nowIso,
  programmeSeconds,
  pronounce,
  sha256,
  stripForSpeech,
  toVtt,
} from "./text";

const exec = promisify(execFile);

export type StudioOptions = {
  dataDir: string;
  media?: "fast" | "full";
  fetchImpl?: typeof fetch;
  faults?: { llm: number };
  sleep?: (ms: number) => Promise<void>;
};

type ProducedPiece = {
  source: VersionSource;
  feedback: string | null;
  content: Deliverable;
  assets: AssetRef[];
  notes: QaCheck[];
  costs: Usage[];
  events: string[];
};

const queues = new Map<string, Promise<unknown>>();

export type Studio = ReturnType<typeof openStudio>;

export function openStudio(options: StudioOptions) {
  const dataDir = path.resolve(/*turbopackIgnore: true*/ options.dataDir);
  const store = openStore(path.join(dataDir, "studio.db"));
  const mediaDefault = options.media ?? "full";
  const config: ProviderConfig = {
    mode: "mock",
    fetchImpl: options.fetchImpl ?? fetch,
    faults: options.faults ?? { llm: 0 },
    sleep: options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
  };

  function must(id: string): JobState {
    const state = store.load(id);
    if (!state) throw new StudioError(404, "That production does not exist.");
    return state;
  }

  function enqueue<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const prev = queues.get(id) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    queues.set(id, next);
    return next;
  }

  async function tickUnlocked(state: JobState): Promise<JobState> {
    if (state.job.status === "cancelled" || state.job.paused) {
      refresh(state);
      store.save(state);
      return state;
    }
    const runnable = STAGE_KEYS.filter((key) => canRun(state, key));
    if (!runnable.length) {
      refresh(state);
      store.save(state);
      return state;
    }
    for (const key of runnable) {
      const stage = state.stages[key];
      stage.status = "running";
      stage.startedAt = nowIso();
      stage.error = null;
      stage.detail = workingLabel(key);
      stage.invalidatedBy = null;
    }
    refresh(state);
    store.save(state);
    const snapshot = structuredClone(state);
    let progressChain = Promise.resolve();
    const results = await Promise.all(
      runnable.map(async (key) => {
        const report = (message: string) => {
          progressChain = progressChain.then(() => {
            pushEvent(state, key, "info", message);
            state.stages[key].detail = message;
            store.save(state);
          });
        };
        try {
          const pieces = await runStage(snapshot, key, config, dataDir, store.listLessons().map((lesson) => lesson.note), report);
          await progressChain;
          return { key, pieces };
        } catch (error) {
          await progressChain;
          return { key, error: error instanceof Error ? error.message : String(error) };
        }
      }),
    );
    for (const result of results) {
      if ("error" in result && result.error) {
        const stage = state.stages[result.key];
        stage.status = "failed";
        stage.error = result.error;
        stage.detail = result.error;
        stage.finishedAt = nowIso();
        pushEvent(state, result.key, "error", result.error);
        pushNote(state, result.key, `${STAGE_LABEL[result.key]} stopped. ${result.error}`);
      } else if ("pieces" in result && result.pieces) {
        for (const piece of result.pieces) commitPiece(state, result.key, piece);
      }
    }
    refresh(state);
    store.save(state);
    return state;
  }

  return {
    dataDir,
    providerStatus: () => ({
      defaultMode: effectiveStudioMode(),
      detectedKeys: detectedKeyNames(),
      tools: toolPresence(),
      media: mediaDefault,
      ...providerPresence(),
      priceAsOf: "2026-12-03",
    }),
    createJob(input: { brief?: string; title?: string; demo?: boolean; mode?: "mock" | "live"; focus?: string; windowHours?: number; ownBrief?: boolean }) {
      const demo = Boolean(input.demo);
      const ownBrief = Boolean(input.ownBrief);
      const brief = (input.brief?.trim() || (ownBrief ? "" : "")).trim();
      if (ownBrief && brief.length < 20) throw new StudioError(400, "Write a brief of at least a sentence. The studio will not invent a topic from nothing.");
      const mode = input.mode ?? effectiveStudioMode();
      if (mode === "live" && !ownBrief) {
        try {
          assertLiveCredentials();
        } catch (error) {
          throw new StudioError(400, error instanceof Error ? error.message : String(error));
        }
      }
      if (mode === "live" && ownBrief) {
        try {
          assertLiveCredentials();
        } catch (error) {
          throw new StudioError(400, error instanceof Error ? error.message : String(error));
        }
      }
      const state = blankJob({
        id: jobCode(),
        brief: ownBrief ? brief : input.focus?.trim() || "Football",
        title: input.title?.trim() || (ownBrief ? brief.slice(0, 80) : "Trending football"),
        demo,
        mode,
        media: mediaDefault,
        focus: input.focus?.trim() || (ownBrief ? brief : ""),
        windowHours: input.windowHours ?? trendWindowHours(),
      });
      if (ownBrief) {
        const ideaId = "owner-brief";
        state.job.chosenTopicId = ideaId;
        state.versions.push({
          id: makeId("ver"),
          stage: "trends",
          version: 1,
          source: "initial",
          feedback: brief,
          createdAt: nowIso(),
          content: {
            focus: brief,
            windowHours: state.job.windowHours,
            windowStartedAt: nowIso(),
            ideas: [{
              id: ideaId,
              title: state.job.title,
              hook: brief,
              whyNow: "The owner wrote this brief. Trend scout did not search for it.",
              score: 0,
              breakdown: { momentum: 0, recency: 0, demand: 0, fit: 0, evergreen: 0, rights: 0, reach: 0 },
              subjects: [{ name: "Owner brief", kind: "club", role: "primary" }],
              shelfLife: "weeks",
              confidence: "This is the owner's brief, not a scored trend.",
              estimateNote: "No viral score. The owner chose the story themselves.",
              sources: [],
              sample: false,
            }],
            skipped: [],
            sample: false,
            note: "Owner brief. The trend gate was the form, not a search.",
          },
          assets: [],
          notes: [],
        });
        state.stages.trends.currentVersion = 1;
        state.stages.trends.approvedVersion = 1;
        state.stages.trends.status = "approved";
        state.stages.trends.approvedAt = nowIso();
        state.stages.trends.detail = "Owner wrote the brief.";
        pushHistory(state, "Owner", "approve", "trends", 1, "Wrote their own brief.", null, null);
      }
      pushEvent(state, null, "info", ownBrief ? "Production opened from the owner's brief." : "Production opened on trend scout. Nothing is approved, and nothing will be uploaded to YouTube.");
      refresh(state);
      store.save(state);
      return state;
    },
    getJob(id: string) {
      return store.load(id);
    },
    listJobs() {
      return store.list();
    },
    async tick(id: string) {
      return enqueue(id, async () => tickUnlocked(must(id)));
    },
    async act(id: string, input: ActionInput) {
      return enqueue(id, async () => {
        const state = must(id);
        applyAction(state, input);
        store.save(state);
        if (state.job.status === "cancelled" || state.job.paused) return state;
        return tickUnlocked(state);
      });
    },
    recover() {
      for (const state of store.list()) {
        let changed = false;
        if (state.job.status === "cancelled" || state.job.status === "ready") continue;
        for (const key of STAGE_KEYS) {
          const stage = state.stages[key];
          if (stage.status !== "running") continue;
          changed = true;
          if (state.job.mode === "live") {
            stage.status = "failed";
            stage.error = "The studio restarted while this stage was running. It has not been run again, so a second paid call was not made. Press Retry if you want one.";
            stage.detail = stage.error;
            pushEvent(state, key, "warn", stage.error);
          } else {
            stage.status = stage.currentVersion ? "pending" : "pending";
            stage.detail = "Recovered after a restart. Mock mode will run this stage again. No provider was charged.";
            pushEvent(state, key, "info", stage.detail);
          }
        }
        if (changed) {
          refresh(state);
          store.save(state);
        }
      }
    },
    assetPath(jobId: string, relative: string) {
      const root = path.resolve(dataDir, "jobs", jobId);
      const abs = path.resolve(root, relative);
      if (abs !== root && !abs.startsWith(root + path.sep)) return null;
      try {
        if (!statSync(abs).isFile()) return null;
      } catch {
        return null;
      }
      return abs;
    },
    saveFinalCut(id: string, bytes: Buffer) {
      const state = must(id);
      const relative = "handoff/final.mp4";
      const dest = path.join(dataDir, "jobs", id, relative);
      ensureDir(path.dirname(dest));
      writeFileSync(dest, bytes);
      const version = state.stages.video.currentVersion;
      const record = version == null ? null : state.versions.find((item) => item.stage === "video" && item.version === version);
      if (record) (record.content as VideoContent).finalCut = relative;
      pushEvent(state, "video", "info", "The editor's finished film was uploaded. QA can check it. ElevenLabs and xAI were not called.");
      refresh(state);
      store.save(state);
      return state;
    },
    async fixThumbnailFrames(id: string, force = false) {
      const state = must(id);
      const root = path.join(dataDir, "jobs", id);
      const changed = await frameStoredThumbnails(root, state.versions, force);
      if (changed) {
        pushEvent(state, "thumbnail", "info", "Thumbnails were fitted to 1280×720. The image model was not called.");
        refresh(state);
        store.save(state);
      }
      return state;
    },
    openHandoffFolder(id: string) {
      const state = must(id);
      const video = state.versions.find((item) => item.stage === "video" && item.version === state.stages.video.currentVersion);
      const folder = (video?.content as VideoContent | undefined)?.handoffFolder;
      if (!folder) throw new StudioError(404, "This job has no editor pack yet.");
      const abs = path.resolve(dataDir, "jobs", id, folder);
      const opener = folderOpenCommand(abs);
      execFile(opener.command, opener.args, { timeout: 5000 }, () => {});
      return abs;
    },
    lessons() {
      return store.listLessons();
    },
    recordLesson(input: { jobId?: string; note: string; views?: number | null }) {
      const note = input.note.trim();
      if (note.length < 8) throw new StudioError(400, "Write what the next film should learn. A few words are enough.");
      if (input.jobId && !store.load(input.jobId)) throw new StudioError(404, "That production does not exist.");
      store.addLesson({
        id: makeId("lesson"),
        jobId: input.jobId ?? null,
        note,
        views: input.views ?? null,
        createdAt: nowIso(),
      });
      return store.listLessons();
    },
    markRead(jobId?: string) {
      const jobs = jobId ? [must(jobId)] : store.list();
      for (const state of jobs) {
        let changed = false;
        for (const note of state.notifications) {
          if (!note.read) {
            note.read = true;
            changed = true;
          }
        }
        if (changed) store.save(state);
      }
    },
    close() {
      store.close();
    },
  };
}

function blankJob(seed: { id: string; brief: string; title: string; demo: boolean; mode: "mock" | "live"; media: "fast" | "full"; focus: string; windowHours: number }): JobState {
  const at = nowIso();
  const stages = {} as Record<StageKey, StageState>;
  for (const key of STAGE_KEYS) {
    stages[key] = {
      key,
      status: "pending",
      currentVersion: null,
      approvedVersion: null,
      waitingSince: null,
      startedAt: null,
      finishedAt: null,
      approvedAt: null,
      error: null,
      detail: null,
      invalidatedBy: null,
      held: false,
      queuedSource: key === "research" ? "initial" : null,
      queuedFeedback: null,
    };
  }
  return {
    job: {
      id: seed.id,
      brief: seed.brief,
      title: seed.title,
      demo: seed.demo,
      mode: seed.mode,
      media: seed.media,
      status: "queued",
      chosenTopicId: null,
      focus: seed.focus,
      windowHours: seed.windowHours,
      favouriteConceptId: null,
      createdAt: at,
      updatedAt: at,
      checkpointRevision: 0,
      paused: false,
      packageAck: false,
      readyAt: null,
    },
    stages,
    versions: [],
    history: [],
    costs: [],
    events: [],
    notifications: [],
  };
}

function canRun(state: JobState, key: StageKey): boolean {
  if (state.job.paused || state.job.status === "cancelled") return false;
  const stage = state.stages[key];
  if (stage.held) return false;
  if (stage.status !== "pending" && stage.status !== "invalidated") return false;
  return STAGE_DEPS[key].every((dep) => state.stages[dep].approvedVersion != null);
}

function refresh(state: JobState) {
  if (state.job.status === "cancelled") return;
  const stages = STAGE_KEYS.map((key) => state.stages[key]);
  if (state.job.paused) {
    state.job.status = "paused";
    return;
  }
  if (stages.some((stage) => stage.status === "failed")) {
    state.job.status = "needs_attention";
    return;
  }
  if (stages.some((stage) => stage.status === "running")) {
    state.job.status = "running";
    return;
  }
  if (stages.some((stage) => stage.status === "awaiting_approval")) {
    state.job.status = "awaiting_approval";
    return;
  }
  if (state.stages.package.approvedVersion) {
    state.job.status = "ready";
    state.job.readyAt ??= nowIso();
    return;
  }
  state.job.status = "queued";
}

function applyAction(state: JobState, input: ActionInput) {
  const actor = input.actor?.trim() || "Owner";
  if (state.job.status === "cancelled" && input.action !== "restart") {
    throw new StudioError(409, "This production was cancelled. Open a new one if you want to start again.");
  }
  if (input.action === "pause") {
    if (input.stage) {
      state.stages[input.stage].held = true;
      pushHistory(state, actor, "pause", input.stage, null, null, null, null);
      pushEvent(state, input.stage, "info", `${STAGE_LABEL[input.stage]} is paused. No new model call will start for it.`);
    } else {
      state.job.paused = true;
      pushHistory(state, actor, "pause", null, null, null, null, null);
      pushEvent(state, null, "info", "Production paused. Approvals you have already given stay given. Nothing new will be generated until you resume.");
    }
    refresh(state);
    return;
  }
  if (input.action === "resume") {
    if (input.stage) {
      state.stages[input.stage].held = false;
      pushHistory(state, actor, "resume", input.stage, null, null, null, null);
    } else {
      state.job.paused = false;
      for (const key of STAGE_KEYS) state.stages[key].held = false;
      pushHistory(state, actor, "resume", null, null, null, null, null);
      pushEvent(state, null, "info", "Production resumed.");
    }
    refresh(state);
    return;
  }
  if (input.action === "cancel") {
    state.job.status = "cancelled";
    state.job.paused = false;
    for (const key of STAGE_KEYS) {
      const stage = state.stages[key];
      if (stage.status !== "approved") stage.status = "cancelled";
    }
    pushHistory(state, actor, "cancel", input.stage ?? null, null, input.feedback ?? null, null, null);
    pushEvent(state, null, "warn", "Production cancelled. Files already made can still be downloaded. Nothing will be uploaded.");
    pushNote(state, null, "Production cancelled.");
    return;
  }
  const stageKey = input.stage;
  if (!stageKey) throw new StudioError(400, "Say which stage this decision is about.");
  const stage = state.stages[stageKey];
  if (state.job.paused && ["request_revision", "regenerate", "restart", "retry"].includes(input.action)) {
    throw new StudioError(409, "Resume the production before spending another model call.");
  }
  if (input.action === "retry") {
    if (stage.status !== "failed") throw new StudioError(409, "Only a failed stage can be retried.");
    stage.status = "pending";
    stage.error = null;
    stage.queuedSource = stage.queuedSource ?? "initial";
    pushHistory(state, actor, "retry", stageKey, null, null, null, null);
    refresh(state);
    return;
  }
  if (input.action === "restart") {
    stage.approvedVersion = null;
    stage.status = "pending";
    stage.queuedSource = "regenerate";
    stage.queuedFeedback = null;
    stage.held = false;
    invalidateDownstream(state, stageKey);
    pushHistory(state, actor, "restart", stageKey, null, null, null, null);
    pushEvent(state, stageKey, "info", `${STAGE_LABEL[stageKey]} will be made again. Later stages that depend on it go back for approval.`);
    refresh(state);
    return;
  }
  if (stage.held) throw new StudioError(409, "This stage is paused. Resume it before you decide.");
  if (input.action === "approve" && stage.status !== "awaiting_approval") {
    throw new StudioError(409, `${STAGE_LABEL[stageKey]} is not waiting for you.`);
  }
  if (input.action !== "approve" && stage.status !== "awaiting_approval" && stage.status !== "approved") {
    throw new StudioError(409, `${STAGE_LABEL[stageKey]} is not waiting for you.`);
  }
  if (input.action === "approve") {
    if (stageKey === "trends") {
      const chosen = input.chosenTopicId;
      const content = currentContent<TrendsContent>(state, "trends");
      const idea = content.ideas.find((item) => item.id === chosen);
      if (!idea) throw new StudioError(400, "Pick one idea before you approve. Waiting does not choose it.");
      state.job.chosenTopicId = idea.id;
      state.job.title = idea.title;
      state.job.brief = briefFromIdea(idea);
    }
    if (stageKey === "thumbnail_concepts" && input.favouriteConceptId) {
      state.job.favouriteConceptId = input.favouriteConceptId;
    }
    if (stageKey === "qa") {
      const report = currentContent<QaContent>(state, "qa");
      if (!report.passed && !input.overrideFailures) {
        throw new StudioError(400, "QA failed. Send the work back, or override and write the reason. Waiting is not an override.");
      }
      if (!report.passed && (input.overrideReason?.trim().length ?? 0) < 20) {
        throw new StudioError(400, "An override needs a proper reason, at least a sentence.");
      }
    }
    if (stageKey === "clips") {
      const clips = currentContent<ClipsContent>(state, "clips");
      if (clips.clips.some((clip) => clip.decision === "undecided")) {
        throw new StudioError(400, "Decide every clip. Approving the stage does not approve a clip you have not marked.");
      }
      if ((clips.photos ?? []).some((photo) => photo.decision === "undecided")) {
        throw new StudioError(400, "Decide every photo. Approving the stage does not approve a photo you have not marked.");
      }
    }
    if (stageKey === "package") {
      if (!input.packageAck) {
        throw new StudioError(400, "Tick the confirmation. This studio will not treat silence as permission to publish, and it will not publish for you.");
      }
      state.job.packageAck = true;
    }
    stage.approvedVersion = stage.currentVersion;
    stage.status = "approved";
    stage.approvedAt = nowIso();
    stage.waitingSince = null;
    stage.detail = "Approved";
    pushHistory(state, actor, "approve", stageKey, stage.currentVersion, null, null, input.overrideReason ?? null);
    pushEvent(state, stageKey, "info", `${STAGE_LABEL[stageKey]} approved by ${actor}.`);
    refresh(state);
    return;
  }
  if (input.action === "request_revision") {
    const feedback = input.feedback?.trim() ?? "";
    if (feedback.length < 8) throw new StudioError(400, "Tell the stage what to change. Silence is not a revision.");
    queueRerun(state, stageKey, "revision", feedback);
    pushHistory(state, actor, "request_revision", stageKey, stage.currentVersion, feedback, null, null);
    refresh(state);
    return;
  }
  if (input.action === "regenerate") {
    queueRerun(state, stageKey, "regenerate", input.feedback?.trim() || null);
    pushHistory(state, actor, "regenerate", stageKey, stage.currentVersion, input.feedback ?? null, null, null);
    refresh(state);
    return;
  }
  if (input.action === "decide_clip") {
    if (stage.held) throw new StudioError(409, "This stage is paused. Resume it before you decide.");
    if (stage.status !== "awaiting_approval" && stage.status !== "approved") {
      throw new StudioError(409, "Clips are not waiting for a decision.");
    }
    if (!input.clipId || (input.clipDecision !== "approve" && input.clipDecision !== "reject")) {
      throw new StudioError(400, "Say which clip, and whether you approve or reject it.");
    }
    const version = latestVersion(state, "clips");
    const content = version.content as ClipsContent;
    const clip = content.clips.find((item) => item.id === input.clipId);
    if (!clip) throw new StudioError(404, "That clip is not in this version.");
    const wasApproved = stage.approvedVersion != null;
    clip.decision = input.clipDecision;
    content.credits = clipCreditText(content);
    if (wasApproved) {
      stage.approvedVersion = null;
      stage.status = "awaiting_approval";
      stage.approvedAt = null;
      stage.waitingSince = nowIso();
      stage.detail = "A clip decision changed. Approve the set again. Later stages are cleared.";
      invalidateDownstream(state, "clips");
    }
    pushHistory(state, actor, "decide_clip", "clips", version.version, `${clip.id} ${input.clipDecision}`, null, null);
    pushEvent(state, "clips", "info", `${clip.title} marked ${input.clipDecision}.`);
    refresh(state);
    return;
  }
  if (input.action === "decide_photo") {
    if (stage.held) throw new StudioError(409, "This stage is paused. Resume it before you decide.");
    if (stage.status !== "awaiting_approval" && stage.status !== "approved") {
      throw new StudioError(409, "Photos are not waiting for a decision.");
    }
    if (!input.photoId || (input.photoDecision !== "approve" && input.photoDecision !== "reject")) {
      throw new StudioError(400, "Say which photo, and whether you approve or reject it.");
    }
    const version = latestVersion(state, "clips");
    const content = version.content as ClipsContent;
    const photo = (content.photos ?? []).find((item) => item.id === input.photoId);
    if (!photo) throw new StudioError(404, "That photo is not in this version.");
    const wasApproved = stage.approvedVersion != null;
    photo.decision = input.photoDecision;
    content.credits = clipCreditText(content);
    if (wasApproved) {
      stage.approvedVersion = null;
      stage.status = "awaiting_approval";
      stage.approvedAt = null;
      stage.waitingSince = nowIso();
      stage.detail = "A photo decision changed. Approve the set again. Later stages are cleared.";
      invalidateDownstream(state, "clips");
    }
    pushHistory(state, actor, "decide_photo", "clips", version.version, `${photo.id} ${input.photoDecision}`, null, null);
    pushEvent(state, "clips", "info", `${photo.title} marked ${input.photoDecision}.`);
    refresh(state);
    return;
  }
  if (input.action === "reject") {
    if (!input.toStage) throw new StudioError(400, "Choose the earlier stage to return to.");
    if (!ancestors(stageKey).includes(input.toStage)) {
      throw new StudioError(400, "Send it back to a stage this one depends on.");
    }
    const target = state.stages[input.toStage];
    target.approvedVersion = null;
    target.status = "pending";
    target.queuedSource = "regenerate";
    target.queuedFeedback = input.feedback?.trim() || "Sent back from a later stage.";
    target.waitingSince = null;
    invalidateDownstream(state, input.toStage);
    pushHistory(state, actor, "reject", stageKey, stage.currentVersion, input.feedback ?? null, input.toStage, null);
    pushEvent(state, input.toStage, "warn", `${STAGE_LABEL[stageKey]} was rejected. ${STAGE_LABEL[input.toStage]} will be made again, and everything that depends on it must be approved again.`);
    refresh(state);
    return;
  }
  throw new StudioError(400, "That decision is not one this studio understands. It will not publish.");
}

function queueRerun(state: JobState, key: StageKey, source: VersionSource, feedback: string | null) {
  const stage = state.stages[key];
  stage.approvedVersion = null;
  stage.status = "pending";
  stage.queuedSource = source;
  stage.queuedFeedback = feedback;
  stage.waitingSince = null;
  invalidateDownstream(state, key);
  pushEvent(state, key, "info", `${STAGE_LABEL[key]} will be made again. Dependent stages are cleared and will come back for approval.`);
}

function invalidateDownstream(state: JobState, key: StageKey) {
  for (const dep of dependents(key)) {
    const stage = state.stages[dep];
    if (stage.status === "pending" && stage.currentVersion == null) continue;
    const wasApproved = stage.approvedVersion != null || stage.status === "awaiting_approval" || stage.status === "approved";
    stage.approvedVersion = null;
    stage.status = "invalidated";
    stage.invalidatedBy = key;
    stage.waitingSince = null;
    stage.detail = `Out of date because ${STAGE_LABEL[key]} changed.`;
    if (wasApproved || stage.currentVersion) {
      pushNote(state, dep, `${STAGE_LABEL[dep]} was cleared because ${STAGE_LABEL[key]} changed. It will be submitted again after the earlier stage is approved. No call is made while you decide.`);
    }
  }
}

function commitPiece(state: JobState, key: StageKey, piece: ProducedPiece) {
  const stage = state.stages[key];
  const version = (stage.currentVersion ?? 0) + 1;
  const record: DeliverableVersion = {
    id: makeId("ver"),
    stage: key,
    version,
    source: piece.source,
    feedback: piece.feedback,
    createdAt: nowIso(),
    content: piece.content,
    assets: piece.assets,
    notes: piece.notes,
  };
  state.versions.push(record);
  stage.currentVersion = version;
  for (const usage of piece.costs) pushCost(state, key, version, usage);
  for (const message of piece.events) pushEvent(state, key, "info", message);
  if (piece.source === "auto_revision") {
    pushHistory(state, "Studio QA", "auto_revision", key, version, piece.feedback, null, null);
  }
  stage.status = "awaiting_approval";
  stage.waitingSince = nowIso();
  stage.finishedAt = nowIso();
  stage.detail = `Version ${version} is waiting for you. This wait does not call a model.`;
  stage.queuedFeedback = null;
  stage.queuedSource = null;
  const fails = hardFails(piece.notes);
  const suffix = fails.length ? ` ${fails.length} house check${fails.length === 1 ? "" : "s"} failed.` : "";
  pushNote(state, key, `${STAGE_LABEL[key]} is ready for approval (version ${version}).${suffix} Nothing proceeds until you decide.`);
}

async function runStage(
  state: JobState,
  key: StageKey,
  base: ProviderConfig,
  dataDir: string,
  lessons: string[] = [],
  report: (message: string) => void = () => {},
): Promise<ProducedPiece[]> {
  const config: ProviderConfig = { ...base, mode: state.job.mode, faults: base.faults };
  const source = state.stages[key].queuedSource ?? "initial";
  const feedback = state.stages[key].queuedFeedback;
  if (key === "trends") return [await produceTrends(state, config, dataDir, source, feedback)];
  if (key === "research") return [await produceResearch(state, config, dataDir, source, feedback, lessons)];
  if (key === "script") return produceScript(state, config, dataDir, source, feedback);
  if (key === "audio") return produceAudio(state, config, dataDir, source, feedback);
  if (key === "storyboard") return [await produceStoryboard(state, config, dataDir, source, feedback)];
  if (key === "clips") return [await produceClips(state, config, dataDir, source, feedback)];
  if (key === "thumbnail_concepts" || key === "thumbnail") {
    return produceThumbs(state, config, dataDir, key, source, feedback);
  }
  if (key === "metadata") return [await produceMetadata(state, config, dataDir, source, feedback)];
  if (key === "video") return [await produceVideo(state, config, dataDir, source, feedback, report)];
  if (key === "qa") return [produceQa(state, dataDir)];
  if (key === "package") return [await producePackage(state, dataDir)];
  throw new Error(`Unknown stage ${key}`);
}

async function produceTrends(state: JobState, config: ProviderConfig, dataDir: string, source: VersionSource, feedback: string | null): Promise<ProducedPiece> {
  loadSkill("trends");
  const hours = state.job.windowHours || trendWindowHours();
  const now = new Date();
  const call = await withRetry(config, "Trend scout", async () => {
    if (config.mode === "mock" || state.job.mode === "mock") {
      const sample = sampleTrends(now);
      return {
        content: {
          focus: state.job.focus || "Football",
          windowHours: hours,
          windowStartedAt: new Date(now.getTime() - hours * 60 * 60 * 1000).toISOString(),
          ideas: sample.ideas,
          skipped: ["Mock mode did not search Exa, X, YouTube, Reddit, or Google Trends."],
          sample: true,
          note: feedback?.trim() ? `${sample.note} Owner note: ${feedback.trim()}` : sample.note,
        } satisfies TrendsContent,
        usages: [mockLlmUsage("trends")],
      };
    }
    const ownerFocus = state.job.focus?.trim() || "";
    const batches: ReturnType<typeof normaliseIdeas>[] = [];
    const skipped = new Set<string>();
    const usages: Usage[] = [];
    let passes = 0;
    for (let pass = 0; pass < MAX_TREND_PASSES; pass += 1) {
      passes = pass + 1;
      const gathered = await gatherTrends({ fetchImpl: config.fetchImpl, focus: searchFocus(ownerFocus, pass), hours, now });
      for (const note of gathered.skipped) skipped.add(note);
      if (gathered.hits.length < 2) {
        if (pass === 0) {
          throw new Error("Not enough dated items in the window to invent a story from. Widen the window or add EXA_API_KEY, XAI_API_KEY, or TAVILY_API_KEY.");
        }
        continue;
      }
      const notes = gathered.hits
        .slice(0, 24)
        .map((hit, index) => `${index + 1}. ${hit.publishedAt} ${hit.publisher}: ${hit.title} ${hit.url}\n${hit.text}`)
        .join("\n\n");
      const droppedSoFar = collectEditorial(batches, ownerFocus).dropped;
      const result = await askForJson({
        config,
        system: loadSkill("trends"),
        user: `Window: last ${hours} hours, ending ${now.toISOString()}. Focus: ${ownerFocus || "all football"}. Owner note: ${feedback ?? "none"}.\n\n${editorialPrompt(ownerFocus, droppedSoFar)}\n\nDated items:\n${notes}`,
        kind: "trends",
        dataDir,
        jobId: state.job.id,
        stage: "trends",
        read: (text) => normaliseIdeas(text, gathered.hits, now, hours),
      });
      usages.push(...result.usages);
      batches.push(result.value);
      if (collectEditorial(batches, ownerFocus).ideas.length >= MIN_TREND_IDEAS) break;
    }
    const desk = collectEditorial(batches, ownerFocus);
    if (!desk.ideas.length) throw new Error("The model did not return a big-club idea with two dated sources. Nothing was invented to fill the list.");
    const thin = desk.ideas.length < MIN_TREND_IDEAS
      ? ` Only ${desk.ideas.length} ideas cleared the big-club filter after ${passes} passes. Smaller clubs were not added to fill the list.`
      : "";
    return {
      content: {
        focus: state.job.focus,
        windowHours: hours,
        windowStartedAt: new Date(now.getTime() - hours * 60 * 60 * 1000).toISOString(),
        ideas: desk.ideas,
        skipped: [...skipped, ...desk.dropped.map((reason) => `Filtered: ${reason}`)],
        sample: false,
        note: `Every score is an estimate, not a guarantee. Big clubs and top nations only.${thin}`,
      } satisfies TrendsContent,
      usages,
    };
  });
  return {
    source,
    feedback,
    content: call.value.content,
    assets: [],
    notes: [],
    costs: call.value.usages,
    events: [
      call.attempts > 1 ? `Trend scout recovered after ${call.attempts} attempts.` : `${call.value.content.ideas.length} ideas ranked. The score is an estimate.`,
    ],
  };
}

async function produceResearch(state: JobState, config: ProviderConfig, dataDir: string, source: VersionSource, feedback: string | null, lessons: string[]): Promise<ProducedPiece> {
  const call = await withRetry(config, "Research", async () => {
    if (config.mode === "mock") {
      return { content: researchFor(state, feedback, lessons), usages: [mockLlmUsage("research")] };
    }
    const web = await searchWeb(config, state.job.brief);
    const result = await askForJson({
      config,
      system: loadSkill("research"),
      user: researchPrompt(state.job.brief, web.notes, feedback),
      kind: "research",
      dataDir,
      jobId: state.job.id,
      stage: "research",
      read: (text) => normaliseResearch(text, state),
    });
    return { content: result.value, usages: [...result.usages, web.usage].filter((item): item is Usage => item != null) };
  });
  const costs = call.value.usages;
  return {
    source,
    feedback,
    content: call.value.content,
    assets: [],
    notes: [],
    costs,
    events: call.attempts > 1 ? [`Research recovered after ${call.attempts} attempts.`] : ["Research pack drafted."],
  };
}

function researchFor(state: JobState, feedback: string | null, lessons: string[] = []): ResearchContent {
  const salah = state.job.chosenTopicId === "salah-wait" || /salah/i.test(state.job.brief);
  const pack = salah ? demoResearch(MOCK_NOTE, lessons) : composeCustomResearch(state.job.brief);
  pack.channelLessons = lessons;
  if (feedback?.trim()) {
    pack.summary = `${pack.summary}\n\nRevision note from the owner: ${feedback.trim()}`;
  }
  return pack;
}

async function produceScript(state: JobState, config: ProviderConfig, dataDir: string, source: VersionSource, feedback: string | null): Promise<ProducedPiece[]> {
  const topic = chosenTopic(state);
  const pieces: ProducedPiece[] = [];
  let script = await draftScript(state, config, dataDir, topic, source, feedback);
  pieces.push(script);
  let guards = 0;
  while (
    hardFails(script.notes).some((check) => check.id === "runtime" || check.id === "cold-open" || check.id.startsWith("critic-")) &&
    guards < 2
  ) {
    guards += 1;
    const reason = hardFails(script.notes).map((check) => check.detail).join(" ");
    script = await draftScript(state, config, dataDir, topic, "auto_revision", reason);
    pieces.push(script);
  }
  return pieces;
}

async function draftScript(
  state: JobState,
  config: ProviderConfig,
  dataDir: string,
  topic: TopicCandidate,
  source: VersionSource,
  feedback: string | null,
): Promise<ProducedPiece> {
  const call = await withRetry(config, "Script", async () => {
    if (config.mode === "mock") {
      const content = state.job.demo || topic.id === "salah-wait" || topic.id === "salah-chelsea" || topic.id === "salah-tactics"
        ? buildScript(topic, feedback, source === "regenerate")
        : composeCustomScript(topic, state.job.brief);
      content.factCheck = mockFactCheck();
      return { content, usages: [mockLlmUsage(source === "initial" ? "script" : "script-revision"), mockLlmUsage("factcheck")] };
    }
    const result = await askForJson({
      config,
      system: loadSkill("script"),
      user: scriptPrompt(topic, state.job.brief, feedback),
      kind: source === "initial" ? "script" : "script-revision",
      dataDir,
      jobId: state.job.id,
      stage: "script",
      read: (text) => normaliseScript(text, topic),
    });
    const content = result.value;
    const research = approved<ResearchContent>(state, "research");
    const critic = await askForJson({
      config,
      system: loadSkill("factcheck"),
      user: factcheckPrompt(content, research.summary),
      kind: "factcheck",
      dataDir,
      jobId: state.job.id,
      stage: "factcheck",
      read: (text) => normaliseFactCheck(text, "fact-check"),
    });
    content.factCheck = critic.value;
    content.factCheck.model = critic.usages.at(-1)?.model || content.factCheck.model;
    return { content, usages: [...result.usages, ...critic.usages] };
  });
  const notes = [
    ...assessScript(call.value.content),
    ...call.value.content.factCheck!.findings.map((finding, index) => ({
      id: `critic-${index + 1}`,
      label: finding.claim,
      status: finding.status,
      detail: finding.detail,
    })),
  ];
  return {
    source,
    feedback,
    content: call.value.content,
    assets: [],
    notes,
    costs: call.value.usages,
    events: [`Script draft, ${call.value.content.wordCount} spoken words. Fact-check: ${call.value.content.factCheck?.verdict ?? "unchecked"}.`],
  };
}

async function produceAudio(
  state: JobState,
  config: ProviderConfig,
  dataDir: string,
  source: VersionSource,
  feedback: string | null,
): Promise<ProducedPiece[]> {
  loadSkill("voice");
  const script = approved<ScriptContent>(state, "script");
  const plan = chapterPlan(script);
  const spoken = stripForSpeech(script.spokenText);
  const voiced = pronounce(spoken);
  const dir = path.join(dataDir, "jobs", state.job.id, "audio");
  ensureDir(dir);
  const version = (state.stages.audio.currentVersion ?? 0) + 1;
  const liveVoice = state.job.media !== "fast" && state.job.mode === "live" && Boolean(process.env.ELEVENLABS_API_KEY);
  const relative = `audio/narration-v${version}.${liveVoice ? "mp3" : "wav"}`;
  const file = path.join(dataDir, "jobs", state.job.id, relative);
  let spokenWpm = TARGET_WPM;
  let fileSeconds = programmeSeconds(countWords(spoken), TARGET_WPM);
  let chaptersReused = 0;
  let chaptersRecorded = 0;
  let chargedCharacters = estimateChars(spoken);
  let voiceLabel = "Local British voice, received pronunciation, pitch lowered. Inspired by Jon Champion and Jim Beglin. Not a clone of either.";
  const paceNote = /slower|too fast|rush/i.test(feedback ?? "") ? 148 : /faster|quicker|pick up/i.test(feedback ?? "") ? 176 : 162;
  if (state.job.media === "fast") {
    writeToneWav(file, 1.2);
    fileSeconds = wavDuration(file);
  } else if (liveVoice) {
    const recorded = await recordLiveNarration({ config, plan, guide: voiced.guide, dir, file, version });
    chaptersReused = recorded.reused;
    chaptersRecorded = recorded.recorded;
    chargedCharacters = recorded.characters;
    voiceLabel = `ElevenLabs ${voiceModel()}, stock British voice, mp3 at 44.1 kHz. Call lines use a more excited stock delivery${process.env.ELEVENLABS_CALL_VOICE_ID ? " on ELEVENLABS_CALL_VOICE_ID" : ""}. Not a clone of a commentator.`;
    fileSeconds = await requireDuration(file, "Audio");
    spokenWpm = measuredWpm(countWords(spoken), fileSeconds);
  } else if (state.job.mode === "live") {
    throw new Error("Live voice needs ELEVENLABS_API_KEY, or switch this job to mock mode for the local British voice.");
  } else {
    let speed = paceNote;
    fileSeconds = await speakWithEspeak(voiced.spoken, file, speed);
    spokenWpm = measuredWpm(countWords(spoken), fileSeconds);
    if (spokenWpm < 165 || spokenWpm > 180) {
      speed = Math.round(speed * (TARGET_WPM / Math.max(spokenWpm, 1)));
      fileSeconds = await speakWithEspeak(voiced.spoken, file, speed);
      spokenWpm = measuredWpm(countWords(spoken), fileSeconds);
    }
    if (!(fileSeconds > 0)) fileSeconds = await requireDuration(file, "Audio");
  }
  const calls = plan.takes.flatMap((take) =>
    take.type === "call"
      ? [{ text: take.text, voiceId: callVoiceId(), stability: CALL_VOICE.stability, style: CALL_VOICE.style }]
      : [],
  );
  const content: AudioContent = {
    wordCount: countWords(spoken),
    targetWpm: TARGET_WPM,
    spokenWpm: state.job.media === "fast" ? TARGET_WPM : spokenWpm,
    programmeSeconds: state.job.media === "fast" ? programmeSeconds(countWords(spoken), TARGET_WPM) : fileSeconds,
    fileSeconds,
    mediaMode: state.job.media,
    voiceLabel,
    voiceNote: [
      feedback?.trim() ? `Revision note, applied to the pace where it asked for slower or faster: ${feedback.trim()}` : "Pace is aimed at 165 to 180 words a minute.",
      plan.marks.length ? `Pacing marks: ${plan.marks.map((mark) => mark.label).join("; ")}.` : "No pacing marks in this script.",
      "The narration is original. There is no television audio under it. Call lines, when there are any, are written for this film and are not a commentator's words.",
    ].join(" "),
    broadcastAudio: false,
    sampleRate: liveVoice ? 44100 : 22050,
    inspiration: "Deep British documentary delivery in the tradition of Jon Champion and Jim Beglin. Their names are a reference for pace and warmth, not a voice to copy.",
    pronunciations: voiced.guide,
    pacing: plan.marks,
    calls,
    chaptersReused,
    chaptersRecorded,
  };
  const bytes = statSync(file).size;
  const usage = mockVoiceUsage(chargedCharacters);
  if (liveVoice) {
    usage.detail = `${chaptersRecorded} new piece${chaptersRecorded === 1 ? "" : "s"} sent to ElevenLabs (${chargedCharacters} characters). ${chaptersReused} unchanged piece${chaptersReused === 1 ? "" : "s"} reused from this job's cache. ElevenLabs does not return a price on the response.`;
  }
  return [
    {
      source,
      feedback,
      content,
      assets: [{ path: relative, kind: "audio", bytes, label: "Narration" }],
      notes: assessAudio(content),
      costs: [usage],
      events: [`Narration recorded at ${content.spokenWpm} words a minute.`],
    },
  ];
}

async function produceStoryboard(state: JobState, config: ProviderConfig, dataDir: string, source: VersionSource, feedback: string | null): Promise<ProducedPiece> {
  const script = approved<ScriptContent>(state, "script");
  const call = await withRetry(config, "Storyboard", async () => {
    if (config.mode === "mock") {
      const content = buildStoryboard(script);
      if (feedback?.trim()) content.summary = `${content.summary} Owner note: ${feedback.trim()}`;
      return { content, usages: [mockLlmUsage("storyboard")] };
    }
    const result = await askForJson({
      config,
      system: loadSkill("storyboard"),
      user: storyboardPrompt(script, feedback),
      kind: "storyboard",
      dataDir,
      jobId: state.job.id,
      stage: "storyboard",
      read: (text) => normaliseStoryboard(text, script),
    });
    return { content: result.value, usages: result.usages };
  });
  return {
    source,
    feedback,
    content: call.value.content,
    assets: [],
    notes: [],
    costs: call.value.usages,
    events: [`Storyboard has ${call.value.content.shots.length} shots. Archive shots are uncleared.`],
  };
}

async function produceThumbs(
  state: JobState,
  config: ProviderConfig,
  dataDir: string,
  key: "thumbnail_concepts" | "thumbnail",
  source: VersionSource,
  feedback: string | null,
): Promise<ProducedPiece[]> {
  const topic = chosenTopic(state);
  const phase = key === "thumbnail_concepts" ? "concepts" : "finals";
  const designed = await withRetry(config, "Thumbnails", async () => {
    if (config.mode === "mock") {
      const content = thumbnailDirection(topic, phase);
      if (state.job.favouriteConceptId && phase === "finals") content.direction += ` The owner favoured ${state.job.favouriteConceptId}.`;
      if (feedback?.trim()) content.direction += ` Revision: ${feedback.trim()}`;
      return { content, usages: [mockLlmUsage("thumbnail")] };
    }
    const result = await askForJson({
      config,
      system: loadSkill("thumbnail"),
      user: thumbnailPrompt(topic, phase, feedback, state.job.favouriteConceptId),
      kind: "thumbnail",
      dataDir,
      jobId: state.job.id,
      stage: key,
      read: (text) => normaliseThumbnails(text, topic, phase),
    });
    return { content: result.value, usages: result.usages };
  });
  const content = designed.value.content;
  const version = (state.stages[key].currentVersion ?? 0) + 1;
  const assets: AssetRef[] = [];
  const dir = path.join(dataDir, "jobs", state.job.id, "thumbs");
  ensureDir(dir);
    for (let index = 0; index < content.variants.length; index += 1) {
    const variant = content.variants[index]!;
    const stem = `thumbs/${phase}-v${version}-${index + 1}`;
    const rawRel = `${stem}-raw.png`;
    const jpgRel = `${stem}.jpg`;
    const raw = path.join(dataDir, "jobs", state.job.id, rawRel);
    const jpg = path.join(dataDir, "jobs", state.job.id, jpgRel);
    if (state.job.mode === "live" && (process.env.OPENAI_API_KEY || process.env.FAL_KEY)) {
      writeFileSync(`${raw}.src`, await generateImage(config, variant.prompt));
      await frameYoutubeThumbnail(`${raw}.src`, jpg, raw);
      unlinkSync(`${raw}.src`);
    } else if (state.job.mode === "live") {
      throw new Error("Live thumbnails need OPENAI_API_KEY for GPT Image, or FAL_KEY. Mock mode paints original posters without a key.");
    } else {
      writeFileSync(raw, renderPoster({ words: variant.overlayWords, kicker: topic.mustName[0] ?? "STORY", variant: index + (phase === "finals" ? 1 : 0) }));
      await frameYoutubeThumbnail(raw, jpg, raw);
    }
    variant.file = jpgRel;
    const bytes = statSync(jpg).size;
    assets.push({ path: jpgRel, kind: "image", bytes, label: variant.label });
  }
  const usage = mockImageUsage(content.variants.length);
  if (state.job.mode === "mock") usage.detail = "Original posters painted in the studio. The figure is what GPT Image 2.6 Sunburst would have cost. It was not charged.";
  return [
    {
      source,
      feedback,
      content,
      assets,
      notes: assessThumbnails(content),
      costs: [...designed.value.usages, usage],
      events: [`${content.variants.length} ${phase} ready. One subject, two or three words.`],
    },
  ];
}

async function produceMetadata(state: JobState, config: ProviderConfig, dataDir: string, source: VersionSource, feedback: string | null): Promise<ProducedPiece> {
  const topic = chosenTopic(state);
  const script = approved<ScriptContent>(state, "script");
  const call = await withRetry(config, "Metadata", async () => {
    if (config.mode === "mock") {
      const content = buildMetadata(script, topic);
      if (feedback?.trim()) {
        content.titles = [{ text: feedback.trim().slice(0, 100), recommended: false, note: "Owner wording, still checked against the house rules." }, ...content.titles];
      }
      return { content, usages: [mockLlmUsage("metadata")] };
    }
    const result = await askForJson({
      config,
      system: loadSkill("metadata"),
      user: metadataPrompt(script, topic, feedback),
      kind: "metadata",
      dataDir,
      jobId: state.job.id,
      stage: "metadata",
      read: (text) => normaliseMetadata(text, script, topic),
    });
    return { content: result.value, usages: result.usages };
  });
  const clips = approved<ClipsContent>(state, "clips");
  const video = approved<VideoContent>(state, "video");
  const creditBlock = [clips.credits.trim(), video.musicCredit ?? "", ...(video.photoCredits ?? [])].filter(Boolean).join("\n");
  if (creditBlock && !call.value.content.description.includes("Sources and clips")) {
    call.value.content.description = `${call.value.content.description.trim()}\n\nSources and clips\n${creditBlock}`;
  }
  if (video.musicCredit) call.value.content.licensing.music = video.musicCredit;
  else if (video.musicNote) call.value.content.licensing.music = video.musicNote;
  const notes = assessMetadata(call.value.content, topic.mustName, topic.forbiddenSpellings);
  return {
    source,
    feedback,
    content: call.value.content,
    assets: [],
    notes,
    costs: call.value.usages,
    events: ["Titles, description, chapters and the licensing report are ready."],
  };
}

async function produceClips(state: JobState, config: ProviderConfig, dataDir: string, source: VersionSource, feedback: string | null): Promise<ProducedPiece> {
  loadSkill("clips");
  const board = approved<StoryboardContent>(state, "storyboard");
  const window = clipWindow();
  const root = path.join(dataDir, "jobs", state.job.id);
  ensureDir(path.join(root, "clips"));
  const call = await withRetry(config, "Clips", async () => {
    if (config.mode === "mock") {
      const queries = queriesFromStoryboard(board).slice(0, 3);
      const clips = [];
      for (const [index, query] of queries.entries()) {
        const relative = `clips/placeholder-v${(state.stages.clips.currentVersion ?? 0) + 1}-${index + 1}.mp4`;
        const seconds = query.kind === "match" ? 6 : 4;
        const trim = trimClip(seconds, window);
        await writePlaceholderClip(path.join(root, relative), trim.seconds);
        const licence = query.kind === "stock" ? "Pexels Licence" : "Platform terms, not a stock licence";
        const platform = query.kind === "stock" ? "pexels" : query.kind === "news" ? "youtube" : "youtube";
        const risk = labelRisk({
          licence,
          platform,
          title: query.query,
          queryKind: query.kind,
          uploader: query.kind === "stock" ? "Pexels contributor" : "example channel",
        });
        clips.push({
          id: `clip-${index + 1}`,
          beat: query.beat,
          query: query.query,
          file: relative,
          sourceUrl: query.kind === "stock" ? "https://www.pexels.com/license/" : "https://example.com/off-field",
          uploader: query.kind === "stock" ? "Pexels contributor" : "example channel",
          platform,
          licence,
          downloadedAt: nowIso(),
          durationSeconds: trim.seconds,
          sourceAudio: "muted" as const,
          risk: risk.risk,
          riskReason: `${risk.reason} Placeholder in mock mode. No file was downloaded.`,
          decision: "undecided" as const,
          title: query.query,
        });
      }
      if (feedback?.trim()) {
        clips[0]!.title = `${clips[0]!.title} (${feedback.trim().slice(0, 80)})`;
      }
      return { clips, usages: [mockLlmUsage("clips")] };
    }
    const result = await askForJson({
      config,
      system: loadSkill("clips"),
      user: `Storyboard:\n${board.shots.map((shot) => `${shot.number}. ${shot.picture} (${shot.rights})`).join("\n")}\nOwner feedback: ${feedback ?? "none"}`,
      kind: "clips",
      dataDir,
      jobId: state.job.id,
      stage: "clips",
      read: (text) => normaliseClipQueries(text),
    });
    const queries = result.value;
    const clips = await gatherLiveClips({
      fetchImpl: config.fetchImpl,
      queries,
      directory: root,
      window,
      now: nowIso(),
    });
    if (!clips.length) throw new Error("No clip was long enough to keep. Stock needs a key, and online clips need yt-dlp.");
    return { clips, usages: result.usages };
  });
  const clipVersion = (state.stages.clips.currentVersion ?? 0) + 1;
  const stills = state.job.mode === "mock"
    ? { photos: mockStills(board.shots, root, clipVersion), skipped: [] as string[] }
    : await fetchCommonsStills({ shots: board.shots, root, version: clipVersion, fetchImpl: config.fetchImpl });
  const content: ClipsContent = {
    clips: call.value.clips,
    photos: stills.photos,
    credits: "",
    trim: { minSeconds: window.min, maxSeconds: window.max },
    note: "",
  };
  content.credits = clipCreditText(content);
  const photoNote = state.job.mode === "mock"
    ? stills.photos.length
      ? ` ${stills.photos.length} stills are mock stand-ins so you can reject a picture. Nothing was downloaded from Wikimedia Commons.`
      : " No still was offered in mock mode."
    : stills.photos.length
      ? ` ${stills.photos.length} Wikimedia Commons photos are waiting. Reject any you do not want on screen.`
      : " No freely licensed Commons photo was kept.";
  const skippedNote = stills.skipped.length ? ` ${stills.skipped.join(" ")}` : "";
  content.note = `Source audio is muted. Clips play under the narration. Nothing is mirrored, cropped to hide a mark, sped up, or pitch-shifted. High-risk match footage stays out of the edit unless you approve that clip.${photoNote}${skippedNote}`;
  return {
    source,
    feedback,
    content,
    assets: [
      ...content.clips.map((clip) => ({ path: clip.file, kind: "video" as const, bytes: statSync(path.join(root, clip.file)).size, label: clip.title })),
      ...stills.photos.map((photo) => ({ path: photo.file, kind: "image" as const, bytes: statSync(path.join(root, photo.file)).size, label: photo.credit })),
    ],
    notes: [],
    costs: call.value.usages,
    events: [`${content.clips.length} clips are waiting. Decide each one. Approving the stage is not a yes for an unmarked clip.`],
  };
}

function skippedMusicIds(state: JobState, feedback: string | null): string[] {
  if (!feedback || !/skip-music|different track/i.test(feedback)) return [];
  const number = state.stages.video.currentVersion;
  if (number == null) return [];
  const found = state.versions.find((item) => item.stage === "video" && item.version === number);
  const content = found?.content as VideoContent | undefined;
  return [...new Set([...(content?.musicSkipped ?? []), ...(content?.musicId ? [content.musicId] : [])])];
}

async function produceVideo(
  state: JobState,
  config: ProviderConfig,
  dataDir: string,
  source: VersionSource,
  feedback: string | null,
  report: (message: string) => void = () => {},
): Promise<ProducedPiece> {
  loadSkill("editor");
  const script = approved<ScriptContent>(state, "script");
  const audio = approved<AudioContent>(state, "audio");
  const board = approved<StoryboardContent>(state, "storyboard");
  const audioAsset = latestVersion(state, "audio").assets.find((asset) => asset.kind === "audio");
  if (!audioAsset) throw new Error("The approved narration has no audio file.");
  const version = (state.stages.video.currentVersion ?? 0) + 1;
  const root = path.join(dataDir, "jobs", state.job.id);
  const photos = (approved<ClipsContent>(state, "clips").photos ?? []).filter((photo) => photo.decision === "approve" && existsSync(path.join(root, photo.file)));
  const programme = await narrationSeconds(audio.programmeSeconds, path.join(root, audioAsset.path));
  report("Packing the editor handoff. No new narration and no Grok Imagine call.");
  const mood = moodFromSoundtrack(board.soundtrack, board.soundtrackMood);
  const localTracks = readMusicLibrary(musicDirectory());
  const skipIds = skippedMusicIds(state, feedback);
  const fetched = localTracks.length || state.job.mode !== "live" || state.job.media !== "full"
    ? null
    : await resolveOpenverseTrack({
        cacheDir: path.join(dataDir, "music-cache"),
        mood,
        skipIds,
        fetchImpl: config.fetchImpl,
      });
  const music = selectMusic({
    local: localTracks,
    fetched,
    mode: state.job.mode,
    media: state.job.media,
    mood,
    seed: state.job.id,
    skipIds,
  });
  const musicNote = music.bed === "none" && state.job.mode === "live" && state.job.media === "full" && !localTracks.length
    ? `${music.note} Openverse did not return a CC0, PDM, CC BY, or CC BY-SA instrumental.`
    : music.note;
  const sourced = approved<ClipsContent>(state, "clips").clips.filter((clip) => clip.decision === "approve");
  const brollDir = path.join(root, "video");
  const broll = existsSync(brollDir)
    ? readdirSync(brollDir).filter((name) => /^broll-.*\.mp4$/i.test(name)).map((name) => ({ file: path.join(brollDir, name), title: name }))
    : [];
  await frameStoredThumbnails(root, state.versions);
  const thumbs = approvedIfReady<ThumbnailContent>(state, "thumbnail") ?? approvedIfReady<ThumbnailContent>(state, "thumbnail_concepts");
  const meta = approvedIfReady<MetadataContent>(state, "metadata");
  const recommended = meta?.titles.find((title) => title.recommended) ?? meta?.titles[0];
  const pack = await buildEditorPack({
    jobRoot: root,
    version,
    title: script.title,
    duration: programme,
    narrationFile: path.join(root, audioAsset.path),
    takes: chapterPlan(script).takes,
    timingMethod: "estimated",
    shots: board.shots.map((shot) => ({
      number: shot.number,
      narration: shot.narration,
      picture: shot.picture,
      rights: shot.rights,
      seconds: shot.seconds,
    })),
    photos: photos.map((photo) => ({ file: path.join(root, photo.file), credit: photo.credit, pageUrl: photo.pageUrl, licence: photo.licence, shot: photo.shot })),
    clips: [...sourced.map((clip) => ({ file: path.join(root, clip.file), title: clip.title })), ...broll],
    music: music.track
      ? {
          file: music.track.file,
          title: music.track.title,
          artist: music.track.artist,
          source: music.track.source,
          licence: music.track.licence,
          attribution: music.track.attribution,
          sourceUrl: music.track.sourceUrl,
        }
      : null,
    thumbnails: (thumbs?.variants ?? []).flatMap((variant) => (variant.file ? [{ file: path.join(root, variant.file), label: variant.label }] : [])),
    sources: script.sources.map((source) => ({ publisher: source.publisher, title: source.title, url: source.url })),
    metadata: recommended ? { title: recommended.text, description: meta!.description, tags: meta!.tags } : null,
  });
  let roughNote = "Rough preview is off. Grok Imagine was not called.";
  const grokGaps: string[] = [];
  const clipCosts: Usage[] = [];
  let previewFile: string | undefined;
  if (wantsRoughPreview(process.env.STUDIO_ROUGH_PREVIEW, feedback)) {
    const picture = await renderRoughPreview({
      state,
      config,
      root,
      version,
      script,
      board,
      photos,
      sourced,
      programme,
      audioFile: path.join(root, audioAsset.path),
      bed: music.bed === "music" && music.track ? music.track.file : undefined,
      bedKind: music.bed === "music" ? "music" : music.bed === "tone" ? "tone" : undefined,
      report,
      grok: wantsGrokPreview(process.env.STUDIO_GROK_PREVIEW, feedback),
    });
    previewFile = picture.file;
    grokGaps.push(...picture.gaps);
    clipCosts.push(...picture.costs);
    roughNote = picture.note;
  }
  const content: VideoContent = {
    previewNote: `Editor handoff for a human cut. ${musicNote} ${roughNote} ${pack.warnings.join(" ")}`.trim(),
    illustrativeClips: [],
    sourcedClips: sourced.map((clip) => ({ id: clip.id, file: clip.file, risk: clip.risk, sourceUrl: clip.sourceUrl })),
    illustratedFilm: false,
    programmeSeconds: programme,
    fileSeconds: programme,
    mediaMode: state.job.media,
    captionFile: `${pack.folder}/captions/narration.vtt`,
    edlFile: `${pack.folder}/shot-list.csv`,
    footageCleared: false,
    musicNote,
    ...(music.credit ? { musicCredit: music.credit } : {}),
    ...(music.track
      ? {
          musicTitle: music.track.title,
          musicArtist: music.track.artist,
          musicSource: music.track.source,
          musicLicence: music.track.licence,
          ...(music.track.sourceUrl ? { musicSourceUrl: music.track.sourceUrl } : {}),
          ...(music.track.licenceUrl ? { musicLicenceUrl: music.track.licenceUrl } : {}),
          musicId: music.track.id ?? path.basename(music.track.file),
          musicSkipped: skipIds,
        }
      : {}),
    photoCredits: photos.map((photo) => (photo.pageUrl ? `${photo.credit} — ${photo.pageUrl}` : photo.credit)),
    handoffFolder: pack.folder,
    handoffZip: pack.zip,
    packFiles: pack.files,
    warnings: pack.warnings,
    timingMethod: pack.timingMethod,
    ...(existsSync(path.join(root, "handoff", "final.mp4")) ? { finalCut: "handoff/final.mp4" } : {}),
  };
  const zipAbs = path.join(root, pack.zip);
  return {
    source,
    feedback,
    content,
    assets: [
      { path: pack.zip, kind: "zip", bytes: statSync(zipAbs).size, label: "Editor handoff pack" },
      ...(previewFile ? [{ path: path.relative(root, previewFile), kind: "video" as const, bytes: statSync(/*turbopackIgnore: true*/ previewFile).size, label: "Rough preview" }] : []),
    ],
    notes: [
      {
        id: "handoff",
        label: "Editor handoff, not an auto-cut",
        status: "pass" as const,
        detail: "A person cuts the film from this pack. The studio did not build an NLE timeline.",
      },
      ...pack.warnings.map((detail, index) => ({
        id: `handoff-warn-${index + 1}`,
        label: "Pack warning",
        status: "warn" as const,
        detail,
      })),
      ...grokGaps.map((detail, index) => ({
        id: `grok-gap-${index + 1}`,
        label: "Grok Imagine clip replaced with a still",
        status: "warn" as const,
        detail,
      })),
    ],
    costs: [localUsage("Editor handoff packed on this machine. ElevenLabs and xAI were not called."), ...clipCosts],
    events: ["Editor handoff pack is ready.", roughNote],
  };
}

async function renderRoughPreview(input: {
  state: JobState;
  config: ProviderConfig;
  root: string;
  version: number;
  script: ScriptContent;
  board: StoryboardContent;
  photos: { id: string; file: string; credit: string }[];
  sourced: { file: string; durationSeconds: number; platform: string }[];
  programme: number;
  audioFile: string;
  bed?: string;
  bedKind?: "tone" | "music";
  report: (message: string) => void;
  grok: boolean;
}): Promise<{ file: string; note: string; gaps: string[]; costs: Usage[] }> {
  const frameDir = path.join(input.root, "frames", `v${input.version}`);
  ensureDir(frameDir);
  const cards = [input.script.coldOpen.slice(0, 80), ...input.script.chapters.map((chapter) => chapter.title)];
  const cardFrames = cards.map((title, index) => {
    const png = path.join(frameDir, `card-${index + 1}.png`);
    writeFileSync(png, renderCard(title, input.script.title));
    return png;
  });
  const pictureSeconds = pictureBudget(input.state.job.media, input.programme);
  const each = Math.max(input.state.job.media === "fast" ? 0.4 : 3, pictureSeconds / Math.max(1, cardFrames.length + input.photos.length));
  const relativeVideo = `video/programme-v${input.version}.mp4`;
  ensureDir(path.join(input.root, "video"));
  let bed = input.bed;
  let bedKind = input.bedKind;
  if (!bed && input.bedKind === "tone") {
    bed = path.join(input.root, `video/bed-v${input.version}.wav`);
    await writeOriginalBed(bed, pictureSeconds);
    bedKind = "tone";
  }
  const clips: { file: string; seconds: number; model: string }[] = input.sourced.map((clip) => ({
    file: path.join(input.root, clip.file),
    seconds: clip.durationSeconds,
    model: clip.platform,
  }));
  const costs: Usage[] = [];
  const gaps: string[] = [];
  if (input.grok) {
    const shots = selectBroll(input.board);
    const illustrated = await illustrateGrokClips({
      root: input.root,
      version: input.version,
      prompts: shots.map((shot) => illustrativePrompt(shot.picture)),
      fetchImpl: input.config.fetchImpl,
      sleep: input.config.sleep,
      onProgress: input.report,
    });
    for (const clip of illustrated.files) {
      clips.push({ file: clip.absolute, seconds: clip.seconds, model: clip.model });
      costs.push(videoUsage(clip.seconds, true));
    }
    gaps.push(...illustrated.notes);
  }
  const frameItems = [
    ...cardFrames.map((png) => ({ png, seconds: input.state.job.media === "fast" ? 0.4 : each })),
    ...input.photos.map((photo) => {
      const creditPng = path.join(frameDir, `credit-${photo.id}.png`);
      writeFileSync(creditPng, renderCreditStrip(photo.credit));
      return { png: path.join(input.root, photo.file), seconds: input.state.job.media === "fast" ? 0.4 : each, kenBurns: input.state.job.media === "full", creditPng };
    }),
  ];
  const picture = {
    frames: frameItems,
    audio: input.audioFile,
    output: path.join(input.root, relativeVideo),
    maxSeconds: pictureSeconds,
    bed,
    bedKind,
  };
  if (clips.length || input.photos.length) await stitchProgramme({ ...picture, clips });
  else await assembleVideo(picture);
  return {
    file: picture.output,
    note: input.grok ? "Rough preview included Grok Imagine because STUDIO_GROK_PREVIEW=1." : "Rough preview is a local stills cut. Grok Imagine was not called.",
    gaps,
    costs,
  };
}

function produceQa(state: JobState, dataDir: string): ProducedPiece {
  loadSkill("qa");
  const topic = chosenTopic(state);
  const handoff = approved<VideoContent>(state, "video");
  const finalCut = path.join(dataDir, "jobs", state.job.id, "handoff", "final.mp4");
  const finalReady = existsSync(finalCut);
  const checks = [
    ...assessScript(approved(state, "script")),
    ...assessAudio(approved(state, "audio")),
    ...assessThumbnails(approved(state, "thumbnail")),
    ...assessMetadata(approved(state, "metadata"), topic.mustName, topic.forbiddenSpellings),
    {
      id: "handoff-pack",
      label: "Editor handoff pack is in the job",
      status: handoff.handoffZip ? "pass" as const : "fail" as const,
      detail: handoff.handoffZip ? `Pack: ${handoff.handoffZip}` : "Regenerate Video. The editor pack was not written.",
    },
    {
      id: "final-cut",
      label: "Editor's finished film is uploaded",
      status: finalReady ? "pass" as const : "warn" as const,
      detail: finalReady
        ? "The uploaded edit is ready for the package. The studio did not publish it."
        : "Upload the editor's mp4 on the Video gate. The handoff pack can still be approved and downloaded.",
    },
    {
      id: "no-publish",
      label: "The studio has no publish action",
      status: "pass" as const,
      detail: "Approval of the package means you may download it. It does not upload to YouTube.",
    },
  ];
  const summary = summarise(checks);
  const content: QaContent = { passed: summary.passed, checks, recommendation: summary.recommendation };
  return {
    source: "initial",
    feedback: null,
    content,
    assets: [],
    notes: checks,
    costs: [localUsage("House checks ran locally against the channel standards. No model call.")],
    events: [summary.recommendation],
  };
}

async function producePackage(state: JobState, dataDir: string): Promise<ProducedPiece> {
  const version = (state.stages.package.currentVersion ?? 0) + 1;
  const root = path.join(dataDir, "jobs", state.job.id);
  await frameStoredThumbnails(root, state.versions);
  const staging = path.join(root, "package", `staging-v${version}`);
  mkdirSync(staging, { recursive: true });
  const script = approved<ScriptContent>(state, "script");
  const research = approved<ResearchContent>(state, "research");
  const meta = approved<MetadataContent>(state, "metadata");
  const qa = approved<QaContent>(state, "qa");
  writeFileSync(path.join(staging, "script.md"), scriptMarkdown(script));
  writeFileSync(path.join(staging, "research.md"), researchMarkdown(research));
  writeFileSync(path.join(staging, "storyboard.json"), JSON.stringify(approved(state, "storyboard"), null, 2));
  writeFileSync(path.join(staging, "metadata.md"), meta.description);
  writeFileSync(path.join(staging, "licensing.md"), licensingMarkdown(meta));
  writeFileSync(path.join(staging, "publishing.md"), publishingMarkdown(meta));
  writeFileSync(path.join(staging, "qa.json"), JSON.stringify(qa, null, 2));
  const clipCredits = approved<ClipsContent>(state, "clips");
  const videoCut = approved<VideoContent>(state, "video");
  const creditsText = [clipCredits.credits.trim(), videoCut.musicCredit ?? "", ...(videoCut.photoCredits ?? [])].filter(Boolean).join("\n\n");
  writeFileSync(path.join(staging, "credits.md"), creditsText);
  writeFileSync(path.join(root, "CREDITS.md"), creditsText);
  writeFileSync(path.join(staging, "approval-history.json"), JSON.stringify(state.history, null, 2));
  writeFileSync(path.join(staging, "costs.json"), JSON.stringify(state.costs, null, 2));
  writeFileSync(path.join(staging, "README.txt"), packageReadme(state));
  copyLatestAssets(state, root, staging, "audio");
  copyLatestAssets(state, root, staging, "video");
  copyLatestAssets(state, root, staging, "thumbnail");
  const handoffDir = videoCut.handoffFolder ? path.join(root, videoCut.handoffFolder) : "";
  if (handoffDir && existsSync(handoffDir)) copyTree(handoffDir, path.join(staging, "handoff"));
  const finalCut = path.join(root, "handoff", "final.mp4");
  if (existsSync(finalCut)) {
    mkdirSync(path.join(staging, "handoff"), { recursive: true });
    copyFileSync(finalCut, path.join(staging, "handoff", "final.mp4"));
  }
  const zipRelative = `package/futbolking-${state.job.id}-v${version}.zip`;
  const zipAbs = path.join(root, zipRelative);
  await exec("zip", ["-qr", zipAbs, "."], { cwd: staging });
  const files = listFiles(staging).map((file) => {
    const abs = path.join(staging, file);
    const bytes = readFileSync(abs);
    return { archivePath: file, bytes: bytes.length, sha256: sha256(bytes) };
  });
  const content: PackageContent = {
    files,
    zipFile: zipRelative,
    neverAutoPublishes: true,
    publishSteps: [
      "Download the package and the editor handoff.",
      "Give the handoff folder to the editor. Upload their finished mp4 on the Video gate before you publish.",
      "Read licensing.md. The pack is not cleared match footage.",
      "If you add footage, only add footage you have a licence for.",
      "Open YouTube Studio yourself and upload. This application has no upload button.",
      "Paste the recommended title, the description and the chapters.",
      "Do not speed the narration up.",
    ],
  };
  return {
    source: "initial",
    feedback: null,
    content,
    assets: [{ path: zipRelative, kind: "zip", bytes: statSync(zipAbs).size, label: "Full package" }],
    notes: [],
    costs: [localUsage("Package zipped locally.")],
    events: ["Final package is ready for a human. It will not be published automatically."],
  };
}

function copyTree(from: string, to: string) {
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name);
    const dest = path.join(to, entry.name);
    if (entry.isDirectory()) copyTree(source, dest);
    else copyFileSync(source, dest);
  }
}

function copyLatestAssets(state: JobState, root: string, staging: string, key: StageKey) {
  const version = latestVersion(state, key);
  for (const asset of version.assets) {
    const from = path.join(root, asset.path);
    const dest = path.join(staging, asset.path);
    mkdirSync(path.dirname(dest), { recursive: true });
    copyFileSync(from, dest);
  }
}

function listFiles(dir: string, prefix = ""): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...listFiles(path.join(dir, entry.name), rel));
    else out.push(rel);
  }
  return out;
}

async function recordLiveNarration(options: {
  config: ProviderConfig;
  plan: ReturnType<typeof chapterPlan>;
  guide: { written: string; spoken: string }[];
  dir: string;
  file: string;
  version: number;
}): Promise<{ reused: number; recorded: number; characters: number }> {
  const cacheDir = path.join(options.dir, "cache");
  ensureDir(cacheDir);
  const locator = await pronunciationLocator(options.config, options.guide);
  const model = voiceModel();
  const parts: string[] = [];
  let reused = 0;
  let recorded = 0;
  let characters = 0;
  let index = 0;
  for (const take of options.plan.takes) {
    index += 1;
    if (take.type === "silence") {
      const gap = path.join(options.dir, `silence-v${options.version}-${index}.wav`);
      await writeSilence(gap, take.seconds);
      parts.push(gap);
      continue;
    }
    const voiceId = take.type === "call" ? callVoiceId() : narrationVoiceId();
    const settings = take.type === "call" ? CALL_VOICE : NARRATION_VOICE;
    const sourceText = take.type === "call" || locator ? take.text : pronounce(take.text).spoken;
    const providerText = take.type === "call" ? callProviderText(sourceText, model) : toProviderSpeech(sourceText, model);
    if (!providerText) continue;
    const key = speechCacheKey({ model, voiceId, settings, text: providerText });
    const cached = path.join(cacheDir, `${key}.mp3`);
    if (existsSync(cached)) {
      parts.push(cached);
      reused += 1;
      continue;
    }
    await elevenLabsSpeech(options.config, { text: providerText, file: cached, voiceId, model, settings, locator });
    let piece = cached;
    if (take.type === "call") {
      const crowded = path.join(options.dir, `call-v${options.version}-${index}.mp3`);
      if (await mixCrowdUnder(cached, crowded)) piece = crowded;
    }
    parts.push(piece);
    recorded += 1;
    characters += providerText.length;
  }
  if (!parts.length) throw new Error("The narration had no words to record.");
  await joinAudio(parts, options.file);
  return { reused, recorded, characters };
}

async function elevenLabsSpeech(
  config: ProviderConfig,
  options: {
    text: string;
    file: string;
    voiceId: string;
    model: string;
    settings: VoiceSettings;
    locator: { pronunciation_dictionary_id: string; version_id: string } | null;
  },
) {
  const chunks = chunkText(options.text, 8000);
  const buffers: Buffer[] = [];
  for (const chunk of chunks) {
    const response = await config.fetchImpl(`https://api.elevenlabs.io/v1/text-to-speech/${options.voiceId}?output_format=mp3_44100_128`, {
      method: "POST",
      headers: {
        "xi-api-key": process.env.ELEVENLABS_API_KEY ?? "",
        "content-type": "application/json",
        accept: "audio/mpeg",
      },
      body: JSON.stringify({
        text: chunk,
        model_id: options.model,
        voice_settings: options.settings,
        ...(options.locator ? { pronunciation_dictionary_locators: [options.locator] } : {}),
      }),
    });
    if (!response.ok) await throwProviderError(response, "ElevenLabs");
    buffers.push(Buffer.from(await response.arrayBuffer()));
  }
  writeFileSync(options.file, Buffer.concat(buffers));
}

async function pronunciationLocator(config: ProviderConfig, guide: { written: string; spoken: string }[]) {
  if (process.env.ELEVENLABS_PRONUNCIATION_DICTIONARY_ID && process.env.ELEVENLABS_PRONUNCIATION_DICTIONARY_VERSION) {
    return {
      pronunciation_dictionary_id: process.env.ELEVENLABS_PRONUNCIATION_DICTIONARY_ID,
      version_id: process.env.ELEVENLABS_PRONUNCIATION_DICTIONARY_VERSION,
    };
  }
  if (!guide.length) return null;
  const response = await config.fetchImpl("https://api.elevenlabs.io/v1/pronunciation-dictionaries/add-from-rules", {
    method: "POST",
    headers: {
      "xi-api-key": process.env.ELEVENLABS_API_KEY ?? "",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      name: `FutbolKing names ${Date.now()}`,
      rules: guide.map((item) => ({ type: "alias", string_to_replace: item.written, alias: item.spoken })),
    }),
  });
  if (!response.ok) return null;
  const body = (await response.json()) as { id?: string; version_id?: string };
  if (!body.id || !body.version_id) return null;
  return { pronunciation_dictionary_id: body.id, version_id: body.version_id };
}

function chunkText(text: string, size: number): string[] {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > size) {
    const cut = rest.lastIndexOf(" ", size);
    const at = cut > 200 ? cut : size;
    parts.push(rest.slice(0, at));
    rest = rest.slice(at).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

function chosenTopic(state: JobState): TopicCandidate {
  const id = state.job.chosenTopicId;
  if (!id) throw new Error("No topic has been approved.");
  const research = approvedIfReady<ResearchContent>(state, "research");
  const fromResearch = research?.topics.find((topic) => topic.id === id);
  if (fromResearch) return fromResearch;
  const idea = trendIdeaById(state, id);
  if (idea) return topicFromIdea(idea, research);
  if (state.job.mode === "mock") {
    try {
      return topicById(id);
    } catch {
      return topicFromBrief(state, research);
    }
  }
  return topicFromBrief(state, research);
}

function trendIdeaById(state: JobState, id: string): TrendIdea | null {
  const trends = approvedIfReady<TrendsContent>(state, "trends");
  return trends?.ideas.find((idea) => idea.id === id) ?? null;
}

function topicFromIdea(idea: TrendIdea, research: ResearchContent | null): TopicCandidate {
  const names = idea.subjects
    .filter((subject) => subject.role !== "opponent" && subject.name.trim().length > 1)
    .map((subject) => subject.name.trim());
  const researchTopic = research?.topics.find((topic) => topic.id === idea.id);
  return {
    id: idea.id,
    title: idea.title,
    logline: idea.hook,
    shape: "story",
    mustName: names.length ? names.slice(0, 3) : researchTopic?.mustName ?? wordsFromTitle(idea.title).slice(0, 2),
    forbiddenSpellings: researchTopic?.forbiddenSpellings ?? [],
    viralScore: idea.score,
    why: idea.whyNow,
    thumbnailWords: thumbnailWords(idea.title),
    recommended: true,
  };
}

function topicFromBrief(state: JobState, research: ResearchContent | null): TopicCandidate {
  const title = state.job.title.trim() || state.job.brief.slice(0, 80);
  return {
    id: state.job.chosenTopicId || "owner-brief",
    title,
    logline: state.job.brief.slice(0, 240),
    shape: "story",
    mustName: wordsFromTitle(title).slice(0, 2),
    forbiddenSpellings: [],
    viralScore: research?.viralAssessment.score ?? 0,
    why: state.job.brief.slice(0, 240),
    thumbnailWords: thumbnailWords(title),
    recommended: true,
  };
}

function wordsFromTitle(title: string): string[] {
  return title
    .split(/\s+/)
    .map((word) => word.replace(/[^A-Za-z0-9]/g, ""))
    .filter((word) => word.length > 2 && !["How", "The", "And", "For", "That", "With", "From", "Then"].includes(word));
}

function thumbnailWords(title: string): string[][] {
  const words = wordsFromTitle(title).map((word) => word.toUpperCase());
  const sets: string[][] = [];
  for (let index = 0; index < words.length && sets.length < 4; index += 2) {
    const pair = words.slice(index, index + 2);
    if (pair.length === 1) pair.push("STORY");
    sets.push(pair);
  }
  while (sets.length < 3) sets.push(["ONE", "STORY"]);
  return sets;
}

function approvedIfReady<T>(state: JobState, key: StageKey): T | null {
  const number = state.stages[key]?.approvedVersion;
  if (number == null) return null;
  const found = state.versions.find((item) => item.stage === key && item.version === number);
  return found ? (found.content as T) : null;
}

function approved<T>(state: JobState, key: StageKey): T {
  const number = state.stages[key].approvedVersion;
  const found = state.versions.find((item) => item.stage === key && item.version === number);
  if (!found) throw new Error(`${STAGE_LABEL[key]} is not approved.`);
  return found.content as T;
}

function currentContent<T>(state: JobState, key: StageKey): T {
  return latestVersion(state, key).content as T;
}

function latestVersion(state: JobState, key: StageKey): DeliverableVersion {
  const number = state.stages[key].currentVersion;
  const found = state.versions.find((item) => item.stage === key && item.version === number);
  if (!found) throw new Error(`${STAGE_LABEL[key]} has no version.`);
  return found;
}

function pushCost(state: JobState, stage: StageKey, version: number, usage: Usage) {
  const mock = state.job.mode === "mock";
  const entry: CostEntry = {
    id: makeId("cost"),
    at: nowIso(),
    agent: STAGE_AGENT[stage],
    stage,
    version,
    provider: usage.provider,
    model: usage.model,
  unit: usage.characters ? "characters" : usage.images ? "images" : usage.seconds ? "seconds" : "tokens",
  quantity: usage.characters || usage.images || usage.seconds || usage.inputTokens + usage.outputTokens,
    estimatedUsd: usage.estimatedUsd,
    chargedUsd: mock ? 0 : usage.estimatedUsd,
    mock,
    detail: usage.detail,
  };
  state.costs.push(entry);
}

function pushEvent(state: JobState, stage: StageKey | null, level: "info" | "warn" | "error", message: string) {
  state.events.push({ id: makeId("evt"), at: nowIso(), stage, level, message });
}

function pushNote(state: JobState, stage: StageKey | null, message: string) {
  state.notifications.unshift({
    id: makeId("note"),
    at: nowIso(),
    jobId: state.job.id,
    stage,
    message,
    read: false,
  });
}

function pushHistory(
  state: JobState,
  actor: string,
  action: string,
  stage: StageKey | null,
  version: number | null,
  feedback: string | null,
  toStage: StageKey | null,
  overrideReason: string | null,
) {
  state.history.push({
    id: makeId("hist"),
    at: nowIso(),
    actor,
    action,
    stage,
    version,
    feedback,
    toStage,
    overrideReason,
  });
}

function workingLabel(key: StageKey): string {
  if (key === "clips") return "Clip desk is searching";
  const agent = STAGE_AGENT[key];
  const names: Record<AgentId, string> = {
    scriptwriter: "Scriptwriter is writing",
    voice: "Voice-over is recording",
    editor: "Editor is cutting",
    thumbnail: "Thumbnail designer is painting",
    qa: "Quality desk is checking",
    studio: "Studio is packing the files",
  };
  return `${names[agent]} · ${STAGE_LABEL[key]}`;
}

const MOCK_NOTE =
  "Mock mode. This briefing was written from the studio library, not from a live web search. Check every date against the sources before you publish.";

function normaliseResearch(text: string, state: JobState): ResearchContent {
  const parsed = extractJson(text) as Partial<ResearchContent>;
  if (!parsed.summary || !Array.isArray(parsed.topics) || parsed.topics.length === 0) {
    throw new Error("Research JSON was missing a summary or topics.");
  }
  const idea = state.job.chosenTopicId ? trendIdeaById(state, state.job.chosenTopicId) : null;
  return {
    summary: String(parsed.summary),
    viralAssessment: parsed.viralAssessment ?? {
      score: idea?.score ?? 0,
      verdict: "Live research. Read the sources before you treat the score as anything but an estimate.",
      matchesHits: [],
      risks: ["Confirm every date against the cited pages."],
      evergreen: idea?.shelfLife === "evergreen",
    },
    topics: parsed.topics as ResearchContent["topics"],
    sources: parsed.sources ?? [],
    verifyBeforePublish: parsed.verifyBeforePublish ?? ["Live research still needs a human to open the sources."],
    modeNote: "Live model. Confirm every fact.",
    channelLessons: parsed.channelLessons ?? [],
  };
}

function clipCreditText(content: ClipsContent): string {
  return [creditsFor(content.clips), stillCredits(content.photos ?? [])].filter((part) => part.trim()).join("\n\n");
}

function normaliseScript(text: string, topic: TopicCandidate): ScriptContent {
  const parsed = extractJson(text) as Partial<ScriptContent>;
  if (!parsed.coldOpen || !parsed.spokenText) throw new Error("Script JSON was missing the narration.");
  const chapters = cleanChapters(parsed.chapters);
  const spokenText = spokenFromChapters(String(parsed.coldOpen), chapters, String(parsed.spokenText));
  return {
    title: topic.title,
    coldOpen: String(parsed.coldOpen),
    chapters,
    spokenText,
    wordCount: countWords(spokenText),
    estimatedMinutes: Math.round((countWords(spokenText) / TARGET_WPM) * 10) / 10,
    targetWpm: TARGET_WPM,
    recastFromTactical: topic.shape !== "story",
    quotePolicy: "No invented quotations.",
    sources: parsed.sources ?? [],
    verifyBeforePublish: ["Live draft. Check every fact."],
    visualNotes: parsed.visualNotes ?? ["Mark every picture the editor is not allowed to use without a licence."],
    handover: parsed.handover ?? "Editor and voice take this script only after it is approved.",
  };
}

function cleanChapters(raw: ScriptContent["chapters"] | undefined): ScriptContent["chapters"] {
  if (!Array.isArray(raw)) return [];
  return raw.map((chapter, index) => {
    const beats = Array.isArray(chapter.beats)
      ? chapter.beats.flatMap((beat) => {
          const text = String(beat?.text ?? "").trim();
          if (!text) return [];
          const kind = beat.kind === "call" ? "call" as const : "narration" as const;
          const pause = beat.pauseAfter === "short" || beat.pauseAfter === "medium" || beat.pauseAfter === "long" ? beat.pauseAfter : undefined;
          return [{ kind, text, ...(pause ? { pauseAfter: pause } : {}) }];
        })
      : undefined;
    return {
      id: String(chapter.id ?? `chapter-${index + 1}`),
      title: String(chapter.title ?? `Chapter ${index + 1}`),
      narration: String(chapter.narration ?? ""),
      ...(beats?.length ? { beats } : {}),
      sources: chapter.sources ?? [],
    };
  });
}

function spokenFromChapters(coldOpen: string, chapters: ScriptContent["chapters"], spokenText: string): string {
  const hasBeats = chapters.some((chapter) => chapter.beats?.length);
  if (!hasBeats) return spokenText;
  return [coldOpen, ...chapters.map((chapter) => {
    if (!chapter.beats?.length) return chapter.narration;
    return chapter.beats
      .map((beat) => {
        const pause = beat.pauseAfter ? ` [pause:${beat.pauseAfter}]` : "";
        return beat.kind === "call" ? `[call]${beat.text}[/call]${pause}` : `${beat.text}${pause}`;
      })
      .join(" ");
  })]
    .filter((part) => part.trim())
    .join("\n\n");
}

function scriptMarkdown(script: ScriptContent): string {
  return [`# ${script.title}`, "", "## Cold open", "", script.coldOpen, "", ...script.chapters.flatMap((chapter) => [`## ${chapter.title}`, "", chapter.narration, ""]), "", "## Visual notes for the editor", "", ...(script.visualNotes ?? []).map((note) => `- ${note}`), "", script.handover ?? "", "", `Spoken words: ${script.wordCount}`, ""].join("\n");
}

function researchMarkdown(research: ResearchContent): string {
  return [`# Research`, "", research.summary, "", research.modeNote, "", "## Verify", "", ...research.verifyBeforePublish.map((item) => `- ${item}`), ""].join("\n");
}

function licensingMarkdown(meta: MetadataContent): string {
  const item = meta.licensing;
  return [`# Rights and licensing`, "", item.verdict, "", `Script: ${item.script}`, "", `Voice: ${item.voice}`, "", `Broadcast audio: ${item.broadcastAudio ? "yes" : "no"}`, "", `Music: ${item.music}`, "", `Thumbnails: ${item.thumbnails}`, "", `Footage: ${item.footage}`, "", `Marks: ${item.trademarks}`, ""].join("\n");
}

function publishingMarkdown(meta: MetadataContent): string {
  const plan = meta.publishing;
  return [`# Publishing, by hand`, "", plan.when, "", `First comment: ${plan.firstComment}`, "", `End screen: ${plan.endScreen}`, "", `Community post: ${plan.communityPost}`, "", "## Do not", "", ...plan.doNot.map((item) => `- ${item}`), ""].join("\n");
}

function packageReadme(state: JobState): string {
  return [
    `FutbolKing package ${state.job.id}`,
    state.job.title,
    "",
    "This studio did not upload this film to YouTube and it will not.",
    "You publish it yourself, after you have read licensing.md.",
    "The preview is an illustrated programme with an original narration.",
    "It is not cleared match footage.",
    "",
    `Checkpoint ${state.job.checkpointRevision}. Mode: ${state.job.mode}.`,
    "",
  ].join("\n");
}
