import { useState } from "react";

import { cn } from "@/lib/utils";

/**
 * Grad-CAM viewer: the model's 224×224 input, the heat map overlay, and a draggable
 * before/after comparison. All images come from the ML service's Grad-CAM output.
 */
export function GradCamViewer({
  original,
  overlay,
  heatmap,
  focusAreaPercent,
}: {
  original: string;
  overlay: string;
  heatmap: string | null;
  focusAreaPercent: number | null;
}) {
  const [mode, setMode] = useState<"compare" | "overlay" | "side">("compare");
  const [split, setSplit] = useState(50);
  const [opacity, setOpacity] = useState(85);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label="Grad-CAM view" className="inline-flex rounded-full border border-border p-0.5 text-xs">
          {(
            [
              ["compare", "Compare"],
              ["overlay", "Overlay"],
              ["side", "Side by side"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              role="tab"
              aria-selected={mode === k}
              onClick={() => setMode(k)}
              className={cn("rounded-full px-3 py-1", mode === k ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground")}
            >
              {label}
            </button>
          ))}
        </div>
        {focusAreaPercent != null && <span className="text-xs text-muted-foreground">Highlighted area: {focusAreaPercent}% of the image</span>}
      </div>

      {mode === "side" ? (
        <div className="grid grid-cols-2 gap-2">
          <figure>
            <img src={original} alt="Model input, 224 by 224 pixels" className="aspect-square w-full rounded-xl object-cover" />
            <figcaption className="mt-1 text-center text-[11px] text-muted-foreground">Model input (224 × 224)</figcaption>
          </figure>
          <figure>
            <img src={overlay} alt="Grad-CAM heat map over the model input" className="aspect-square w-full rounded-xl object-cover" />
            <figcaption className="mt-1 text-center text-[11px] text-muted-foreground">Grad-CAM overlay</figcaption>
          </figure>
        </div>
      ) : (
        <div className="relative mx-auto aspect-square w-full max-w-md overflow-hidden rounded-2xl bg-black select-none">
          <img src={original} alt="Model input, 224 by 224 pixels" className="absolute inset-0 size-full object-cover" draggable={false} />
          {mode === "overlay" ? (
            <img
              src={heatmap ?? overlay}
              alt="Grad-CAM heat map"
              className={cn("absolute inset-0 size-full object-cover", heatmap && "mix-blend-screen")}
              style={{ opacity: opacity / 100 }}
              draggable={false}
            />
          ) : (
            <>
              <img
                src={overlay}
                alt="Grad-CAM heat map over the model input"
                className="absolute inset-0 size-full object-cover"
                style={{ clipPath: `inset(0 0 0 ${split}%)` }}
                draggable={false}
              />
              <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-white/90 shadow" style={{ left: `${split}%` }} />
              <span className="pointer-events-none absolute left-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] text-white">Photo</span>
              <span className="pointer-events-none absolute right-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] text-white">Grad-CAM</span>
            </>
          )}
        </div>
      )}

      {mode === "compare" && (
        <label className="mt-3 block text-xs text-muted-foreground">
          Drag to compare
          <input type="range" min={0} max={100} value={split} onChange={(e) => setSplit(Number(e.target.value))} className="mt-1 w-full accent-[var(--ocean-cyan)]" aria-label="Comparison position" />
        </label>
      )}
      {mode === "overlay" && (
        <label className="mt-3 block text-xs text-muted-foreground">
          Heat map opacity {opacity}%
          <input type="range" min={0} max={100} value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} className="mt-1 w-full accent-[var(--ocean-cyan)]" aria-label="Heat map opacity" />
        </label>
      )}

      <div className="mt-3 flex items-center gap-2 text-[11px] text-muted-foreground">
        <span>Less influence</span>
        <span className="h-2 flex-1 rounded-full bg-[linear-gradient(90deg,#00007f,#0000ff,#00ffff,#ffff00,#ff0000,#7f0000)]" />
        <span>More influence</span>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
        Grad-CAM shows which parts of the image most influenced the model's top prediction. It explains where the model looked, not
        why: it is not evidence that the model used the features a biologist would (fins, markings, body shape), and a confident
        heat map can still accompany a wrong answer. Background areas that light up are a sign the result may rest on context
        rather than the fish.
      </p>
    </div>
  );
}
