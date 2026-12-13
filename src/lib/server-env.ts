/**
 * Server-only secrets (Phase II security fix).
 *
 * API keys are read from process.env inside server functions only, so they
 * are never bundled into browser JavaScript. Put them in `.env` WITHOUT the
 * VITE_ prefix:  OPENROUTER_API_KEY=sk-or-...
 * (VITE_OPENROUTER_API_KEY is still accepted on the server for backwards
 * compatibility, but is no longer read by any browser code.)
 */
export function getServerOpenRouterKey(clientKey?: string | null): string {
  const env =
    typeof process !== "undefined" ? process.env : ({} as Record<string, string | undefined>);
  return (clientKey || env["OPENROUTER_API_KEY"] || env["VITE_OPENROUTER_API_KEY"] || "").trim();
}

export function getMlServiceUrl(): string {
  const env =
    typeof process !== "undefined" ? process.env : ({} as Record<string, string | undefined>);
  return env["ML_SERVICE_URL"] || "http://127.0.0.1:8000";
}
