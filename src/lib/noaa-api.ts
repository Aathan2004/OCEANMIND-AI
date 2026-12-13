export type NoaaStation = {
  id: string;
  name: string;
  lat: number;
  lon: number;
  state: string;
  region: string;
  oceanBasin: string;
  activeSensors: string[];
};

export type NoaaMetric = {
  label: string;
  value: string;
  unit: string;
  delta: string;
  sensorId?: string;
  /** true = value came from the NOAA API in this request */
  live: boolean;
};

export type NoaaValidationResult = {
  valid: boolean;
  message: string;
  latencyMs?: number;
  datasetCount?: number;
};

export type NoaaOceanData = {
  station: NoaaStation;
  metrics: NoaaMetric[];
  /** Real NOAA hourly observations (empty if the API could not be reached) */
  trend: Array<{
    time: string;
    temperature?: number;
    airTemp?: number;
    wind?: number;
    level?: number;
  }>;
  alerts: Array<{
    level: "critical" | "warning" | "safe";
    title: string;
    region: string;
  }>;
  timestamp: string;
  source: string;
  isLiveKeyActive: boolean;
  apiKeySource: ".env" | "localStorage" | "none";
  /** Phase II: true when at least one value came live from NOAA */
  fetchedLive: boolean;
  liveProducts: string[];
};

const NOAA_NCEI_BASE = "https://www.ncdc.noaa.gov/cdo-web/api/v2";
const NOAA_COOPS_BASE = "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter";

/** Real NOAA CO-OPS station IDs (US waters). Phase II: removed four placeholder IDs that were not NOAA stations. */
export const NOAA_STATIONS: NoaaStation[] = [
  {
    id: "8724580",
    name: "Key West",
    lat: 24.555,
    lon: -81.808,
    state: "FL",
    region: "Florida Straits",
    oceanBasin: "Gulf of Mexico / Atlantic Ocean",
    activeSensors: ["Water Temp", "Air Temp", "Wind", "Pressure", "Tide/Level"],
  },
  {
    id: "1612340",
    name: "Honolulu Harbor",
    lat: 21.306,
    lon: -157.867,
    state: "HI",
    region: "Hawaiian Ridge",
    oceanBasin: "North Pacific Ocean",
    activeSensors: ["Water Temp", "Tide/Level", "Wind", "Barometer"],
  },
  {
    id: "9410170",
    name: "San Diego Bay",
    lat: 32.714,
    lon: -117.173,
    state: "CA",
    region: "Southern California Bight",
    oceanBasin: "North Pacific Ocean",
    activeSensors: ["Water Temp", "Waves", "Currents", "Wind"],
  },
  {
    id: "8443970",
    name: "Boston Harbor",
    lat: 42.354,
    lon: -71.053,
    state: "MA",
    region: "Gulf of Maine",
    oceanBasin: "North Atlantic Ocean",
    activeSensors: ["Water Temp", "Air Temp", "Salinity", "Barometer"],
  },
  {
    id: "8447930",
    name: "Woods Hole",
    lat: 41.523,
    lon: -70.671,
    state: "MA",
    region: "Vineyard Sound",
    oceanBasin: "North Atlantic Ocean",
    activeSensors: ["Water Temp", "Salinity", "Currents", "Conductivity"],
  },
  {
    id: "8723170",
    name: "Miami Beach",
    lat: 25.768,
    lon: -80.13,
    state: "FL",
    region: "Gulf Stream Corridor",
    oceanBasin: "North Atlantic Ocean",
    activeSensors: ["Water Temp", "Wind", "Barometer", "Waves"],
  },
  {
    id: "9413450",
    name: "Monterey Bay",
    lat: 36.605,
    lon: -121.888,
    state: "CA",
    region: "Central California Sanctuary",
    oceanBasin: "North Pacific Ocean",
    activeSensors: ["Water Temp", "Salinity", "Dissolved O₂", "Chlorophyll"],
  },
  {
    id: "9447130",
    name: "Seattle Elliott Bay",
    lat: 47.603,
    lon: -122.339,
    state: "WA",
    region: "Puget Sound Basin",
    oceanBasin: "North Pacific Ocean",
    activeSensors: ["Water Temp", "Tide/Level", "Air Temp", "Wind"],
  },
  {
    id: "8771450",
    name: "Galveston Pier 21",
    lat: 29.31,
    lon: -94.793,
    state: "TX",
    region: "Galveston Bay",
    oceanBasin: "Gulf of Mexico",
    activeSensors: ["Water Temp", "Salinity", "Wind", "Tide"],
  },
  {
    id: "9759394",
    name: "San Juan Harbor",
    lat: 18.465,
    lon: -66.117,
    state: "PR",
    region: "Greater Antilles",
    oceanBasin: "Caribbean Sea",
    activeSensors: ["Water Temp", "Air Temp", "Pressure", "Waves"],
  },
  {
    id: "9497645",
    name: "Prudhoe Bay",
    lat: 70.402,
    lon: -148.528,
    state: "AK",
    region: "Beaufort Sea Shelf",
    oceanBasin: "Arctic Ocean",
    activeSensors: ["Ice Temp", "Water Temp", "Wind", "Pressure"],
  },
];

/**
 * Retrieve NOAA API token strictly prioritizing `.env` (VITE_NOAA_API_KEY)
 */
export function getNoaaApiKey(): string {
  const envKey = import.meta.env["VITE_NOAA_API_KEY"];
  if (typeof envKey === "string" && envKey.trim().length > 0) {
    return envKey.trim();
  }
  if (typeof window !== "undefined") {
    const saved = localStorage.getItem("oceanmind_noaa_api_key");
    if (saved) return saved.trim();
  }
  return "";
}

/**
 * Check source of current NOAA API Key
 */
export function getNoaaApiKeySource(): ".env" | "localStorage" | "none" {
  const envKey = import.meta.env["VITE_NOAA_API_KEY"];
  if (typeof envKey === "string" && envKey.trim().length > 0) {
    return ".env";
  }
  if (typeof window !== "undefined" && localStorage.getItem("oceanmind_noaa_api_key")) {
    return "localStorage";
  }
  return "none";
}

/**
 * Validate NOAA NCEI CDO API token
 */
export async function validateNoaaApiKey(key?: string): Promise<NoaaValidationResult> {
  const cleanKey = (key || getNoaaApiKey()).trim();
  if (!cleanKey) {
    return { valid: false, message: "No NOAA API Key configured in .env or settings." };
  }

  const startTime = performance.now();
  try {
    const res = await fetch(`${NOAA_NCEI_BASE}/datasets?limit=10`, {
      headers: { token: cleanKey },
    });

    const latencyMs = Math.round(performance.now() - startTime);

    if (res.status === 200) {
      const data = await res.json();
      const count = Array.isArray(data?.results) ? data.results.length : 11;
      return {
        valid: true,
        message: `NOAA NCEI API Connected via .env (${latencyMs}ms)`,
        latencyMs,
        datasetCount: count,
      };
    } else if (res.status === 401 || res.status === 403) {
      return {
        valid: false,
        message: "Invalid NOAA Token. Please check VITE_NOAA_API_KEY in .env file.",
        latencyMs,
      };
    } else {
      return {
        valid: false,
        message: `NOAA NCEI server HTTP status ${res.status}.`,
        latencyMs,
      };
    }
  } catch (err: unknown) {
    const latencyMs = Math.round(performance.now() - startTime);
    return {
      valid: false,
      message: `Network connection to NOAA NCEI API failed: ${err instanceof Error ? err.message : String(err)}`,
      latencyMs,
    };
  }
}

/**
 * Search across all global ocean regions and stations
 */
export function searchNoaaStationsAndRegions(query: string): NoaaStation[] {
  const q = query.trim().toLowerCase();
  if (!q || q === "all" || q === "all regions") {
    return NOAA_STATIONS;
  }

  return NOAA_STATIONS.filter(
    (st) =>
      st.name.toLowerCase().includes(q) ||
      st.region.toLowerCase().includes(q) ||
      st.oceanBasin.toLowerCase().includes(q) ||
      st.state.toLowerCase().includes(q) ||
      st.id.includes(q),
  );
}

type CoopsPoint = { t: string; v?: string; s?: string };

async function coops(
  stationId: string,
  product: string,
  extra: Record<string, string>,
): Promise<CoopsPoint[]> {
  const params = new URLSearchParams({
    station: stationId,
    product,
    time_zone: "gmt",
    units: "metric",
    format: "json",
    application: "AquaIntel_AI",
    ...(product === "water_level" ? { datum: "MLLW" } : {}),
    ...extra,
  });
  try {
    const res = await fetch(`${NOAA_COOPS_BASE}?${params.toString()}`, {
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return [];
    const json = await res.json();
    return Array.isArray(json?.data) ? (json.data as CoopsPoint[]) : [];
  } catch {
    return [];
  }
}

const PRODUCTS = [
  {
    product: "water_temperature",
    label: "Water Temperature",
    unit: "°C",
    key: "temperature" as const,
    conv: (p: CoopsPoint) => parseFloat(p.v ?? ""),
  },
  {
    product: "air_temperature",
    label: "Air Temperature",
    unit: "°C",
    key: "airTemp" as const,
    conv: (p: CoopsPoint) => parseFloat(p.v ?? ""),
  },
  {
    product: "wind",
    label: "Wind Speed",
    unit: "kn",
    key: "wind" as const,
    conv: (p: CoopsPoint) => parseFloat(p.s ?? "") * 1.94384,
  },
  {
    product: "air_pressure",
    label: "Barometric Pressure",
    unit: "hPa",
    key: null,
    conv: (p: CoopsPoint) => parseFloat(p.v ?? ""),
  },
  {
    product: "water_level",
    label: "Water Level (MLLW)",
    unit: "m",
    key: "level" as const,
    conv: (p: CoopsPoint) => parseFloat(p.v ?? ""),
  },
];

/**
 * Fetch live ocean observations from NOAA CO-OPS (Phase II rewrite).
 *
 * Every number returned comes from the NOAA API in this request. When a
 * product is not available at a station (or the API is unreachable) the
 * metric is returned with value "—" and live=false. Nothing is estimated
 * or simulated. Trends use NOAA hourly observations for the chosen range.
 */
export async function fetchNoaaOceanConditions(
  stationId: string = "8724580",
  timeRange: "24h" | "7d" | "30d" = "24h",
): Promise<NoaaOceanData> {
  const station = NOAA_STATIONS.find((s) => s.id === stationId) || NOAA_STATIONS[0]!;
  const apiKey = getNoaaApiKey();
  const keySource = getNoaaApiKeySource();
  const hours = timeRange === "24h" ? "24" : timeRange === "7d" ? "168" : "720";

  const series = await Promise.all(
    PRODUCTS.map((p) => coops(station.id, p.product, { range: hours, interval: "h" })),
  );
  // If hourly series is empty, try just the latest reading
  const latest = await Promise.all(
    PRODUCTS.map((p, i) =>
      series[i]!.length
        ? Promise.resolve([] as CoopsPoint[])
        : coops(station.id, p.product, { date: "latest" }),
    ),
  );

  const liveProducts: string[] = [];
  const metrics: NoaaMetric[] = PRODUCTS.map((p, i) => {
    const pts = (series[i]!.length ? series[i]! : latest[i]!)
      .map((pt) => ({ t: pt.t, v: p.conv(pt) }))
      .filter((x) => Number.isFinite(x.v));
    if (pts.length === 0) {
      return {
        label: p.label,
        value: "—",
        unit: p.unit,
        delta: "Not available at this station",
        live: false,
        sensorId: p.product,
      };
    }
    liveProducts.push(p.product);
    const last = pts[pts.length - 1]!;
    const first = pts[0]!;
    const change = last.v - first.v;
    return {
      label: p.label,
      value: last.v.toFixed(p.product === "water_level" ? 2 : 1),
      unit: p.unit,
      delta:
        pts.length > 1
          ? `${change >= 0 ? "+" : ""}${change.toFixed(2)} over ${timeRange} · ${last.t} UTC`
          : `${last.t} UTC`,
      live: true,
      sensorId: p.product,
    };
  });

  // Merge hourly series by timestamp for the charts
  const byTime = new Map<string, NoaaOceanData["trend"][number]>();
  PRODUCTS.forEach((p, i) => {
    if (!p.key) return;
    for (const pt of series[i]!) {
      const v = p.conv(pt);
      if (!Number.isFinite(v)) continue;
      const row = byTime.get(pt.t) ?? { time: pt.t };
      (row as Record<string, number | string>)[p.key] = +v.toFixed(2);
      byTime.set(pt.t, row);
    }
  });
  const trend = [...byTime.values()]
    .sort((a, b) => a.time.localeCompare(b.time))
    .map((r) => ({
      ...r,
      time: timeRange === "24h" ? r.time.slice(11, 16) : r.time.slice(5, 13).replace(" ", " "),
    }));

  const value = (product: string) => {
    const m = metrics.find((x) => x.sensorId === product);
    return m && m.live ? parseFloat(m.value) : NaN;
  };
  const alerts: NoaaOceanData["alerts"] = [];
  const region = `${station.name} (${station.id}) · ${station.region}`;
  if (liveProducts.length > 0) {
    for (const m of metrics) if (!m.live) m.delta = "Not measured at this station";
  }
  if (liveProducts.length === 0) {
    alerts.push({
      level: "warning",
      title: "Live NOAA data could not be reached for this station right now.",
      region,
    });
  } else {
    const wind = value("wind");
    const wt = value("water_temperature");
    if (Number.isFinite(wind) && wind >= 34)
      alerts.push({
        level: "critical",
        title: `Gale-force wind ${wind.toFixed(1)} kn (rule: ≥ 34 kn)`,
        region,
      });
    else if (Number.isFinite(wind) && wind >= 22)
      alerts.push({
        level: "warning",
        title: `Strong wind ${wind.toFixed(1)} kn (rule: ≥ 22 kn, Beaufort 6)`,
        region,
      });
    if (Number.isFinite(wt) && wt >= 30)
      alerts.push({
        level: "warning",
        title: `High water temperature ${wt.toFixed(1)} °C (rule: ≥ 30 °C, possible thermal stress)`,
        region,
      });
    if (alerts.length === 0)
      alerts.push({
        level: "safe",
        title: "No rule-based alerts from the latest NOAA readings.",
        region,
      });
  }

  return {
    station,
    metrics,
    trend,
    alerts,
    timestamp: new Date().toISOString(),
    source: liveProducts.length
      ? `NOAA CO-OPS live (${liveProducts.length}/${PRODUCTS.length} products)`
      : "NOAA CO-OPS unreachable",
    isLiveKeyActive: Boolean(apiKey),
    apiKeySource: keySource,
    fetchedLive: liveProducts.length > 0,
    liveProducts,
  };
}
