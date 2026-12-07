import { getStudio } from "@/studio/boot";
import { StudioError } from "@/studio/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  try {
    const folder = getStudio().openHandoffFolder(id);
    return Response.json({ folder });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The folder could not be opened.";
    const status = error instanceof StudioError ? error.status : 400;
    return Response.json({ error: message }, { status });
  }
}
