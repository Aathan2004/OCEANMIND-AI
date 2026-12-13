import { createServerFn } from "@tanstack/react-start";

import { fetchMarineConditions, fetchMarineForecast, type MarineConditions } from "@/lib/marine-live";

/** Small in-memory cache (per Worker isolate) so repeated clicks don't hammer the free API. */
const CACHE = new Map<string, { at: number; data: MarineConditions }>();
const TTL_MS = 10 * 60 * 1000;

export async function getMarineConditionsCached(
  lat: number,
  lon: number,
  name?: string,
): Promise<MarineConditions & { cached: boolean }> {
  const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const hit = CACHE.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) {
    return { ...hit.data, locationName: name ?? hit.data.locationName, cached: true };
  }
  const data = await fetchMarineConditions(lat, lon, name);
  if (data.errors.length === 0) {
    if (CACHE.size > 200) CACHE.clear();
    CACHE.set(key, { at: Date.now(), data });
  }
  return { ...data, cached: false };
}

export const marineConditionsServerFn = createServerFn({ method: "GET" })
  .validator((input: { lat: number; lon: number; name?: string }) => {
    const lat = Number(input?.lat);
    const lon = Number(input?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      throw new Error("Invalid coordinates");
    }
    return { lat, lon, name: typeof input.name === "string" ? input.name.slice(0, 80) : undefined };
  })
  .handler(async ({ data }) => getMarineConditionsCached(data.lat, data.lon, data.name));

export const marineForecastServerFn = createServerFn({ method: "GET" })
  .validator((input: { lat: number; lon: number; days?: number }) => {
    const lat = Number(input?.lat);
    const lon = Number(input?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      throw new Error("Invalid coordinates");
    }
    return { lat, lon, days: Number(input?.days) || 7 };
  })
  .handler(async ({ data }) => fetchMarineForecast(data.lat, data.lon, data.days));
