import { createFileRoute, Link } from "@tanstack/react-router";
import { motion, useReducedMotion } from "motion/react";
import { Bot, Dna, Globe2, ScanSearch, Waves } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

import { fmtTime } from "@/components/dashboard/common";
import { LiveOcean, pick } from "@/components/dashboard/LiveOcean";
import { ModelPerformance } from "@/components/dashboard/ModelPerformance";
import { ModuleGrid } from "@/components/dashboard/ModuleGrid";
import { RecentActivity } from "@/components/dashboard/RecentActivity";
import { ResearchDiscovery, type OpenAlexState } from "@/components/dashboard/ResearchDiscovery";
import { StationMap } from "@/components/dashboard/StationMap";
import { STATE_DOT, SystemStatus, type StatusData } from "@/components/dashboard/SystemStatus";
import { HomeGlobe } from "@/components/visual/HomeGlobe";
import { OceanPhoto, PhotoCredit } from "@/components/visual/OceanPhoto";
import { getHistoryServerFn } from "@/lib/identify-server";
import { OCEAN_LOCATIONS, type MarineConditions, type OceanLocation } from "@/lib/marine-live";
import type { GlobalStation } from "@/lib/noaa-global-server";
import type { PredictionHistoryRecord } from "@/lib/prediction-history";
import { serviceStatusServerFn, type ServiceState } from "@/lib/service-status-server";
import { getStationsOnce } from "@/lib/stations-client";
import { systemStatusServerFn } from "@/lib/status-server";

export const Route = createFileRoute("/dashboard")({
  head: () => ({
    meta: [
      { title: "Ocean Intelligence Command Centre — AquaIntel" },
      {
        name: "description",
        content: "Live marine conditions, NOAA stations worldwide, model performance, research discovery and system status in one place.",
      },
    ],
  }),
  component: Dashboard,
});

type Platform = Awaited<ReturnType<typeof systemStatusServerFn>>;

const QUICK = [
  { to: "/fish-identification", label: "Fish ID", icon: ScanSearch },
  { to: "/edna-analysis", label: "eDNA", icon: Dna },
  { to: "/marine-ai", label: "Marine AI", icon: Bot },
  { to: "/ocean-dashboard", label: "Ocean", icon: Waves },
  { to: "/earth-explorer", label: "3D Earth", icon: Globe2 },
] as const;

/** Gentle opacity-only reveal; nothing moves for reduced-motion users. */
function Reveal({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion();
  if (reduce) return <>{children}</>;
  return (
    <motion.div initial={{ opacity: 0 }} whileInView={{ opacity: 1 }} viewport={{ once: true, margin: "-60px" }} transition={{ duration: 0.6 }}>
      {children}
    </motion.div>
  );
}

function Indicator({ value, label, note }: { value: ReactNode; label: string; note: string }) {
  return (
    <div className="min-w-0">
      <p className="font-display text-[1.9rem] leading-none tabular-nums" style={{ color: "var(--hero-ink)" }}>
        {value}
      </p>
      <p className="mt-1.5 text-sm" style={{ color: "var(--hero-ink)" }}>
        {label}
      </p>
      <p className="mt-0.5 text-[11px] leading-snug" style={{ color: "var(--hero-muted)" }}>
        {note}
      </p>
    </div>
  );
}

function Dashboard() {
  const reduce = useReducedMotion();
  const [location, setLocation] = useState<OceanLocation>(OCEAN_LOCATIONS.find((l) => l.id === "chennai") ?? OCEAN_LOCATIONS[0]!);
  const [cond, setCond] = useState<MarineConditions | null>(null);
  const [stations, setStations] = useState<GlobalStation[] | null | undefined>(undefined);
  const [platform, setPlatform] = useState<Platform | null | "error">(null);
  const [status, setStatus] = useState<StatusData>(null);
  const [openAlex, setOpenAlex] = useState<ServiceState>("not_checked");
  const [stored, setStored] = useState<PredictionHistoryRecord[] | null>(null);

  const loadStatus = useCallback(() => {
    setStatus(null);
    serviceStatusServerFn()
      .then((s) => setStatus(s))
      .catch(() => setStatus("error"));
  }, []);

  useEffect(() => {
    getStationsOnce().then(setStations);
    systemStatusServerFn()
      .then(setPlatform)
      .catch(() => setPlatform("error"));
    getHistoryServerFn()
      .then((h) => setStored((h as PredictionHistoryRecord[]).filter((r) => !r.demo)))
      .catch(() => setStored(null));
    loadStatus();
  }, [loadStatus]);

  const summary = useMemo(() => {
    if (status === null) return { dot: STATE_DOT.not_checked, text: "Checking services…" };
    if (status === "error") return { dot: STATE_DOT.unavailable, text: "Status check failed" };
    const bad = status.checks.filter((c) => c.state === "unavailable").length;
    const slow = status.checks.filter((c) => c.state === "degraded").length;
    if (!bad && !slow) return { dot: STATE_DOT.operational, text: "All checked services operational" };
    return {
      dot: bad ? STATE_DOT.unavailable : STATE_DOT.degraded,
      text: [bad && `${bad} unavailable`, slow && `${slow} degraded`].filter(Boolean).join(", "),
    };
  }, [status]);

  const sst = pick(cond, "Sea surface temperature")?.value;
  const wave = pick(cond, "Wave height")?.value;
  const p = platform && platform !== "error" ? platform : null;
  const species = p?.mlService.modelClasses != null ? p.mlService.modelClasses - (p.mlService.maskedLabels ?? 0) : null;

  return (
    <div className="pb-24">
      {/* ── Hero ─────────────────────────────────────────────── */}
      <section className="relative isolate overflow-hidden">
        <div className="absolute inset-0 -z-10">
          <OceanPhoto photo="foam" priority />
          <div className="photo-tint" />
          <div className="absolute inset-0" style={{ background: "var(--hero-scrim)" }} />
          {/* Phones and tablets: the text spans the full photo width, so darken (or lighten) all of it */}
          <div className="absolute inset-0 lg:hidden" style={{ background: "color-mix(in oklab, var(--background) 55%, transparent)" }} />
          <div className="absolute inset-x-0 bottom-0 h-48" style={{ background: "linear-gradient(180deg, transparent, var(--background))" }} />
          <div className="caustics" />
        </div>
        <PhotoCredit photo="foam" className="absolute right-4 top-3 z-10 hidden sm:block" />

        <div className="mx-auto grid max-w-7xl grid-cols-[minmax(0,1fr)] items-center gap-8 px-4 pb-10 pt-8 sm:pt-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:pb-16 lg:pt-16">
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, ease: [0.2, 0.8, 0.2, 1] }}
            className="min-w-0"
            style={{ color: "var(--hero-ink)" }}
          >
            <a
              href="#system-status"
              className="glass-panel inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs"
              style={{ color: "var(--hero-ink)" }}
            >
              <span className={`size-2 rounded-full ${summary.dot}`} aria-hidden="true" />
              {summary.text}
            </a>
            <h1 className="display-lg mt-5 max-w-[16ch] text-balance sm:text-[clamp(2.75rem,5vw,4.75rem)]">Ocean Intelligence Command Centre</h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed sm:text-lg" style={{ color: "var(--hero-muted)" }}>
              Live sea conditions from ocean models and NOAA buoys, fish identification from photographs, DNA barcode matching,
              and the research behind them, with the source of every number shown.
            </p>

            <nav aria-label="Quick navigation" className="-mx-4 mt-7 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
              {QUICK.map((q) => (
                <Link
                  key={q.to}
                  to={q.to}
                  className="glass-panel inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm transition-colors hover:border-ocean-cyan/60"
                  style={{ color: "var(--hero-ink)" }}
                >
                  <q.icon className="size-4" /> {q.label}
                </Link>
              ))}
            </nav>

            <div className="mt-9 grid grid-cols-2 gap-x-6 gap-y-6 border-t pt-6 sm:grid-cols-4" style={{ borderColor: "var(--frame-border)" }}>
              <Indicator
                value={sst != null ? `${sst.toFixed(1)}°C` : cond === null ? "…" : "n/a"}
                label="Sea surface temp."
                note={`${location.name}, model analysis`}
              />
              <Indicator
                value={wave != null ? `${wave.toFixed(2)} m` : cond === null ? "…" : "n/a"}
                label="Wave height"
                note={cond?.time ? fmtTime(cond.time) : `${location.name}, model analysis`}
              />
              <Indicator
                value={stations === undefined ? "…" : stations ? stations.length.toLocaleString() : "—"}
                label="NOAA stations"
                note="Listed buoys and tide stations"
              />
              <Indicator
                value={platform === null ? "…" : species != null ? species : "—"}
                label="Fish species"
                note="Recognised by the deployed model"
              />
            </div>
          </motion.div>

          <div className="relative mx-auto w-full max-w-[22rem] sm:max-w-[28rem] lg:max-w-none">
            <HomeGlobe />
            <div className="glass-panel mx-auto mt-2 flex w-fit max-w-full flex-wrap items-center justify-center gap-x-4 gap-y-1 rounded-full px-4 py-1.5 text-xs" style={{ color: "var(--hero-ink)" }}>
              <span>Drag to turn · each point is a NOAA station</span>
              <Link to="/earth-explorer" className="inline-flex items-center gap-1 font-medium text-ocean-cyan hover:underline">
                <Globe2 className="size-3.5" /> Open the full 3D Earth
              </Link>
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-7xl space-y-20 px-4 sm:space-y-24">
        <Reveal>
          <LiveOcean location={location} onLocation={setLocation} stations={stations} onConditions={setCond} />
        </Reveal>
        <Reveal>
          <StationMap stations={stations} />
        </Reveal>
        <Reveal>
          <ModelPerformance />
        </Reveal>
        <Reveal>
          <ModuleGrid />
        </Reveal>
        <Reveal>
          <ResearchDiscovery onOpenAlex={setOpenAlex} />
        </Reveal>
        <Reveal>
          <RecentActivity />
        </Reveal>
        <div id="system-status" className="scroll-mt-6">
          <SystemStatus data={status} openAlex={openAlex} onRefresh={loadStatus} />
          <div className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
            <div className="glass-panel rounded-2xl p-4">
              <p className="text-xs text-muted-foreground">eDNA reference library</p>
              <p className="mt-1">
                {p
                  ? p.edna.online
                    ? `${p.edna.references} sequences, ${p.edna.taxa} taxa${p.edna.syntheticOnly ? " (synthetic test set only)" : ""}`
                    : "Not reachable"
                  : platform === "error"
                    ? "Status unavailable"
                    : "Checking…"}
              </p>
            </div>
            <div className="glass-panel rounded-2xl p-4">
              <p className="text-xs text-muted-foreground">Identification confidence threshold</p>
              <p className="mt-1">{p?.mlService.threshold != null ? `${Math.round(p.mlService.threshold * 100)}%` : platform === null ? "Checking…" : "—"}</p>
            </div>
            <div className="glass-panel rounded-2xl p-4">
              <p className="text-xs text-muted-foreground">Identifications stored (all visitors, count only)</p>
              <p className="mt-1">
                {stored
                  ? `${stored.length} total · ${stored.filter((r) => r.identified !== false).length} accepted · ${stored.filter((r) => r.latitude !== undefined).length} with location`
                  : "—"}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
