import { getStudio } from "@/studio/boot";
import { stageProgress } from "@/studio/pipeline";
import { STAGE_KEYS, STAGE_LABEL } from "@/studio/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const studio = getStudio();
  const jobs = studio.listJobs().map((state) => {
    const progress = stageProgress(state.stages);
    const waitingStages = STAGE_KEYS.filter((key) => state.stages[key].status === "awaiting_approval").map((key) => ({
      key,
      label: STAGE_LABEL[key],
    }));
    return {
      id: state.job.id,
      title: state.job.title,
      brief: state.job.brief,
      status: state.job.status,
      demo: state.job.demo,
      mode: state.job.mode,
      updatedAt: state.job.updatedAt,
      createdAt: state.job.createdAt,
      checkpointRevision: state.job.checkpointRevision,
      waiting: waitingStages.map((stage) => stage.label),
      waitingStages,
      currentStage: progress.label,
      stageIndex: progress.index,
      stageTotal: progress.total,
      estimatedUsd: round(state.costs.reduce((sum, cost) => sum + cost.estimatedUsd, 0)),
      chargedUsd: round(state.costs.reduce((sum, cost) => sum + cost.chargedUsd, 0)),
    };
  });
  const notifications = studio
    .listJobs()
    .flatMap((state) => state.notifications.filter((note) => !note.read).map((note) => ({ ...note, title: state.job.title })))
    .sort((a, b) => (a.at < b.at ? 1 : -1))
    .slice(0, 12);
  return Response.json({ jobs, notifications, providers: studio.providerStatus() });
}

export async function POST(request: Request) {
  const studio = getStudio();
  const body = (await request.json().catch(() => ({}))) as {
    brief?: string;
    title?: string;
    demo?: boolean;
    mode?: "mock" | "live";
  };
  try {
    const state = studio.createJob(body);
    void studio.tick(state.job.id);
    return Response.json(state, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not open the production.";
    const status = typeof error === "object" && error && "status" in error ? Number(error.status) : 400;
    return Response.json({ error: message }, { status });
  }
}

function round(value: number) {
  return Math.round(value * 100) / 100;
}
