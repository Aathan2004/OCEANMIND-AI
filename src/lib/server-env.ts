/**
 * Server-only secrets. Read from the Worker environment inside server code only, so they are
 * never bundled into browser JavaScript. Configure as Cloudflare Worker secrets (no VITE_ prefix,
 * which Vite would expose to the browser).
 */
/**
 * The administrator-configured OpenRouter key (Cloudflare Worker secret OPENROUTER_API_KEY).
 * Visitor-supplied keys are not accepted anywhere (Stage F security requirement).
 */
export function getServerOpenRouterKey(): string {
  const env =
    typeof process !== "undefined" ? process.env : ({} as Record<string, string | undefined>);
  return (env["OPENROUTER_API_KEY"] || "").trim();
}

export function getMlServiceUrl(): string {
  const env =
    typeof process !== "undefined" ? process.env : ({} as Record<string, string | undefined>);
  return env["ML_SERVICE_URL"] || "http://127.0.0.1:8000";
}
