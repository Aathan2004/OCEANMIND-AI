import { createFileRoute } from "@tanstack/react-router";
import { Download, Loader2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { Button } from "@/components/ui/button";
import { localHistoryAsRecords } from "@/lib/local-identifications";
import { modelEvaluationServerFn } from "@/lib/status-server";
import { NOAA_STATIONS, fetchNoaaOceanConditions, type NoaaOceanData } from "@/lib/noaa-api";
import type { PredictionHistoryRecord } from "@/lib/prediction-history";
import { HeroBand } from "@/components/visual/Hero";

export const Route = createFileRoute("/analytics")({
  head: () => ({
    meta: [
      { title: "Analytics — AquaIntel AI" },
      {
        name: "description",
        content: "Identification statistics, confidence distribution and NOAA ocean trends.",
      },
    ],
  }),
  component: Analytics,
});

const tip = {
  contentStyle: {
    background: "var(--popover)",
    border: "1px solid var(--border)",
    borderRadius: 12,
    fontSize: 12,
  },
  labelStyle: { color: "var(--foreground)" },
} as const;
const COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "#94a3b8",
];

function Analytics() {
  const [history, setHistory] = useState<PredictionHistoryRecord[] | null>(null);
  const [stationId, setStationId] = useState(NOAA_STATIONS[0]!.id);
  const [ocean, setOcean] = useState<NoaaOceanData | null>(null);
  const [oceanLoading, setOceanLoading] = useState(false);

  const [evalData, setEvalData] = useState<Awaited<ReturnType<typeof modelEvaluationServerFn>> | undefined>(undefined);
  useEffect(() => {
    modelEvaluationServerFn()
      .then((e) => setEvalData(e))
      .catch(() => setEvalData(null));
  }, []);
  useEffect(() => {
    // Identification history is private to this browser
    setHistory(localHistoryAsRecords() as PredictionHistoryRecord[]);
  }, []);
  useEffect(() => {
    setOceanLoading(true);
    fetchNoaaOceanConditions(stationId, "7d")
      .then(setOcean)
      .catch(() => setOcean(null))
      .finally(() => setOceanLoading(false));
  }, [stationId]);

  const rows = useMemo(
    () => (history ?? []).filter((r) => !r.demo),
    [history],
  );
  const accepted = rows.filter((r) => r.identified !== false);

  const bySpecies = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of accepted) m.set(r.common_name, (m.get(r.common_name) ?? 0) + 1);
    return [...m.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);
  }, [accepted]);

  const confBins = useMemo(() => {
    const bins = Array.from({ length: 10 }, (_, i) => ({
      range: `${i * 10}–${i * 10 + 10}%`,
      count: 0,
    }));
    for (const r of rows) bins[Math.min(9, Math.floor((r.confidence || 0) / 10))]!.count += 1;
    return bins;
  }, [rows]);

  const byEngine = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(r.engine ?? "unknown", (m.get(r.engine ?? "unknown") ?? 0) + 1);
    return [...m.entries()].map(([name, value]) => ({ name, value }));
  }, [rows]);

  const byDay = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows)
      m.set(r.created_at.slice(0, 10), (m.get(r.created_at.slice(0, 10)) ?? 0) + 1);
    return [...m.entries()].sort().map(([day, count]) => ({ day: day.slice(5), count }));
  }, [rows]);

  const avgConf = accepted.length
    ? accepted.reduce((s, r) => s + r.confidence, 0) / accepted.length
    : 0;

  function exportCsv() {
    const header = [
      "created_at",
      "common_name",
      "scientific_name",
      "confidence",
      "engine",
      "identified",
      "latitude",
      "longitude",
    ];
    const lines = rows.map((r) =>
      header
        .map((h) => JSON.stringify((r as unknown as Record<string, unknown>)[h] ?? ""))
        .join(","),
    );
    const blob = new Blob([[header.join(","), ...lines].join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `aquaintel_identifications_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const empty = history !== null && rows.length === 0;

  return (
    <div className="pb-24">
      <HeroBand
        photo="ripples"
        title="Analytics"
        lede="Computed from your identification history in this browser, the model's measured test-set results and NOAA observations. Each chart says where its numbers come from."
        actions={
          <Button variant="glass" size="sm" onClick={exportCsv} disabled={rows.length === 0}>
            <Download className="size-4" /> Export CSV
          </Button>
        }
      />
      <div className="mx-auto max-w-7xl px-4">

      <div className="mt-6 grid gap-3 sm:grid-cols-4">
        {[
          ["Total analyses", rows.length],
          ["Accepted", accepted.length],
          ["Rejected (low confidence / quality)", rows.length - accepted.length],
          ["Mean confidence (accepted)", accepted.length ? `${avgConf.toFixed(1)}%` : "—"],
        ].map(([l, v]) => (
          <div key={String(l)} className="glass rounded-2xl p-4">
            <p className="font-display text-2xl font-bold tabular-nums">
              {history === null ? "…" : v}
            </p>
            <p className="text-xs text-muted-foreground">{l}</p>
          </div>
        ))}
      </div>

      <div className="glass mt-6 rounded-[2rem] p-6">
        <h3 className="text-sm font-semibold">Fish identification model — measured performance</h3>
        {evalData === undefined ? (
          <p className="mt-3 text-sm text-muted-foreground">Loading from the ML service (it may take up to a minute to wake)…</p>
        ) : evalData === null ? (
          <p className="mt-3 text-sm text-amber-300">ML service unreachable right now — try again in a minute.</p>
        ) : (
          <>
            <div className="mt-4 grid gap-3 sm:grid-cols-4">
              {[
                ["Top-1 accuracy", `${evalData.top1}%`],
                ["Top-5 accuracy", `${evalData.top5}%`],
                ["Macro-F1", `${evalData.macroF1}%`],
                ["Calibration error (ECE)", evalData.ece.toFixed(4)],
                ["Species", String(evalData.species)],
                ["Test images", evalData.testImages.toLocaleString()],
                ["Training images", evalData.trainImages.toLocaleString()],
                ["Confidence threshold", `${Math.round(evalData.threshold * 100)}%`],
              ].map(([l, v]) => (
                <div key={l} className="rounded-2xl border border-border/60 p-3">
                  <p className="font-display text-xl font-bold tabular-nums">{v}</p>
                  <p className="text-xs text-muted-foreground">{l}</p>
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              {evalData.architecture} {evalData.version} · {evalData.epochs} epochs · best validation accuracy{" "}
              {evalData.bestVal}%. Measured on a held-out test split never used in training.
            </p>
          </>
        )}
      </div>

      {empty && (
        <p className="glass mt-6 rounded-2xl p-4 text-sm text-muted-foreground">
          You have no identifications in this browser yet. Fish you identify are kept on this device only
          (other visitors never see them) and appear here, on the Dashboard and, if you attach a location,
          on the Sightings map. The model evaluation below is measured on the held-out test set.
        </p>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div className="glass rounded-[2rem] p-6">
          <h3 className="text-sm font-semibold">Species distribution (top 10, accepted)</h3>
          <div className="mt-4 h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={bySpecies} layout="vertical" margin={{ left: 20 }}>
                <CartesianGrid stroke="var(--border)" horizontal={false} />
                <XAxis
                  type="number"
                  allowDecimals={false}
                  tick={{ fontSize: 10 }}
                  stroke="var(--muted-foreground)"
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={140}
                  tick={{ fontSize: 10 }}
                  stroke="var(--muted-foreground)"
                />
                <Tooltip {...tip} />
                <Bar dataKey="count" fill="var(--chart-1)" radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="glass rounded-[2rem] p-6">
          <h3 className="text-sm font-semibold">Confidence distribution (all analyses)</h3>
          <div className="mt-4 h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={confBins}>
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis dataKey="range" tick={{ fontSize: 9 }} stroke="var(--muted-foreground)" />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 10 }}
                  stroke="var(--muted-foreground)"
                />
                <Tooltip {...tip} />
                <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                  {confBins.map((_, i) => (
                    <Cell key={i} fill={i >= 6 ? "var(--chart-2)" : "#94a3b8"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="text-xs text-muted-foreground">
            Cyan bars are at or above the 60% acceptance threshold.
          </p>
        </div>

        <div className="glass rounded-[2rem] p-6">
          <h3 className="text-sm font-semibold">Which engine answered</h3>
          <div className="mt-4 h-64">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={byEngine}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={50}
                  outerRadius={85}
                  paddingAngle={3}
                >
                  {byEngine.map((_, i) => (
                    <Cell key={i} fill={COLORS[i % COLORS.length]} stroke="transparent" />
                  ))}
                </Pie>
                <Tooltip {...tip} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <ul className="flex flex-wrap gap-3 text-xs text-muted-foreground">
            {byEngine.map((e, i) => (
              <li key={e.name} className="flex items-center gap-1">
                <span
                  className="size-2.5 rounded-full"
                  style={{ background: COLORS[i % COLORS.length] }}
                />
                {e.name} ({e.value})
              </li>
            ))}
          </ul>
        </div>

        <div className="glass rounded-[2rem] p-6">
          <h3 className="text-sm font-semibold">Identifications per day</h3>
          <div className="mt-4 h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={byDay}>
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis dataKey="day" tick={{ fontSize: 10 }} stroke="var(--muted-foreground)" />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 10 }}
                  stroke="var(--muted-foreground)"
                />
                <Tooltip {...tip} />
                <Line type="monotone" dataKey="count" stroke="var(--chart-3)" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="glass mt-6 rounded-[2rem] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold">
            Ocean condition trend — NOAA water temperature, last 7 days (hourly)
          </h3>
          <select
            value={stationId}
            onChange={(e) => setStationId(e.target.value)}
            className="rounded-lg border border-border bg-secondary/40 px-2 py-1.5 text-sm"
          >
            {NOAA_STATIONS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.id})
              </option>
            ))}
          </select>
        </div>
        <div className="mt-4 h-64">
          {oceanLoading ? (
            <div className="grid h-full place-items-center text-muted-foreground">
              <Loader2 className="size-5 animate-spin" />
            </div>
          ) : ocean && ocean.trend.some((r) => r.temperature !== undefined) ? (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={ocean.trend}>
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis
                  dataKey="time"
                  minTickGap={30}
                  tick={{ fontSize: 10 }}
                  stroke="var(--muted-foreground)"
                />
                <YAxis
                  domain={["auto", "auto"]}
                  tick={{ fontSize: 10 }}
                  stroke="var(--muted-foreground)"
                />
                <Tooltip {...tip} />
                <Line
                  type="monotone"
                  dataKey="temperature"
                  name="Water temp °C"
                  stroke="var(--chart-1)"
                  dot={false}
                  strokeWidth={2}
                />
                <Line
                  type="monotone"
                  dataKey="airTemp"
                  name="Air temp °C"
                  stroke="var(--chart-4)"
                  dot={false}
                  strokeWidth={1.5}
                />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <p className="grid h-full place-items-center text-sm text-muted-foreground">
              No NOAA water-temperature observations available for this station right now.
            </p>
          )}
        </div>
        <p className="text-xs text-muted-foreground">Source: {ocean?.source ?? "NOAA CO-OPS"}</p>
      </div>
      </div>
    </div>
  );
}
