import { getStudio } from "@/studio/boot";
import { StudioError } from "@/studio/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  try {
    const state = await getStudio().fixThumbnailFrames(id, true);
    return Response.json(state);
  } catch (error) {
    const message = error instanceof Error ? error.message : "The thumbnails could not be fitted.";
    const status = error instanceof StudioError ? error.status : 400;
    return Response.json({ error: message }, { status });
  }
}
