/* eslint-disable @typescript-eslint/no-explicit-any -- untyped JSON returned by the FastAPI ML service */
import { createServerFn } from "@tanstack/react-start";
import { getSpeciesProfile } from "@/lib/species-db";
import { savePredictionHistory } from "@/lib/prediction-history";
import { getServerOpenRouterKey, getMlServiceUrl } from "@/lib/server-env";

const OPENROUTER_ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";

interface VisionAIResponse {
  identified: boolean;
  visible_features?: string[];
  confidence: number;
  common_name: string;
  scientific_name: string;
  family?: string;
  habitat?: string;
  diet?: string;
  lifespan?: string;
  size?: string;
  danger?: string;
  commercial?: string;
  conservation_status?: string;
  distribution?: string;
  reproduction?: string;
  migration?: string;
  behavior?: string;
  nutrition?: string;
  season?: string;
  predators?: string;
  facts?: string[];
  alternatives?: Array<{ name: string; confidence: number }>;
  message?: string;
}

type VisionOutcome = {
  status: "used" | "not_configured" | "failed" | "not_a_fish" | "uncertain";
  message: string;
  model?: string;
  result?: VisionAIResponse & { not_a_fish?: boolean; visible_features?: string[] };
};

const VISION_MODEL = () =>
  (typeof process !== "undefined" && process.env["OPENROUTER_VISION_MODEL"]) ||
  "openai/gpt-4o-mini";

async function analyzeFishWithVisionAI(
  base64DataUrl: string,
  clientApiKey?: string,
): Promise<VisionOutcome> {
  const apiKey = getServerOpenRouterKey(clientApiKey);
  if (!apiKey) {
    return {
      status: "not_configured",
      message:
        "AI vision fallback is not configured. Add OPENROUTER_API_KEY=sk-or-... to the .env file in the project folder and restart `npm run dev` (or paste a key in Marine AI → AI Settings).",
    };
  }

  const prompt = `You are assisting a marine fish identification system. Look at the photo and identify the fish.
Rules:
- If there is no fish in the image, return {"identified": false, "not_a_fish": true}.
- If you cannot tell the species, return "identified": false and give your best genus/family guess in "alternatives".
- "confidence" is your honest self-assessed certainty (0-100). Do not overstate it.
- Only describe features you can actually see. Do not invent facts. Use "Unknown" for anything you are not sure of.
Return strictly valid JSON, no markdown:
{"identified": true, "not_a_fish": false, "confidence": 0, "common_name": "", "scientific_name": "", "family": "",
 "visible_features": ["..."], "habitat": "", "distribution": "", "conservation_status": "",
 "alternatives": [{"name": "Common name (Scientific name)", "confidence": 0}]}`;

  try {
    const res = await fetch(OPENROUTER_ENDPOINT, {
      method: "POST",
      signal: AbortSignal.timeout(25000),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        "HTTP-Referer": "https://aquaintel.ai",
        "X-Title": "AquaIntel AI Fish Vision",
      },
      body: JSON.stringify({
        model: VISION_MODEL(),
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: prompt },
              { type: "image_url", image_url: { url: base64DataUrl } },
            ],
          },
        ],
        response_format: { type: "json_object" },
        temperature: 0.1,
        max_tokens: 600,
      }),
    });
    if (!res.ok) {
      const t = await res.text().catch(() => "");
      let msg = `HTTP ${res.status}`;
      try {
        msg = JSON.parse(t)?.error?.message || msg;
      } catch {
        /* ignore */
      }
      return {
        status: "failed",
        message: `AI vision fallback failed: ${msg}`,
        model: VISION_MODEL(),
      };
    }
    const data = await res.json();
    const rawContent = data?.choices?.[0]?.message?.content;
    if (!rawContent)
      return {
        status: "failed",
        message: "AI vision fallback returned an empty answer.",
        model: VISION_MODEL(),
      };
    const cleaned = String(rawContent)
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/```\s*$/, "");
    const parsed = JSON.parse(cleaned);
    if (parsed?.not_a_fish) {
      return {
        status: "not_a_fish",
        message: "The AI vision model did not find a fish in this image.",
        model: VISION_MODEL(),
        result: parsed,
      };
    }
    if (!parsed?.identified || !parsed?.common_name) {
      return {
        status: "uncertain",
        message: "The AI vision model could not identify the species either.",
        model: VISION_MODEL(),
        result: parsed,
      };
    }
    return {
      status: "used",
      message: "Identified by the AI vision fallback (AI-generated, not verified).",
      model: VISION_MODEL(),
      result: parsed,
    };
  } catch (err: any) {
    return {
      status: "failed",
      message: `AI vision fallback error: ${err?.message || err}`,
      model: VISION_MODEL(),
    };
  }
}

/** The FastAPI service already returns confidences as percentages (0-100). */
function pctNum(v: unknown): number {
  const n = Number(v ?? 0);
  return Number((Number.isFinite(n) ? n : 0).toFixed(2));
}

function num(v: FormDataEntryValue | null): number | undefined {
  if (v === null || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

export const identifyFishServerFn = createServerFn({ method: "POST" })
  .validator((formData: FormData) => formData)
  .handler(async ({ data: formData }) => {
    try {
      const mlServiceUrl = getMlServiceUrl();
      const imageFile = formData.get("image") as File | null;
      const clientApiKey = formData.get("apiKey") as string | null;
      // Location is only sent when the user ticked "attach my location"
      const latitude = num(formData.get("latitude"));
      const longitude = num(formData.get("longitude"));
      const hasLocation =
        latitude !== undefined &&
        longitude !== undefined &&
        Math.abs(latitude) <= 90 &&
        Math.abs(longitude) <= 180;
      const location = hasLocation ? { latitude, longitude } : {};

      if (!imageFile) {
        return { success: false, error: "No image file provided" };
      }
      if (imageFile.size > 10 * 1024 * 1024) {
        return { success: false, error: "Image is larger than 10 MB." };
      }
      if (imageFile.type && !/^image\/(png|jpe?g|webp)$/i.test(imageFile.type)) {
        return {
          success: false,
          error: "Unsupported image type. Please upload a JPG, PNG or WEBP image.",
        };
      }

      // 1. Local PyTorch model first (with Grad-CAM explanation)
      let mlData: any = null;
      let mlError: string | null = null;
      try {
        const forwardFormData = new FormData();
        forwardFormData.append("image", imageFile);
        const mlResponse = await fetch(`${mlServiceUrl}/predict?explain=true`, {
          method: "POST",
          body: forwardFormData,
          signal: AbortSignal.timeout(30000),
        });
        mlData = await mlResponse.json().catch(() => null);
        if (!mlResponse.ok) {
          mlError = mlData?.error || `ML service returned HTTP ${mlResponse.status}`;
          if (mlResponse.status === 400) {
            return { success: false, error: mlError || "Invalid image" };
          }
          mlData = null;
        }
      } catch {
        mlError = `ML service is not reachable at ${mlServiceUrl}. Start it with: cd ml-py && uvicorn app.main:app --port 8000`;
      }

      const mlDiagnostics = mlData
        ? {
            available: true,
            top_predictions: (mlData.top_predictions || []).map((t: any) => ({
              rank: t.rank,
              name: getSpeciesProfile(String(t.name).replace(/ /g, "_")).common_name,
              scientific_name: getSpeciesProfile(String(t.name).replace(/ /g, "_")).scientific_name,
              confidence: pctNum(t.confidence),
            })),
            quality: mlData.quality ?? null,
            uncertainty: mlData.uncertainty ?? null,
            threshold_percent: mlData.threshold_percent ?? 60,
            inference_time_seconds: mlData.inference_time_seconds ?? null,
            gradcam: mlData.gradcam ?? null,
            rejection_reason: mlData.rejection_reason ?? null,
            model_version: mlData.model_version ?? null,
            supported_species: mlData.supported_species ?? null,
            fish_check: mlData.fish_check ?? null,
          }
        : { available: false, error: mlError };

      // 2. Confident local prediction
      if (mlData && mlData.success && mlData.identified && mlData.prediction) {
        const rawName = String(mlData.prediction.name).replace(/ /g, "_");
        const profile = getSpeciesProfile(rawName);
        const confPct = pctNum(mlData.prediction.confidence);

        await savePredictionHistory({
          user_id: "user_active",
          species_id: profile.species_id,
          common_name: profile.common_name,
          scientific_name: profile.scientific_name,
          confidence: confPct,
          engine: "PyTorch EfficientNet-B0 ML",
          identified: true,
          ...location,
        });

        return {
          success: true,
          identified: true,
          engine: "PyTorch EfficientNet-B0 ML",
          prediction: {
            species_id: profile.species_id,
            common_name: profile.common_name,
            scientific_name: profile.scientific_name,
            confidence: confPct,
          },
          fish: profile,
          alternatives: (mlData.alternatives || []).map((alt: any) => ({
            name: getSpeciesProfile(String(alt.name).replace(/ /g, "_")).common_name,
            confidence: pctNum(alt.confidence),
          })),
          ml: mlDiagnostics,
          fallback: {
            status: "not_needed",
            message: "EfficientNet-B0 was confident; AI fallback not used.",
            model: null,
          },
          location_saved: hasLocation,
        };
      }

      // Images rejected for quality, or with no fish detected, are NOT sent to the vision model.
      if (
        mlData?.rejection_reason === "image_quality" ||
        mlData?.rejection_reason === "not_a_fish"
      ) {
        return {
          success: true,
          identified: false,
          engine:
            mlData.rejection_reason === "not_a_fish"
              ? "Fish check — no fish detected"
              : "Image quality check",
          message: mlData.message,
          top_candidate: null,
          alternatives: [],
          ml: mlDiagnostics,
          fallback: {
            status: "skipped",
            message: "Not sent to the AI vision fallback.",
            model: null,
          },
        };
      }

      // 3. Vision-Language Model fallback (OpenRouter) for low-confidence images
      const base64DataUrl = `data:${imageFile.type || "image/jpeg"};base64,${Buffer.from(await imageFile.arrayBuffer()).toString("base64")}`;
      const vision = await analyzeFishWithVisionAI(base64DataUrl, clientApiKey || undefined);
      const fallback = {
        status: vision.status,
        message: vision.message,
        model: vision.model ?? null,
      };
      const visionResult = vision.result;

      if (vision.status === "used" && visionResult && visionResult.common_name) {
        const confPct = Number(Number(visionResult.confidence || 0).toFixed(2));
        const sciName = visionResult.scientific_name || visionResult.common_name;
        const local = getSpeciesProfile(sciName.replace(/\s+/g, "_"));
        const notGiven = "Not provided";

        const visionProfile = {
          species_id: local.species_id,
          common_name: visionResult.common_name,
          scientific_name: sciName,
          family: visionResult.family || local.family,
          genus: sciName.split(" ")[0] || "",
          description: `${visionResult.common_name} (${sciName}) — identified by the vision-language fallback model. Details below are generated by that model and are not verified.`,
          habitat: visionResult.habitat || notGiven,
          diet: visionResult.diet || notGiven,
          distribution: visionResult.distribution || notGiven,
          depth_range: notGiven,
          temperature_range: notGiven,
          salinity_range: notGiven,
          conservation_status:
            visionResult.conservation_status || "Not assessed (check IUCN Red List)",
          lifespan: visionResult.lifespan || notGiven,
          size: visionResult.size || notGiven,
          danger: visionResult.danger || notGiven,
          commercial: visionResult.commercial || notGiven,
          reproduction: visionResult.reproduction || notGiven,
          migration: visionResult.migration || notGiven,
          behavior: visionResult.behavior || notGiven,
          nutrition: visionResult.nutrition || notGiven,
          season: visionResult.season || notGiven,
          predators: visionResult.predators || notGiven,
          facts: (visionResult.visible_features || []).map((f: string) => `Visible feature: ${f}`),
          profile_source: "vlm" as const,
        };

        await savePredictionHistory({
          user_id: "user_active",
          species_id: visionProfile.species_id,
          common_name: visionProfile.common_name,
          scientific_name: visionProfile.scientific_name,
          confidence: confPct,
          engine: "Vision-Language fallback (OpenRouter)",
          identified: true,
          ...location,
        });

        return {
          success: true,
          identified: true,
          engine: "Vision-Language fallback (OpenRouter)",
          confidence_note:
            "Confidence is self-reported by the vision-language model and is not calibrated.",
          prediction: {
            species_id: visionProfile.species_id,
            common_name: visionProfile.common_name,
            scientific_name: visionProfile.scientific_name,
            confidence: confPct,
          },
          fish: visionProfile,
          alternatives: (visionResult.alternatives || []).map((alt) => ({
            name: alt.name,
            confidence: Number(Number(alt.confidence || 0).toFixed(2)),
          })),
          ml: mlDiagnostics,
          fallback,
          location_saved: hasLocation,
        };
      }

      // 4. Neither engine is confident -> reject (do not guess)
      const topCandName = mlData?.top_candidate?.name
        ? String(mlData.top_candidate.name).replace(/ /g, "_")
        : "";
      const topProfile = topCandName ? getSpeciesProfile(topCandName) : null;

      await savePredictionHistory({
        user_id: "user_active",
        species_id: 0,
        common_name: "Unidentified",
        scientific_name: "—",
        confidence: topProfile ? pctNum(mlData?.top_candidate?.confidence) : 0,
        engine: mlData ? "Rejected (low confidence)" : "ML service offline",
        identified: false,
        ...location,
      });

      return {
        success: true,
        identified: false,
        engine: mlData
          ? mlData.rejection_reason === "unsupported_species"
            ? "Rejected — species not in model"
            : "Rejected — low confidence"
          : "ML service offline",
        message: mlData
          ? `${mlData.message} ${fallback.message}`
          : `${mlError || "ML service unavailable."} ${fallback.message}`,
        top_candidate: topProfile
          ? {
              species_id: topProfile.species_id,
              common_name: topProfile.common_name,
              scientific_name: topProfile.scientific_name,
              confidence: pctNum(mlData?.top_candidate?.confidence),
            }
          : null,
        alternatives: (mlData?.alternatives || []).map((alt: any) => ({
          name: getSpeciesProfile(String(alt.name).replace(/ /g, "_")).common_name,
          confidence: pctNum(alt.confidence),
        })),
        ml: mlDiagnostics,
        fallback,
      };
    } catch (error: any) {
      return {
        success: false,
        error: `Backend error processing fish image: ${error?.message || error}`,
      };
    }
  });

export const getHistoryServerFn = createServerFn({ method: "GET" }).handler(async () => {
  const { getPredictionHistory } = await import("@/lib/prediction-history");
  return getPredictionHistory();
});
