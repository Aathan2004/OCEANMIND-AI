/**
 * Module openings. Each module picks the composition that suits it, so pages share a
 * system without looking identical:
 *  - HeroBand: wide photographic band, title low-left (Ocean, Analytics, Sightings, Compare)
 *  - HeroSplit: tall photograph beside the working area (Fish ID)
 *  - HeroEditorial: big serif title with an inset, offset photograph (GBIF, OpenAlex, About)
 *  - PageBackdrop: the photograph sits behind the whole page (Marine AI, eDNA, Dashboard)
 */
import type { ReactNode } from "react";

import { OceanPhoto, PhotoCredit } from "@/components/visual/OceanPhoto";
import type { PhotoKey } from "@/lib/ocean-photos";
import { cn } from "@/lib/utils";

export function HeroBand({
  photo,
  title,
  lede,
  aside,
  actions,
  className,
}: {
  photo: PhotoKey;
  title: ReactNode;
  lede?: ReactNode;
  aside?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("relative isolate overflow-hidden", className)}>
      <div className="absolute inset-0 -z-10">
        <OceanPhoto photo={photo} priority />
        <div className="photo-tint" />
        <div className="absolute inset-0" style={{ background: "var(--hero-scrim)" }} />
        <div className="absolute inset-x-0 bottom-0 h-40" style={{ background: "linear-gradient(180deg, transparent, var(--background))" }} />
        <div className="caustics" />
      </div>
      <div className="mx-auto grid min-h-[22rem] max-w-7xl items-end gap-8 px-4 pb-12 pt-16 sm:min-h-[26rem] lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="max-w-2xl" style={{ color: "var(--hero-ink)" }}>
          <h1 className="display-lg">{title}</h1>
          {lede && (
            <p className="mt-4 max-w-xl text-base leading-relaxed sm:text-lg" style={{ color: "var(--hero-muted)" }}>
              {lede}
            </p>
          )}
          {actions && <div className="mt-6 flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
        {aside && <div className="lg:mb-1">{aside}</div>}
      </div>
      <PhotoCredit photo={photo} className="absolute right-4 top-3 hidden sm:block" />
    </section>
  );
}

export function HeroSplit({
  photo,
  title,
  lede,
  children,
}: {
  photo: PhotoKey;
  title: ReactNode;
  lede?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="mx-auto grid max-w-7xl gap-6 px-4 pt-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-10">
      <div className="relative isolate min-h-[20rem] overflow-hidden rounded-[1.75rem] lg:min-h-[34rem]">
        <OceanPhoto photo={photo} priority sizes="(min-width: 1024px) 40vw, 100vw" />
        <div className="photo-tint" />
        <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, transparent 30%, oklch(0.1 0.04 250 / 0.88))" }} />
        <div className="caustics" />
        <div className="absolute inset-x-0 bottom-0 p-6 text-white sm:p-8">
          <h1 className="display-lg">{title}</h1>
          {lede && <p className="mt-3 max-w-md text-sm leading-relaxed text-white/80 sm:text-base">{lede}</p>}
        </div>
        <PhotoCredit photo={photo} className="absolute right-4 top-3" />
      </div>
      <div className="min-w-0 lg:pt-4">{children}</div>
    </section>
  );
}

export function HeroEditorial({
  photo,
  title,
  lede,
  note,
  children,
}: {
  photo: PhotoKey;
  title: ReactNode;
  lede?: ReactNode;
  /** Short caption set beside the photograph */
  note?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="mx-auto max-w-6xl px-4 pt-10 sm:pt-14">
      <div className="grid items-end gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div>
          <h1 className="display-xl text-foreground">{title}</h1>
          {lede && <p className="mt-6 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">{lede}</p>}
        </div>
        <figure className="relative lg:-mb-16 lg:translate-y-6">
          <div className="relative isolate aspect-[4/3] overflow-hidden rounded-[1.25rem]">
            <OceanPhoto photo={photo} priority sizes="(min-width: 1024px) 34vw, 100vw" />
            <div className="photo-tint" />
          </div>
          <figcaption className="mt-2 flex items-start justify-between gap-3 text-xs text-muted-foreground">
            <span className="max-w-[28ch]">{note}</span>
            <PhotoCredit photo={photo} className="!text-muted-foreground hover:!text-foreground" />
          </figcaption>
        </figure>
      </div>
      {children && <div className="mt-10 lg:mt-14">{children}</div>}
    </section>
  );
}

/** The photograph sits fixed behind the whole page, under a strong scrim. */
export function PageBackdrop({
  photo,
  strength = "strong",
  grid = false,
}: {
  photo: PhotoKey;
  strength?: "strong" | "medium";
  /** Fine laboratory grid over the photo (eDNA) */
  grid?: boolean;
}) {
  return (
    <div className="pointer-events-none fixed inset-0 -z-[5]" aria-hidden="true">
      <OceanPhoto photo={photo} priority />
      <div className="photo-tint" />
      <div
        className="absolute inset-0"
        style={{
          background:
            strength === "strong"
              ? "linear-gradient(180deg, color-mix(in oklab, var(--background) 72%, transparent), color-mix(in oklab, var(--background) 92%, transparent) 60%, var(--background))"
              : "linear-gradient(180deg, color-mix(in oklab, var(--background) 45%, transparent), color-mix(in oklab, var(--background) 85%, transparent) 70%, var(--background))",
        }}
      />
      {grid && (
        <div
          className="absolute inset-0 opacity-60"
          style={{
            backgroundImage:
              "linear-gradient(color-mix(in oklab, var(--ocean-cyan) 9%, transparent) 1px, transparent 1px), linear-gradient(90deg, color-mix(in oklab, var(--ocean-cyan) 9%, transparent) 1px, transparent 1px)",
            backgroundSize: "28px 28px",
          }}
        />
      )}
    </div>
  );
}
