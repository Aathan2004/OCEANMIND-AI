/**
 * GBIF occurrence statistics (AquaIntel 3.0, Population Trends page).
 *
 * Source: GBIF.org public API (no key). https://www.gbif.org/developer/occurrence
 * IMPORTANT: these are counts of OCCURRENCE RECORDS (observations, specimens,
 * survey records) published to GBIF. They are NOT population estimates; yearly
 * counts mostly reflect sampling and data-publishing effort.
 */
import { createServerFn } from "@tanstack/react-start";

const API = "https://api.gbif.org/v1";

export interface GbifTrend {
  query: string;
  country: string | null;
  match: {
    usageKey: number;
    scientificName: string;
    canonicalName: string;
    rank: string;
    status: string;
    matchType: string;
    family: string | null;
    order: string | null;
  } | null;
  total: number;
  years: Array<{ year: number; count: number }>;
  basisOfRecord: Array<{ name: string; count: number }>;
  topCountries: Array<{ code: string; count: number }>;
  gbifUrl: string | null;
  fetchedAt: string;
  error?: string;
}

const CACHE = new Map<string, { at: number; data: GbifTrend }>();

async function getJson(url: string) {
  const r = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { Accept: "application/json" } });
  if (!r.ok) throw new Error(`GBIF HTTP ${r.status}`);
  return r.json();
}

export async function fetchGbifTrend(name: string, country: string | null): Promise<GbifTrend> {
  const key = `${name.toLowerCase()}|${country ?? ""}`;
  const hit = CACHE.get(key);
  if (hit && Date.now() - hit.at < 3600_000) return hit.data;
  const base: GbifTrend = {
    query: name,
    country,
    match: null,
    total: 0,
    years: [],
    basisOfRecord: [],
    topCountries: [],
    gbifUrl: null,
    fetchedAt: new Date().toISOString(),
  };
  try {
    const m = await getJson(`${API}/species/match?name=${encodeURIComponent(name)}`);
    if (!m?.usageKey || m.matchType === "NONE") return { ...base, error: `GBIF found no taxon matching "${name}".` };
    const usageKey = Number(m.acceptedUsageKey ?? m.usageKey);
    base.match = {
      usageKey,
      scientificName: String(m.scientificName ?? name),
      canonicalName: String(m.canonicalName ?? name),
      rank: String(m.rank ?? ""),
      status: String(m.status ?? ""),
      matchType: String(m.matchType ?? ""),
      family: m.family ?? null,
      order: m.order ?? null,
    };
    const cc = country ? `&country=${country}` : "";
    const facets = `facet=year&facetLimit=300&facet=basisOfRecord&facet=country&country.facetLimit=8&year.facetLimit=300`;
    const o = await getJson(`${API}/occurrence/search?taxonKey=${usageKey}${cc}&limit=0&${facets}`);
    base.total = Number(o?.count ?? 0);
    for (const f of o?.facets ?? []) {
      const counts = (f.counts ?? []) as Array<{ name: string; count: number }>;
      if (f.field === "YEAR") {
        base.years = counts
          .map((c) => ({ year: Number(c.name), count: Number(c.count) }))
          .filter((c) => Number.isFinite(c.year))
          .sort((a, b) => a.year - b.year);
      } else if (f.field === "BASIS_OF_RECORD") {
        base.basisOfRecord = counts.map((c) => ({ name: c.name, count: Number(c.count) }));
      } else if (f.field === "COUNTRY") {
        base.topCountries = counts.map((c) => ({ code: c.name, count: Number(c.count) }));
      }
    }
    base.gbifUrl = `https://www.gbif.org/occurrence/search?taxon_key=${usageKey}${country ? `&country=${country}` : ""}`;
    CACHE.set(key, { at: Date.now(), data: base });
    return base;
  } catch (e) {
    return { ...base, error: `GBIF request failed: ${e instanceof Error ? e.message : String(e)}` };
  }
}

export const gbifTrendServerFn = createServerFn({ method: "GET" })
  .validator((input: { name: string; country?: string | null }) => {
    const name = String(input?.name ?? "").trim().slice(0, 100);
    if (name.length < 3) throw new Error("Enter a species name (at least 3 letters).");
    const country =
      typeof input?.country === "string" && /^[A-Za-z]{2}$/.test(input.country) ? input.country.toUpperCase() : null;
    return { name, country };
  })
  .handler(async ({ data }) => fetchGbifTrend(data.name, data.country));
