export const STAGE_KEYS = [
  "trends",
  "research",
  "script",
  "audio",
  "storyboard",
  "clips",
  "thumbnail_concepts",
  "video",
  "thumbnail",
  "metadata",
  "qa",
  "package",
] as const;

export type StageKey = (typeof STAGE_KEYS)[number];

export const STAGE_DEPS: Record<StageKey, StageKey[]> = {
  trends: [],
  research: ["trends"],
  script: ["research"],
  audio: ["script"],
  storyboard: ["script"],
  clips: ["storyboard"],
  thumbnail_concepts: ["script"],
  video: ["audio", "clips"],
  thumbnail: ["thumbnail_concepts"],
  metadata: ["video", "thumbnail"],
  qa: ["script", "audio", "storyboard", "video", "thumbnail", "metadata"],
  package: ["qa"],
};

export type AgentId = "scriptwriter" | "voice" | "editor" | "thumbnail" | "qa" | "studio";

export const STAGE_AGENT: Record<StageKey, AgentId> = {
  trends: "scriptwriter",
  research: "scriptwriter",
  script: "scriptwriter",
  audio: "voice",
  storyboard: "editor",
  clips: "editor",
  thumbnail_concepts: "thumbnail",
  metadata: "scriptwriter",
  video: "editor",
  thumbnail: "thumbnail",
  qa: "qa",
  package: "studio",
};

export const STAGE_LABEL: Record<StageKey, string> = {
  trends: "Trend scout",
  research: "Research",
  script: "Script",
  audio: "Audio",
  storyboard: "Storyboard",
  clips: "Clips",
  thumbnail_concepts: "Thumbnail concepts",
  metadata: "Metadata",
  video: "Video",
  thumbnail: "Thumbnail",
  qa: "QA",
  package: "Final package",
};

export const AGENT_LABEL: Record<AgentId, string> = {
  scriptwriter: "Scriptwriter & Research",
  voice: "Voice-over",
  editor: "Video Editor",
  thumbnail: "Thumbnail Designer",
  qa: "Quality desk",
  studio: "Studio desk",
};

export type StageStatus =
  | "pending"
  | "running"
  | "awaiting_approval"
  | "approved"
  | "paused"
  | "invalidated"
  | "failed"
  | "cancelled";

export type JobStatus =
  | "queued"
  | "running"
  | "awaiting_approval"
  | "paused"
  | "needs_attention"
  | "cancelled"
  | "ready";

export type VersionSource = "initial" | "revision" | "regenerate" | "auto_revision";

export type Source = {
  publisher: string;
  title: string;
  date: string;
  url: string;
  note: string;
};

export type TopicShape = "story" | "tactical" | "opinion";

export type TopicCandidate = {
  id: string;
  title: string;
  logline: string;
  shape: TopicShape;
  mustName: string[];
  forbiddenSpellings: string[];
  viralScore: number;
  why: string;
  thumbnailWords: string[][];
  recommended: boolean;
};

export type ResearchContent = {
  summary: string;
  viralAssessment: {
    score: number;
    verdict: string;
    matchesHits: string[];
    risks: string[];
    evergreen: boolean;
  };
  topics: TopicCandidate[];
  sources: Source[];
  verifyBeforePublish: string[];
  modeNote: string;
  channelLessons: string[];
};

export type ShelfLife = "days" | "weeks" | "evergreen";

export type TrendSource = {
  publisher: string;
  title: string;
  url: string;
  publishedAt: string;
};

export type ViralBreakdown = {
  momentum: number;
  recency: number;
  demand: number;
  fit: number;
  evergreen: number;
  rights: number;
  /** Fanbase reach, 0–15. Set from the big-club list, not from the model's own claim. */
  reach: number;
};

export type TrendSubjectKind = "club" | "nation" | "league" | "competition" | "player" | "manager";

export type TrendSubject = {
  name: string;
  kind: TrendSubjectKind;
  role: "primary" | "opponent" | "linked";
  /** Required when the nation is not a top footballing nation. Why this is a global story. */
  breakout?: string;
};

export type TrendIdea = {
  id: string;
  title: string;
  hook: string;
  whyNow: string;
  score: number;
  breakdown: ViralBreakdown;
  shelfLife: ShelfLife;
  confidence: string;
  estimateNote: string;
  sources: TrendSource[];
  subjects: TrendSubject[];
  sample: boolean;
};

export type TrendsContent = {
  focus: string;
  windowHours: number;
  windowStartedAt: string;
  ideas: TrendIdea[];
  skipped: string[];
  sample: boolean;
  note: string;
};

export type TopicContent = {
  topics: TopicCandidate[];
  recommendedId: string;
  note: string;
};

export type ScriptBeat = {
  kind: "narration" | "call";
  text: string;
  pauseAfter?: "short" | "medium" | "long";
};

export type ScriptChapter = {
  id: string;
  title: string;
  narration: string;
  beats?: ScriptBeat[];
  sources: Source[];
};

export type ScriptContent = {
  title: string;
  coldOpen: string;
  chapters: ScriptChapter[];
  spokenText: string;
  wordCount: number;
  estimatedMinutes: number;
  targetWpm: number;
  recastFromTactical: boolean;
  quotePolicy: string;
  sources: Source[];
  verifyBeforePublish: string[];
  visualNotes: string[];
  handover: string;
  factCheck?: {
    model: string;
    verdict: "pass" | "fail";
    findings: { claim: string; status: "pass" | "fail" | "warn"; detail: string }[];
  };
};

export type AudioContent = {
  wordCount: number;
  targetWpm: number;
  spokenWpm: number;
  programmeSeconds: number;
  fileSeconds: number;
  mediaMode: "fast" | "full";
  voiceLabel: string;
  voiceNote: string;
  broadcastAudio: boolean;
  sampleRate: number;
  inspiration: string;
  pronunciations: { written: string; spoken: string }[];
  pacing?: { id: string; where: string; kind: string; label: string }[];
  calls?: { text: string; voiceId: string; stability: number; style: number }[];
  chaptersReused?: number;
  chaptersRecorded?: number;
};

export type Shot = {
  number: number;
  chapterId: string;
  narration: string;
  picture: string;
  seconds: number;
  rights: "original_graphic" | "needs_licensed_footage";
  rightsNote: string;
};

export type ClipRisk = "low" | "medium" | "high";
export type ClipDecision = "undecided" | "approve" | "reject";

export type SourcedClip = {
  id: string;
  beat: string;
  query: string;
  file: string;
  sourceUrl: string;
  uploader: string;
  platform: string;
  licence: string;
  downloadedAt: string;
  durationSeconds: number;
  sourceAudio: "muted";
  risk: ClipRisk;
  riskReason: string;
  decision: ClipDecision;
  title: string;
};

export type CommonsPhoto = {
  id: string;
  shot: number;
  subject: string;
  file: string;
  title: string;
  author: string;
  licence: string;
  licenceUrl: string;
  pageUrl: string;
  sourceUrl: string;
  credit: string;
  decision: ClipDecision;
};

export type ClipsContent = {
  clips: SourcedClip[];
  photos?: CommonsPhoto[];
  credits: string;
  trim: { minSeconds: number; maxSeconds: number };
  note: string;
};

export type StoryboardContent = {
  summary: string;
  shots: Shot[];
  footageNote: string;
  soundtrack: string;
  soundtrackMood?: string;
  handover: string;
};

export type ThumbVariant = {
  id: string;
  label: string;
  overlayWords: string[];
  subjectCount: 1;
  file?: string;
  prompt: string;
};

export type ThumbnailContent = {
  phase: "concepts" | "finals";
  variants: ThumbVariant[];
  direction: string;
  likenessNote: string;
  nicheNote: string;
  handover: string;
};

export type PublishingPlan = {
  when: string;
  firstComment: string;
  endScreen: string;
  communityPost: string;
  doNot: string[];
};

export type LicensingReport = {
  script: string;
  voice: string;
  broadcastAudio: boolean;
  music: string;
  thumbnails: string;
  footageCleared: boolean;
  footage: string;
  trademarks: string;
  verdict: string;
};

export type MetadataContent = {
  titles: { text: string; recommended: boolean; note: string }[];
  description: string;
  tags: string[];
  hashtags: string[];
  chapters: { seconds: number; label: string }[];
  publishing: PublishingPlan;
  licensing: LicensingReport;
};

export type VideoContent = {
  previewNote: string;
  illustratedFilm: boolean;
  programmeSeconds: number;
  fileSeconds: number;
  mediaMode: "fast" | "full";
  captionFile: string;
  edlFile: string;
  footageCleared: false;
  illustrativeClips?: { file: string; seconds: number; model: string }[];
  sourcedClips?: { id: string; file: string; risk: ClipRisk; sourceUrl: string }[];
  musicNote?: string;
  musicCredit?: string;
  musicTitle?: string;
  musicArtist?: string;
  musicSource?: string;
  musicLicence?: string;
  musicSourceUrl?: string;
  musicLicenceUrl?: string;
  musicId?: string;
  musicSkipped?: string[];
  photoCredits?: string[];
  handoffFolder?: string;
  handoffZip?: string;
  packFiles?: string[];
  warnings?: string[];
  timingMethod?: "elevenlabs" | "estimated";
  finalCut?: string;
};

export type QaCheck = {
  id: string;
  label: string;
  status: "pass" | "fail" | "warn";
  detail: string;
};

export type QaContent = {
  passed: boolean;
  checks: QaCheck[];
  recommendation: string;
};

export type PackageFile = {
  archivePath: string;
  bytes: number;
  sha256: string;
};

export type PackageContent = {
  files: PackageFile[];
  zipFile: string;
  publishSteps: string[];
  neverAutoPublishes: true;
};

export type Deliverable =
  | ResearchContent
  | TrendsContent
  | TopicContent
  | ScriptContent
  | AudioContent
  | StoryboardContent
  | ClipsContent
  | ThumbnailContent
  | MetadataContent
  | VideoContent
  | QaContent
  | PackageContent;

export type AssetRef = {
  path: string;
  kind: "audio" | "video" | "image" | "text" | "data" | "zip";
  bytes: number;
  label: string;
};

export type DeliverableVersion = {
  id: string;
  stage: StageKey;
  version: number;
  source: VersionSource;
  feedback: string | null;
  createdAt: string;
  content: Deliverable;
  assets: AssetRef[];
  notes: QaCheck[];
};

export type StageState = {
  key: StageKey;
  status: StageStatus;
  currentVersion: number | null;
  approvedVersion: number | null;
  waitingSince: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  approvedAt: string | null;
  error: string | null;
  detail: string | null;
  invalidatedBy: StageKey | null;
  held: boolean;
  queuedSource: VersionSource | null;
  queuedFeedback: string | null;
};

export function blankStage(key: StageKey): StageState {
  return {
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
    queuedSource: null,
    queuedFeedback: null,
  };
}

export function ensureStages(state: JobState): JobState {
  const hadTrends = Boolean(state.stages.trends);
  for (const key of STAGE_KEYS) {
    if (!state.stages[key]) state.stages[key] = blankStage(key);
  }
  if (!state.job.focus) state.job.focus = "";
  if (!state.job.windowHours) state.job.windowHours = 72;
  const laterStarted = STAGE_KEYS.some((key) => key !== "trends" && state.stages[key].currentVersion != null);
  if (!hadTrends && laterStarted) {
    state.stages.trends.status = "approved";
    state.stages.trends.currentVersion = 1;
    state.stages.trends.approvedVersion = 1;
    state.stages.trends.detail = "Opened before trend scout. The brief already on the job stands.";
  }
  return state;
}

export type HistoryEntry = {
  id: string;
  at: string;
  actor: string;
  action: string;
  stage: StageKey | null;
  version: number | null;
  feedback: string | null;
  toStage: StageKey | null;
  overrideReason: string | null;
};

export type CostEntry = {
  id: string;
  at: string;
  agent: AgentId;
  stage: StageKey;
  version: number | null;
  provider: string;
  model: string;
  unit: string;
  quantity: number;
  estimatedUsd: number;
  chargedUsd: number;
  mock: boolean;
  detail: string;
};

export type StudioEvent = {
  id: string;
  at: string;
  stage: StageKey | null;
  level: "info" | "warn" | "error";
  message: string;
};

export type StudioNotification = {
  id: string;
  at: string;
  jobId: string;
  stage: StageKey | null;
  message: string;
  read: boolean;
};

export type JobRecord = {
  id: string;
  brief: string;
  title: string;
  demo: boolean;
  mode: "mock" | "live";
  media: "fast" | "full";
  status: JobStatus;
  chosenTopicId: string | null;
  focus: string;
  windowHours: number;
  favouriteConceptId: string | null;
  createdAt: string;
  updatedAt: string;
  checkpointRevision: number;
  paused: boolean;
  packageAck: boolean;
  readyAt: string | null;
};

export type JobState = {
  job: JobRecord;
  stages: Record<StageKey, StageState>;
  versions: DeliverableVersion[];
  history: HistoryEntry[];
  costs: CostEntry[];
  events: StudioEvent[];
  notifications: StudioNotification[];
};

export type ActionName =
  | "approve"
  | "request_revision"
  | "regenerate"
  | "reject"
  | "pause"
  | "resume"
  | "cancel"
  | "restart"
  | "retry"
  | "decide_clip"
  | "decide_photo";

export type ActionInput = {
  action: ActionName;
  stage?: StageKey;
  feedback?: string;
  chosenTopicId?: string;
  toStage?: StageKey;
  overrideFailures?: boolean;
  overrideReason?: string;
  packageAck?: boolean;
  favouriteConceptId?: string;
  actor?: string;
  clipId?: string;
  clipDecision?: "approve" | "reject";
  photoId?: string;
  photoDecision?: "approve" | "reject";
};

export class StudioError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
