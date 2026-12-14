import { createFileRoute } from "@tanstack/react-router";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  MapPin,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { GradCamViewer } from "@/components/fish/GradCamViewer";
import { SpeciesProfileCard } from "@/components/fish/SpeciesProfileCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HeroSplit } from "@/components/visual/Hero";
import { ModelFacts } from "@/components/visual/ModelFacts";
import { identifyFishServerFn } from "@/lib/identify-server";
import { recordLocalActivity } from "@/lib/local-activity";
import {
  clearLocalIdentifications,
  deleteLocalIdentification,
  getLocalIdentifications,
  makeThumbnail,
  saveLocalIdentification,
  type LocalIdentification,
} from "@/lib/local-identifications";
import type { SpeciesProfile } from "@/lib/species-profile-server";
import { modelEvaluationServerFn } from "@/lib/status-server";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/fish-identification")({
  head: () => ({
    meta: [
      { title: "Fish Identification — AquaIntel" },
      {
        name: "description",
        content:
          "Upload a fish photograph: an EfficientNet-B0 model trained on 215 species returns its Top-5 predictions with a Grad-CAM explanation and a PDF report.",
      },
      { property: "og:title", content: "Fish Identification — AquaIntel" },
      {
        property: "og:description",
        content:
          "Top-5 fish species predictions with Grad-CAM explanations and published species profiles.",
      },
    ],
  }),
  component: FishIdentification,
});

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

const ACCEPT = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 10 * 1024 * 1024;

const REJECTION: Record<string, { title: string; body: string; tips: string[] }> = {
  image_quality: {
    title: "The photo is too poor for a reliable answer",
    body: "The model service checked brightness, contrast and sharpness before classifying and the image failed those checks.",
    tips: [
      "Use a sharper, well-lit photo",
      "Fill most of the frame with the fish",
      "Avoid heavy motion blur or glare",
    ],
  },
  not_a_fish: {
    title: "No fish was found in this photo",
    body: "A general image check ran before the fish model and did not find a fish, so no species is given.",
    tips: [
      "Upload a photo where a fish is clearly visible",
      "Crop out people, boats or packaging around the fish",
    ],
  },
  unsupported_species: {
    title: "This fish may not be one of the 215 species the model knows",
    body: "The image looks like a fish, but the model's answer did not match any of its trained species well enough to be accepted.",
    tips: [
      "Check the Top-5 list below as candidates only",
      "Compare with a field guide or an expert",
    ],
  },
  service_unavailable: {
    title: "The fish model service didn't respond",
    body: "No identification was made. The free model server may be restarting or waking up; this is not a judgement about your photo.",
    tips: [
      "Wait about 30 seconds and try again",
      "Your photo is still loaded, so you don't need to choose it again",
    ],
  },
  low_confidence: {
    title: "The model is not confident enough to name a species",
    body: "The highest confidence was below the acceptance threshold, so the result is withheld rather than guessed.",
    tips: [
      "Try a clear side view of the whole fish",
      "Treat the candidates below as possibilities, not an answer",
    ],
  },
};

type Phase = "empty" | "ready" | "running" | "done";

function fmtBytes(n: number) {
  return n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`;
}

function readDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

function decodable(src: string): Promise<{ w: number; h: number } | null> {
  return new Promise((resolve) => {
    const im = new Image();
    im.onload = () => resolve({ w: im.naturalWidth, h: im.naturalHeight });
    im.onerror = () => resolve(null);
    im.src = src;
  });
}

function FishIdentification() {
  const [phase, setPhase] = useState<Phase>("empty");
  const [file, setFile] = useState<{
    name: string;
    size: number;
    type: string;
    w: number;
    h: number;
  } | null>(null);
  const [image, setImage] = useState<string | null>(null);
  const [inputError, setInputError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [attachLocation, setAttachLocation] = useState(false);
  const [result, setResult] = useState<IdentificationResult | null>(null);
  const [analysedAt, setAnalysedAt] = useState<string>("");
  const [elapsed, setElapsed] = useState(0);
  const [history, setHistory] = useState<LocalIdentification[]>([]);
  const [revisit, setRevisit] = useState<LocalIdentification | null>(null);
  const [evaluation, setEvaluation] = useState<
    Awaited<ReturnType<typeof modelEvaluationServerFn>> | undefined
  >(undefined);
  const [pdfBusy, setPdfBusy] = useState(false);
  const fileRef = useRef<File | null>(null);
  const profileRef = useRef<SpeciesProfile | null>(null);
  const browseRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setHistory(getLocalIdentifications());
    modelEvaluationServerFn()
      .then(setEvaluation)
      .catch(() => setEvaluation(null));
  }, []);

  useEffect(() => {
    if (phase !== "running") return;
    const t0 = Date.now();
    const id = window.setInterval(() => setElapsed(Math.round((Date.now() - t0) / 1000)), 500);
    return () => window.clearInterval(id);
  }, [phase]);

  async function choose(f?: File | null) {
    if (!f) return;
    setInputError(null);
    if (f.type && !ACCEPT.includes(f.type)) {
      setInputError(`${f.name} is a ${f.type || "unknown"} file. Choose a JPG, PNG or WEBP photo.`);
      return;
    }
    if (f.size > MAX_BYTES) {
      setInputError(
        `${f.name} is ${fmtBytes(f.size)}. The limit is 10 MB; export a smaller copy and try again.`,
      );
      return;
    }
    const src = await readDataUrl(f);
    const dims = await decodable(src);
    if (!dims) {
      setInputError(
        `${f.name} could not be opened as an image. It may be damaged or in an unsupported format.`,
      );
      return;
    }
    fileRef.current = f;
    setImage(src);
    setFile({ name: f.name, size: f.size, type: f.type || "image", w: dims.w, h: dims.h });
    setResult(null);
    setRevisit(null);
    setPhase("ready");
  }

  function reset() {
    fileRef.current = null;
    profileRef.current = null;
    setImage(null);
    setFile(null);
    setResult(null);
    setRevisit(null);
    setInputError(null);
    setPhase("empty");
  }

  async function identify() {
    const f = fileRef.current;
    if (!f) return;
    setPhase("running");
    setElapsed(0);
    setResult(null);
    profileRef.current = null;
    const fd = new FormData();
    fd.append("image", f);
    let loc: { latitude: number; longitude: number } | null = null;
    if (attachLocation) loc = await getBrowserLocation(); // kept in this browser only
    let data: IdentificationResult;
    try {
      data = (await identifyFishServerFn({ data: fd })) as IdentificationResult;
    } catch (err) {
      data = {
        success: false,
        error: `The request did not complete: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
    const at = new Date().toISOString();
    setAnalysedAt(at);
    setResult(data);
    setPhase("done");
    if (!data.success || isOffline(data)) return;

    const identified = data.identified !== false && !!data.prediction;
    const top5 = topFiveOf(data);
    const rec: LocalIdentification = {
      id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      at,
      identified,
      engine: data.engine ?? "",
      common_name: data.prediction?.common_name ?? data.top_candidate?.common_name ?? "",
      scientific_name:
        data.prediction?.scientific_name ?? data.top_candidate?.scientific_name ?? "",
      confidence: data.prediction?.confidence ?? data.top_candidate?.confidence ?? null,
      rejection: data.ml?.rejection_reason ?? (identified ? null : "low_confidence"),
      top5,
      result: stripImages(data),
    };
    if (loc) {
      rec.latitude = loc.latitude;
      rec.longitude = loc.longitude;
    }
    const thumb = image ? await makeThumbnail(image) : undefined;
    if (thumb) rec.thumb = thumb;
    const cam = data.ml?.gradcam?.overlay
      ? await makeThumbnail(data.ml.gradcam.overlay, 224, 0.8)
      : undefined;
    if (cam) rec.gradcam = cam;
    saveLocalIdentification(rec);
    setHistory(getLocalIdentifications());
    recordLocalActivity({
      kind: "fish",
      at,
      species: rec.common_name,
      scientific: rec.scientific_name,
      confidence: rec.confidence ?? 0,
      identified,
      located: !!loc,
    });
  }

  function open(rec: LocalIdentification) {
    setRevisit(rec);
    setResult((rec.result as IdentificationResult) ?? null);
    setImage(rec.thumb ?? null);
    setFile(null);
    fileRef.current = null;
    setAnalysedAt(rec.at);
    setPhase("done");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function removeHistory(id: string) {
    deleteLocalIdentification(id);
    setHistory(getLocalIdentifications());
    if (revisit?.id === id) reset();
  }

  const ml = result?.ml;
  const identified = !!result?.success && result.identified !== false && !!result.prediction;
  const offline = !!result && isOffline(result);
  const rejection =
    result?.success && !identified
      ? offline
        ? "service_unavailable"
        : (ml?.rejection_reason ?? "low_confidence")
      : null;
  // A ranking is only meaningful when a fish was actually classified.
  const showTop5 = !offline && rejection !== "not_a_fish" && rejection !== "image_quality";
  const top5 = result ? topFiveOf(result) : [];
  const gradcam = ml?.gradcam ?? null;
  const camOverlay = gradcam?.overlay ?? revisit?.gradcam ?? null;
  const isVlm = (result?.engine ?? "").startsWith("Vision");
  const species = identified ? result?.prediction : null;
  const curated = result?.fish?.profile_source === "curated" ? result.fish : null;

  async function downloadPdf() {
    if (!result) return;
    setPdfBusy(true);
    try {
      const { buildFishReport } = await import("@/lib/pdf-reports");
      const photo = image ? ((await makeThumbnail(image, 1400, 0.85)) ?? image) : null;
      const doc = buildFishReport({
        generatedAt: new Date(),
        analysedAt,
        image: photo,
        gradcamOverlay: camOverlay,
        identified,
        engine: result.engine ?? "-",
        commonName: species
          ? species.common_name.toLowerCase() === species.scientific_name.toLowerCase()
            ? sci(species.scientific_name)
            : species.common_name
          : "",
        scientificName: species ? sci(species.scientific_name) : "",
        confidence: species?.confidence ?? result.top_candidate?.confidence ?? null,
        rejection: rejection ? (REJECTION[rejection]?.title ?? rejection) : null,
        message: result.message ?? null,
        top5: showTop5 ? top5 : [],
        thresholdPercent: ml?.threshold_percent ?? null,
        modelVersion: ml?.model_version ?? null,
        supportedSpecies: ml?.supported_species ?? null,
        inferenceSeconds: ml?.inference_time_seconds ?? null,
        focusAreaPercent: gradcam?.focus_area_percent ?? null,
        evaluation: evaluation
          ? {
              top1: evaluation.top1,
              top5: evaluation.top5,
              macroF1: evaluation.macroF1,
              testImages: evaluation.testImages,
              architecture: evaluation.architecture,
            }
          : null,
        fallbackNote: isVlm
          ? "This result came from the AI vision fallback (a general vision-language model), not from the trained EfficientNet-B0 model. It is AI-generated and unverified."
          : null,
        taxonomy: identified ? (profileRef.current?.gbif?.classification ?? []) : [],
        taxonomySource:
          identified && profileRef.current?.gbif
            ? `GBIF Backbone Taxonomy, ${profileRef.current.gbif.url}`
            : null,
      });
      const slug = (species?.scientific_name || "not-identified")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-");
      doc.save(`aquaintel-fish-${slug}-${analysedAt.slice(0, 10)}.pdf`);
    } finally {
      setPdfBusy(false);
    }
  }

  function downloadCsv() {
    if (!result) return;
    const rows = [
      [
        "analysed_at_utc",
        "engine",
        "identified",
        "rank",
        "common_name",
        "scientific_name",
        "confidence_percent",
      ],
      ...top5.map((t) => [
        analysedAt,
        result.engine ?? "",
        String(identified),
        String(t.rank),
        t.name,
        t.scientific,
        t.confidence.toFixed(2),
      ]),
    ];
    const csv = rows
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `aquaintel-fish-top5-${analysedAt.slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  /* ----------------------------- upload ----------------------------- */
  const uploader = (
    <div className="space-y-4">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void choose(e.dataTransfer.files?.[0]);
        }}
        className={cn(
          "glass-panel relative overflow-hidden rounded-[1.75rem] border-dashed transition-colors",
          dragging &&
            "border-[var(--ocean-cyan)] bg-[color-mix(in_oklab,var(--ocean-cyan)_10%,transparent)]",
        )}
      >
        {image && phase !== "empty" ? (
          <div className="grid gap-0 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div className="relative bg-black/40">
              <img
                src={image}
                alt="Selected fish photograph"
                className="h-full max-h-[26rem] w-full object-contain"
              />
              {phase === "running" && (
                <div
                  className="scan-line pointer-events-none absolute inset-x-0 h-16"
                  aria-hidden
                />
              )}
            </div>
            <div className="flex flex-col p-5 sm:p-6">
              {file ? (
                <>
                  <p className="truncate font-medium" title={file.name}>
                    {file.name}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {file.type.replace("image/", "").toUpperCase()}, {fmtBytes(file.size)}, {file.w}{" "}
                    × {file.h} px
                  </p>
                  <p className="mt-3 flex items-center gap-1.5 text-xs text-[var(--ocean-cyan)]">
                    <CheckCircle2 className="size-3.5" /> Ready: type, size and image data checked
                  </p>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Saved result from {new Date(analysedAt).toLocaleString()} (from this browser's
                  history).
                </p>
              )}

              {phase === "running" ? (
                <div className="mt-6" role="status" aria-live="polite">
                  <p className="text-sm font-medium">
                    {elapsed < 4
                      ? "Sending the photo to the model service…"
                      : "Running EfficientNet-B0 and Grad-CAM…"}
                  </p>
                  <div className="indeterminate-bar mt-3 h-1.5 rounded-full bg-secondary" />
                  <p className="mt-2 text-xs text-muted-foreground">
                    {elapsed}s elapsed.{" "}
                    {elapsed >= 8
                      ? "The free model server sleeps when idle; the first request can take about 30 seconds."
                      : ""}
                  </p>
                </div>
              ) : (
                <div className="mt-auto flex flex-wrap gap-2 pt-6">
                  {phase === "ready" && (
                    <Button variant="ocean" onClick={() => void identify()}>
                      <Sparkles className="size-4" /> Identify species
                    </Button>
                  )}
                  <Button variant="glass" onClick={() => browseRef.current?.click()}>
                    <RefreshCw className="size-4" /> {phase === "done" ? "New photo" : "Replace"}
                  </Button>
                  <Button variant="ghost" onClick={reset}>
                    <X className="size-4" /> Remove
                  </Button>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="grid place-items-center px-6 py-14 text-center lg:py-20">
            <span className="grid size-16 place-items-center rounded-2xl bg-[image:var(--gradient-ocean)] text-primary-foreground">
              <Upload className="size-7" />
            </span>
            <p className="mt-6 font-display text-3xl">Drop a fish photograph here</p>
            <p className="mt-2 max-w-sm text-sm text-muted-foreground">
              JPG, PNG or WEBP, up to 10 MB. A clear side view of the whole fish works best.
            </p>
            <div className="mt-7 flex flex-wrap justify-center gap-3">
              <Button variant="ocean" onClick={() => browseRef.current?.click()}>
                <ImageIcon className="size-4" /> Choose a photo
              </Button>
              <Button variant="glass" onClick={() => cameraRef.current?.click()}>
                <Camera className="size-4" /> Take a photo
              </Button>
            </div>
          </div>
        )}
        <input
          ref={browseRef}
          type="file"
          accept={ACCEPT.join(",")}
          className="hidden"
          aria-label="Choose a fish photo"
          onChange={(e) => {
            void choose(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          aria-label="Take a fish photo"
          onChange={(e) => {
            void choose(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>

      {inputError && (
        <div
          role="alert"
          className="flex gap-3 rounded-2xl border border-amber-400/40 bg-amber-400/10 p-4 text-sm"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" />
          <span>{inputError}</span>
        </div>
      )}

      {phase !== "done" && (
        <label className="flex cursor-pointer items-start gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            checked={attachLocation}
            onChange={(e) => setAttachLocation(e.target.checked)}
            className="mt-0.5 size-4 accent-[var(--ocean-cyan)]"
          />
          <span>
            <MapPin className="mr-1 inline size-4" />
            Save my location with this result, in this browser only, so it appears on my Sightings
            map. It is never sent to AquaIntel's server.
          </span>
        </label>
      )}
    </div>
  );

  return (
    <div className="pb-24">
      <HeroSplit
        photo="shoal"
        title="Fish identification"
        lede="An EfficientNet-B0 model trained on 215 species returns its five most likely answers, with a Grad-CAM map of the regions that drove them."
      >
        {uploader}
        {phase !== "done" && (
          <div className="glass-panel mt-5 rounded-[1.5rem] p-5">
            <p className="text-sm font-medium">The model behind the answer</p>
            <ModelFacts className="mt-3" />
          </div>
        )}
      </HeroSplit>

      {phase === "done" && result && (
        <section
          className="mx-auto mt-8 max-w-7xl space-y-6 px-4"
          aria-label="Identification result"
        >
          {!result.success ? (
            <div role="alert" className="glass-panel rounded-[1.5rem] p-6">
              <p className="flex items-center gap-2 font-display text-2xl">
                <AlertTriangle className="size-5 text-amber-500" /> No result
              </p>
              <p className="mt-2 text-sm text-muted-foreground">
                {result.error ?? "The identification could not be completed."}
              </p>
              {fileRef.current && (
                <Button variant="ocean" className="mt-4" onClick={() => void identify()}>
                  <RefreshCw className="size-4" /> Try again
                </Button>
              )}
            </div>
          ) : (
            <>
              <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
                <article className="glass-panel rounded-[1.5rem] p-6 sm:p-7">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Badge
                      variant="outline"
                      className={
                        identified
                          ? "border-emerald-400/50 text-emerald-600 dark:text-emerald-300"
                          : "border-amber-400/50 text-amber-600 dark:text-amber-300"
                      }
                    >
                      {identified ? "Identified" : "Not identified"}
                    </Badge>
                    <Badge variant="outline">{result.engine}</Badge>
                    <span className="text-muted-foreground">
                      {new Date(analysedAt).toLocaleString()}
                    </span>
                  </div>

                  {identified && species ? (
                    <>
                      <h2
                        className={cn(
                          "mt-4 font-display text-4xl leading-tight sm:text-5xl",
                          species.common_name.toLowerCase() ===
                            species.scientific_name.toLowerCase() && "italic",
                        )}
                      >
                        {species.common_name.toLowerCase() === species.scientific_name.toLowerCase()
                          ? sci(species.scientific_name)
                          : species.common_name}
                      </h2>
                      {species.common_name.toLowerCase() !==
                        species.scientific_name.toLowerCase() && (
                        <p className="mt-1 text-lg italic text-muted-foreground">
                          {sci(species.scientific_name)}
                        </p>
                      )}
                      <dl className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3">
                        <Stat
                          label="Model confidence"
                          value={`${species.confidence.toFixed(2)}%`}
                        />
                        <Stat
                          label="Acceptance threshold"
                          value={ml?.threshold_percent != null ? `${ml.threshold_percent}%` : "—"}
                        />
                        <Stat
                          label="Inference time"
                          value={
                            ml?.inference_time_seconds != null
                              ? `${ml.inference_time_seconds}s`
                              : "—"
                          }
                        />
                      </dl>
                      <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
                        Confidence is the model's own score for this photo, not a probability that
                        it is correct. The model's measured accuracy on held-out test images is
                        shown under Model details.
                      </p>
                    </>
                  ) : (
                    <>
                      <h2 className="mt-4 font-display text-3xl leading-tight sm:text-4xl">
                        {REJECTION[rejection ?? ""]?.title ?? "No species could be confirmed"}
                      </h2>
                      <p className="mt-2 text-sm text-muted-foreground">
                        {REJECTION[rejection ?? ""]?.body ?? result.message}
                      </p>
                      {result.message && REJECTION[rejection ?? ""] && (
                        <p className="mt-2 text-xs text-muted-foreground">
                          Service note: {result.message}
                        </p>
                      )}
                      <ul className="mt-4 space-y-1.5 text-sm">
                        {(REJECTION[rejection ?? ""]?.tips ?? []).map((t) => (
                          <li key={t} className="flex gap-2">
                            <span className="text-[var(--ocean-cyan)]">•</span>
                            {t}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}

                  {isVlm && (
                    <p className="mt-4 rounded-xl border border-amber-400/40 bg-amber-400/10 p-3 text-xs">
                      This answer came from the AI vision fallback, a general vision-language model,
                      not from AquaIntel's trained EfficientNet-B0. It is AI-generated and
                      unverified.
                    </p>
                  )}

                  <div className="mt-6 flex flex-wrap gap-2 border-t border-border pt-5">
                    {offline ? (
                      fileRef.current && (
                        <Button variant="ocean" onClick={() => void identify()}>
                          <RefreshCw className="size-4" /> Try again
                        </Button>
                      )
                    ) : (
                      <Button variant="ocean" onClick={() => void downloadPdf()} disabled={pdfBusy}>
                        <FileText className="size-4" />{" "}
                        {pdfBusy ? "Building PDF…" : "Download PDF report"}
                      </Button>
                    )}
                    {showTop5 && top5.length > 0 && (
                      <Button variant="glass" onClick={downloadCsv}>
                        <FileSpreadsheet className="size-4" /> Top-5 as CSV
                      </Button>
                    )}
                  </div>
                </article>

                {showTop5 ? (
                  <aside className="glass-panel rounded-[1.5rem] p-6">
                    <h3 className="font-display text-2xl">Top-5 predictions</h3>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {identified
                        ? "The model's five most likely species."
                        : "What the model considered. None passed the checks, so treat these as candidates only."}
                    </p>
                    {top5.length ? (
                      <ol className="mt-5 space-y-4">
                        {top5.map((t) => (
                          <li key={t.rank}>
                            <div className="flex items-baseline justify-between gap-3 text-sm">
                              <span className="min-w-0">
                                <span className="mr-2 text-muted-foreground tabular-nums">
                                  {t.rank}
                                </span>
                                <span className="font-medium">{t.name}</span>
                                {t.scientific && t.scientific !== t.name && (
                                  <span className="ml-1.5 hidden italic text-muted-foreground sm:inline">
                                    {t.scientific}
                                  </span>
                                )}
                              </span>
                              <span className="shrink-0 tabular-nums">
                                {t.confidence.toFixed(2)}%
                              </span>
                            </div>
                            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-secondary">
                              <div
                                className={cn(
                                  "h-full rounded-full",
                                  t.rank === 1 && identified
                                    ? "bg-[var(--ocean-cyan)]"
                                    : "bg-muted-foreground/50",
                                )}
                                style={{ width: `${Math.max(1, Math.min(100, t.confidence))}%` }}
                              />
                            </div>
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <p className="mt-5 text-sm text-muted-foreground">
                        The service did not return ranked predictions for this photo.
                      </p>
                    )}
                  </aside>
                ) : (
                  <aside className="glass-panel rounded-[1.5rem] p-6">
                    <h3 className="font-display text-2xl">Top-5 predictions</h3>
                    <p className="mt-3 text-sm text-muted-foreground">
                      {offline
                        ? "No ranking: the model did not run."
                        : "No species ranking is shown because the photo did not pass the checks that come before classification."}
                    </p>
                  </aside>
                )}
              </div>

              <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
                <section className="glass-panel rounded-[1.5rem] p-6">
                  <h3 className="font-display text-2xl">Where the model looked</h3>
                  {gradcam ? (
                    <div className="mt-4">
                      <GradCamViewer
                        original={gradcam.original}
                        overlay={gradcam.overlay}
                        heatmap={gradcam.heatmap ?? null}
                        focusAreaPercent={gradcam.focus_area_percent ?? null}
                      />
                    </div>
                  ) : camOverlay ? (
                    <div className="mt-4">
                      <img
                        src={camOverlay}
                        alt="Saved Grad-CAM overlay"
                        className="mx-auto aspect-square w-full max-w-sm rounded-2xl object-cover"
                      />
                      <p className="mt-2 text-xs text-muted-foreground">
                        Saved preview from this browser's history. Grad-CAM shows model attention,
                        not biological reasoning.
                      </p>
                    </div>
                  ) : (
                    <p className="mt-3 text-sm text-muted-foreground">
                      {isVlm
                        ? "Grad-CAM is only available for the EfficientNet-B0 model, not for the AI vision fallback."
                        : "No Grad-CAM map was returned for this photo."}
                    </p>
                  )}
                </section>

                {identified && species ? (
                  <div className="space-y-6">
                    <SpeciesProfileCard
                      scientificName={sci(species.scientific_name)}
                      onLoaded={(p) => (profileRef.current = p)}
                    />
                    {curated && (curated.habitat || curated.distribution) && (
                      <section className="glass-panel rounded-[1.5rem] p-6">
                        <h3 className="font-display text-xl">AquaIntel species notes</h3>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Hand-written notes from AquaIntel's curated species list.
                        </p>
                        <dl className="mt-4 grid gap-3 sm:grid-cols-2">
                          {(
                            [
                              ["Habitat", curated.habitat],
                              ["Distribution", curated.distribution],
                              ["Depth range", curated.depth_range],
                              ["Diet", curated.diet],
                              ["IUCN status", curated.conservation_status],
                            ] as Array<[string, string | undefined]>
                          )
                            .filter(([, v]) => v && v !== "Unknown")
                            .map(([k, v]) => (
                              <div key={k}>
                                <dt className="text-xs text-muted-foreground">{k}</dt>
                                <dd className="text-sm">{v}</dd>
                              </div>
                            ))}
                        </dl>
                      </section>
                    )}
                  </div>
                ) : (
                  <Diagnostics result={result} />
                )}
              </div>

              <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
                <section className="glass-panel rounded-[1.5rem] p-6">
                  <h3 className="font-display text-2xl">Model details</h3>
                  <ModelFacts className="mt-4" />
                  <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-border pt-5 sm:grid-cols-3">
                    <Stat label="Model version" value={ml?.model_version ?? "—"} small />
                    <Stat
                      label="Supported species"
                      value={ml?.supported_species != null ? String(ml.supported_species) : "—"}
                      small
                    />
                    <Stat label="Explanation method" value={gradcam?.method ?? "—"} small />
                  </dl>
                </section>
                {identified ? <Diagnostics result={result} /> : null}
              </div>
            </>
          )}
        </section>
      )}

      <section className="mx-auto mt-10 max-w-7xl px-4" aria-label="Your identification history">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-3xl">Your identifications</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Kept only in this browser. Nobody else can see them, and clearing site data removes
              them.
            </p>
          </div>
          {history.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                clearLocalIdentifications();
                setHistory([]);
              }}
            >
              <Trash2 className="size-4" /> Clear history
            </Button>
          )}
        </div>
        {history.length === 0 ? (
          <p className="glass-panel mt-5 rounded-[1.5rem] p-6 text-sm text-muted-foreground">
            No identifications yet. Results you run here are saved in this browser so you can reopen
            them later.
          </p>
        ) : (
          <ul className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {history.map((h) => (
              <li key={h.id} className="glass-panel group relative flex gap-3 rounded-2xl p-3">
                <button
                  onClick={() => open(h)}
                  className="flex min-w-0 flex-1 gap-3 text-left"
                  aria-label={`Open result from ${new Date(h.at).toLocaleString()}`}
                >
                  {h.thumb ? (
                    <img
                      src={h.thumb}
                      alt=""
                      className="size-14 shrink-0 rounded-xl object-cover"
                    />
                  ) : (
                    <span className="grid size-14 shrink-0 place-items-center rounded-xl bg-secondary">
                      <ImageIcon className="size-5 text-muted-foreground" />
                    </span>
                  )}
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">
                      {h.identified
                        ? h.common_name.toLowerCase() === h.scientific_name.toLowerCase()
                          ? sci(h.scientific_name)
                          : h.common_name
                        : "Not identified"}
                    </span>
                    <span className="block truncate text-xs italic text-muted-foreground">
                      {h.identified
                        ? h.common_name.toLowerCase() === h.scientific_name.toLowerCase()
                          ? ""
                          : sci(h.scientific_name)
                        : (REJECTION[h.rejection ?? ""]?.title ?? "")}
                    </span>
                    <span className="mt-0.5 block text-[11px] text-muted-foreground">
                      {new Date(h.at).toLocaleDateString()}{" "}
                      {h.confidence != null && h.identified ? `· ${h.confidence.toFixed(1)}%` : ""}
                      {h.latitude != null ? " · located" : ""}
                    </span>
                  </span>
                </button>
                <button
                  onClick={() => removeHistory(h.id)}
                  className="self-start rounded-full p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
                  aria-label="Delete this saved result"
                >
                  <X className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Stat({
  label,
  value,
  small,
}: {
  label: string;
  value: string;
  small?: boolean | undefined;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("mt-1 truncate tabular-nums", small ? "text-sm" : "font-display text-2xl")}>
        {value}
      </dd>
    </div>
  );
}

function Diagnostics({ result }: { result: IdentificationResult }) {
  const q = result.ml?.quality;
  const fc = result.ml?.fish_check;
  if (!q && !fc && result.ml?.uncertainty == null) return null;
  return (
    <section className="glass-panel rounded-[1.5rem] p-6">
      <h3 className="font-display text-2xl">Checks on this photo</h3>
      <p className="mt-1 text-xs text-muted-foreground">
        Measured by the model service before and during classification.
      </p>
      <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
        {q && (
          <>
            <Stat label="Resolution" value={`${q.width} × ${q.height}`} small />
            <Stat label="Brightness" value={q.brightness.toFixed(1)} small />
            <Stat label="Contrast" value={q.contrast.toFixed(1)} small />
            <Stat label="Sharpness" value={q.sharpness.toFixed(1)} small />
          </>
        )}
        {result.ml?.uncertainty != null && (
          <Stat label="Uncertainty (entropy)" value={result.ml.uncertainty.toFixed(3)} small />
        )}
        {fc?.available && fc.fish_probability != null && (
          <Stat
            label="Fish check score"
            value={`${(fc.fish_probability * (fc.fish_probability <= 1 ? 100 : 1)).toFixed(1)}%`}
            small
          />
        )}
      </dl>
      {q?.issues && q.issues.length > 0 && (
        <ul className="mt-4 space-y-1 text-sm">
          {q.issues.map((i) => (
            <li key={i} className="flex gap-2">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-500" />
              {i}
            </li>
          ))}
        </ul>
      )}
      {fc?.available && fc.imagenet_top_label && (
        <p className="mt-4 text-xs text-muted-foreground">
          General image check: closest everyday label “{fc.imagenet_top_label}”
          {fc.closest_imagenet_fish ? `, closest fish label “${fc.closest_imagenet_fish}”` : ""}.
        </p>
      )}
    </section>
  );
}

/** Binomial convention: genus capitalised, epithet lower case (the ML labels are title-cased). */
function sci(name: string) {
  const [g, ...rest] = name.replace(/_/g, " ").trim().split(/\s+/);
  return g
    ? [g[0]!.toUpperCase() + g.slice(1).toLowerCase(), ...rest.map((w) => w.toLowerCase())].join(
        " ",
      )
    : name;
}

function isOffline(r: IdentificationResult) {
  return r.success && r.engine === "ML service offline";
}

function topFiveOf(r: IdentificationResult) {
  if (r.ml?.top_predictions?.length)
    return r.ml.top_predictions.slice(0, 5).map((t) => {
      const s = sci(t.scientific_name || t.name);
      // When the model has no separate common name, show the binomial (correctly cased) in both fields.
      return {
        rank: t.rank,
        name: t.name.toLowerCase() === s.toLowerCase() ? s : t.name,
        scientific: s,
        confidence: t.confidence,
      };
    });
  return (r.alternatives ?? [])
    .slice(0, 5)
    .map((a, i) => ({
      rank: i + 1,
      name: a.name.replace(/_/g, " "),
      scientific: "",
      confidence: a.confidence,
    }));
}

function stripImages(r: IdentificationResult): IdentificationResult {
  if (!r.ml?.gradcam) return r;
  return { ...r, ml: { ...r.ml, gradcam: null } };
}
