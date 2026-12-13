/**
 * AquaIntel 3.0 — live marine conditions for any ocean location.
 *
 * Sources (free, no key, non-commercial use, attribution required):
 *  - Open-Meteo Marine API  https://open-meteo.com/en/docs/marine-weather-api
 *    (waves, swell, sea-surface temperature, ocean currents — MODEL data:
 *     analysis for the current hour and forecasts, NOT in-situ measurements)
 *  - Open-Meteo Forecast API (air temperature, wind, pressure — MODEL data)
 *
 * Every value carries its unit, source, timestamp and an explicit
 * "model analysis / forecast" label. Nothing is estimated locally: a value
 * the API does not return is reported as unavailable (null).
 */

export interface OceanLocation {
  id: string;
  name: string;
  kind: "ocean" | "sea" | "bay" | "coast" | "island";
  /** Point used for data queries (for coastal places: a point just offshore). */
  lat: number;
  lon: number;
  /** Camera altitude in metres for fly-to. */
  altitude: number;
  description: string;
}

export const OCEAN_LOCATIONS: OceanLocation[] = [
  { id: "indian-ocean", name: "Indian Ocean", kind: "ocean", lat: -10, lon: 75, altitude: 9_000_000, description: "Third-largest ocean, bounded by Asia, Africa and Australia." },
  { id: "bay-of-bengal", name: "Bay of Bengal", kind: "bay", lat: 15, lon: 88, altitude: 3_500_000, description: "North-eastern arm of the Indian Ocean, between India, Sri Lanka, Bangladesh and Myanmar." },
  { id: "arabian-sea", name: "Arabian Sea", kind: "sea", lat: 15, lon: 64, altitude: 4_000_000, description: "North-western arm of the Indian Ocean, west of India." },
  { id: "pacific-ocean", name: "Pacific Ocean", kind: "ocean", lat: 0, lon: -160, altitude: 14_000_000, description: "Largest and deepest ocean basin." },
  { id: "atlantic-ocean", name: "Atlantic Ocean", kind: "ocean", lat: 10, lon: -35, altitude: 12_000_000, description: "Second-largest ocean, between the Americas and Europe/Africa." },
  { id: "southern-ocean", name: "Southern Ocean", kind: "ocean", lat: -60, lon: 40, altitude: 10_000_000, description: "Ocean encircling Antarctica south of 60°S." },
  { id: "arctic-ocean", name: "Arctic Ocean", kind: "ocean", lat: 80, lon: 0, altitude: 7_000_000, description: "Smallest and shallowest ocean, largely ice-covered." },
  { id: "chennai", name: "Chennai", kind: "coast", lat: 13.05, lon: 80.35, altitude: 250_000, description: "Coromandel Coast, Tamil Nadu, on the Bay of Bengal (data point ~5 km offshore)." },
  { id: "kanyakumari", name: "Kanyakumari", kind: "coast", lat: 7.98, lon: 77.55, altitude: 200_000, description: "Southern tip of India where the Arabian Sea, Indian Ocean and Bay of Bengal meet (data point just offshore)." },
  { id: "kochi", name: "Kochi", kind: "coast", lat: 9.95, lon: 76.15, altitude: 220_000, description: "Malabar Coast, Kerala, on the Arabian Sea (data point just offshore)." },
  { id: "maldives", name: "Maldives", kind: "island", lat: 4.17, lon: 73.4, altitude: 600_000, description: "Atoll nation in the central Indian Ocean." },
  { id: "sri-lanka", name: "Sri Lanka", kind: "island", lat: 7.0, lon: 82.2, altitude: 900_000, description: "Island nation south-east of India (data point off the east coast)." },
];

export function findLocation(text: string): OceanLocation | undefined {
  const q = text.toLowerCase();
  return OCEAN_LOCATIONS.find(
    (l) => q.includes(l.name.toLowerCase()) || q.includes(l.id.replace(/-/g, " ")),
  );
}

export interface LiveValue {
  label: string;
  value: number | null;
  unit: string;
}

export interface MarineConditions {
  lat: number;
  lon: number;
  locationName?: string | undefined;
  /** ISO time (UTC) of the model hour the values belong to. */
  time: string | null;
  fetchedAt: string;
  status: "model-analysis";
  marine: LiveValue[];
  weather: LiveValue[];
  /** Next 24 h of model forecast, hourly. */
  forecast: Array<{
    time: string;
    waveHeight: number | null;
    sst: number | null;
    windSpeed: number | null;
  }>;
  sources: Array<{ name: string; url: string; note: string }>;
  errors: string[];
  /** Grid resolution of the marine model, as documented by Open-Meteo. */
  resolution: string;
}

const MARINE_URL = "https://marine-api.open-meteo.com/v1/marine";
const WEATHER_URL = "https://api.open-meteo.com/v1/forecast";

const MARINE_FIELDS: Array<[string, string, string]> = [
  ["sea_surface_temperature", "Sea surface temperature", "°C"],
  ["wave_height", "Wave height", "m"],
  ["wave_direction", "Wave direction", "°"],
  ["wave_period", "Wave period", "s"],
  ["swell_wave_height", "Swell height", "m"],
  ["swell_wave_direction", "Swell direction", "°"],
  ["ocean_current_velocity", "Ocean current speed", "km/h"],
  ["ocean_current_direction", "Ocean current direction", "°"],
];

const WEATHER_FIELDS: Array<[string, string, string]> = [
  ["temperature_2m", "Air temperature", "°C"],
  ["wind_speed_10m", "Wind speed", "km/h"],
  ["wind_direction_10m", "Wind direction", "°"],
  ["surface_pressure", "Surface pressure", "hPa"],
];

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function validCoord(lat: number, lon: number) {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

/** Fetch current model conditions + 24 h forecast for one point. */
export async function fetchMarineConditions(
  lat: number,
  lon: number,
  locationName?: string,
): Promise<MarineConditions> {
  const errors: string[] = [];
  const result: MarineConditions = {
    lat,
    lon,
    locationName,
    time: null,
    fetchedAt: new Date().toISOString(),
    status: "model-analysis",
    marine: MARINE_FIELDS.map(([, label, unit]) => ({ label, value: null, unit })),
    weather: WEATHER_FIELDS.map(([, label, unit]) => ({ label, value: null, unit })),
    forecast: [],
    resolution: "Marine model grid ~5–25 km depending on region (Open-Meteo Marine)",
    sources: [
      {
        name: "Open-Meteo Marine API",
        url: "https://open-meteo.com/en/docs/marine-weather-api",
        note: "Model analysis/forecast (MeteoFrance MFWAM, ECMWF WAM, Copernicus), not in-situ measurement. CC BY 4.0.",
      },
      {
        name: "Open-Meteo Forecast API",
        url: "https://open-meteo.com/en/docs",
        note: "Numerical weather model data. CC BY 4.0.",
      },
    ],
    errors,
  };
  if (!validCoord(lat, lon)) {
    errors.push("Invalid coordinates.");
    return result;
  }

  const fields = MARINE_FIELDS.map((f) => f[0]).join(",");
  const marineQ = `${MARINE_URL}?latitude=${lat}&longitude=${lon}&current=${fields}&hourly=wave_height,sea_surface_temperature&forecast_days=2&timezone=GMT&cell_selection=sea`;
  const wfields = WEATHER_FIELDS.map((f) => f[0]).join(",");
  const weatherQ = `${WEATHER_URL}?latitude=${lat}&longitude=${lon}&current=${wfields}&hourly=wind_speed_10m&forecast_days=2&timezone=GMT`;

  const [m, w] = await Promise.all([
    fetch(marineQ, { signal: AbortSignal.timeout(12000) })
      .then(async (r) => (r.ok ? r.json() : Promise.reject(new Error(`Marine API HTTP ${r.status}: ${(await r.text()).slice(0, 160)}`))))
      .catch((e: unknown) => {
        errors.push(`Open-Meteo Marine: ${e instanceof Error ? e.message : String(e)}`);
        return null;
      }),
    fetch(weatherQ, { signal: AbortSignal.timeout(12000) })
      .then(async (r) => (r.ok ? r.json() : Promise.reject(new Error(`Weather API HTTP ${r.status}`))))
      .catch((e: unknown) => {
        errors.push(`Open-Meteo Forecast: ${e instanceof Error ? e.message : String(e)}`);
        return null;
      }),
  ]);

  if (m?.current) {
    result.time = m.current.time ? `${m.current.time}Z` : null;
    result.marine = MARINE_FIELDS.map(([k, label, unit]) => ({ label, unit, value: num(m.current[k]) }));
    if (result.marine.every((v) => v.value === null)) {
      errors.push("The marine model has no data for this point (it may be on land or in sea ice).");
    }
  }
  if (w?.current) {
    result.time = result.time ?? (w.current.time ? `${w.current.time}Z` : null);
    result.weather = WEATHER_FIELDS.map(([k, label, unit]) => ({ label, unit, value: num(w.current[k]) }));
  }

  const times: string[] = m?.hourly?.time ?? w?.hourly?.time ?? [];
  const nowIdx = Math.max(0, times.findIndex((t) => `${t}Z` >= (result.time ?? "")));
  for (let i = nowIdx; i < Math.min(times.length, nowIdx + 24); i++) {
    result.forecast.push({
      time: `${times[i]}Z`,
      waveHeight: num(m?.hourly?.wave_height?.[i]),
      sst: num(m?.hourly?.sea_surface_temperature?.[i]),
      windSpeed: num(w?.hourly?.wind_speed_10m?.[i]),
    });
  }
  return result;
}

/** Compact text form of conditions, used as AI context. */
export function conditionsToText(c: MarineConditions): string {
  const fmt = (v: LiveValue) => `${v.label}: ${v.value === null ? "not available" : `${v.value} ${v.unit}`}`;
  return [
    `Location: ${c.locationName ?? "selected point"} (${c.lat.toFixed(2)}, ${c.lon.toFixed(2)})`,
    `Model hour (UTC): ${c.time ?? "unknown"} · Status: MODEL ANALYSIS/FORECAST from Open-Meteo, not an in-situ measurement`,
    ...c.marine.map(fmt),
    ...c.weather.map(fmt),
    c.errors.length ? `Data issues: ${c.errors.join("; ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export interface MarineForecastPoint {
  time: string;
  waveHeight: number | null;
  swellHeight: number | null;
  sst: number | null;
  currentSpeed: number | null;
  windSpeed: number | null;
  airTemp: number | null;
}

/** Hourly MODEL forecast (Open-Meteo Marine + Forecast) for 1–7 days from now (UTC). */
export async function fetchMarineForecast(lat: number, lon: number, days = 7): Promise<{ points: MarineForecastPoint[]; errors: string[] }> {
  const d = Math.max(1, Math.min(7, Math.round(days)));
  const errors: string[] = [];
  const mq = `${MARINE_URL}?latitude=${lat}&longitude=${lon}&hourly=wave_height,swell_wave_height,sea_surface_temperature,ocean_current_velocity&forecast_days=${d}&timezone=GMT&cell_selection=sea`;
  const wq = `${WEATHER_URL}?latitude=${lat}&longitude=${lon}&hourly=wind_speed_10m,temperature_2m&forecast_days=${d}&timezone=GMT`;
  const [m, w] = await Promise.all([
    fetch(mq, { signal: AbortSignal.timeout(12000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch(wq, { signal: AbortSignal.timeout(12000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  if (!m) errors.push("Open-Meteo Marine forecast unavailable.");
  if (!w) errors.push("Open-Meteo weather forecast unavailable.");
  const times: string[] = m?.hourly?.time ?? w?.hourly?.time ?? [];
  const points = times.map((t, i) => ({
    time: `${t}Z`,
    waveHeight: num(m?.hourly?.wave_height?.[i]),
    swellHeight: num(m?.hourly?.swell_wave_height?.[i]),
    sst: num(m?.hourly?.sea_surface_temperature?.[i]),
    currentSpeed: num(m?.hourly?.ocean_current_velocity?.[i]),
    windSpeed: num(w?.hourly?.wind_speed_10m?.[i]),
    airTemp: num(w?.hourly?.temperature_2m?.[i]),
  }));
  return { points, errors };
}
