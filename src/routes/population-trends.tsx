import { createFileRoute } from "@tanstack/react-router";
import { ExternalLink, Info, Loader2, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { gbifTrendServerFn, type GbifTrend } from "@/lib/gbif-server";
import { HeroEditorial } from "@/components/visual/Hero";

export const Route = createFileRoute("/population-trends")({
  head: () => ({
    meta: [
      { title: "Occurrence Trends (GBIF) — AquaIntel AI" },
      {
        name: "description",
        content: "Yearly GBIF occurrence records for marine species, by region. Records, not population estimates.",
      },
    ],
  }),
  component: PopulationTrends,
});

const PRESETS = [
  "Rastrelliger kanagurta",
  "Thunnus albacares",
  "Sardinella longiceps",
  "Lutjanus argentimaculatus",
  "Epinephelus coioides",
  "Katsuwonus pelamis",
  "Lates calcarifer",
  "Chanos chanos",
];

const REGIONS: Array<{ code: string; name: string }> = [
  { code: "", name: "Worldwide" },
  { code: "IN", name: "India" },
  { code: "LK", name: "Sri Lanka" },
  { code: "MV", name: "Maldives" },
  { code: "BD", name: "Bangladesh" },
  { code: "ID", name: "Indonesia" },
  { code: "AU", name: "Australia" },
  { code: "US", name: "United States" },
];

const BASIS_LABEL: Record<string, string> = {
  HUMAN_OBSERVATION: "Human observation",
  PRESERVED_SPECIMEN: "Preserved specimen",
  MATERIAL_SAMPLE: "Material sample",
  OCCURRENCE: "Occurrence (unspecified)",
  MACHINE_OBSERVATION: "Machine observation",
  OBSERVATION: "Observation",
  LIVING_SPECIMEN: "Living specimen",
  MATERIAL_CITATION: "Material citation",
  FOSSIL_SPECIMEN: "Fossil specimen",
};

function PopulationTrends() {
  const [name, setName] = useState(PRESETS[0]!);
  const [input, setInput] = useState(PRESETS[0]!);
  const [country, setCountry] = useState("IN");
  const [fromYear, setFromYear] = useState(1990);
  const [data, setData] = useState<GbifTrend | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let stale = false; // ignore answers to superseded requests
    setLoading(true);
    setErr(null);
    gbifTrendServerFn({ data: { name, country: country || null } })
      .then((d) => !stale && setData(d as GbifTrend))
      .catch((e: Error) => !stale && setErr(e.message))
      .finally(() => !stale && setLoading(false));
    return () => {
      stale = true;
    };
  }, [name, country]);

  const thisYear = new Date().getUTCFullYear();
  const series = useMemo(() => {
    if (!data) return [];
    const byYear = new Map(data.years.map((y) => [y.year, y.count]));
    const out: Array<{ year: number; count: number }> = [];
    for (let y = fromYear; y <= thisYear; y++) out.push({ year: y, count: byYear.get(y) ?? 0 });
    return out;
  }, [data, fromYear, thisYear]);
  const inRange = series.reduce((s, x) => s + x.count, 0);
  const firstYear = data?.years.find((y) => y.count > 0)?.year;
  const peak = series.reduce((m, x) => (x.count > m.count ? x : m), { year: 0, count: 0 });
  const regionName = REGIONS.find((r) => r.code === country)?.name ?? "Worldwide";

  return (
    <div className="pb-24">
      <HeroEditorial
        photo="whaleShark"
        title="Occurrence trends"
        lede="Year-by-year counts of occurrence records published to GBIF, the Global Biodiversity Information Facility, for any species and region."
        note="Whale shark, Rhincodon typus."
      />
      <div className="mx-auto max-w-7xl px-4 pt-14 lg:pt-24">

      <div className="glass mt-5 flex gap-2 rounded-2xl border border-amber-400/40 p-4 text-sm">
        <Info className="mt-0.5 size-4 shrink-0 text-amber-300" />
        <p>
          <b>These are occurrence records, not population estimates.</b> A record is one observation, specimen or
          survey entry. Yearly counts mainly reflect how much sampling and data publishing happened, so a rise or fall
          does not by itself mean a population changed. Recent years are often incomplete because data is published
          with a delay.
        </p>
      </div>

      <div className="glass mt-5 space-y-3 rounded-2xl p-4">
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (input.trim().length >= 3) setName(input.trim());
          }}
        >
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Scientific name, e.g. Thunnus albacares"
            className="h-9 w-72"
          />
          <Button type="submit" size="sm" variant="secondary">
            <Search className="mr-1 size-4" /> Search GBIF
          </Button>
          <select
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            className="h-9 rounded-md border bg-background px-2 text-sm"
            aria-label="Region"
          >
            {REGIONS.map((r) => (
              <option key={r.code} value={r.code}>
                {r.name}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1 text-sm">
            From
            <select
              value={fromYear}
              onChange={(e) => setFromYear(Number(e.target.value))}
              className="h-9 rounded-md border bg-background px-2"
            >
              {[1950, 1970, 1990, 2000, 2010].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </label>
        </form>
        <div className="flex flex-wrap gap-1">
          {PRESETS.map((p) => (
            <button
              key={p}
              onClick={() => {
                setInput(p);
                setName(p);
              }}
              className={`rounded-full border px-2.5 py-0.5 text-xs italic ${p === name ? "border-cyan-400 text-cyan-200" : "hover:bg-secondary"}`}
            >
              {p}
            </button>
          ))}
        </div>
      </div>

      {loading && (
        <p className="mt-6 flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Querying GBIF…
        </p>
      )}
      {err && <p className="mt-6 text-sm text-amber-300">{err}</p>}
      {data?.error && !loading && <p className="mt-6 text-sm text-amber-300">{data.error}</p>}

      {data?.match && !loading && (
        <>
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-semibold italic">{data.match.canonicalName}</h2>
            <Badge variant="outline">{data.match.rank}</Badge>
            {data.match.family && <Badge variant="outline">{data.match.family}</Badge>}
            <Badge variant="outline">GBIF match: {data.match.matchType.toLowerCase()}</Badge>
            <span className="text-sm text-muted-foreground">· {regionName}</span>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-4">
            {[
              ["Total records (all years)", data.total.toLocaleString()],
              [`Records ${fromYear}–${thisYear}`, inRange.toLocaleString()],
              ["Earliest dated record", firstYear ? String(firstYear) : "—"],
              ["Busiest year (in range)", peak.count ? `${peak.year} (${peak.count.toLocaleString()})` : "—"],
            ].map(([l, v]) => (
              <div key={l} className="glass rounded-2xl p-4">
                <p className="font-display text-2xl font-bold tabular-nums">{v}</p>
                <p className="text-xs text-muted-foreground">{l}</p>
              </div>
            ))}
          </div>

          <div className="glass mt-6 rounded-[2rem] p-6">
            <h3 className="text-sm font-semibold">Occurrence records per year — {regionName}</h3>
            {inRange === 0 ? (
              <p className="mt-4 text-sm text-muted-foreground">No dated GBIF records in this range for this region.</p>
            ) : (
              <div className="mt-4 h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={series}>
                    <CartesianGrid stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="year" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip
                      contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12 }}
                      formatter={(v: number) => [`${v.toLocaleString()} records`, "GBIF"]}
                    />
                    <Bar dataKey="count" fill="var(--ocean-cyan, #22d3ee)" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <div className="glass rounded-[2rem] p-6 text-sm">
              <h3 className="font-semibold">Record types</h3>
              <ul className="mt-3 space-y-1">
                {data.basisOfRecord.map((b) => (
                  <li key={b.name} className="flex justify-between">
                    <span className="text-muted-foreground">{BASIS_LABEL[b.name] ?? b.name}</span>
                    <span className="tabular-nums">{b.count.toLocaleString()}</span>
                  </li>
                ))}
              </ul>
            </div>
            {!country && (
              <div className="glass rounded-[2rem] p-6 text-sm">
                <h3 className="font-semibold">Countries with most records</h3>
                <ul className="mt-3 space-y-1">
                  {data.topCountries.map((c) => (
                    <li key={c.code} className="flex justify-between">
                      <span className="text-muted-foreground">{c.code}</span>
                      <span className="tabular-nums">{c.count.toLocaleString()}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <p className="mt-6 text-xs text-muted-foreground">
            Source: GBIF.org occurrence API, retrieved {new Date(data.fetchedAt).toUTCString()}. Records are published
            by many institutions under CC0 / CC BY / CC BY-NC licences.{" "}
            {data.gbifUrl && (
              <a href={data.gbifUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline">
                View these records on GBIF <ExternalLink className="size-3" />
              </a>
            )}
          </p>
        </>
      )}
      </div>
    </div>
  );
}
