import { createFileRoute } from "@tanstack/react-router";
import { BarChart3, Bot, Dna, Fish, MapPin, Waves } from "lucide-react";

export const Route = createFileRoute("/about")({
  head: () => ({
    meta: [
      { title: "About the Project — AquaIntel AI" },
      {
        name: "description",
        content:
          "AquaIntel: a multimodal AI framework for oceanographic and fishery molecular analysis — modules, methods, data sources and limitations.",
      },
    ],
  }),
  component: About,
});

const modules = [
  {
    icon: Fish,
    title: "Fish Species Identification",
    body: "EfficientNet-B0 (PyTorch, transfer learning) served by FastAPI. Returns Top-5 species, rejects low-confidence or poor-quality images, and explains each decision with a Grad-CAM heatmap. A vision-language model (OpenRouter) is used only as a fallback.",
  },
  {
    icon: Dna,
    title: "eDNA Molecular Analysis (prototype)",
    body: "Validates FASTA DNA, computes length and GC content, screens references with 8-mers and aligns the best candidates with Smith-Waterman to report % identity and coverage. The deployed reference library is currently a small SYNTHETIC test set for verifying the software; real NCBI GenBank COI references are a planned, approval-gated upgrade.",
  },
  {
    icon: Bot,
    title: "Marine AI Assistant",
    body: "Research Copilot: an LLM (OpenRouter) that can only answer with numbers from server-side tools — Open-Meteo marine data, NOAA buoys, GBIF species records, the model's measured evaluation and AquaIntel's own documentation (BM25) — and cites each source. Without an AI key it still returns the retrieved data.",
  },
  {
    icon: Waves,
    title: "Ocean Intelligence",
    body: "Worldwide: Open-Meteo model analysis and 7-day forecasts (sea-surface temperature, waves, swell, currents, wind) for any point, plus real in-situ observations from the nearest NOAA NDBC buoy that is reporting. Detailed NOAA CO-OPS tide-station data for US waters with hourly trends and rule-based alerts.",
  },
  {
    icon: MapPin,
    title: "Marine Sightings Map",
    body: "Map of real identifications saved with the user's permission to share location, filterable by species and place. Records are stored permanently in Cloudflare KV; there are no demonstration records.",
  },
  {
    icon: BarChart3,
    title: "Analytics",
    body: "Measured model performance (top-1/top-5/macro-F1/calibration on the held-out test set) plus species, confidence, engine and daily-activity charts computed from stored real identifications, with CSV export.",
  },
  {
    icon: Waves,
    title: "3D Earth Explorer",
    body: "CesiumJS globe with NASA GIBS satellite, night-lights and sea-surface-temperature imagery, GEBCO bathymetry, real-sun day/night lighting, 1,600+ NOAA buoy and tide stations, and live marine data for any clicked point.",
  },
  {
    icon: BarChart3,
    title: "Occurrence Trends & Research Library",
    body: "Yearly GBIF occurrence records per species and country (records, not population estimates) and a search of real scholarly papers from OpenAlex with DOIs and source links.",
  },
];

const stack = [
  ["Frontend", "React 19, TypeScript, TanStack Start/Router, Tailwind CSS, Recharts, Leaflet, CesiumJS"],
  ["Hosting", "Cloudflare Workers (website, server functions, KV storage) · Render (ML service, Docker)"],
  ["Model service", "Python, PyTorch, torchvision EfficientNet-B0, FastAPI, Uvicorn"],
  ["Explainability", "Grad-CAM on the last convolutional block (features[-1])"],
  [
    "Molecular",
    "FASTA parsing, k-mer screening, Smith-Waterman local alignment; NCBI E-utilities for COI references",
  ],
  ["AI assistant", "OpenRouter tool-calling Copilot (DeepSeek, fallback model) with server-side tools and BM25 retrieval"],
  ["Ocean & Earth data", "Open-Meteo Marine/Forecast (model), NOAA NDBC + CO-OPS (in-situ), NASA GIBS, GEBCO"],
  ["Biodiversity & literature", "GBIF occurrence API, OpenAlex scholarly index"],
];

function About() {
  return (
    <div className="mx-auto max-w-5xl px-4 pt-12 pb-24">
      <p className="text-sm uppercase tracking-wide text-ocean-cyan">
        Final-year project · Project Work Phase II
      </p>
      <h1 className="mt-2 text-3xl font-bold sm:text-4xl">
        AquaIntel — A Multimodal AI Framework for Oceanographic and Fishery Molecular Analysis
      </h1>
      <p className="mt-4 max-w-3xl text-muted-foreground">
        AquaIntel brings fish image recognition, DNA barcode matching, live ocean observations and a
        grounded AI assistant into one research platform, so that students, fishers and researchers
        can identify species and see the ocean context around them.
      </p>

      <h2 className="mt-10 text-xl font-semibold">Modules</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {modules.map((m) => (
          <div key={m.title} className="glass rounded-2xl p-5">
            <span className="grid size-10 place-items-center rounded-xl bg-[image:var(--gradient-ocean)] text-primary-foreground">
              <m.icon className="size-5" />
            </span>
            <h3 className="mt-4 font-semibold">{m.title}</h3>
            <p className="mt-2 text-sm text-muted-foreground">{m.body}</p>
          </div>
        ))}
      </div>

      <h2 className="mt-10 text-xl font-semibold">Technology</h2>
      <div className="glass mt-4 overflow-hidden rounded-2xl">
        <table className="w-full text-left text-sm">
          <tbody>
            {stack.map(([k, v]) => (
              <tr key={k} className="border-b border-border/50 last:border-0">
                <th className="w-44 px-4 py-3 align-top font-medium">{k}</th>
                <td className="px-4 py-3 text-muted-foreground">{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 className="mt-10 text-xl font-semibold">Data, accuracy and limitations</h2>
      <ul className="glass mt-4 list-disc space-y-2 rounded-2xl p-6 pl-10 text-sm text-muted-foreground">
        <li>
          The image model recognises 215 marine fish species (two-phase EfficientNet-B0 fine-tuning,
          30 epochs, temperature-calibrated); species without training images were removed and
          folders that are not species names are masked at inference.
        </li>
        <li>
          Measured on 4,789 held-out test images: Top-1 71.33%, Top-5 88.01%, macro-F1 70.57%. At
          the 60% confidence threshold the model answers for about 64% of images and about 90% of
          those answers are correct; the rest are rejected instead of guessed.
        </li>
        <li>
          Species profiles marked "generic" or "genus-level" are templates until a curated profile is
          added. When the AI vision fallback identifies a fish, its confidence is the vision model's own
          estimate, not a measured accuracy.
        </li>
        <li>
          The eDNA pipeline is verified on a synthetic test library; it cannot identify real species
          until real COI reference barcodes are loaded.
        </li>
        <li>
          Open-Meteo values are model analyses and forecasts, not measurements. NOAA values are real
          in-situ observations but only where buoys or stations exist and are reporting.
        </li>
        <li>
          GBIF counts are occurrence records, which reflect sampling effort, not population size.
        </li>
        <li>
          Sightings are stored only when the user chooses to share location. All stored records are
          real identifications.
        </li>
      </ul>
    </div>
  );
}
