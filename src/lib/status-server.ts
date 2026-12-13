import { createServerFn } from "@tanstack/react-start";

import { getMlServiceUrl, getServerOpenRouterKey } from "@/lib/server-env";

/** Real-time status of every backend the demo depends on (no secrets returned). */
export const systemStatusServerFn = createServerFn({ method: "GET" }).handler(async () => {
  const url = getMlServiceUrl();
  const get = async (path: string) => {
    try {
      const r = await fetch(`${url}${path}`, { signal: AbortSignal.timeout(25000) }); // Render free tier can take ~30 s to wake
      return r.ok ? await r.json() : null;
    } catch {
      return null;
    }
  };
  const [health, info, edna] = await Promise.all([
    get("/health"),
    get("/model-info"),
    get("/edna/library"),
  ]);
  return {
    mlService: {
      url,
      online: Boolean(health && health.status === "ok"),
      modelClasses: info?.output_classes ?? null,
      maskedLabels: (info?.masked_non_species_labels as string[] | undefined)?.length ?? null,
      threshold: info?.confidence_threshold ?? null,
    },
    edna: edna
      ? {
          online: true,
          references: edna.reference_count as number,
          taxa: edna.species_count as number,
          syntheticOnly: Boolean(edna.synthetic_only),
        }
      : { online: false, references: 0, taxa: 0, syntheticOnly: false },
    openRouterServerKey: Boolean(getServerOpenRouterKey()),
    checkedAt: new Date().toISOString(),
  };
});

/** Measured evaluation of the deployed fish model (from the ML service; real test-set numbers). */
export const modelEvaluationServerFn = createServerFn({ method: "GET" }).handler(async () => {
  try {
    const r = await fetch(`${getMlServiceUrl()}/model-info`, { signal: AbortSignal.timeout(30000) });
    if (!r.ok) return null;
    const j = await r.json();
    const t = j?.test_evaluation ?? {};
    const tr = j?.training ?? {};
    return {
      version: String(j?.model_version ?? ""),
      architecture: String(j?.architecture ?? ""),
      species: Number(j?.supported_species ?? 0),
      threshold: Number(j?.confidence_threshold ?? 0),
      testImages: Number(t.test_images ?? 0),
      top1: Number(t.top1_accuracy_percent ?? 0),
      top5: Number(t.top5_accuracy_percent ?? 0),
      macroF1: Number(t.macro_f1_percent ?? 0),
      ece: Number(t.expected_calibration_error ?? 0),
      trainImages: Number(tr.train_images ?? 0),
      valImages: Number(tr.val_images ?? 0),
      epochs: Number(tr.epochs ?? 0),
      bestVal: Number(tr.best_val_accuracy_percent ?? 0),
    };
  } catch {
    return null;
  }
});
