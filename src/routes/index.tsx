import { createFileRoute, Link } from "@tanstack/react-router";
import { motion, useReducedMotion } from "motion/react";
import { ArrowUpRight, Globe2, ScanSearch } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { HomeGlobe } from "@/components/visual/HomeGlobe";
import { OceanPhoto, PhotoCredit } from "@/components/visual/OceanPhoto";
import type { PhotoKey } from "@/lib/ocean-photos";
import { modelEvaluationServerFn } from "@/lib/status-server";
import { useThemeId } from "@/lib/theme";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "AquaIntel — Ocean intelligence platform" },
      {
        name: "description",
        content:
          "Identify fish from a photograph, match DNA barcodes against GenBank references, and read live ocean conditions from NOAA buoys and ocean models.",
      },
      { property: "og:title", content: "AquaIntel — Ocean intelligence platform" },
      {
        property: "og:description",
        content: "Fish identification, eDNA barcode matching, live ocean observations and a grounded marine AI assistant.",
      },
    ],
  }),
  component: Landing,
});

type Eval = Awaited<ReturnType<typeof modelEvaluationServerFn>>;

const HERO_PHOTO: Record<string, PhotoKey> = { ocean: "abyss", navy: "photic", light: "lagoon" };

const modules: Array<{ to: string; title: string; body: string; photo: PhotoKey; span: string }> = [
  {
    to: "/fish-identification",
    title: "Fish identification",
    body: "Photograph a fish and get the five most likely species, with a Grad-CAM map of what the model looked at.",
    photo: "shoal",
    span: "md:col-span-3 md:row-span-2",
  },
  {
    to: "/edna-analysis",
    title: "eDNA analysis",
    body: "Paste a COI barcode in FASTA and align it against reference sequences from NCBI GenBank.",
    photo: "jelly",
    span: "md:col-span-3",
  },
  {
    to: "/marine-ai",
    title: "Marine AI",
    body: "Ask a research question; answers are built from live data tools and cite where each number came from.",
    photo: "bubbles",
    span: "md:col-span-3",
  },
  {
    to: "/ocean-dashboard",
    title: "Ocean intelligence",
    body: "Waves, swell and sea temperature anywhere, with NOAA buoy history.",
    photo: "swell",
    span: "md:col-span-6",
  },
];

const sources = [
  "NOAA NDBC buoys",
  "NOAA CO-OPS tide stations",
  "Open-Meteo marine model",
  "NASA GIBS imagery",
  "GEBCO bathymetry",
  "GBIF occurrences",
  "OpenAlex research index",
  "NCBI GenBank",
];

function Fact({ value, label, note }: { value: string; label: string; note: string }) {
  return (
    <div className="min-w-0">
      <p className="font-display text-[1.6rem] leading-none tabular-nums xl:text-[2.1rem]" style={{ color: "var(--hero-ink)" }}>
        {value}
      </p>
      <p className="mt-2 text-sm" style={{ color: "var(--hero-ink)" }}>
        {label}
      </p>
      <p className="mt-0.5 text-[11px]" style={{ color: "var(--hero-muted)" }}>
        {note}
      </p>
    </div>
  );
}

function Landing() {
  const theme = useThemeId();
  const reduce = useReducedMotion();
  const [evalData, setEvalData] = useState<Eval | undefined>(undefined);
  const [stations, setStations] = useState<number | null | undefined>(undefined);
  const heroPhoto = HERO_PHOTO[theme] ?? "abyss";

  useEffect(() => {
    modelEvaluationServerFn()
      .then(setEvalData)
      .catch(() => setEvalData(null));
  }, []);

  const pending = "…";
  const top1 = evalData === undefined ? pending : evalData ? `${evalData.top1.toFixed(2)}%` : "—";
  const species = evalData === undefined ? pending : evalData ? String(evalData.species) : "—";
  const stationText = stations === undefined ? pending : stations === null ? "—" : stations.toLocaleString();

  return (
    <div>
      {/* Opening: the ocean, a framed panel, and a live globe */}
      <section className="relative isolate overflow-hidden px-3 pb-10 pt-4 sm:px-5 lg:min-h-[calc(100svh-1.5rem)] lg:pt-6">
        <div className="absolute inset-0 -z-10">
          <OceanPhoto key={heroPhoto} photo={heroPhoto} priority />
          <div className="photo-tint" />
          <div className="caustics" />
          <div className="absolute inset-x-0 bottom-0 h-48" style={{ background: "linear-gradient(180deg, transparent, var(--background))" }} />
        </div>

        <motion.div
          initial={reduce ? false : { opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.9, ease: [0.2, 0.8, 0.2, 1] }}
          className="mx-auto grid max-w-[88rem] overflow-hidden rounded-[2rem] border xl:min-h-[calc(100svh-6rem)] xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]"
          style={{ borderColor: "var(--frame-border)" }}
        >
          <div
            className="flex flex-col justify-between gap-12 p-7 backdrop-blur-md sm:p-10 lg:p-14"
            style={{ background: "var(--frame-bg)" }}
          >
            <div>
              <h1 className="display-xl" style={{ color: "var(--hero-ink)" }}>
                AquaIntel
              </h1>
              <p className="mt-6 max-w-[34ch] text-lg leading-relaxed sm:text-xl" style={{ color: "var(--hero-muted)" }}>
                Identify fish from a photograph, match DNA barcodes against reference sequences, and read the
                ocean live from buoys, tide stations and models.
              </p>
              <div className="mt-9 flex flex-wrap gap-3">
                <Button size="lg" variant="ocean" asChild>
                  <Link to="/fish-identification">
                    <ScanSearch className="size-4" /> Identify a fish
                  </Link>
                </Button>
                <Button size="lg" variant="glass" asChild>
                  <Link to="/earth-explorer">
                    <Globe2 className="size-4" /> Explore the 3D Earth
                  </Link>
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-5 border-t pt-7" style={{ borderColor: "var(--frame-border)" }}>
              <Fact value={top1} label="Top-1 accuracy" note={evalData ? `Measured on ${evalData.testImages.toLocaleString()} test images` : "Measured on the held-out test set"} />
              <Fact value={species} label="Fish species" note="Recognised by the deployed model" />
              <Fact value={stationText} label="Ocean stations" note="NOAA NDBC and CO-OPS, plotted on the globe" />
            </div>
          </div>

          <div className="relative flex min-h-[22rem] items-center justify-center p-4 sm:p-8">
            <div className="w-full max-w-[26rem] xl:max-w-[40rem]">
              <HomeGlobe onStations={setStations} />
            </div>
            <p className="absolute bottom-5 left-6 right-6 flex items-center justify-between gap-3 text-xs">
              <span className="glass-panel rounded-full px-3 py-1.5" style={{ color: "var(--hero-ink)" }}>
                NASA Blue Marble. Each point is a NOAA buoy or tide station; drag to turn the globe.
              </span>
              <PhotoCredit photo={heroPhoto} className="[text-shadow:0_1px_6px_rgb(0_0_0/0.6)]" />
            </p>
          </div>
        </motion.div>
      </section>

      {/* Modules */}
      <section className="mx-auto max-w-7xl px-4 pt-16">
        <h2 className="display-lg max-w-3xl">Four ways into the ocean</h2>
        <div className="mt-10 grid gap-4 md:auto-rows-[15rem] md:grid-cols-6">
          {modules.map((m) => (
            <Link
              key={m.to}
              to={m.to as never}
              className={`group relative isolate flex min-h-[15rem] flex-col justify-end overflow-hidden rounded-[1.5rem] p-6 text-white ${m.span}`}
            >
              <div className="absolute inset-0 -z-10">
                <OceanPhoto photo={m.photo} sizes="(min-width: 768px) 50vw, 100vw" className="transition-transform duration-700 group-hover:scale-[1.03]" />
                <div className="photo-tint" />
                <div className="absolute inset-0 bg-[linear-gradient(180deg,transparent_25%,oklch(0.1_0.04_250/0.85))]" />
              </div>
              <div className="flex items-end justify-between gap-4">
                <div className="max-w-md">
                  <h3 className="font-display text-3xl">{m.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-white/80">{m.body}</p>
                </div>
                <ArrowUpRight className="size-5 shrink-0 opacity-70 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* Where the data comes from */}
      <section className="mx-auto mt-24 grid max-w-7xl gap-8 px-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div>
          <h2 className="font-display text-3xl sm:text-4xl">Every number has a source</h2>
          <p className="mt-4 max-w-md text-muted-foreground">
            AquaIntel shows observations, model output and measured results, and labels which is which. When a
            source can't be reached, the page says so instead of filling the gap.
          </p>
          <Link to="/about" className="mt-5 inline-flex items-center gap-1 text-sm text-ocean-cyan hover:underline">
            How AquaIntel works
          </Link>
        </div>
        <ul className="grid grid-cols-2 gap-x-8 sm:grid-cols-2">
          {sources.map((s) => (
            <li key={s} className="border-b border-border/70 py-3.5 font-display text-xl">
              {s}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
