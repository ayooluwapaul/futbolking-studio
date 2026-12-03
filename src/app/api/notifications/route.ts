import { getStudio } from "@/studio/boot";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { jobId?: string };
  getStudio().markRead(body.jobId);
  return Response.json({ ok: true });
}
