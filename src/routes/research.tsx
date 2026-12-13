import { createFileRoute } from "@tanstack/react-router";
import { BookOpen, ExternalLink, Loader2, Search, Unlock } from "lucide-react";
import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { searchPapers, type PaperSearch } from "@/lib/openalex";
import { paperSearchServerFn } from "@/lib/openalex-server";
import { HeroEditorial } from "@/components/visual/Hero";

export const Route = createFileRoute("/research")({
  head: () => ({
    meta: [
      { title: "Research Library (OpenAlex) — AquaIntel AI" },
      { name: "description", content: "Search real scholarly papers on marine science via OpenAlex." },
    ],
  }),
  component: Research,
});

const TOPICS = [
  "fish species identification deep learning",
  "environmental DNA fish biodiversity",
  "Indian Ocean marine biodiversity",
  "Bay of Bengal fisheries",
  "sea surface temperature fish distribution",
  "coral reef bleaching Indian Ocean",
  "COI DNA barcoding fishes India",
];

function Research() {
  const [input, setInput] = useState(TOPICS[0]!);
  const [q, setQ] = useState(TOPICS[0]!);
  const [fromYear, setFromYear] = useState(2015);
  const [oaOnly, setOaOnly] = useState(false);
  const [sort, setSort] = useState<"relevance" | "cited" | "recent">("relevance");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PaperSearch | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    setLoading(true);
    setErr(null);
    // Query OpenAlex from the browser first; fall back to the server.
    searchPapers(q, { fromYear, oaOnly, sort, page })
      .then((d) => (d.error ? paperSearchServerFn({ data: { q, fromYear, oaOnly, sort, page } }) : d))
      .then((d) => !stale && setData(d as PaperSearch))
      .catch((e: Error) => !stale && setErr(e.message))
      .finally(() => !stale && setLoading(false));
    return () => {
      stale = true;
    };
  }, [q, fromYear, oaOnly, sort, page]);

  return (
    <div className="pb-24">
      <HeroEditorial
        photo="vessel"
        title="Research library"
        lede="Scholarly works from OpenAlex, an open index of more than 250 million papers. Every result links to its DOI or OpenAlex record; nothing here is generated."
        note="Research and survey vessels collect much of the data these papers analyse."
      />
      <div className="mx-auto max-w-5xl px-4 pt-14 lg:pt-24">

      <div className="glass mt-5 space-y-3 rounded-2xl p-4">
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (input.trim().length >= 3) {
              setPage(1);
              setQ(input.trim());
            }
          }}
        >
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Search papers, e.g. eDNA metabarcoding coral reef"
            className="h-9 min-w-[16rem] flex-1"
          />
          <Button type="submit" size="sm" variant="secondary">
            <Search className="mr-1 size-4" /> Search
          </Button>
        </form>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="flex items-center gap-1">
            From
            <select
              value={fromYear}
              onChange={(e) => {
                setPage(1);
                setFromYear(Number(e.target.value));
              }}
              className="h-8 rounded-md border bg-background px-2"
            >
              {[2000, 2010, 2015, 2020, 2023].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1">
            Sort
            <select
              value={sort}
              onChange={(e) => {
                setPage(1);
                setSort(e.target.value as typeof sort);
              }}
              className="h-8 rounded-md border bg-background px-2"
            >
              <option value="relevance">Relevance</option>
              <option value="cited">Most cited</option>
              <option value="recent">Newest</option>
            </select>
          </label>
          <label className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={oaOnly}
              onChange={(e) => {
                setPage(1);
                setOaOnly(e.target.checked);
              }}
            />
            Open access only
          </label>
        </div>
        <div className="flex flex-wrap gap-1">
          {TOPICS.map((t) => (
            <button
              key={t}
              onClick={() => {
                setInput(t);
                setPage(1);
                setQ(t);
              }}
              className={`rounded-full border px-2.5 py-0.5 text-xs ${t === q ? "border-cyan-400 text-cyan-200" : "hover:bg-secondary"}`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {loading && (
        <p className="mt-6 flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Searching OpenAlex…
        </p>
      )}
      {(err || data?.error) && !loading && <p className="mt-6 text-sm text-amber-300">{err ?? data?.error}</p>}

      {data && !loading && !data.error && (
        <>
          <p className="mt-6 text-sm text-muted-foreground">
            {data.total.toLocaleString()} works match “{data.query}” · page {data.page}
          </p>
          {data.results.length === 0 && <p className="mt-3 text-sm">No works found. Try broader words.</p>}
          <ol className="mt-3 space-y-3">
            {data.results.map((p) => (
              <li key={p.id} className="glass rounded-2xl p-4">
                <a href={p.url} target="_blank" rel="noreferrer" className="font-semibold hover:underline">
                  {p.title}
                </a>
                <p className="mt-1 text-xs text-muted-foreground">
                  {p.authors.join(", ")}
                  {p.authors.length === 6 ? " et al." : ""} · {p.venue ?? "Unknown venue"} · {p.year ?? "n.d."}
                </p>
                {p.abstract && <p className="mt-2 text-sm text-muted-foreground">{p.abstract}</p>}
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                  <Badge variant="outline">Cited by {p.citedBy.toLocaleString()}</Badge>
                  {p.type && <Badge variant="outline">{p.type}</Badge>}
                  {p.isOa && (
                    <Badge variant="outline" className="border-emerald-400/50 text-emerald-300">
                      <Unlock className="mr-1 size-3" /> Open access
                    </Badge>
                  )}
                  {p.doi && (
                    <a href={p.doi} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline">
                      DOI <ExternalLink className="size-3" />
                    </a>
                  )}
                  {p.oaUrl && (
                    <a href={p.oaUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline">
                      Full text <ExternalLink className="size-3" />
                    </a>
                  )}
                  <a href={p.id} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline">
                    OpenAlex <ExternalLink className="size-3" />
                  </a>
                </div>
              </li>
            ))}
          </ol>
          <div className="mt-4 flex items-center justify-between">
            <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              ← Previous
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={page >= 10 || data.results.length < 15}
              onClick={() => setPage((p) => p + 1)}
            >
              Next →
            </Button>
          </div>
          <p className="mt-6 text-xs text-muted-foreground">
            Source: OpenAlex (CC0 metadata), retrieved {new Date(data.fetchedAt).toUTCString()}. Abstract snippets are
            taken verbatim from OpenAlex where the publisher provides them.
          </p>
        </>
      )}
      </div>
    </div>
  );
}
