import { Link, createFileRoute } from "@tanstack/react-router";
import {
  Activity,
  BarChart3,
  Bot,
  CheckCircle2,
  Dna,
  Fish,
  Loader2,
  MapPin,
  Waves,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { getHistoryServerFn } from "@/lib/identify-server";
import { globalStationsServerFn } from "@/lib/noaa-global-server";
import type { PredictionHistoryRecord } from "@/lib/prediction-history";
import { systemStatusServerFn } from "@/lib/status-server";

export const Route = createFileRoute("/dashboard")({
  head: () => ({
    meta: [
      { title: "Main Dashboard — AquaIntel AI" },
      {
        name: "description",
        content: "System status, live counts and quick access to every AquaIntel module.",
      },
    ],
  }),
  component: Dashboard,
});

type Status = Awaited<ReturnType<typeof systemStatusServerFn>>;

const modules = [
  {
    to: "/fish-identification",
    title: "Fish Identification",
    body: "EfficientNet-B0 · Top-5 · Grad-CAM · quality checks",
    icon: Fish,
  },
  {
    to: "/edna-analysis",
    title: "eDNA Molecular Analysis",
    body: "FASTA → k-mer screening → Smith-Waterman alignment",
    icon: Dna,
  },
  {
    to: "/marine-ai",
    title: "Marine AI Assistant",
    body: "Retrieval-grounded answers with sources (OpenRouter)",
    icon: Bot,
  },
  {
    to: "/ocean-dashboard",
    title: "Ocean Intelligence",
    body: "Live NOAA CO-OPS observations and hourly trends",
    icon: Waves,
  },
  {
    to: "/sightings-map",
    title: "Marine Sightings Map",
    body: "Located identifications with species filters",
    icon: MapPin,
  },
  {
    to: "/analytics",
    title: "Analytics",
    body: "Species distribution, confidence and engine statistics",
    icon: BarChart3,
  },
] as const;

function Dot({ ok }: { ok: boolean }) {
  return ok ? (
    <CheckCircle2 className="size-4 text-sea-green" />
  ) : (
    <XCircle className="size-4 text-amber-400" />
  );
}

function Dashboard() {
  const [history, setHistory] = useState<PredictionHistoryRecord[] | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [statusError, setStatusError] = useState(false);
  const [stationCount, setStationCount] = useState<number | null>(null);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);

  const load = () => {
    setStatus(null);
    setStatusError(false);
    setHistory(null);
    getHistoryServerFn()
      .then((h) => setHistory(h as PredictionHistoryRecord[]))
      .catch(() => setHistory([]));
    systemStatusServerFn()
      .then((st) => {
        setStatus(st);
        setLoadedAt(new Date());
      })
      .catch(() => setStatusError(true));
    globalStationsServerFn()
      .then((l) => setStationCount((l as unknown[]).length))
      .catch(() => setStationCount(null));
  };
  useEffect(load, []);

  const real = useMemo(() => (history ?? []).filter((r) => !r.demo), [history]);
  const kpis = [
    { label: "Identifications (real)", value: real.length, icon: Fish },
    {
      label: "Accepted / rejected",
      value: `${real.filter((r) => r.identified !== false).length} / ${real.filter((r) => r.identified === false).length}`,
      icon: Activity,
    },
    {
      label: "Located sightings (real)",
      value: real.filter((r) => r.latitude !== undefined).length,
      icon: MapPin,
    },
    {
      label: "Species in model",
      value:
        status?.mlService.modelClasses != null
          ? status.mlService.modelClasses - (status.mlService.maskedLabels ?? 0)
          : "—",
      icon: Fish,
    },
    {
      label: "eDNA reference sequences",
      value: status?.edna.online ? status.edna.references : "—",
      icon: Dna,
    },
    { label: "NOAA stations worldwide (NDBC + CO-OPS)", value: stationCount ?? "—", icon: Waves },
  ];

  return (
    <div className="mx-auto max-w-7xl px-4 pt-12 pb-24">
      <h1 className="text-3xl font-bold sm:text-4xl">Main Dashboard</h1>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted-foreground">
          Live system status and counts. Every number is read from the running system; identifications
          are real records stored in Cloudflare KV.
        </p>
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          {loadedAt && <span>Last updated {loadedAt.toLocaleTimeString()}</span>}
          <button onClick={load} className="rounded-full border border-border/60 px-3 py-1 hover:bg-secondary">
            Refresh
          </button>
        </div>
      </div>

      <div className="glass mt-6 grid gap-3 rounded-2xl p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
        {statusError ? (
          <span className="flex items-center gap-2 text-amber-300">
            Could not reach the status service.{" "}
            <button onClick={load} className="underline">Retry</button>
          </span>
        ) : !status ? (
          <span className="flex items-center gap-2 text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Checking services (the ML service may take up to 30 s to wake)…
          </span>
        ) : (
          <>
            <span className="flex items-center gap-2">
              <Dot ok={status.mlService.online} /> ML service (FastAPI){" "}
              {status.mlService.online ? "online" : "offline"}
            </span>
            <span className="flex items-center gap-2">
              <Dot ok={status.edna.online} /> eDNA library{" "}
              {status.edna.online
                ? status.edna.syntheticOnly
                  ? "synthetic test set only"
                  : `${status.edna.taxa} taxa`
                : "offline"}
            </span>
            <span className="flex items-center gap-2">
              <Dot ok={status.openRouterServerKey} /> OpenRouter key on server{" "}
              {status.openRouterServerKey
                ? "configured"
                : "not set — add OPENROUTER_API_KEY in Cloudflare Worker settings"}
            </span>
            <span className="flex items-center gap-2 text-muted-foreground">
              Confidence threshold:{" "}
              {status.mlService.threshold != null ? `${status.mlService.threshold * 100}%` : "—"}
            </span>
          </>
        )}
      </div>

      <div className="mt-6 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {kpis.map((k) => (
          <div key={k.label} className="glass rounded-2xl p-4">
            <k.icon className="size-4 text-ocean-cyan" />
            <p className="mt-3 font-display text-2xl font-bold tabular-nums">
              {history === null || (k.value === "—" && !status && !statusError) ? (
                <span className="inline-block h-7 w-12 animate-pulse rounded bg-secondary/60" />
              ) : (
                k.value
              )}
            </p>
            <p className="text-xs text-muted-foreground">{k.label}</p>
          </div>
        ))}
      </div>

      <h2 className="mt-10 text-xl font-semibold">Modules</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {modules.map((m) => (
          <Link key={m.to} to={m.to} className="glass glass-hover group rounded-2xl p-5">
            <span className="grid size-10 place-items-center rounded-xl bg-[image:var(--gradient-ocean)] text-primary-foreground">
              <m.icon className="size-5" />
            </span>
            <p className="mt-4 font-semibold group-hover:text-ocean-cyan">{m.title}</p>
            <p className="mt-1 text-sm text-muted-foreground">{m.body}</p>
          </Link>
        ))}
      </div>

      <h2 className="mt-10 text-xl font-semibold">Recent identifications</h2>
      <div className="glass mt-4 overflow-x-auto rounded-2xl p-4">
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase text-muted-foreground">
            <tr>
              <th className="py-2 pr-4">Time</th>
              <th className="pr-4">Species</th>
              <th className="pr-4">Confidence</th>
              <th className="pr-4">Engine</th>
              <th>Type</th>
            </tr>
          </thead>
          <tbody>
            {(history ?? []).slice(0, 10).map((r) => (
              <tr key={r.id} className="border-t border-border/50">
                <td className="py-2 pr-4 tabular-nums text-muted-foreground">
                  {new Date(r.created_at).toLocaleString()}
                </td>
                <td className="pr-4">
                  {r.common_name} <em className="text-muted-foreground">{r.scientific_name}</em>
                </td>
                <td className="pr-4 tabular-nums">{r.confidence}%</td>
                <td className="pr-4 text-muted-foreground">{r.engine ?? "—"}</td>
                <td>
                  {r.demo ? (
                    <Badge variant="outline" className="border-amber-400/50 text-amber-300">
                      Demo
                    </Badge>
                  ) : r.identified === false ? (
                    <Badge variant="outline">Rejected</Badge>
                  ) : (
                    <Badge variant="outline" className="border-emerald-400/50 text-emerald-300">
                      Real
                    </Badge>
                  )}
                </td>
              </tr>
            ))}
            {history && history.length === 0 && (
              <tr>
                <td colSpan={5} className="py-6 text-center text-muted-foreground">
                  No identifications yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
