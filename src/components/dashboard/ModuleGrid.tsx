import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";

import { SectionHead } from "@/components/dashboard/common";
import { OceanPhoto } from "@/components/visual/OceanPhoto";
import type { PhotoKey } from "@/lib/ocean-photos";

const MODULES: Array<{ to: string; title: string; body: string; action: string; photo: PhotoKey; span: string }> = [
  { to: "/fish-identification", title: "Fish identification", body: "Five most likely species from one photograph, with a Grad-CAM map of the evidence.", action: "Identify a fish", photo: "shoal", span: "sm:col-span-2 lg:col-span-2 lg:row-span-2" },
  { to: "/edna-analysis", title: "eDNA analysis", body: "Align a COI barcode against GenBank reference sequences.", action: "Analyse a sequence", photo: "jelly", span: "" },
  { to: "/marine-ai", title: "Marine AI", body: "Research questions answered from live data tools, with sources.", action: "Ask a question", photo: "bubbles", span: "" },
  { to: "/earth-explorer", title: "3D Earth", body: "Satellite imagery, bathymetry and NOAA stations on a globe.", action: "Open the globe", photo: "abyss", span: "" },
  { to: "/population-trends", title: "Occurrence trends", body: "GBIF records per year for any species and region.", action: "Explore records", photo: "whaleShark", span: "" },
  { to: "/research", title: "Research library", body: "Search OpenAlex's open index of scholarly works.", action: "Search papers", photo: "vessel", span: "" },
  { to: "/analytics", title: "Analytics", body: "Identification history and the model's measured results.", action: "View analytics", photo: "ripples", span: "" },
  { to: "/sightings-map", title: "Sightings", body: "Your own located identifications, kept in your browser.", action: "Open the map", photo: "turtle", span: "sm:col-span-2 lg:col-span-2" },
];

export function ModuleGrid() {
  return (
    <section>
      <SectionHead title="Modules" lede="Eight ways to work with the ocean data. Each opens the full tool." />
      <div className="grid gap-3 sm:grid-cols-2 lg:auto-rows-[13.5rem] lg:grid-cols-4">
        {MODULES.map((m) => (
          <Link
            key={m.to}
            to={m.to as never}
            className={`group relative isolate flex min-h-[11rem] flex-col justify-end overflow-hidden rounded-[1.25rem] p-5 text-white outline-offset-4 ${m.span}`}
          >
            <div className="absolute inset-0 -z-10">
              <OceanPhoto photo={m.photo} sizes="(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 100vw" className="transition-transform duration-700 ease-out group-hover:scale-[1.04] motion-reduce:transition-none" />
              <div className="photo-tint" />
              <div className="absolute inset-0 bg-[linear-gradient(180deg,oklch(0.1_0.04_250/0.1)_20%,oklch(0.1_0.04_250/0.88))]" />
            </div>
            <h3 className="font-display text-2xl leading-tight">{m.title}</h3>
            <p className="mt-1.5 max-w-sm text-sm leading-snug text-white/80">{m.body}</p>
            <span className="mt-3 inline-flex items-center gap-1 text-sm text-white/90">
              {m.action}
              <ArrowUpRight className="size-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
