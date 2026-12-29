import { withRequestLog } from "@/lib/requestLog.js";
import { handleVideoCreate } from "@/sse/handlers/videoGeneration.js";

export async function OPTIONS() {
  return new Response(null, {
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "*",
    },
  });
}

// POST /v1/audio/music — async job, same flow as video generation.
async function handlePost(request) {
  return await handleVideoCreate(request, "generations");
}

export const POST = withRequestLog("music", handlePost);
