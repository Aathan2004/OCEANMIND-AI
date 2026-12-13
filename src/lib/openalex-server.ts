import { createServerFn } from "@tanstack/react-start";

import { searchPapers } from "@/lib/openalex";

/** Server fallback (OpenAlex may rate-limit shared Cloudflare egress IPs; the page queries from the browser first). */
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
