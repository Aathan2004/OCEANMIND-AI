import { PHOTOS, photoSrcSet, photoUrl, type PhotoKey } from "@/lib/ocean-photos";
import { cn } from "@/lib/utils";

/**
 * Responsive ocean photograph. The theme decides its treatment (colour, duotone or
 * bright) through the .ocean-photo class in styles.css, so pages never hard-code it.
 */
export function OceanPhoto({
  photo,
  className,
  priority = false,
  sizes = "100vw",
}: {
  photo: PhotoKey;
  className?: string;
  priority?: boolean;
  sizes?: string;
}) {
  const p = PHOTOS[photo];
  return (
    <img
      src={photoUrl(photo, 1600)}
      srcSet={photoSrcSet(photo)}
      sizes={sizes}
      alt={p.alt}
      loading={priority ? "eager" : "lazy"}
      decoding="async"
      {...(priority ? { fetchPriority: "high" as const } : {})}
      style={{ objectPosition: p.focus ?? "50% 50%" }}
      className={cn("ocean-photo h-full w-full object-cover", className)}
    />
  );
}

/** Small credit line linking to the photo's Unsplash page. */
export function PhotoCredit({ photo, className }: { photo: PhotoKey; className?: string }) {
  return (
    <a
      href={PHOTOS[photo].page}
      target="_blank"
      rel="noreferrer"
      className={cn("text-[10px] text-white/55 hover:text-white/90", className)}
    >
      Photo: Unsplash
    </a>
  );
}
