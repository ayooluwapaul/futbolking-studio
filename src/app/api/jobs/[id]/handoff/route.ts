import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import path from "node:path";
import { getStudio } from "@/studio/boot";
import type { VideoContent } from "@/studio/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const studio = getStudio();
  const state = studio.getJob(id);
  if (!state) return Response.json({ error: "That production does not exist." }, { status: 404 });
  const version = state.versions.find((item) => item.stage === "video" && item.version === state.stages.video.currentVersion);
  const zip = (version?.content as VideoContent | undefined)?.handoffZip;
  if (!zip) return Response.json({ error: "This job has no editor pack yet." }, { status: 404 });
  const abs = studio.assetPath(id, zip);
  if (!abs) return Response.json({ error: "The pack zip is missing." }, { status: 404 });
  const stream = Readable.toWeb(createReadStream(abs)) as ReadableStream;
  return new Response(stream, {
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${path.basename(abs)}"`,
      "cache-control": "no-store",
    },
  });
}
