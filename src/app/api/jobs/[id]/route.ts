import { getStudio } from "@/studio/boot";
import { StudioError } from "@/studio/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const studio = getStudio();
  try {
    await studio.fixThumbnailFrames(id);
  } catch (error) {
    if (error instanceof StudioError && error.status === 404) return Response.json({ error: "That production does not exist." }, { status: 404 });
    throw error;
  }
  const state = studio.getJob(id);
  if (!state) return Response.json({ error: "That production does not exist." }, { status: 404 });
  return Response.json(state);
}
