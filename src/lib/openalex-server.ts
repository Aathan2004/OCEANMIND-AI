/**
 * OpenAlex scholarly search (AquaIntel 3.0 Research Library).
 * Source: https://api.openalex.org (free, no key; CC0 metadata). Every entry
 * returned here is a real indexed work with its OpenAlex id, DOI (when known)
 * and links. Nothing is generated: abstracts are rebuilt verbatim from
 * OpenAlex's inverted index and truncated.
 */
import { createServerFn } from "@tanstack/react-start";

export interface Paper {
  id: string;
  title: string;
  year: number | null;
  date: string | null;
  authors: string[];
  venue: string | null;
  doi: string | null;
  url: string;
  oaUrl: string | null;
  isOa: boolean;
  citedBy: number;
  type: string | null;
  abstract: string | null;
}

export interface PaperSearch {
  query: string;
  total: number;
  page: number;
  results: Paper[];
  fetchedAt: string;
  error?: string;
}

const CACHE = new Map<string, { at: number; data: PaperSearch }>();

function rebuildAbstract(inv: Record<string, number[]> | null | undefined, maxWords = 70): string | null {
  if (!inv) return null;
  const words: Array<[number, string]> = [];
  for (const [w, pos] of Object.entries(inv)) for (const p of pos) words.push([p, w]);
  if (!words.length) return null;
  words.sort((a, b) => a[0] - b[0]);
  const text = words.slice(0, maxWords).map((x) => x[1]).join(" ");
  return words.length > maxWords ? `${text}…` : text;
}

export async function searchPapers(
  query: string,
  opts: { fromYear?: number; oaOnly?: boolean; sort?: "relevance" | "cited" | "recent"; page?: number },
): Promise<PaperSearch> {
  const page = Math.max(1, Math.min(10, opts.page ?? 1));
  const key = JSON.stringify([query.toLowerCase(), opts.fromYear, opts.oaOnly, opts.sort, page]);
  const hit = CACHE.get(key);
  if (hit && Date.now() - hit.at < 3600_000) return hit.data;
  const filters = [`from_publication_date:${opts.fromYear ?? 2000}-01-01`];
  if (opts.oaOnly) filters.push("is_oa:true");
  const sort =
    opts.sort === "cited" ? "cited_by_count:desc" : opts.sort === "recent" ? "publication_date:desc" : "relevance_score:desc";
  const url =
    `https://api.openalex.org/works?search=${encodeURIComponent(query)}&filter=${filters.join(",")}` +
    `&sort=${sort}&per_page=15&page=${page}&mailto=aquaintel@users.noreply.github.com`;
  const base: PaperSearch = { query, total: 0, page, results: [], fetchedAt: new Date().toISOString() };
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { Accept: "application/json" } });
    if (!r.ok) return { ...base, error: `OpenAlex HTTP ${r.status}` };
    const j = await r.json();
    base.total = Number(j?.meta?.count ?? 0);
    base.results = (j?.results ?? []).map(
      (w: any): Paper => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
        id: String(w.id),
        title: String(w.display_name ?? w.title ?? "(untitled)"),
        year: w.publication_year ?? null,
        date: w.publication_date ?? null,
        authors: (w.authorships ?? []).slice(0, 6).map((a: any) => a?.author?.display_name).filter(Boolean), // eslint-disable-line @typescript-eslint/no-explicit-any
        venue: w.primary_location?.source?.display_name ?? null,
        doi: w.doi ?? null,
        url: w.doi ?? String(w.id),
        oaUrl: w.open_access?.oa_url ?? null,
        isOa: Boolean(w.open_access?.is_oa),
        citedBy: Number(w.cited_by_count ?? 0),
        type: w.type ?? null,
        abstract: rebuildAbstract(w.abstract_inverted_index),
      }),
    );
    CACHE.set(key, { at: Date.now(), data: base });
    return base;
  } catch (e) {
    return { ...base, error: `OpenAlex request failed: ${e instanceof Error ? e.message : String(e)}` };
  }
}

export const paperSearchServerFn = createServerFn({ method: "GET" })
  .validator((input: { q: string; fromYear?: number; oaOnly?: boolean; sort?: string; page?: number }) => {
    const q = String(input?.q ?? "").trim().slice(0, 200);
    if (q.length < 3) throw new Error("Enter at least 3 characters.");
    const fromYear = Number(input?.fromYear);
    const sort = input?.sort === "cited" || input?.sort === "recent" ? input.sort : "relevance";
    return {
      q,
      fromYear: Number.isFinite(fromYear) && fromYear >= 1900 && fromYear <= 2100 ? fromYear : 2000,
      oaOnly: Boolean(input?.oaOnly),
      sort: sort as "relevance" | "cited" | "recent",
      page: Number(input?.page) || 1,
    };
  })
  .handler(async ({ data }) => searchPapers(data.q, data));
