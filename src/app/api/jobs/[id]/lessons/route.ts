import { getStudio } from "@/studio/boot";
import { StudioError } from "@/studio/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const body = (await request.json().catch(() => ({}))) as { note?: string; views?: number };
  try {
    const lessons = getStudio().recordLesson({ jobId: id, note: body.note ?? "", views: body.views });
    return Response.json({ lessons });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The lesson was not saved.";
    const status = error instanceof StudioError ? error.status : 400;
    return Response.json({ error: message }, { status });
  }
}
