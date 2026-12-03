import { getStudio } from "@/studio/boot";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const state = getStudio().getJob(id);
  if (!state) return Response.json({ error: "That production does not exist." }, { status: 404 });
  return Response.json(state);
}
