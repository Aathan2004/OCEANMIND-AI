/**
 * AquaIntel 3.0 — worldwide NOAA stations.
 *  - NOAA NDBC (National Data Buoy Center): buoys and coastal stations worldwide,
 *    including international partner, TAO/TRITON and tsunami (DART) buoys.
 *    List: https://www.ndbc.noaa.gov/activestations.xml
 *    Latest obs: https://www.ndbc.noaa.gov/data/realtime2/{ID}.txt (in-situ, UTC)
 *  - NOAA CO-OPS tide/current stations (US & territories).
 * All values are real in-situ observations; missing values ("MM") are reported as unavailable.
 */
import { createServerFn } from "@tanstack/react-start";

export interface GlobalStation {
  id: string;
  name: string;
  lat: number;
  lon: number;
  source: "NDBC" | "CO-OPS";
  program: string;
  met: boolean;
}

let CACHE: { at: number; list: GlobalStation[] } | null = null;

function decode(s: string) {
  return s.replace(/&amp;/g, "&").replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");
}

export async function listGlobalStations(): Promise<GlobalStation[]> {
  if (CACHE && Date.now() - CACHE.at < 6 * 3600_000) return CACHE.list;
  const list: GlobalStation[] = [];
  try {
    const xml = await (await fetch("https://www.ndbc.noaa.gov/activestations.xml", { signal: AbortSignal.timeout(15000) })).text();
    for (const m of xml.matchAll(/<station\s([^>]*?)\/?>/g)) {
      const attrs = Object.fromEntries([...m[1]!.matchAll(/(\w+)="([^"]*)"/g)].map((a) => [a[1], a[2]]));
      const lat = Number(attrs["lat"]);
      const lon = Number(attrs["lon"]);
      if (!attrs["id"] || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      list.push({
        id: String(attrs["id"]).toUpperCase(),
        name: decode(String(attrs["name"] ?? attrs["id"])),
        lat,
        lon,
        source: "NDBC",
        program: decode(String(attrs["pgm"] ?? "")),
        met: attrs["met"] === "y",
      });
    }
  } catch {
    /* NDBC unreachable */
  }
  try {
    const j = await (
      await fetch("https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations.json?type=waterlevels", {
        signal: AbortSignal.timeout(15000),
      })
    ).json();
    for (const s of j?.stations ?? []) {
      if (!Number.isFinite(s.lat) || !Number.isFinite(s.lng)) continue;
      list.push({ id: String(s.id), name: `${s.name}${s.state ? `, ${s.state}` : ""}`, lat: s.lat, lon: s.lng, source: "CO-OPS", program: "NOAA Tides & Currents", met: true });
    }
  } catch {
    /* CO-OPS unreachable */
  }
  if (list.length) CACHE = { at: Date.now(), list };
  return list;
}

export interface StationObservation {
  id: string;
  source: "NDBC" | "CO-OPS";
  time: string | null;
  rows: Array<{ label: string; value: string }>;
  error?: string;
}

const NDBC_FIELDS: Array<[string, string, string, (v: number) => number]> = [
  ["WTMP", "Water temperature", "°C", (v) => v],
  ["ATMP", "Air temperature", "°C", (v) => v],
  ["WSPD", "Wind speed", "m/s", (v) => v],
  ["WDIR", "Wind direction", "°", (v) => v],
  ["GST", "Wind gust", "m/s", (v) => v],
  ["WVHT", "Significant wave height", "m", (v) => v],
  ["DPD", "Dominant wave period", "s", (v) => v],
  ["MWD", "Mean wave direction", "°", (v) => v],
  ["PRES", "Sea-level pressure", "hPa", (v) => v],
];

export async function fetchNdbcObservation(idRaw: string): Promise<StationObservation> {
  const id = idRaw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  try {
    const r = await fetch(`https://www.ndbc.noaa.gov/data/realtime2/${id}.txt`, { signal: AbortSignal.timeout(12000) });
    if (!r.ok) return { id, source: "NDBC", time: null, rows: [], error: `No recent standard meteorological data for station ${id} (HTTP ${r.status}).` };
    const lines = (await r.text()).split("\n").filter(Boolean);
    const head = lines[0]!.replace(/^#/, "").trim().split(/\s+/);
    const row = lines.find((l) => !l.startsWith("#"))?.trim().split(/\s+/) ?? [];
    const get = (k: string) => row[head.indexOf(k)];
    const time = row.length ? `${get("YY")}-${get("MM")}-${get("DD")}T${get("hh")}:${get("mm")}:00Z` : null;
    const rows = NDBC_FIELDS.map(([k, label, unit, f]) => {
      const raw = get(k);
      const v = raw && raw !== "MM" ? Number(raw) : NaN;
      return { label, value: Number.isFinite(v) ? `${f(v)} ${unit}` : "n/a" };
    });
    return { id, source: "NDBC", time, rows };
  } catch (e) {
    return { id, source: "NDBC", time: null, rows: [], error: e instanceof Error ? e.message : String(e) };
  }
}

export const globalStationsServerFn = createServerFn({ method: "GET" }).handler(async () => listGlobalStations());

export const ndbcObservationServerFn = createServerFn({ method: "GET" })
  .validator((input: { id: string }) => ({ id: String(input?.id ?? "").slice(0, 10) }))
  .handler(async ({ data }) => fetchNdbcObservation(data.id));

export interface NdbcHistoryPoint {
  time: string;
  waterTemp: number | null;
  airTemp: number | null;
  windSpeed: number | null;
  waveHeight: number | null;
  pressure: number | null;
}

/** Up to ~5 days of hourly in-situ NDBC observations (from the station's realtime file). */
export async function fetchNdbcHistory(idRaw: string, hours = 120): Promise<{ id: string; points: NdbcHistoryPoint[]; error?: string }> {
  const id = idRaw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  try {
    const r = await fetch(`https://www.ndbc.noaa.gov/data/realtime2/${id}.txt`, { signal: AbortSignal.timeout(12000) });
    if (!r.ok) return { id, points: [], error: `No recent data for station ${id} (HTTP ${r.status}).` };
    const lines = (await r.text()).split("\n").filter(Boolean);
    const head = lines[0]!.replace(/^#/, "").trim().split(/\s+/);
    const idx = (k: string) => head.indexOf(k);
    const val = (row: string[], k: string) => {
      const raw = row[idx(k)];
      const v = raw && raw !== "MM" ? Number(raw) : NaN;
      return Number.isFinite(v) ? v : null;
    };
    const rows = lines.filter((l) => !l.startsWith("#")).map((l) => l.trim().split(/\s+/));
    const cutoff = Date.now() - hours * 3600_000;
    const points: NdbcHistoryPoint[] = [];
    for (const row of rows) {
      const t = `${row[idx("YY")]}-${row[idx("MM")]}-${row[idx("DD")]}T${row[idx("hh")]}:${row[idx("mm")]}:00Z`;
      if (new Date(t).getTime() < cutoff) break;
      if (row[idx("mm")] !== "00" && points.length) continue; // keep ~hourly
      points.push({
        time: t,
        waterTemp: val(row, "WTMP"),
        airTemp: val(row, "ATMP"),
        windSpeed: val(row, "WSPD"),
        waveHeight: val(row, "WVHT"),
        pressure: val(row, "PRES"),
      });
    }
    return { id, points: points.reverse() };
  } catch (e) {
    return { id, points: [], error: e instanceof Error ? e.message : String(e) };
  }
}

export const ndbcHistoryServerFn = createServerFn({ method: "GET" })
  .validator((input: { id: string }) => ({ id: String(input?.id ?? "").slice(0, 10) }))
  .handler(async ({ data }) => fetchNdbcHistory(data.id));

/**
 * Latest in-situ readings from a NOAA CO-OPS tide station (water level, water and air
 * temperature, wind). Products a station does not measure are simply absent.
 */
export async function fetchCoopsLatest(idRaw: string): Promise<StationObservation> {
  const id = idRaw.replace(/[^0-9A-Za-z]/g, "").slice(0, 10);
  const base = `https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?station=${id}&date=latest&units=metric&time_zone=gmt&format=json&application=AquaIntel`;
  const products: Array<{ p: string; label: string; unit: string; extra?: string }> = [
    { p: "water_level", label: "Water level (MLLW)", unit: "m", extra: "&datum=MLLW" },
    { p: "water_temperature", label: "Water temperature", unit: "°C" },
    { p: "air_temperature", label: "Air temperature", unit: "°C" },
    { p: "wind", label: "Wind speed", unit: "m/s" },
  ];
  let latest: string | null = null;
  const rows: StationObservation["rows"] = [];
  await Promise.all(
    products.map(async (x, i) => {
      try {
        const r = await fetch(`${base}&product=${x.p}${x.extra ?? ""}`, { signal: AbortSignal.timeout(10_000) });
        if (!r.ok) return;
        const j = (await r.json()) as { data?: Array<{ t: string; v?: string; s?: string; d?: string }> };
        const d = j.data?.[0];
        if (!d) return;
        const raw = x.p === "wind" ? d.s : d.v;
        const v = raw !== undefined && raw !== "" ? Number(raw) : NaN;
        if (!Number.isFinite(v)) return;
        const t = `${d.t.replace(" ", "T")}:00Z`;
        if (!latest || t > latest) latest = t;
        rows[i] = { label: x.label, value: `${v} ${x.unit}` };
        if (x.p === "wind" && d.d) rows.push({ label: "Wind direction", value: `${d.d}°` });
      } catch {
        /* product unavailable at this station */
      }
    }),
  );
  const clean = rows.filter(Boolean);
  return clean.length
    ? { id, source: "CO-OPS", time: latest, rows: clean }
    : { id, source: "CO-OPS", time: null, rows: [], error: "This station published no recent readings for water level, temperature or wind." };
}

export const coopsLatestServerFn = createServerFn({ method: "GET" })
  .validator((input: { id: string }) => ({ id: String(input?.id ?? "").slice(0, 10) }))
  .handler(async ({ data }) => fetchCoopsLatest(data.id));
