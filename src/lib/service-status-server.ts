import { createServerFn } from "@tanstack/react-start";

import { getMlServiceUrl, getServerOpenRouterKey } from "@/lib/server-env";

/**
 * Real availability checks for the services the dashboard depends on.
 * Each check makes one small request and reports what actually happened.
 * Nothing about URLs, keys or internal errors is returned to the browser.
 * Results are cached per Worker isolate for 60 s to avoid hammering free APIs.
 */
export type ServiceState = "operational" | "degraded" | "unavailable" | "not_checked";

export interface ServiceCheck {
  id: "ml" | "marine" | "noaa" | "gbif" | "ai";
  name: string;
  state: ServiceState;
  detail: string;
  latencyMs: number | null;
}

let CACHE: { at: number; checks: ServiceCheck[] } | null = null;
const TTL = 60_000;

async function timed(url: string, init: RequestInit = {}, timeout = 10_000) {
  const t0 = Date.now();
  try {
    const r = await fetch(url, { ...init, signal: AbortSignal.timeout(timeout) });
    return { ok: r.ok, status: r.status, ms: Date.now() - t0, res: r };
  } catch {
    return { ok: false, status: 0, ms: Date.now() - t0, res: null };
  }
}

function byLatency(ok: boolean, ms: number, slow: number): ServiceState {
  if (!ok) return "unavailable";
  return ms > slow ? "degraded" : "operational";
}

async function checkMl(): Promise<ServiceCheck> {
  const r = await timed(`${getMlServiceUrl()}/health`, {}, 25_000);
  let healthy = false;
  if (r.ok && r.res) {
    try {
      healthy = (await r.res.json())?.status === "ok";
    } catch {
      healthy = false;
    }
  }
  const state: ServiceState = healthy ? (r.ms > 8000 ? "degraded" : "operational") : r.ok ? "degraded" : "unavailable";
  return {
    id: "ml",
    name: "ML backend",
    state,
    latencyMs: r.ms,
    detail: healthy
      ? r.ms > 8000
        ? "Answered slowly; it was probably waking from sleep on the free hosting tier."
        : "Fish model and eDNA library answering."
      : "Health check failed or timed out.",
  };
}

async function checkMarine(): Promise<ServiceCheck> {
  const r = await timed("https://marine-api.open-meteo.com/v1/marine?latitude=13.05&longitude=80.35&current=wave_height");
  return {
    id: "marine",
    name: "Marine data (Open-Meteo)",
    state: byLatency(r.ok, r.ms, 4000),
    latencyMs: r.ms,
    detail: r.ok ? "Marine model API answering." : r.status === 429 ? "Rate-limited by Open-Meteo." : "No answer from the marine model API.",
  };
}

async function checkNoaa(): Promise<ServiceCheck> {
  const r = await timed("https://www.ndbc.noaa.gov/data/realtime2/46042.txt", { method: "HEAD" });
  return {
    id: "noaa",
    name: "NOAA buoys (NDBC)",
    state: byLatency(r.ok, r.ms, 5000),
    latencyMs: r.ms,
    detail: r.ok ? "Real-time buoy files reachable." : "NDBC real-time files not reachable.",
  };
}

async function checkGbif(): Promise<ServiceCheck> {
  const r = await timed("https://api.gbif.org/v1/species/match?name=Thunnus%20albacares");
  return {
    id: "gbif",
    name: "GBIF",
    state: byLatency(r.ok, r.ms, 4000),
    latencyMs: r.ms,
    detail: r.ok ? "Species and occurrence API answering." : r.status === 429 ? "Rate-limited by GBIF." : "No answer from the GBIF API.",
  };
}

async function checkAi(): Promise<ServiceCheck> {
  const key = getServerOpenRouterKey();
  if (!key) {
    return {
      id: "ai",
      name: "AI service (OpenRouter)",
      state: "unavailable",
      latencyMs: null,
      detail: "No AI key is configured on this deployment, so Marine AI answers from data tools only.",
    };
  }
  const r = await timed("https://openrouter.ai/api/v1/key", { headers: { Authorization: `Bearer ${key}` } });
  return {
    id: "ai",
    name: "AI service (OpenRouter)",
    state: r.ok ? byLatency(true, r.ms, 4000) : r.status === 401 || r.status === 403 ? "unavailable" : "degraded",
    latencyMs: r.ms,
    detail: r.ok
      ? "Key accepted by OpenRouter."
      : r.status === 401 || r.status === 403
        ? "The configured key was rejected."
        : "OpenRouter did not answer normally.",
  };
}

export async function checkServices(): Promise<{ checkedAt: string; checks: ServiceCheck[]; cached: boolean }> {
  if (CACHE && Date.now() - CACHE.at < TTL) {
    return { checkedAt: new Date(CACHE.at).toISOString(), checks: CACHE.checks, cached: true };
  }
  const checks = await Promise.all([checkMl(), checkMarine(), checkNoaa(), checkGbif(), checkAi()]);
  CACHE = { at: Date.now(), checks };
  return { checkedAt: new Date(CACHE.at).toISOString(), checks, cached: false };
}

export const serviceStatusServerFn = createServerFn({ method: "GET" }).handler(async () => checkServices());
