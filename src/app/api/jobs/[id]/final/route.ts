import { getStudio } from "@/studio/boot";
import { StudioError } from "@/studio/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return Response.json({ error: "Choose the editor's mp4." }, { status: 400 });
  try {
    const state = getStudio().saveFinalCut(id, Buffer.from(await file.arrayBuffer()));
    return Response.json(state);
  } catch (error) {
    const message = error instanceof Error ? error.message : "The film could not be saved.";
    const status = error instanceof StudioError ? error.status : 400;
    return Response.json({ error: message }, { status });
  }
}
