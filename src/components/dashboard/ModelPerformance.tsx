import { Link } from "@tanstack/react-router";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";

import { SectionHead, Skeleton } from "@/components/dashboard/common";
import { modelEvaluationServerFn } from "@/lib/status-server";

type Eval = Awaited<ReturnType<typeof modelEvaluationServerFn>>;

function Meter({ label, value, note, delay }: { label: string; value: number; note: string; delay: number }) {
  const reduce = useReducedMotion();
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm">{label}</p>
        <p className="font-display text-4xl tabular-nums">{value.toFixed(2)}%</p>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary/80" role="img" aria-label={`${label} ${value.toFixed(2)} percent`}>
        <motion.div
          className="h-full rounded-full bg-[image:var(--gradient-ocean)]"
          initial={reduce ? { width: `${value}%` } : { width: 0 }}
          whileInView={{ width: `${value}%` }}
          viewport={{ once: true }}
          transition={{ duration: reduce ? 0 : 1.1, delay, ease: [0.2, 0.8, 0.2, 1] }}
        />
      </div>
      <p className="mt-1.5 text-[11px] text-muted-foreground">{note}</p>
    </div>
  );
}

export function ModelPerformance() {
  const [e, setE] = useState<Eval | undefined>(undefined);
  useEffect(() => {
    modelEvaluationServerFn()
      .then(setE)
      .catch(() => setE(null));
  }, []);

  return (
    <section>
      <SectionHead
        title="Fish model performance"
        lede="Measured once on a held-out test set the model never saw in training. These are evaluation results, not the accuracy of any single live prediction."
        to="/fish-identification"
        action="Identify a fish"
      />
      <div className="glass-panel grid grid-cols-[minmax(0,1fr)] gap-8 rounded-[1.5rem] p-6 sm:p-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div className="space-y-6">
          {e === undefined ? (
            Array.from({ length: 3 }, (_, i) => (
              <div key={i}>
                <Skeleton className="h-8 w-full" />
                <Skeleton className="mt-2 h-1.5 w-full" />
              </div>
            ))
          ) : e === null ? (
            <p className="text-sm text-muted-foreground">
              The ML service did not answer, so the measured results can't be read right now. They are stored with the model and
              will appear once the service wakes.
            </p>
          ) : (
            <>
              <Meter label="Top-1 accuracy" value={e.top1} note="The first suggestion was the correct species." delay={0} />
              <Meter label="Top-5 accuracy" value={e.top5} note="The correct species was among the five suggestions." delay={0.12} />
              <Meter label="Macro-F1" value={e.macroF1} note="Precision and recall averaged equally over every species." delay={0.24} />
            </>
          )}
        </div>
        <div className="flex flex-col justify-between gap-6 border-t border-border/60 pt-6 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
          <dl className="grid grid-cols-2 gap-5">
            {[
              ["Supported classes", e ? String(e.species) : null],
              ["Test images", e ? e.testImages.toLocaleString() : null],
              ["Training images", e ? e.trainImages.toLocaleString() : null],
              ["Calibration error (ECE)", e ? e.ece.toFixed(4) : null],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-muted-foreground">{k}</dt>
                <dd className="mt-1 font-display text-2xl tabular-nums">{e === undefined ? <Skeleton className="h-7 w-16" /> : (v ?? "—")}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {e
              ? `${e.architecture || "EfficientNet-B0"}${e.version ? ` (${e.version})` : ""}. Read live from the ML service's stored evaluation.`
              : "Read from the ML service's stored evaluation."}{" "}
            <Link to="/analytics" className="text-ocean-cyan hover:underline">
              Full evaluation in Analytics
            </Link>
          </p>
        </div>
      </div>
    </section>
  );
}
