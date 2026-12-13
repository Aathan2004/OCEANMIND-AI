import { useEffect, useState } from "react";

import { modelEvaluationServerFn } from "@/lib/status-server";

type Eval = Awaited<ReturnType<typeof modelEvaluationServerFn>>;

/** The deployed fish model's measured test-set results, read live from the ML service. */
export function ModelFacts({ className }: { className?: string }) {
  const [e, setE] = useState<Eval | undefined>(undefined);
  useEffect(() => {
    modelEvaluationServerFn()
      .then(setE)
      .catch(() => setE(null));
  }, []);
  const v = (n: number | undefined) => (e === undefined ? "…" : e && n ? `${n.toFixed(2)}%` : "—");
  const facts: Array<[string, string]> = [
    ["Top-1 accuracy", v(e?.top1)],
    ["Top-5 accuracy", v(e?.top5)],
    ["Macro-F1", v(e?.macroF1)],
    ["Species", e === undefined ? "…" : e ? String(e.species) : "—"],
  ];
  return (
    <div className={className}>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
        {facts.map(([k, val]) => (
          <div key={k}>
            <dt className="text-xs text-muted-foreground">{k}</dt>
            <dd className="mt-1 font-display text-2xl tabular-nums">{val}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-[11px] text-muted-foreground">
        {e
          ? `${e.architecture || "EfficientNet-B0"} · measured on ${e.testImages.toLocaleString()} held-out test images · read from the ML service`
          : e === null
            ? "The ML service did not answer, so the measured results can't be shown right now."
            : "Reading the measured results from the ML service (it can take up to 30 s to wake)…"}
      </p>
    </div>
  );
}
