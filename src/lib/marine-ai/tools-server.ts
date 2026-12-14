/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Marine AI data tools (server only). Each tool validates its arguments, fetches
 * real data from a public source, records the source with a working link, and
 * returns plain text that is handed to the model as DATA (never as instructions).
 * Nothing is estimated: when data is missing the tool says so.
 */
import { decode as decodePng } from "fast-png";

import { EARTH_MODES } from "@/lib/earth-layers";
import { retrieve } from "@/lib/marine-knowledge";
import { conditionsToText, findLocation, OCEAN_LOCATIONS, type MarineConditions } from "@/lib/marine-live";
import { getMarineConditionsCached } from "@/lib/marine-live-server";
import { fetchCoopsLatest, fetchNdbcObservation, listGlobalStations } from "@/lib/noaa-global-server";
import { getMlServiceUrl } from "@/lib/server-env";
import type { DataCard, GlobeAction, Source, Step } from "@/lib/marine-ai/types";

export interface ToolCtx {
  sources: Source[];
  cards: DataCard[];
  actions: GlobeAction[];
  steps: Step[];
  emit: (e: { type: "card"; card: DataCard } | { type: "action"; action: GlobeAction } | { type: "step"; step: Step } | { type: "status"; text: string }) => void;
}

export const TOOL_DEFS = [
  {
    name: "get_ocean_conditions",
    description:
      "Current MODELLED marine conditions (sea-surface temperature, waves, swell, currents, wind, air temperature, pressure) and a 24 h forecast for a place name or coordinates. Source: Open-Meteo models, not in-situ measurements.",
    parameters: {
      type: "object",
      properties: { location: { type: "string" }, lat: { type: "number" }, lon: { type: "number" } },
    },
  },
  {
    name: "compare_ocean_locations",
    description: "Compare current modelled marine conditions for 2–4 named places (Open-Meteo).",
    parameters: {
      type: "object",
      properties: { locations: { type: "array", items: { type: "string" }, minItems: 2, maxItems: 4 } },
      required: ["locations"],
    },
  },
  {
    name: "get_noaa_observations",
    description:
      "Latest real IN-SITU observations from a NOAA station: an NDBC buoy (worldwide) or a CO-OPS US tide station. Give a station id/name, or a place/coordinates to use the nearest NDBC buoy that is reporting.",
    parameters: {
      type: "object",
      properties: {
        station: { type: "string", description: "Station id or name, e.g. 46042, 9413450 or Key West" },
        location: { type: "string" },
        lat: { type: "number" },
        lon: { type: "number" },
      },
    },
  },
  {
    name: "get_marine_stations",
    description: "List the nearest NOAA stations (NDBC buoys + CO-OPS tide stations) to a place or coordinates, with distances.",
    parameters: { type: "object", properties: { location: { type: "string" }, lat: { type: "number" }, lon: { type: "number" } } },
  },
  {
    name: "get_seafloor_depth",
    description:
      "Elevation/depth (metres, negative = below sea level) at a point from the AWS Terrain Tiles grid (compiled from GEBCO, ETOPO1, SRTM). One ~150 m grid cell, not a survey sounding.",
    parameters: { type: "object", properties: { location: { type: "string" }, lat: { type: "number" }, lon: { type: "number" } } },
  },
  {
    name: "search_species_near",
    description:
      "GBIF occurrence records near a point: total records within a radius and the species with the most records. Record counts reflect sampling effort, NOT abundance. Optional group: fish, sharks_rays, all.",
    parameters: {
      type: "object",
      properties: {
        location: { type: "string" },
        lat: { type: "number" },
        lon: { type: "number" },
        radius_km: { type: "number" },
        group: { type: "string" },
      },
    },
  },
  {
    name: "get_fish_species_information",
    description: "GBIF Backbone Taxonomy for a species name (accepted name, family, order, status).",
    parameters: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
  },
  {
    name: "search_biodiversity_records",
    description: "Count GBIF occurrence records for a scientific name, optionally in a country (ISO-2 code). Records, not population size.",
    parameters: {
      type: "object",
      properties: { scientific_name: { type: "string" }, country: { type: "string" } },
      required: ["scientific_name"],
    },
  },
  {
    name: "get_model_evaluation",
    description: "Measured test-set evaluation of AquaIntel's fish identification model, read from the running ML service.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "search_knowledge_base",
    description: "Search AquaIntel's own documentation (features, datasets, model, eDNA pipeline, species list).",
    parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
  },
  {
    name: "navigate_globe",
    description:
      "Create a button that opens the 3D Earth Explorer at a place, optionally in a mode: default, satellite, terrain, hybrid, physical, bathymetry, night, science (sea-surface temperature).",
    parameters: {
      type: "object",
      properties: { location: { type: "string" }, lat: { type: "number" }, lon: { type: "number" }, mode: { type: "string" } },
    },
  },
];

const TOOL_LABEL: Record<string, string> = {
  get_ocean_conditions: "Open-Meteo modelled conditions",
  compare_ocean_locations: "Open-Meteo comparison",
  get_noaa_observations: "NOAA station observations",
  get_marine_stations: "Nearest NOAA stations",
  get_seafloor_depth: "Seafloor depth",
  search_species_near: "GBIF records near a point",
  get_fish_species_information: "GBIF taxonomy",
  search_biodiversity_records: "GBIF record count",
  get_model_evaluation: "Model evaluation",
  search_knowledge_base: "AquaIntel documentation",
  navigate_globe: "3D Earth link",
};

export function addSource(ctx: ToolCtx, s: Omit<Source, "ref">): string {
  const existing = ctx.sources.find((x) => (s.url && x.url === s.url) || (!s.url && x.title === s.title));
  if (existing) return existing.ref;
  const ref = `S${ctx.sources.length + 1}`;
  ctx.sources.push({ ref, ...s });
  return ref;
}

const km = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) =>
  Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 180)) * 111.2;

function validPoint(lat: unknown, lon: unknown): { lat: number; lon: number } | null {
  const a = Number(lat);
  const b = Number(lon);
  if (lat === undefined || lon === undefined || lat === null || lon === null) return null;
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180 ? { lat: a, lon: b } : null;
}

async function geocode(name: string): Promise<{ lat: number; lon: number; name: string } | null> {
  try {
    const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=1&name=${encodeURIComponent(name.slice(0, 80))}`, {
      signal: AbortSignal.timeout(8000),
    });
    const g = (await r.json())?.results?.[0];
    if (g) return { lat: g.latitude, lon: g.longitude, name: `${g.name}${g.country ? `, ${g.country}` : ""}` };
  } catch {
    /* ignore */
  }
  return null;
}

/** Resolve a point from explicit coordinates, a known AquaIntel place, or the Open-Meteo geocoder. Never invents coordinates. */
async function resolve(args: Record<string, unknown>): Promise<{ lat: number; lon: number; name: string; how: string } | null> {
  const name = typeof args["location"] === "string" ? args["location"].trim().slice(0, 80) : "";
  const p = validPoint(args["lat"], args["lon"]);
  if (p) return { ...p, name: name || `${p.lat.toFixed(3)}, ${p.lon.toFixed(3)}`, how: "coordinates given" };
  if (!name) return null;
  const known = findLocation(name);
  if (known) return { lat: known.lat, lon: known.lon, name: known.name, how: "AquaIntel place list" };
  const g = await geocode(name);
  return g ? { ...g, how: "Open-Meteo geocoder" } : null;
}

async function oceanConditions(ctx: ToolCtx, args: Record<string, unknown>): Promise<string> {
  const p = await resolve(args);
  if (!p) return "ERROR: unknown location. Ask the user for a place name or coordinates.";
  const c: MarineConditions = await getMarineConditionsCached(p.lat, p.lon, p.name);
  if (c.errors.length && !c.marine.some((v) => v.value !== null) && !c.weather.some((v) => v.value !== null))
    return `ERROR: Open-Meteo returned no data for ${p.name}: ${c.errors.join("; ")}`;
  const ref = addSource(ctx, {
    title: `Open-Meteo Marine & Forecast models at ${p.lat.toFixed(2)}, ${p.lon.toFixed(2)}`,
    org: "Open-Meteo",
    kind: "model",
    url: `https://marine-api.open-meteo.com/v1/marine?latitude=${p.lat.toFixed(3)}&longitude=${p.lon.toFixed(3)}&current=wave_height,sea_surface_temperature,ocean_current_velocity&timezone=GMT`,
    date: c.time ?? undefined,
    note: "Model analysis/forecast, not in-situ measurement. CC BY 4.0",
  });
  const card: DataCard = {
    title: `Modelled conditions — ${p.name}`,
    status: "Model analysis (Open-Meteo), not in-situ",
    time: c.time,
    rows: [...c.marine, ...c.weather].map((v) => ({ label: v.label, value: v.value === null ? "n/a" : `${v.value} ${v.unit}` })),
    sourceRef: ref,
  };
  ctx.cards.push(card);
  ctx.emit({ type: "card", card });
  const fc = c.forecast
    .filter((_, i) => i % 6 === 0)
    .map((f) => `${f.time}: waves ${f.waveHeight ?? "n/a"} m, SST ${f.sst ?? "n/a"} °C, wind ${f.windSpeed ?? "n/a"} km/h`)
    .join("; ");
  return `[${ref}] (MODEL DATA, location from ${p.how}) ${conditionsToText(c)}\n24 h forecast (6-hourly): ${fc || "not available"}`;
}

async function noaa(ctx: ToolCtx, args: Record<string, unknown>): Promise<string> {
  const q = String(args["station"] ?? "").trim();
  const all = await listGlobalStations();
  let target = q
    ? all.find((x) => x.id.toLowerCase() === q.toLowerCase()) ?? all.find((x) => x.name.toLowerCase().includes(q.toLowerCase()))
    : undefined;
  let dist: number | null = null;
  if (!target) {
    const p = await resolve({ location: args["location"] ?? (q || undefined), lat: args["lat"], lon: args["lon"] });
    if (!p) return "ERROR: unknown station or place. Ask for a station id or a place.";
    const near = all
      .filter((x) => x.source === "NDBC" && x.met)
      .map((x) => ({ x, d: km(p, x) }))
      .sort((a, b) => a.d - b.d);
    for (const n of near.slice(0, 4)) {
      const o = await fetchNdbcObservation(n.x.id);
      if (!o.error && o.rows.some((r) => r.value !== "n/a")) {
        target = n.x;
        dist = Math.round(n.d);
        break;
      }
    }
    if (!target)
      return `NO DATA: no NOAA NDBC buoy with recent observations near ${p.name} (the nearest listed station is ${near[0] ? Math.round(near[0].d) : "?"} km away). NOAA buoys are sparse outside US waters; this does not mean conditions there are unknown, only that there is no buoy report. Modelled data (get_ocean_conditions) is available instead.`;
  }
  const o = target.source === "CO-OPS" ? await fetchCoopsLatest(target.id) : await fetchNdbcObservation(target.id);
  const isCoops = target.source === "CO-OPS";
  const ref = addSource(ctx, {
    title: `NOAA ${isCoops ? "CO-OPS" : "NDBC"} station ${target.id} — ${target.name}`,
    org: isCoops ? "NOAA Center for Operational Oceanographic Products and Services" : "NOAA National Data Buoy Center",
    kind: "observation",
    url: isCoops
      ? `https://tidesandcurrents.noaa.gov/stationhome.html?id=${target.id}`
      : `https://www.ndbc.noaa.gov/station_page.php?station=${target.id}`,
    date: o.time ?? undefined,
    note: "In-situ observation, US public domain",
  });
  if (o.error || !o.rows.some((r) => r.value !== "n/a"))
    return `[${ref}] NO DATA: station ${target.id} has no recent observations (${o.error ?? "all values missing"}).`;
  const card: DataCard = {
    title: `NOAA ${target.source} ${target.name} (${target.id})${dist !== null ? ` · ${dist} km away` : ""}`,
    status: "In-situ observation",
    time: o.time,
    rows: o.rows.filter((r) => r.value !== "n/a"),
    sourceRef: ref,
  };
  ctx.cards.push(card);
  ctx.emit({ type: "card", card });
  return `[${ref}] (OBSERVATION) NOAA ${target.source} ${target.name} (${target.id}) at ${target.lat.toFixed(2)}, ${target.lon.toFixed(2)}${dist !== null ? `, ${dist} km from the requested point` : ""}, observed ${o.time} UTC: ${o.rows.map((r) => `${r.label}: ${r.value}`).join("; ")}`;
}

async function stations(ctx: ToolCtx, args: Record<string, unknown>): Promise<string> {
  const all = await listGlobalStations();
  const p = await resolve(args);
  if (!p) return `AquaIntel lists ${all.length} NOAA stations (${all.filter((x) => x.source === "NDBC").length} NDBC, ${all.filter((x) => x.source === "CO-OPS").length} CO-OPS). Give a place or coordinates to list the nearest.`;
  const near = all.map((x) => ({ x, d: Math.round(km(p, x)) })).sort((a, b) => a.d - b.d).slice(0, 8);
  const ref = addSource(ctx, {
    title: "NOAA NDBC active stations and CO-OPS station list",
    org: "NOAA",
    kind: "database",
    url: "https://www.ndbc.noaa.gov/activestations.xml",
    note: "Station metadata (locations), not measurements",
  });
  return `[${ref}] Nearest NOAA stations to ${p.name} (${p.lat.toFixed(2)}, ${p.lon.toFixed(2)}):\n${near.map(({ x, d }) => `${x.name} — ${x.source} ${x.id}${x.program ? `, ${x.program}` : ""}, ~${d} km`).join("\n")}`;
}

const TERRARIUM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium";
async function depth(ctx: ToolCtx, args: Record<string, unknown>): Promise<string> {
  const p = await resolve(args);
  if (!p) return "ERROR: give coordinates or a place for the depth lookup.";
  const z = 10;
  const n = 2 ** z;
  const xf = ((p.lon + 180) / 360) * n;
  const latR = (p.lat * Math.PI) / 180;
  const yf = ((1 - Math.log(Math.tan(latR) + 1 / Math.cos(latR)) / Math.PI) / 2) * n;
  const tx = Math.floor(xf);
  const ty = Math.floor(yf);
  if (Math.abs(p.lat) > 85) return "NO DATA: the elevation grid does not cover latitudes beyond ±85°.";
  try {
    const r = await fetch(`${TERRARIUM}/${z}/${tx}/${ty}.png`, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) return `ERROR: elevation tile unavailable (HTTP ${r.status}).`;
    const img = decodePng(new Uint8Array(await r.arrayBuffer()));
    const px = Math.min(255, Math.floor((xf - tx) * 256));
    const py = Math.min(255, Math.floor((yf - ty) * 256));
    const ch = img.channels;
    const k = (py * img.width + px) * ch;
    const d = img.data as Uint8Array;
    const elev = d[k]! * 256 + d[k + 1]! + d[k + 2]! / 256 - 32768;
    const ref = addSource(ctx, {
      title: `AWS Terrain Tiles (terrarium) z${z}/${tx}/${ty}`,
      org: "Mapzen / Tilezen, AWS Open Data",
      kind: "database",
      url: "https://registry.opendata.aws/terrain-tiles/",
      note: "Gridded elevation compiled from GEBCO, ETOPO1, SRTM and others; ~150 m cell; not a survey sounding",
    });
    const card: DataCard = {
      title: `Elevation grid — ${p.name}`,
      status: "Gridded bathymetry/topography (compiled dataset)",
      time: null,
      rows: [
        { label: elev < 0 ? "Depth below sea level" : "Height above sea level", value: `${Math.abs(Math.round(elev))} m` },
        { label: "Point", value: `${p.lat.toFixed(3)}, ${p.lon.toFixed(3)}` },
      ],
      sourceRef: ref,
    };
    ctx.cards.push(card);
    ctx.emit({ type: "card", card });
    return `[${ref}] (GRIDDED DATASET) Elevation at ${p.lat.toFixed(3)}, ${p.lon.toFixed(3)} (${p.name}): ${Math.round(elev)} m (${elev < 0 ? "below" : "above"} sea level). One ~150 m grid cell from a compiled dataset; local soundings may differ.`;
  } catch (e) {
    return `ERROR: elevation lookup failed (${e instanceof Error ? e.message : "network error"}).`;
  }
}

const GROUP_KEYS: Record<string, string> = { fish: "204", sharks_rays: "121" };
async function speciesNear(ctx: ToolCtx, args: Record<string, unknown>): Promise<string> {
  const p = await resolve(args);
  if (!p) return "ERROR: give coordinates or a place.";
  const radius = Math.min(200, Math.max(5, Number(args["radius_km"]) || 50));
  const dLat = radius / 111.2;
  const dLon = radius / (111.2 * Math.max(0.1, Math.cos((p.lat * Math.PI) / 180)));
  const lat = `${(p.lat - dLat).toFixed(3)},${(p.lat + dLat).toFixed(3)}`;
  const lon = `${Math.max(-180, p.lon - dLon).toFixed(3)},${Math.min(180, p.lon + dLon).toFixed(3)}`;
  const group = String(args["group"] ?? "fish").toLowerCase();
  const taxon = GROUP_KEYS[group] ? `&taxonKey=${GROUP_KEYS[group]}` : "";
  const q = `decimalLatitude=${lat}&decimalLongitude=${lon}${taxon}&hasCoordinate=true&occurrenceStatus=PRESENT`;
  try {
    const r = await fetch(`https://api.gbif.org/v1/occurrence/search?${q}&limit=0&facet=speciesKey&facetLimit=8`, {
      signal: AbortSignal.timeout(12000),
    });
    if (!r.ok) return `ERROR: GBIF returned HTTP ${r.status}.`;
    const j: any = await r.json();
    const total = Number(j?.count ?? 0);
    const facets: Array<{ name: string; count: number }> = j?.facets?.[0]?.counts ?? [];
    const names = await Promise.all(
      facets.slice(0, 8).map(async (f) => {
        try {
          const s: any = await (await fetch(`https://api.gbif.org/v1/species/${f.name}`, { signal: AbortSignal.timeout(6000) })).json();
          return { key: f.name, name: String(s?.canonicalName ?? s?.scientificName ?? f.name), count: f.count };
        } catch {
          return { key: f.name, name: `GBIF species ${f.name}`, count: f.count };
        }
      }),
    );
    const site = `https://www.gbif.org/occurrence/search?decimal_latitude=${lat}&decimal_longitude=${lon}${taxon ? `&taxon_key=${GROUP_KEYS[group]}` : ""}`;
    const ref = addSource(ctx, {
      title: `GBIF occurrence records within ~${radius} km of ${p.lat.toFixed(2)}, ${p.lon.toFixed(2)}${taxon ? ` (${group.replace("_", " & ")})` : ""}`,
      org: "Global Biodiversity Information Facility",
      kind: "database",
      url: site,
      date: new Date().toISOString().slice(0, 10),
      note: "Aggregated records; counts reflect sampling effort, not abundance",
    });
    if (!total) return `[${ref}] NO RECORDS: GBIF has no ${taxon ? group.replace("_", "/") + " " : ""}occurrence records within ~${radius} km of ${p.name}. Absence of records is not evidence of absence.`;
    const card: DataCard = {
      title: `GBIF records near ${p.name}`,
      status: "Occurrence records (not abundance)",
      time: null,
      rows: [{ label: "Records in box", value: total.toLocaleString("en-US") }, ...names.map((x) => ({ label: x.name, value: `${x.count.toLocaleString("en-US")} records` }))],
      sourceRef: ref,
    };
    ctx.cards.push(card);
    ctx.emit({ type: "card", card });
    return `[${ref}] (RECORDS) GBIF holds ${total} ${taxon ? group.replace("_", "/") + " " : ""}occurrence records in a ~${radius} km box around ${p.name}. Species with most records: ${names.map((x) => `${x.name} (${x.count})`).join(", ")}. Record counts reflect sampling effort, not population size.`;
  } catch (e) {
    return `ERROR: GBIF request failed (${e instanceof Error ? e.message : "network error"}).`;
  }
}

async function taxonomy(ctx: ToolCtx, args: Record<string, unknown>): Promise<string> {
  const n = String(args["name"] ?? "").slice(0, 80);
  if (!n) return "ERROR: species name required.";
  try {
    const j: any = await (await fetch(`https://api.gbif.org/v1/species/match?name=${encodeURIComponent(n)}`, { signal: AbortSignal.timeout(8000) })).json();
    if (!j?.usageKey || j.matchType === "NONE") return `NO MATCH: GBIF Backbone has no match for "${n}".`;
    const ref = addSource(ctx, {
      title: `GBIF Backbone Taxonomy: ${j.scientificName}`,
      org: "Global Biodiversity Information Facility",
      kind: "database",
      url: `https://www.gbif.org/species/${j.usageKey}`,
      note: `Match type ${j.matchType}, confidence ${j.confidence}`,
    });
    return `[${ref}] ${j.scientificName}: kingdom ${j.kingdom ?? "?"}, phylum ${j.phylum ?? "?"}, class ${j.class ?? "?"}, order ${j.order ?? "?"}, family ${j.family ?? "?"}; taxonomic status ${j.status ?? "?"}.`;
  } catch {
    return "ERROR: GBIF taxonomy service unavailable.";
  }
}

async function recordCount(ctx: ToolCtx, args: Record<string, unknown>): Promise<string> {
  const sci = String(args["scientific_name"] ?? "").slice(0, 80);
  const cc = typeof args["country"] === "string" && /^[A-Za-z]{2}$/.test(args["country"]) ? args["country"].toUpperCase() : "";
  if (!sci) return "ERROR: scientific name required.";
  try {
    const m: any = await (await fetch(`https://api.gbif.org/v1/species/match?name=${encodeURIComponent(sci)}`, { signal: AbortSignal.timeout(8000) })).json();
    if (!m?.usageKey) return `NO MATCH: GBIF has no taxon matching "${sci}".`;
    const j: any = await (
      await fetch(`https://api.gbif.org/v1/occurrence/search?limit=0&taxonKey=${m.usageKey}${cc ? `&country=${cc}` : ""}`, { signal: AbortSignal.timeout(8000) })
    ).json();
    const ref = addSource(ctx, {
      title: `GBIF occurrence records: ${m.scientificName}${cc ? ` in ${cc}` : ""}`,
      org: "Global Biodiversity Information Facility",
      kind: "database",
      url: `https://www.gbif.org/occurrence/search?taxon_key=${m.usageKey}${cc ? `&country=${cc}` : ""}`,
      date: new Date().toISOString().slice(0, 10),
      note: "Record count, not population size",
    });
    return `[${ref}] (RECORDS) GBIF holds ${j?.count ?? "unknown"} occurrence records for ${m.scientificName}${cc ? ` in ${cc}` : " worldwide"} (records reflect sampling, not abundance).`;
  } catch {
    return "ERROR: GBIF occurrence service unavailable.";
  }
}

async function modelEval(ctx: ToolCtx): Promise<string> {
  try {
    const j: any = await (await fetch(`${getMlServiceUrl()}/model-info`, { signal: AbortSignal.timeout(25000) })).json();
    const t = j?.test_evaluation ?? {};
    const ref = addSource(ctx, {
      title: `AquaIntel fish model ${j.model_version} — test-set evaluation`,
      org: "AquaIntel ML service",
      kind: "knowledge-base",
      note: "Measured on a held-out test split",
    });
    return `[${ref}] Model ${j.model_version}, ${j.supported_species} species, ${j.architecture}. Test (${t.test_images} images): top-1 ${t.top1_accuracy_percent}%, top-5 ${t.top5_accuracy_percent}%, macro-F1 ${t.macro_f1_percent}%, ECE ${t.expected_calibration_error}. Confidence threshold ${j.confidence_threshold}.`;
  } catch {
    return "ERROR: the ML service did not respond (the free server may be waking up).";
  }
}

function knowledge(ctx: ToolCtx, args: Record<string, unknown>): string {
  const docs = retrieve(String(args["query"] ?? "").slice(0, 200), 4);
  if (!docs.length) return "NO MATCH in AquaIntel documentation.";
  return docs
    .map((d) => `[${addSource(ctx, { title: d.title, org: "AquaIntel", kind: "knowledge-base", note: d.source })}] ${d.title}: ${d.text.slice(0, 700)}`)
    .join("\n\n");
}

async function globe(ctx: ToolCtx, args: Record<string, unknown>): Promise<string> {
  const p = await resolve(args);
  if (!p) return "ERROR: unknown location for globe navigation.";
  const known = OCEAN_LOCATIONS.find((l) => l.name === p.name);
  const m = EARTH_MODES.find((x) => x.id === String(args["mode"] ?? ""));
  const action: GlobeAction = {
    label: `Open ${p.name} in 3D Earth${m ? ` (${m.name})` : ""}`,
    lat: p.lat,
    lon: p.lon,
    alt: known?.altitude ?? 500_000,
    ...(m ? { mode: m.id } : {}),
  };
  if (ctx.actions.length < 4) {
    ctx.actions.push(action);
    ctx.emit({ type: "action", action });
  }
  return `Globe button created for ${p.name}.`;
}

export async function runTool(ctx: ToolCtx, name: string, args: Record<string, unknown>): Promise<string> {
  ctx.emit({ type: "status", text: `${TOOL_LABEL[name] ?? name}…` });
  let out: string;
  try {
    switch (name) {
      case "get_ocean_conditions":
        out = await oceanConditions(ctx, args);
        break;
      case "compare_ocean_locations": {
        const locs = Array.isArray(args["locations"]) ? args["locations"].slice(0, 4).map(String) : [];
        out = locs.length < 2 ? "ERROR: give at least two locations." : (await Promise.all(locs.map((l) => oceanConditions(ctx, { location: l })))).join("\n\n");
        break;
      }
      case "get_noaa_observations":
        out = await noaa(ctx, args);
        break;
      case "get_marine_stations":
        out = await stations(ctx, args);
        break;
      case "get_seafloor_depth":
        out = await depth(ctx, args);
        break;
      case "search_species_near":
        out = await speciesNear(ctx, args);
        break;
      case "get_fish_species_information":
        out = await taxonomy(ctx, args);
        break;
      case "search_biodiversity_records":
        out = await recordCount(ctx, args);
        break;
      case "get_model_evaluation":
        out = await modelEval(ctx);
        break;
      case "search_knowledge_base":
        out = knowledge(ctx, args);
        break;
      case "navigate_globe":
        out = await globe(ctx, args);
        break;
      default:
        out = `ERROR: tool ${name} is not allowed`;
    }
  } catch (e) {
    out = `ERROR: ${e instanceof Error ? e.message : "tool failed"}`;
  }
  const ok = !/^(ERROR|NO DATA|NO MATCH|NO RECORDS)/.test(out.replace(/^\[S\d+\]\s*/, ""));
  const argText = Object.entries(args)
    .map(([k, v]) => `${k}: ${typeof v === "string" ? v.slice(0, 40) : JSON.stringify(v)}`)
    .join(", ");
  const step: Step = {
    tool: TOOL_LABEL[name] ?? name,
    ok,
    summary: `${argText || "no arguments"} — ${ok ? "data retrieved" : out.replace(/^\[S\d+\]\s*/, "").slice(0, 110)}`,
  };
  ctx.steps.push(step);
  ctx.emit({ type: "step", step });
  return out;
}
