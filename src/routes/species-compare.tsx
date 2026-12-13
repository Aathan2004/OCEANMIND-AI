import { createFileRoute } from "@tanstack/react-router";
import { motion } from "motion/react";
import {
  AlertTriangle,
  Camera,
  ArrowLeftRight,
  Leaf,
  Loader2,
  ShieldAlert,
  Sparkles,
  Upload,
} from "lucide-react";
import { useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { identifyFishServerFn } from "@/lib/identify-server";

export const Route = createFileRoute("/species-compare")({
  head: () => ({
    meta: [
      { title: "Species Comparison — AquaIntel AI" },
      {
        name: "description",
        content:
          "Upload two fish images for side-by-side species comparison of morphology, habitat, conservation status and more.",
      },
      { property: "og:title", content: "Species Comparison — AquaIntel AI" },
      {
        property: "og:description",
        content: "Side-by-side AI fish species analysis and comparison.",
      },
    ],
  }),
  component: SpeciesCompare,
});

interface FishResult {
  image: string;
  loading: boolean;
  done: boolean;
  error: string;
  commonName: string;
  scientificName: string;
  confidence: number;
  family: string;
  habitat: string;
  diet: string;
  lifespan: string;
  size: string;
  danger: string;
  commercial: string;
  iucn: string;
  distribution: string;
  reproduction: string;
  migration: string;
  behavior: string;
  engine: string;
  facts: string[];
}

const defaultResult = (): FishResult => ({
  image: "",
  loading: false,
  done: false,
  error: "",
  commonName: "—",
  scientificName: "—",
  confidence: 0,
  family: "—",
  habitat: "—",
  diet: "—",
  lifespan: "—",
  size: "—",
  danger: "—",
  commercial: "—",
  iucn: "—",
  distribution: "—",
  reproduction: "—",
  migration: "—",
  behavior: "—",
  engine: "—",
  facts: [],
});

function iucnColor(status: string) {
  const s = status.toLowerCase();
  if (s.includes("least")) return "text-sea-green";
  if (s.includes("near")) return "text-emerald-400";
  if (s.includes("vulnerable")) return "text-orange-400";
  if (s.includes("endangered") && !s.includes("critically")) return "text-red-400";
  if (s.includes("critically")) return "text-red-600";
  return "text-muted-foreground";
}

const COMPARE_ROWS: Array<{ key: keyof FishResult; label: string }> = [
  { key: "family", label: "Family" },
  { key: "habitat", label: "Habitat" },
  { key: "diet", label: "Diet" },
  { key: "lifespan", label: "Avg Lifespan" },
  { key: "size", label: "Avg Size" },
  { key: "danger", label: "Danger Level" },
  { key: "commercial", label: "Commercial Value" },
  { key: "iucn", label: "IUCN Status" },
  { key: "distribution", label: "Distribution" },
  { key: "reproduction", label: "Reproduction" },
  { key: "migration", label: "Migration" },
  { key: "behavior", label: "Behavior" },
];

function FishUploadSlot({
  slotLabel,
  result,
  onFile,
}: {
  slotLabel: string;
  result: FishResult;
  onFile: (file: File) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="space-y-4">
      <p className="text-sm font-semibold text-ocean-cyan">{slotLabel}</p>

      {!result.image && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const file = e.dataTransfer.files?.[0];
            if (file) onFile(file);
          }}
          className="glass grid place-items-center rounded-2xl border-dashed px-4 py-14 text-center"
        >
          <span className="grid size-12 place-items-center rounded-xl bg-[image:var(--gradient-ocean)] text-primary-foreground">
            <Upload className="size-5" />
          </span>
          <p className="mt-4 text-sm font-semibold">{slotLabel}</p>
          <p className="mt-1 text-xs text-muted-foreground">Drop image or click Upload</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Button variant="ocean" size="sm" onClick={() => inputRef.current?.click()}>
              <Upload className="size-3.5" /> Upload
            </Button>
            <Button variant="glass" size="sm" onClick={() => inputRef.current?.click()}>
              <Camera className="size-3.5" /> Camera
            </Button>
          </div>
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onFile(file);
            }}
          />
        </motion.div>
      )}

      {result.image && result.loading && (
        <div className="glass rounded-2xl p-6">
          <img src={result.image} alt="" className="mb-4 w-full rounded-xl object-cover max-h-48" />
          <div className="flex items-center gap-2 text-muted-foreground">
            <Sparkles className="size-4 animate-pulse-glow text-ocean-cyan" />
            <span className="text-sm">Analyzing with AI…</span>
          </div>
          <Progress value={60} className="mt-3" />
          <div className="mt-4 space-y-2">
            {[0, 1, 2].map((i) => <Skeleton key={i} className="h-5 rounded-lg" />)}
          </div>
        </div>
      )}

      {result.image && result.done && (
        <div className="space-y-3">
          <div className="glass overflow-hidden rounded-2xl">
            <img
              src={result.image}
              alt={result.commonName}
              className="w-full object-cover max-h-52"
              loading="lazy"
            />
          </div>

          {result.error && result.error !== "" && (
            <div className="glass rounded-xl border-amber-500/30 bg-amber-950/20 p-4">
              <div className="flex gap-2">
                <AlertTriangle className="size-4 text-amber-400 shrink-0 mt-0.5" />
                <p className="text-xs text-amber-300">{result.error}</p>
              </div>
            </div>
          )}

          <div className="glass rounded-2xl p-4">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div>
                <h3 className="text-lg font-bold">{result.commonName}</h3>
                <p className="text-sm italic text-muted-foreground">{result.scientificName}</p>
                {result.engine !== "—" && (
                  <p className="mt-1 text-xs text-ocean-cyan">⚡ {result.engine}</p>
                )}
              </div>
              <Badge className="bg-[image:var(--gradient-ocean)] text-primary-foreground">
                {result.confidence}%
              </Badge>
            </div>
          </div>

          {result.facts.length > 0 && (
            <div className="glass rounded-xl p-4">
              <p className="mb-2 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Facts</p>
              <ul className="space-y-1.5">
                {result.facts.map((f, i) => (
                  <li key={i} className="flex gap-2 text-xs text-muted-foreground">
                    <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-ocean-teal" />
                    {f}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function SpeciesCompare() {
  const [fishA, setFishA] = useState<FishResult>(defaultResult());
  const [fishB, setFishB] = useState<FishResult>(defaultResult());

  async function identifyFish(
    file: File,
    setResult: React.Dispatch<React.SetStateAction<FishResult>>,
  ) {
    setResult((prev) => ({
      ...prev,
      image: URL.createObjectURL(file),
      loading: true,
      done: false,
      error: "",
    }));

    const formData = new FormData();
    formData.append("image", file);

    try {
      const data = await identifyFishServerFn({ data: formData });
      const pred = data.prediction;
      const fish = data.fish;
      const top = data.top_candidate;

      setResult({
        image: URL.createObjectURL(file),
        loading: false,
        done: true,
        error: data.identified === false ? (data.message || "Low confidence result.") : "",
        commonName: pred?.common_name || top?.common_name || "Unknown",
        scientificName: pred?.scientific_name || top?.scientific_name || "Unknown",
        confidence: pred?.confidence ?? top?.confidence ?? 0,
        family: fish?.family || "—",
        habitat: fish?.habitat || "—",
        diet: fish?.diet || "—",
        lifespan: fish?.lifespan || "—",
        size: fish?.size || "—",
        danger: fish?.danger || "—",
        commercial: fish?.commercial || "—",
        iucn: fish?.conservation_status || "—",
        distribution: fish?.distribution || "—",
        reproduction: fish?.reproduction || "—",
        migration: fish?.migration || "—",
        behavior: fish?.behavior || "—",
        engine: (data as any).engine || "AquaIntel AI",
        facts: fish?.facts || [],
      });
    } catch (err: any) {
      setResult((prev) => ({
        ...prev,
        loading: false,
        done: true,
        error: `Error: ${err?.message || err}`,
        commonName: "Error",
        scientificName: "—",
      }));
    }
  }

  const bothDone = fishA.done && fishB.done;

  return (
    <div className="mx-auto max-w-7xl px-4 pt-12 pb-16">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold sm:text-4xl">Species Comparison</h1>
          <p className="mt-3 max-w-xl text-muted-foreground">
            Upload two fish images for a side-by-side AI analysis and species attribute comparison.
          </p>
        </div>
        <Badge className="bg-ocean-cyan/20 text-ocean-cyan">
          <ArrowLeftRight className="size-3 mr-1" /> Dual Analysis
        </Badge>
      </div>

      {/* Upload slots */}
      <div className="mt-8 grid gap-6 md:grid-cols-2">
        <FishUploadSlot
          slotLabel="Fish A"
          result={fishA}
          onFile={(file) => identifyFish(file, setFishA)}
        />
        <FishUploadSlot
          slotLabel="Fish B"
          result={fishB}
          onFile={(file) => identifyFish(file, setFishB)}
        />
      </div>

      {/* Comparison table */}
      {bothDone && (
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="glass mt-10 rounded-[2rem] p-6"
        >
          <h2 className="mb-6 flex items-center gap-2 text-lg font-semibold">
            <ArrowLeftRight className="size-5 text-ocean-cyan" />
            Side-by-Side Attribute Comparison
          </h2>

          {/* Header row */}
          <div className="mb-3 grid grid-cols-[140px_1fr_1fr] gap-4">
            <div />
            <div className="glass rounded-xl px-3 py-2 text-center">
              <p className="text-sm font-bold">{fishA.commonName}</p>
              <p className="text-xs italic text-muted-foreground">{fishA.scientificName}</p>
              <Badge className="mt-1 bg-[image:var(--gradient-ocean)] text-xs text-primary-foreground">
                {fishA.confidence}%
              </Badge>
            </div>
            <div className="glass rounded-xl px-3 py-2 text-center">
              <p className="text-sm font-bold">{fishB.commonName}</p>
              <p className="text-xs italic text-muted-foreground">{fishB.scientificName}</p>
              <Badge className="mt-1 bg-[image:var(--gradient-ocean)] text-xs text-primary-foreground">
                {fishB.confidence}%
              </Badge>
            </div>
          </div>

          {/* Attribute rows */}
          <div className="divide-y divide-border/40">
            {COMPARE_ROWS.map(({ key, label }) => {
              const valA = String(fishA[key]);
              const valB = String(fishB[key]);
              const same = valA === valB && valA !== "—";
              return (
                <div key={key} className="grid grid-cols-[140px_1fr_1fr] gap-4 py-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground self-center">
                    {label}
                  </p>
                  <p className={`text-sm ${key === "iucn" ? iucnColor(valA) : "text-foreground/90"}`}>
                    {valA}
                  </p>
                  <p
                    className={`text-sm ${same ? "text-sea-green" : ""} ${key === "iucn" ? iucnColor(valB) : "text-foreground/90"}`}
                  >
                    {valB}
                    {same && (
                      <span className="ml-1.5 text-[10px] text-sea-green opacity-70">(same)</span>
                    )}
                  </p>
                </div>
              );
            })}
          </div>

          {/* Confidence comparison bar */}
          <div className="mt-6 rounded-xl border border-border/40 bg-secondary/20 p-4">
            <p className="mb-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Confidence Score</p>
            <div className="space-y-3">
              {[
                { label: fishA.commonName, value: fishA.confidence },
                { label: fishB.commonName, value: fishB.confidence },
              ].map((item) => (
                <div key={item.label} className="flex items-center gap-3">
                  <p className="w-32 truncate text-sm text-foreground">{item.label}</p>
                  <Progress value={item.value} className="flex-1" />
                  <span className="w-12 text-right text-sm font-bold text-ocean-cyan">{item.value}%</span>
                </div>
              ))}
            </div>
          </div>

          {/* Conservation comparison */}
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {[fishA, fishB].map((fish, idx) => (
              <div key={idx} className="glass flex items-start gap-3 rounded-xl p-4">
                {fish.iucn.toLowerCase().includes("least") ? (
                  <Leaf className="size-5 shrink-0 text-sea-green mt-0.5" />
                ) : (
                  <ShieldAlert className="size-5 shrink-0 text-orange-400 mt-0.5" />
                )}
                <div>
                  <p className="text-sm font-semibold">{fish.commonName}</p>
                  <p className={`text-sm font-medium ${iucnColor(fish.iucn)}`}>IUCN: {fish.iucn}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{fish.distribution}</p>
                </div>
              </div>
            ))}
          </div>
        </motion.div>
      )}

      {/* Loading indicator while one is still being identified */}
      {(fishA.loading || fishB.loading) && (
        <div className="mt-8 flex items-center justify-center gap-2 text-muted-foreground">
          <Loader2 className="size-5 animate-spin text-ocean-cyan" />
          <span className="text-sm">Identifying species…</span>
        </div>
      )}
    </div>
  );
}
