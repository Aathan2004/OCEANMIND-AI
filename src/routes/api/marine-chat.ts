import { createFileRoute } from "@tanstack/react-router";

import { aiStatus, handleChatRequest } from "@/lib/marine-ai/chat-server";

/**
 * Marine AI streaming endpoint (server only).
 * GET  → { ai: boolean, models, visionModels }  (whether the server has an AI key; never the key)
 * POST → text/event-stream of StreamEvent; ?stage=plan returns a Deep Research plan as JSON.
 */
export const Route = createFileRoute("/api/marine-chat")({
  server: {
    handlers: {
      GET: async () =>
        new Response(JSON.stringify(aiStatus()), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }),
      POST: async ({ request }) => handleChatRequest(request),
    },
  },
});
