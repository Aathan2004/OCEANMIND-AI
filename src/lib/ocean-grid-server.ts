/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServerFn } from "@tanstack/react-start";

/**
 * Global wave and wind field for the 3D Earth: Open-Meteo model values on a 15° grid,
 * hourly from 24 h in the past to 48 h ahead. Model output only — never observations.
 *
 * One request per API covers all ~240 points (Open-Meteo multi-location). Each point
 * counts towards Open-Meteo's free fair-use limit, so results are cached for 3 hours
 * in this isolate and in Cloudflare's edge cache.
 */
export interface GridPoint {
  lat: number;
  lon: number;
  /** hourly arrays aligned with OceanGrid.times; null where the model has no value */
  waveHeight: Array<number | null>;
  waveDir: Array<number | null>;
  wavePeriod: Array<number | null>;
  windSpeed: Array<number | null>;
  windDir: Array<number | null>;
}

export interface OceanGrid {
  times: string[]; // ISO hours, UTC
  nowIndex: number;
  fetchedAt: string;
  points: GridPoint[];
  spacingDeg: number;
  errors: string[];
}

const SPACING = 15;
const TTL = 3 * 3600_000;
const CACHE_KEY = "https://aquaintel.internal/ocean-grid-v1";
let MEM: { at: number; grid: OceanGrid } | null = null;

function coords() {
  const lat: number[] = [];
  const lon: number[] = [];
  for (let la = -60; la <= 75; la += SPACING) for (let lo = -180; lo < 180; lo += SPACING) {
    lat.push(la);
    lon.push(lo);
  }
  return { lat, lon };
}

const r1 = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 10) / 10 : null);
const r0 = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null);

async function build(): Promise<OceanGrid> {
  const { lat, lon } = coords();
  const q = `latitude=${lat.join(",")}&longitude=${lon.join(",")}&past_days=1&forecast_days=2&timezone=GMT`;
  const errors: string[] = [];
  const get = async (url: string) => {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(25_000) });
      if (!r.ok) {
        errors.push(r.status === 429 ? "Open-Meteo rate limit reached; try again later." : `Open-Meteo answered HTTP ${r.status}.`);
        return null;
      }
      const j = await r.json();
      return Array.isArray(j) ? (j as Array<Record<string, any>>) : [j as Record<string, any>];
    } catch {
      errors.push("Open-Meteo did not answer in time.");
      return null;
    }
  };
  const [marine, weather] = await Promise.all([
    get(`https://marine-api.open-meteo.com/v1/marine?${q}&hourly=wave_height,wave_direction,wave_period`),
    get(`https://api.open-meteo.com/v1/forecast?${q}&hourly=wind_speed_10m,wind_direction_10m`),
  ]);
  const times: string[] = (marine?.[0]?.["hourly"]?.time ?? weather?.[0]?.["hourly"]?.time ?? []).map((t: string) => `${t}:00Z`);
  const points: GridPoint[] = [];
  for (let i = 0; i < lat.length; i++) {
    const m = marine?.[i]?.["hourly"];
    const w = weather?.[i]?.["hourly"];
    const waveHeight = (m?.wave_height ?? []).map(r1);
    // Only ocean points: the marine model returns nulls over land
    if (!waveHeight.some((v: number | null) => v !== null)) continue;
    points.push({
      lat: lat[i]!,
      lon: lon[i]!,
      waveHeight,
      waveDir: (m?.wave_direction ?? []).map(r0),
      wavePeriod: (m?.wave_period ?? []).map(r1),
      windSpeed: (w?.wind_speed_10m ?? []).map(r1),
      windDir: (w?.wind_direction_10m ?? []).map(r0),
    });
  }
  const now = Date.now();
  let nowIndex = 0;
  times.forEach((t, i) => {
    if (Math.abs(new Date(t).getTime() - now) < Math.abs(new Date(times[nowIndex]!).getTime() - now)) nowIndex = i;
  });
  return { times, nowIndex, fetchedAt: new Date().toISOString(), points, spacingDeg: SPACING, errors };
}

export async function getOceanGrid(): Promise<OceanGrid> {
  if (MEM && Date.now() - MEM.at < TTL) return MEM.grid;
  const edge = (globalThis as any).caches?.default as Cache | undefined;
  if (edge) {
    try {
      const hit = await edge.match(CACHE_KEY);
      if (hit) {
        const grid = (await hit.json()) as OceanGrid;
        if (Date.now() - new Date(grid.fetchedAt).getTime() < TTL) {
          MEM = { at: new Date(grid.fetchedAt).getTime(), grid };
          return grid;
        }
      }
    } catch {
      /* cache miss */
    }
  }
  const grid = await build();
  if (grid.points.length) {
    MEM = { at: Date.now(), grid };
    if (edge) {
      try {
        await edge.put(
          CACHE_KEY,
          new Response(JSON.stringify(grid), { headers: { "content-type": "application/json", "cache-control": `max-age=${TTL / 1000}` } }),
        );
      } catch {
        /* edge cache unavailable */
      }
    }
  }
  return grid;
}

export const oceanGridServerFn = createServerFn({ method: "GET" }).handler(async () => getOceanGrid());
