import { createServerFn } from "@tanstack/react-start";

/**
 * Species profile from published sources only — nothing generated:
 *  - GBIF Backbone Taxonomy: accepted name, classification, English common names
 *  - Wikipedia (REST summary): short description and lead image, CC BY-SA
 *  - GBIF occurrence media: reference photos with their licence and rights holder
 * Each part reports its own source link; missing parts are left empty, never filled in.
 */
export interface SpeciesProfile {
  query: string;
  gbif: {
    key: number;
    scientificName: string;
    canonicalName: string;
    status: string;
    matchType: string;
    confidence: number;
    classification: Array<{ rank: string; name: string }>;
    url: string;
  } | null;
  commonNames: string[];
  summary: { title: string; extract: string; url: string; thumbnail: string | null } | null;
  images: Array<{ url: string; license: string; rightsHolder: string | null; occurrenceUrl: string }>;
  errors: string[];
  fetchedAt: string;
}

const CACHE = new Map<string, { at: number; p: SpeciesProfile }>();
const TTL = 24 * 3600_000;

async function j(url: string) {
  const r = await fetch(url, { signal: AbortSignal.timeout(10_000), headers: { "User-Agent": "AquaIntel/3.0 (research prototype)" } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json() as Promise<Record<string, any>>;
}

function licenseLabel(u: string | undefined) {
  if (!u) return "licence not stated";
  if (/publicdomain\/zero/.test(u)) return "CC0";
  const m = u.match(/licenses\/([a-z-]+)\/([\d.]+)/i);
  return m ? `CC ${m[1]!.toUpperCase()} ${m[2]}` : u;
}

export async function getSpeciesProfileFromSources(nameRaw: string): Promise<SpeciesProfile> {
  const name = nameRaw.replace(/_/g, " ").replace(/[^A-Za-z .-]/g, "").trim().slice(0, 80);
  const hit = CACHE.get(name.toLowerCase());
  if (hit && Date.now() - hit.at < TTL) return hit.p;
  const errors: string[] = [];
  const p: SpeciesProfile = { query: name, gbif: null, commonNames: [], summary: null, images: [], errors, fetchedAt: new Date().toISOString() };

  try {
    const m = await j(`https://api.gbif.org/v1/species/match?name=${encodeURIComponent(name)}&kingdom=Animalia`);
    if (m["usageKey"] && m["matchType"] !== "NONE") {
      const key = Number(m["acceptedUsageKey"] ?? m["usageKey"]);
      const ranks = ["kingdom", "phylum", "class", "order", "family", "genus", "species"];
      p.gbif = {
        key,
        scientificName: String(m["scientificName"] ?? name),
        canonicalName: String(m["species"] ?? m["canonicalName"] ?? name),
        status: String(m["status"] ?? ""),
        matchType: String(m["matchType"] ?? ""),
        confidence: Number(m["confidence"] ?? 0),
        classification: ranks.filter((r) => m[r]).map((r) => ({ rank: r, name: String(m[r]) })),
        url: `https://www.gbif.org/species/${key}`,
      };
      const [vern, media] = await Promise.allSettled([
        j(`https://api.gbif.org/v1/species/${key}/vernacularNames?limit=100`),
        j(`https://api.gbif.org/v1/occurrence/search?taxonKey=${key}&mediaType=StillImage&limit=12`),
      ]);
      if (vern.status === "fulfilled") {
        const names = (vern.value["results"] as Array<Record<string, any>> | undefined ?? [])
          .filter((v) => v["language"] === "eng" && v["vernacularName"])
          // some GBIF records list several names in one field ("African coris, Yellowtail coris")
          .flatMap((v) => String(v["vernacularName"]).split(/[,;]/))
          .map((n) => n.replace(/\s+/g, " ").trim())
          .filter(Boolean);
        p.commonNames = [...new Map(names.map((n) => [n.toLowerCase(), n])).values()].slice(0, 6);
      } else errors.push("GBIF common names unavailable.");
      if (media.status === "fulfilled") {
        for (const occ of (media.value["results"] as Array<Record<string, any>> | undefined) ?? []) {
          const mm = (occ["media"] as Array<Record<string, any>> | undefined)?.find((x) => x["type"] === "StillImage" && x["identifier"]);
          if (!mm) continue;
          p.images.push({
            url: String(mm["identifier"]),
            license: licenseLabel(mm["license"] ?? occ["license"]),
            rightsHolder: (mm["rightsHolder"] ?? mm["creator"] ?? occ["rightsHolder"] ?? null) as string | null,
            occurrenceUrl: `https://www.gbif.org/occurrence/${occ["key"]}`,
          });
          if (p.images.length >= 4) break;
        }
      } else errors.push("GBIF reference images unavailable.");
    } else errors.push("No GBIF taxonomy match for this name.");
  } catch {
    errors.push("GBIF did not answer.");
  }

  try {
    const title = (p.gbif?.canonicalName ?? name).replace(/ /g, "_");
    const s = await j(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`);
    if (s["type"] !== "disambiguation" && s["extract"]) {
      p.summary = {
        title: String(s["title"]),
        extract: String(s["extract"]),
        url: String(s["content_urls"]?.["desktop"]?.["page"] ?? `https://en.wikipedia.org/wiki/${title}`),
        thumbnail: (s["thumbnail"]?.["source"] as string | undefined) ?? null,
      };
    }
  } catch {
    errors.push("No Wikipedia article found for this species.");
  }

  CACHE.set(name.toLowerCase(), { at: Date.now(), p });
  return p;
}

export const speciesProfileServerFn = createServerFn({ method: "GET" })
  .validator((input: { name: string }) => ({ name: String(input?.name ?? "").slice(0, 100) }))
  .handler(async ({ data }) => getSpeciesProfileFromSources(data.name));
