import { Link } from "@tanstack/react-router";
import { ExternalLink } from "lucide-react";
import { useEffect, useState } from "react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";

import { chartTheme, KindBadge, SectionHead, Skeleton } from "@/components/dashboard/common";
import { gbifTrendServerFn, type GbifTrend } from "@/lib/gbif-server";
import { searchPapers, type PaperSearch } from "@/lib/openalex";
import { paperSearchServerFn } from "@/lib/openalex-server";

const TOPICS = ["marine fish biodiversity", "environmental DNA metabarcoding", "ocean warming fisheries", "coral reef fish"];
const SPECIES = [
  { name: "Thunnus albacares", common: "Yellowfin tuna" },
  { name: "Rhincodon typus", common: "Whale shark" },
  { name: "Rastrelliger kanagurta", common: "Indian mackerel" },
];

export type OpenAlexState = "operational" | "degraded" | "unavailable" | "not_checked";

export function ResearchDiscovery({ onOpenAlex }: { onOpenAlex?: (s: OpenAlexState) => void }) {
  const [topic, setTopic] = useState(TOPICS[0]!);
  const [papers, setPapers] = useState<PaperSearch | null | "error">(null);
  const [sp, setSp] = useState(SPECIES[0]!);
  const [trend, setTrend] = useState<GbifTrend | null | "error">(null);
  const year = new Date().getFullYear();

  useEffect(() => {
    let stale = false;
    setPapers(null);
    const opts = { fromYear: year - 1, sort: "recent" as const, page: 1 };
    searchPapers(topic, opts)
      .then(async (d) => {
        if (!d.error) {
          onOpenAlex?.("operational");
          return d;
        }
        const s = (await paperSearchServerFn({ data: { q: topic, ...opts } })) as PaperSearch;
        onOpenAlex?.(s.error ? "unavailable" : "degraded");
        return s;
      })
      .then((d) => {
        if (stale) return;
        // OpenAlex sometimes lists works with announced future publication dates; show only published ones.
        const today = new Date().toISOString().slice(0, 10);
        setPapers(d.error ? "error" : { ...d, results: d.results.filter((p) => !p.date || p.date <= today) });
      })
      .catch(() => {
        onOpenAlex?.("unavailable");
        if (!stale) setPapers("error");
      });
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topic]);

  useEffect(() => {
    let stale = false;
    setTrend(null);
    gbifTrendServerFn({ data: { name: sp.name } })
      .then((t) => !stale && setTrend((t as GbifTrend).error ? "error" : (t as GbifTrend)))
      .catch(() => !stale && setTrend("error"));
    return () => {
      stale = true;
    };
  }, [sp]);

  const series = trend && trend !== "error" ? trend.years.filter((y) => y.year >= year - 30 && y.year <= year) : [];

  return (
    <section>
      <SectionHead title="Research and discovery" lede="Recent scholarly works from OpenAlex and species records from GBIF, fetched as you open the page." />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        {/* OpenAlex */}
        <div className="glass-panel rounded-[1.5rem] p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-2xl">Recently published</h3>
            <KindBadge kind="index" />
          </div>
          <div className="-mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
            {TOPICS.map((t) => (
              <button
                key={t}
                onClick={() => setTopic(t)}
                aria-pressed={t === topic}
                className={`shrink-0 rounded-full border px-3 py-1 text-xs ${t === topic ? "border-ocean-cyan/70 bg-ocean-cyan/15" : "border-border text-muted-foreground hover:text-foreground"}`}
              >
                {t}
              </button>
            ))}
          </div>
          {papers === null ? (
            <div className="mt-4 space-y-4">
              {Array.from({ length: 4 }, (_, i) => (
                <div key={i}>
                  <Skeleton className="h-4 w-11/12" />
                  <Skeleton className="mt-2 h-3 w-1/2" />
                </div>
              ))}
            </div>
          ) : papers === "error" ? (
            <p className="mt-4 text-sm text-muted-foreground">OpenAlex did not answer right now (it limits request rates). Try another topic in a moment.</p>
          ) : papers.results.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">No works on this topic since {year - 1}.</p>
          ) : (
            <ul className="mt-3 divide-y divide-border/60">
              {papers.results.slice(0, 4).map((p) => (
                <li key={p.id} className="py-3">
                  <a href={p.url} target="_blank" rel="noreferrer" className="group block">
                    <span className="line-clamp-2 text-sm leading-snug group-hover:text-ocean-cyan">{p.title}</span>
                    <span className="mt-1 block truncate text-xs text-muted-foreground">
                      {[p.authors.slice(0, 2).join(", ") + (p.authors.length > 2 ? " et al." : ""), p.venue, p.date ?? p.year, p.type]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
            OpenAlex indexes preprints, datasets and reports as well as journal articles; a listed work is not necessarily peer-reviewed.{" "}
            {papers && papers !== "error" ? `${papers.total.toLocaleString()} works match "${papers.query}" since ${year - 1}. ` : ""}
            <Link to="/research" className="text-ocean-cyan hover:underline">
              Open the research library
            </Link>
          </p>
        </div>

        {/* GBIF */}
        <div className="glass-panel flex flex-col rounded-[1.5rem] p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-2xl">Species records</h3>
            <KindBadge kind="index" />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {SPECIES.map((s) => (
              <button
                key={s.name}
                onClick={() => setSp(s)}
                aria-pressed={s.name === sp.name}
                className={`rounded-full border px-3 py-1 text-xs ${s.name === sp.name ? "border-ocean-cyan/70 bg-ocean-cyan/15" : "border-border text-muted-foreground hover:text-foreground"}`}
              >
                {s.common}
              </button>
            ))}
          </div>
          {trend === null ? (
            <div className="mt-5 space-y-3">
              <Skeleton className="h-9 w-32" />
              <Skeleton className="h-32 w-full" />
            </div>
          ) : trend === "error" ? (
            <p className="mt-5 text-sm text-muted-foreground">GBIF did not answer right now. No counts are shown rather than old ones.</p>
          ) : (
            <>
              <p className="mt-4 font-display text-4xl tabular-nums">{trend.total.toLocaleString()}</p>
              <p className="text-xs text-muted-foreground">
                occurrence records worldwide for <i>{trend.match?.canonicalName ?? sp.name}</i>
              </p>
              <div className="mt-3 h-32">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={series} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
                    <defs>
                      <linearGradient id="gbifFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--ocean-teal)" stopOpacity={0.4} />
                        <stop offset="100%" stopColor="var(--ocean-teal)" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <XAxis dataKey="year" tick={{ fill: chartTheme.axis, fontSize: 10 }} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={30} />
                    <Tooltip {...chartTheme.tooltip} formatter={(v) => [Number(v).toLocaleString(), "records"]} />
                    <Area type="monotone" dataKey="count" stroke="var(--ocean-teal)" fill="url(#gbifFill)" strokeWidth={2} isAnimationActive={false} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              <p className="text-[11px] text-muted-foreground">Records per year, last 30 years.</p>
            </>
          )}
          <p className="mt-auto pt-4 text-[11px] leading-relaxed text-muted-foreground">
            Occurrence records are observations and specimens published to GBIF, not population estimates; yearly counts mostly
            reflect how much was recorded.{" "}
            <Link to="/population-trends" className="text-ocean-cyan hover:underline">
              Explore occurrence trends
            </Link>{" "}
            {trend && trend !== "error" && trend.gbifUrl && (
              <a href={trend.gbifUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 hover:text-foreground">
                GBIF <ExternalLink className="size-3" />
              </a>
            )}
          </p>
        </div>
      </div>
    </section>
  );
}
