import { withRequestLog } from "@/lib/requestLog.js";
import { handleVideoGet } from "@/sse/handlers/videoGeneration.js";

export async function OPTIONS() {
  return new Response(null, {
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "*",
    },
  });
}

// GET /v1/audio/music/{id} — poll a music job.
async function handleGet(request, { params }) {
  const { id } = await params;
  // Without ?provider the poll handler assumes a video provider that has no music.
  const url = new URL(request.url);
  if (!url.searchParams.has("provider")) url.searchParams.set("provider", "kie");
  return await handleVideoGet(new Request(url, { headers: request.headers, signal: request.signal }), id);
}

export const GET = withRequestLog("music", handleGet);
