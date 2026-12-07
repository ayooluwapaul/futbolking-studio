import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import path from "node:path";
import { getStudio } from "@/studio/boot";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TYPES: Record<string, string> = {
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".m4a": "audio/mp4",
  ".vtt": "text/vtt; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".zip": "application/zip",
  ".csv": "text/csv; charset=utf-8",
  ".srt": "application/x-subrip; charset=utf-8",
  ".pdf": "application/pdf",
};

export async function GET(request: Request, context: { params: Promise<{ id: string; path: string[] }> }) {
  const { id, path: parts } = await context.params;
  const relative = parts.join("/");
  const abs = getStudio().assetPath(id, relative);
  if (!abs) return Response.json({ error: "File not found." }, { status: 404 });
  const download = new URL(request.url).searchParams.get("download") === "1" || abs.endsWith(".zip");
  const stream = Readable.toWeb(createReadStream(abs)) as ReadableStream;
  const filename = path.basename(abs);
  return new Response(stream, {
    headers: {
      "content-type": TYPES[path.extname(abs).toLowerCase()] ?? "application/octet-stream",
      "content-disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`,
      "cache-control": "no-store",
    },
  });
}
