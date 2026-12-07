import { getStudio } from "@/studio/boot";
import type { ActionInput } from "@/studio/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 900;

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const body = (await request.json().catch(() => null)) as ActionInput | null;
  if (!body?.action) return Response.json({ error: "Missing a decision." }, { status: 400 });
  if (body.action === ("publish" as ActionInput["action"])) {
    return Response.json({ error: "This studio does not publish to YouTube." }, { status: 400 });
  }
  try {
    const state = await getStudio().act(id, body);
    return Response.json(state);
  } catch (error) {
    const message = error instanceof Error ? error.message : "The decision could not be saved.";
    const status = typeof error === "object" && error && "status" in error ? Number(error.status) : 400;
    return Response.json({ error: message }, { status });
  }
}
