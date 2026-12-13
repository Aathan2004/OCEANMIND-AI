import { createServerFn } from "@tanstack/react-start";

import { getMlServiceUrl, getServerOpenRouterKey } from "@/lib/server-env";

/** Real-time status of every backend the demo depends on (no secrets returned). */
export const systemStatusServerFn = createServerFn({ method: "GET" }).handler(async () => {
  const url = getMlServiceUrl();
  const get = async (path: string) => {
    try {
      const r = await fetch(`${url}${path}`, { signal: AbortSignal.timeout(5000) });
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
