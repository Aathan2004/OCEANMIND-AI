import { createFileRoute } from "@tanstack/react-router";
import { motion } from "motion/react";
import {
  AlertTriangle,
  Brain,
  Camera,
  Download,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Leaf,
  MapPin,
  Gauge,
  Sparkles,
  Upload,
  ZoomIn,
} from "lucide-react";
import { useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { identifyFishServerFn } from "@/lib/identify-server";
import { downloadFishReport } from "@/lib/report-generator";

import { getOpenRouterApiKey } from "@/lib/openrouter-api";
import { HeroSplit } from "@/components/visual/Hero";
import { ModelFacts } from "@/components/visual/ModelFacts";
import { recordLocalActivity } from "@/lib/local-activity";

export const Route = createFileRoute("/fish-identification")({
  head: () => ({
    meta: [
      { title: "Fish Identification — AquaIntel AI" },
      {
        name: "description",
        content:
          "Upload or capture a fish photo and get species identification, morphology analysis, habitat maps and an export-ready report.",
      },
      { property: "og:title", content: "Fish Identification — AquaIntel AI" },
      {
        property: "og:description",
        content:
          "AI fish species recognition with confidence scores, disease and freshness checks.",
      },
    ],
  }),
  component: FishIdentification,
});

const stages = [
  "Uploading image…",
  "Analyzing fish features with EfficientNet-B0…",
  "Querying species database…",
];

export interface IdentificationResult {
  success: boolean;
  identified?: boolean;
  engine?: string;
  prediction?: {
    species_id: number;
    common_name: string;
    scientific_name: string;
    confidence: number;
  } | null;
  fish?: {
    family: string;
    genus?: string;
    description: string;
    habitat: string;
    diet: string;
    distribution: string;
    depth_range: string;
    temperature_range: string;
    salinity_range: string;
    conservation_status: string;
    lifespan?: string;
    size?: string;
    danger?: string;
    commercial?: string;
    reproduction?: string;
    migration?: string;
    behavior?: string;
    nutrition?: string;
    season?: string;
    predators?: string;
    facts?: string[];
    profile_source?: "curated" | "genus" | "generic" | "vlm";
  };
  top_candidate?: {
    species_id?: number;
    common_name: string;
    scientific_name: string;
    confidence: number;
  } | null;
  alternatives?: Array<{
    name: string;
    confidence: number;
  }>;
  message?: string;
  error?: string;
  confidence_note?: string;
  location_saved?: boolean;
  ml?: {
    available: boolean;
    error?: string | null;
    top_predictions?: Array<{
      rank: number;
      name: string;
      scientific_name: string;
      confidence: number;
    }>;
    quality?: {
      width: number;
      height: number;
      brightness: number;
      contrast: number;
      sharpness: number;
      issues: string[];
      blocking: boolean;
    } | null;
    uncertainty?: number | null;
    threshold_percent?: number;
    inference_time_seconds?: number | null;
    gradcam?: {
      method: string;
      original: string;
      heatmap: string;
      overlay: string;
      focus_area_percent: number;
    } | null;
    rejection_reason?: string | null;
    model_version?: string | null;
    supported_species?: number | null;
    fish_check?: {
      available: boolean;
      status?: string;
      verdict?: string;
      fish_probability?: number;
      imagenet_top_label?: string;
      closest_imagenet_fish?: string | null;
    } | null;
  };
  fallback?: { status: string; message: string; model: string | null };
}

const REJECTION_LABEL: Record<string, string> = {
  image_quality: "Image quality too poor",
  not_a_fish: "No fish detected",
  unsupported_species: "Fish detected, species not in model",
  low_confidence: "Below confidence threshold",
};

function getBrowserLocation(): Promise<{ latitude: number; longitude: number } | null> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
      () => resolve(null),
      { timeout: 8000, maximumAge: 600000 },
    );
  });
}

const PROFILE_LABEL: Record<string, string> = {
  curated: "Curated profile",
  genus: "Genus-level info only",
  generic: "Generic placeholder profile",
  vlm: "AI vision identification (OpenRouter)",
};

function FishIdentification() {
  const [image, setImage] = useState<string | null>(null);
  const [stage, setStage] = useState(-1);
  const [zoom, setZoom] = useState(1);
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [result, setResult] = useState<IdentificationResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [attachLocation, setAttachLocation] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const imageDataUrlRef = useRef<string | null>(null);
  const done = stage >= stages.length;

  async function handleFile(file?: File | null) {
    if (!file) return;

    setImage(URL.createObjectURL(file));
    setStage(0);
    setZoom(1);
    setShowHeatmap(false);
    setResult(null);
    setErrorMsg(null);
    imageDataUrlRef.current = null;

    // Store base64 data URL for PDF export
    const reader = new FileReader();
    reader.onload = (e) => {
      imageDataUrlRef.current = e.target?.result as string | null;
    };
    reader.readAsDataURL(file);

    const formData = new FormData();
    formData.append("image", file);

    // Add client-side API key for Vision AI fallback if available
    const apiKey = getOpenRouterApiKey();
    if (apiKey) {
      formData.append("apiKey", apiKey);
    }
    if (attachLocation) {
      const loc = await getBrowserLocation();
      if (loc) {
        formData.append("latitude", String(loc.latitude));
        formData.append("longitude", String(loc.longitude));
      }
    }

    try {
      setStage(1);
      const data: IdentificationResult = await identifyFishServerFn({ data: formData });

      setStage(2);
      if (!data.success) {
        setErrorMsg(data.error || "Failed to identify fish image.");
      }

      setResult(data);
      if (data.success && data.prediction) {
        recordLocalActivity({
          kind: "fish",
          at: new Date().toISOString(),
          species: data.prediction.common_name,
          scientific: data.prediction.scientific_name,
          confidence: data.prediction.confidence,
          identified: data.identified !== false,
          located: attachLocation,
        });
      }
      setStage(3); // Mark completed
    } catch (err: unknown) {
      console.error("Identification error:", err);
      setErrorMsg(`Connection error: ${err instanceof Error ? err.message : String(err)}`);
      setStage(3);
    }
  }

  // Display details map
  const activeFish = result?.fish;
  const activePred = result?.prediction;
  const activeTop = result?.top_candidate;

  const isIdentified = result?.identified ?? true;
  const displayCommon = isIdentified
    ? activePred?.common_name || activeTop?.common_name || "Unknown"
    : "Unconfident Identification";
  const displayScientific = isIdentified
    ? activePred?.scientific_name || activeTop?.scientific_name || "Unknown"
    : activeTop?.common_name
      ? `Low Confidence Candidate: ${activeTop.common_name}`
      : "Upload a clearer photo";
  const displayConfidence = activePred?.confidence ?? activeTop?.confidence;

  const displayDetails = [
    ["Scientific Name", displayScientific],
    ["Common Name", displayCommon],
    ["Family", activeFish?.family || "Unknown"],
    ["Habitat", activeFish?.habitat || "Unknown"],
    ["Diet", activeFish?.diet || "Unknown"],
    ["Average Lifespan", activeFish?.lifespan || "Unknown"],
    ["Average Size", activeFish?.size || "Unknown"],
    ["Danger Level", activeFish?.danger || "Unknown"],
    ["Commercial Value", activeFish?.commercial || "Unknown"],
    ["IUCN Status", activeFish?.conservation_status || "Unknown"],
    ["Distribution", activeFish?.distribution || "Unknown"],
    ["Reproduction", activeFish?.reproduction || "Unknown"],
    ["Migration Pattern", activeFish?.migration || "Unknown"],
    ["Behavior", activeFish?.behavior || "Unknown"],
    ["Nutrition", activeFish?.nutrition || "Unknown"],
    ["Fishing Season", activeFish?.season || "Unknown"],
    ["Predators", activeFish?.predators || "Unknown"],
  ].filter(([, v]) => v && v !== "Unknown" && v !== "Not provided");

  const factsList = activeFish?.facts || [];

  // Top-5 from the EfficientNet-B0 model (or the engine's alternatives)
  const topFive =
    result?.ml?.top_predictions && result.ml.top_predictions.length > 0
      ? result.ml.top_predictions.map((t) => ({
          name: t.name,
          scientific: t.scientific_name,
          probability: t.confidence,
          rank: t.rank,
        }))
      : (result?.alternatives || []).map((alt, k) => ({
          name: alt.name.replace(/_/g, " "),
          scientific: "",
          probability: alt.confidence,
          rank: k + 2,
        }));
  const gradcam = result?.ml?.gradcam ?? null;
  const quality = result?.ml?.quality ?? null;

  const handleDownloadPDF = () => {
    window.print();
  };

  const handleDownloadCSV = () => {
    if (!result) return;
    const csvContent = [
      ["Metric", "Value"],
      ...displayDetails.map(([key, val]) => [key, `"${String(val).replace(/"/g, '""')}"`]),
    ]
      .map((e) => e.join(","))
      .join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${displayCommon.replace(/\s+/g, "_")}_Report.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleDownloadExcel = () => {
    if (!result) return;
    const tsvContent = [["Metric", "Value"], ...displayDetails].map((e) => e.join("\t")).join("\n");
    const blob = new Blob([tsvContent], { type: "application/vnd.ms-excel" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${displayCommon.replace(/\s+/g, "_")}_Report.xls`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleDownloadImage = () => {
    if (!image) return;
    const link = document.createElement("a");
    link.href = image;
    link.download = `fish_image_${Date.now()}.jpg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="pb-24">
      {!image ? (
        <HeroSplit
          photo="shoal"
          title="Fish identification"
          lede="The model returns its five most likely species and a Grad-CAM map showing which parts of the photograph drove the answer."
        >
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            handleFile(e.dataTransfer.files?.[0]);
          }}
          className="glass-panel relative grid place-items-center rounded-[1.75rem] border-dashed px-6 py-16 text-center lg:py-20"
        >
          <span className="grid size-16 place-items-center rounded-2xl bg-[image:var(--gradient-ocean)] text-primary-foreground">
            <Upload className="size-7" />
          </span>
          <p className="mt-6 font-display text-3xl">Drop a fish photograph here</p>
          <p className="mt-2 text-sm text-muted-foreground">JPG, PNG or WEBP, up to 10 MB. A clear side view works best.</p>
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <Button variant="ocean" onClick={() => inputRef.current?.click()}>
              <Upload className="size-4" /> Choose a photo
            </Button>
            <Button variant="glass" onClick={() => inputRef.current?.click()}>
              <Camera className="size-4" /> Use camera
            </Button>
          </div>
          <label className="mt-6 flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={attachLocation}
              onChange={(e) => setAttachLocation(e.target.checked)}
              className="size-4 accent-cyan-400"
            />
            <MapPin className="size-4" /> Attach my location to this identification (for the
            Sightings Map)
          </label>
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => handleFile(e.target.files?.[0])}
          />
        </motion.div>
          <ModelFacts className="mt-8 px-1" />
        </HeroSplit>
      ) : (
        <div className="mx-auto max-w-7xl px-4 pt-10">
          <h1 className="display-lg">Fish identification</h1>
        </div>
      )}
      <div className="mx-auto max-w-7xl px-4">

      {image && !done && (
        <div className="glass mt-8 rounded-[2rem] p-8">
          <div className="flex items-center gap-3">
            <Sparkles className="size-5 animate-pulse-glow text-ocean-cyan" />
            <p className="font-display text-lg">{stages[Math.min(stage, stages.length - 1)]}</p>
          </div>
          <Progress value={((stage + 1) / stages.length) * 100} className="mt-6" />
          <div className="mt-8 grid gap-4 sm:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-28 rounded-2xl" />
            ))}
          </div>
        </div>
      )}

      {image && done && (
        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          <div className="space-y-6">
            <div className="glass overflow-hidden rounded-[2rem] p-3">
              <div className="overflow-hidden rounded-[1.5rem]">
                {showHeatmap && gradcam ? (
                  <div className="grid grid-cols-2 gap-2 p-1">
                    <figure>
                      <img
                        src={gradcam.original}
                        alt="Model input (224x224)"
                        className="w-full rounded-xl"
                      />
                      <figcaption className="mt-1 text-center text-xs text-muted-foreground">
                        Model input (224×224)
                      </figcaption>
                    </figure>
                    <figure>
                      <img
                        src={gradcam.overlay}
                        alt="Grad-CAM heatmap overlay"
                        className="w-full rounded-xl"
                      />
                      <figcaption className="mt-1 text-center text-xs text-muted-foreground">
                        Grad-CAM: red = most important
                      </figcaption>
                    </figure>
                  </div>
                ) : (
                  <img
                    src={image}
                    alt="Uploaded fish"
                    loading="lazy"
                    className="w-full transition-transform duration-500"
                    style={{ transform: `scale(${zoom})` }}
                  />
                )}
              </div>
              <div className="flex flex-wrap gap-2 p-3">
                <Button
                  variant="glass"
                  size="sm"
                  onClick={() => setZoom((z) => (z >= 1.8 ? 1 : z + 0.4))}
                >
                  <ZoomIn className="size-4" /> Zoom {zoom.toFixed(1)}x
                </Button>
                <Button
                  variant={showHeatmap ? "ocean" : "glass"}
                  size="sm"
                  disabled={!gradcam}
                  onClick={() => setShowHeatmap((v) => !v)}
                  title={
                    gradcam
                      ? "Show the real Grad-CAM computed by the model"
                      : "Grad-CAM is only available when the EfficientNet-B0 service analysed the image"
                  }
                >
                  <Brain className="size-4" /> {showHeatmap ? "Hide Grad-CAM" : "Show Grad-CAM"}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setImage(null);
                    setResult(null);
                    setErrorMsg(null);
                    setShowHeatmap(false);
                  }}
                >
                  New scan
                </Button>
              </div>
            </div>

            {/* Low Confidence or Error Alert Banner */}
            {(result?.identified === false || errorMsg) && (
              <div className="glass rounded-[2rem] border-amber-500/30 p-6 text-amber-200 bg-amber-950/20">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="size-6 shrink-0 text-amber-400 mt-0.5" />
                  <div>
                    <h4 className="font-semibold text-amber-300">
                      {errorMsg ? "Identification Error" : "Low Identification Confidence"}
                    </h4>
                    <p className="mt-1 text-sm text-amber-200/90">
                      {errorMsg ||
                        result?.message ||
                        "Unable to confidently identify this fish. Please upload a clearer image."}
                    </p>
                  </div>
                </div>
              </div>
            )}

            <div className="glass rounded-[2rem] p-6">
              <h3 className="font-semibold">
                Top-5 Predictions {result?.ml?.top_predictions?.length ? "(EfficientNet-B0)" : ""}
              </h3>
              {topFive.length === 0 ? (
                <p className="mt-4 text-sm text-muted-foreground">
                  No ranked predictions for this image.
                </p>
              ) : (
                <div className="mt-5 space-y-4">
                  {topFive.map((s) => (
                    <div key={`${s.rank}-${s.name}`}>
                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="min-w-0 truncate">
                          <span className="mr-2 text-muted-foreground">#{s.rank}</span>
                          {s.name}{" "}
                          {s.scientific && (
                            <em className="text-muted-foreground">{s.scientific}</em>
                          )}
                        </span>
                        <span className="shrink-0 tabular-nums text-muted-foreground">
                          {s.probability}%
                        </span>
                      </div>
                      <Progress value={s.probability} className="mt-2" />
                    </div>
                  ))}
                </div>
              )}
              {result?.ml?.threshold_percent !== undefined && (
                <p className="mt-4 text-xs text-muted-foreground">
                  A result is accepted only when the top confidence is at least{" "}
                  {result.ml.threshold_percent}%. Below that the image is rejected or sent to the
                  vision fallback.
                </p>
              )}
            </div>
          </div>

          <div className="space-y-6">
            <div className="glass rounded-[2rem] p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-2xl font-bold">{displayCommon}</h2>
                  <p className="italic text-muted-foreground">{displayScientific}</p>
                  {result?.engine && (
                    <p className="mt-1 text-xs text-ocean-cyan font-medium">
                      ⚡ Engine: {result.engine}
                    </p>
                  )}
                  {activeFish?.profile_source && (
                    <Badge
                      variant="outline"
                      className={
                        activeFish.profile_source === "curated" || activeFish.profile_source === "vlm"
                          ? "mt-2 border-emerald-400/50 text-emerald-300"
                          : "mt-2 border-amber-400/50 text-amber-300"
                      }
                    >
                      {PROFILE_LABEL[activeFish.profile_source]}
                    </Badge>
                  )}
                  {result?.confidence_note && (
                    <p className="mt-1 text-xs text-amber-300/90">{result.confidence_note}</p>
                  )}
                </div>
                {displayConfidence !== undefined && (
                  <Badge className="bg-[image:var(--gradient-ocean)] text-primary-foreground">
                    {displayConfidence}% confidence
                  </Badge>
                )}
              </div>

              {result?.identified === false ? (
                <div className="mt-6 space-y-3 text-sm">
                  <p className="text-muted-foreground">
                    No species is shown because neither engine was confident enough. AquaIntel does
                    not guess.
                  </p>
                  {result.ml?.rejection_reason && (
                    <Badge variant="outline" className="border-amber-400/50 text-amber-300">
                      {REJECTION_LABEL[result.ml.rejection_reason] ?? result.ml.rejection_reason}
                    </Badge>
                  )}
                  {result.fallback && result.fallback.status !== "skipped" && (
                    <p className="text-xs text-muted-foreground">
                      AI fallback: {result.fallback.message}
                    </p>
                  )}
                </div>
              ) : (
                <dl className="mt-6 grid gap-x-6 gap-y-4 sm:grid-cols-2">
                  {displayDetails.map(([label, val]) => (
                    <div key={label}>
                      <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                        {label}
                      </dt>
                      <dd className="mt-1 text-sm">{String(val || "N/A")}</dd>
                    </div>
                  ))}
                </dl>
              )}

              <h4 className="mt-7 text-sm font-semibold">Interesting facts</h4>
              <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
                {factsList.map((f) => (
                  <li key={f} className="flex gap-2">
                    <span className="mt-2 size-1.5 shrink-0 rounded-full bg-ocean-teal" />
                    {f}
                  </li>
                ))}
              </ul>
            </div>

            <Tabs defaultValue="diagnostics" className="glass rounded-[2rem] p-6">
              <TabsList>
                <TabsTrigger value="diagnostics">Model Diagnostics</TabsTrigger>
                <TabsTrigger value="conservation">Conservation</TabsTrigger>
              </TabsList>
              <TabsContent value="diagnostics" className="pt-5 text-sm">
                {result?.ml?.available ? (
                  <dl className="grid grid-cols-2 gap-x-6 gap-y-3">
                    <div>
                      <dt className="text-xs uppercase text-muted-foreground">Result source</dt>
                      <dd>{result.engine ?? "—"}</dd>
                    </div>
                    <div>
                      <dt className="text-xs uppercase text-muted-foreground">Model version</dt>
                      <dd>
                        {result.ml.model_version ?? "—"} · {result.ml.supported_species ?? "—"}{" "}
                        species
                      </dd>
                    </div>
                    {result.ml.rejection_reason && (
                      <div>
                        <dt className="text-xs uppercase text-muted-foreground">
                          Rejection reason
                        </dt>
                        <dd className="text-amber-300">
                          {REJECTION_LABEL[result.ml.rejection_reason] ??
                            result.ml.rejection_reason}
                        </dd>
                      </div>
                    )}
                    <div>
                      <dt className="text-xs uppercase text-muted-foreground">
                        Fish check (ImageNet)
                      </dt>
                      <dd>
                        {result.ml.fish_check?.available
                          ? `${result.ml.fish_check.verdict} · fish ${((result.ml.fish_check.fish_probability ?? 0) * 100).toFixed(1)}% · "${result.ml.fish_check.imagenet_top_label}"`
                          : `unavailable (${result.ml.fish_check?.status ?? "not loaded"})`}
                      </dd>
                    </div>
                    {result.fallback && (
                      <div className="col-span-2">
                        <dt className="text-xs uppercase text-muted-foreground">
                          AI vision fallback
                        </dt>
                        <dd>
                          <span className="font-mono text-xs">{result.fallback.status}</span> —{" "}
                          {result.fallback.message}
                        </dd>
                      </div>
                    )}
                    <div>
                      <dt className="text-xs uppercase text-muted-foreground">
                        Inference time (CPU)
                      </dt>
                      <dd>{result.ml.inference_time_seconds ?? "—"} s</dd>
                    </div>
                    <div>
                      <dt className="text-xs uppercase text-muted-foreground">
                        Uncertainty (entropy)
                      </dt>
                      <dd>
                        {result.ml.uncertainty !== null && result.ml.uncertainty !== undefined
                          ? `${(result.ml.uncertainty * 100).toFixed(1)}%`
                          : "—"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs uppercase text-muted-foreground">Image size</dt>
                      <dd>{quality ? `${quality.width}×${quality.height}px` : "—"}</dd>
                    </div>
                    <div>
                      <dt className="text-xs uppercase text-muted-foreground">Sharpness</dt>
                      <dd>{quality?.sharpness ?? "—"}</dd>
                    </div>
                    <div>
                      <dt className="text-xs uppercase text-muted-foreground">
                        Brightness (0–255)
                      </dt>
                      <dd>{quality?.brightness ?? "—"}</dd>
                    </div>
                    <div>
                      <dt className="text-xs uppercase text-muted-foreground">
                        Grad-CAM focus area
                      </dt>
                      <dd>{gradcam ? `${gradcam.focus_area_percent}% of image` : "—"}</dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-xs uppercase text-muted-foreground">
                        Image quality notes
                      </dt>
                      <dd className="mt-1">
                        {quality && quality.issues.length > 0
                          ? quality.issues.join(" ")
                          : "No problems detected."}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <p className="flex items-start gap-2 text-amber-200/90">
                    <Gauge className="mt-0.5 size-4 shrink-0" />
                    {result?.ml?.error || "The EfficientNet-B0 service did not analyse this image."}
                  </p>
                )}
              </TabsContent>
              <TabsContent value="conservation" className="pt-5 text-sm">
                <p className="flex items-center gap-2 font-medium">
                  <Leaf className="size-4 text-sea-green" /> Status:{" "}
                  {activeFish?.conservation_status || "Not assessed in local database"}
                </p>
                <p className="mt-3 text-muted-foreground">
                  Distribution: {activeFish?.distribution || "Not available"}. Always confirm
                  conservation status on the IUCN Red List (iucnredlist.org).
                </p>
              </TabsContent>
            </Tabs>

            <div className="glass flex flex-wrap gap-2 rounded-[2rem] p-6">
              <Button
                variant="ocean"
                size="sm"
                onClick={() => result && downloadFishReport(result, imageDataUrlRef.current)}
                disabled={!result}
              >
                <Download className="size-4" /> PDF report
              </Button>
              <Button variant="glass" size="sm" onClick={handleDownloadCSV}>
                <FileSpreadsheet className="size-4" /> CSV
              </Button>
              <Button variant="glass" size="sm" onClick={handleDownloadExcel}>
                <FileSpreadsheet className="size-4" /> Excel
              </Button>
              <Button variant="ghost" size="sm" onClick={handleDownloadImage}>
                <ImageIcon className="size-4" /> Image summary
              </Button>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
