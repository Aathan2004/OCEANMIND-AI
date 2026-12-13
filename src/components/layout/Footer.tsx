import { Link } from "@tanstack/react-router";
import { Waves } from "lucide-react";

const groups: Array<{ title: string; items: Array<{ label: string; to?: string; href?: string }> }> = [
  {
    title: "Analyse",
    items: [
      { label: "Fish identification", to: "/fish-identification" },
      { label: "eDNA analysis", to: "/edna-analysis" },
      { label: "Marine AI", to: "/marine-ai" },
      { label: "Species compare", to: "/species-compare" },
    ],
  },
  {
    title: "Ocean",
    items: [
      { label: "Ocean intelligence", to: "/ocean-dashboard" },
      { label: "3D Earth", to: "/earth-explorer" },
      { label: "Sightings", to: "/sightings-map" },
    ],
  },
  {
    title: "Research",
    items: [
      { label: "Occurrence trends", to: "/population-trends" },
      { label: "Research library", to: "/research" },
      { label: "Analytics", to: "/analytics" },
      { label: "About the project", to: "/about" },
    ],
  },
  {
    title: "Data sources",
    items: [
      { label: "NOAA NDBC", href: "https://www.ndbc.noaa.gov/" },
      { label: "NOAA CO-OPS", href: "https://tidesandcurrents.noaa.gov/" },
      { label: "Open-Meteo", href: "https://open-meteo.com/" },
      { label: "NASA GIBS", href: "https://nasa-gibs.github.io/gibs-api-docs/" },
      { label: "GBIF", href: "https://www.gbif.org/" },
      { label: "OpenAlex", href: "https://openalex.org/" },
      { label: "NCBI GenBank", href: "https://www.ncbi.nlm.nih.gov/genbank/" },
    ],
  },
];

export function Footer() {
  return (
    <footer className="mt-24 border-t border-border/60 pb-24 pt-14 sm:pb-14">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 lg:grid-cols-[1.4fr_repeat(4,1fr)]">
        <div className="max-w-sm">
          <Link to="/" className="flex items-center gap-2">
            <span className="grid size-9 place-items-center rounded-xl bg-[image:var(--gradient-ocean)] text-primary-foreground">
              <Waves className="size-5" />
            </span>
            <span className="font-display text-xl">AquaIntel</span>
          </Link>
          <p className="mt-4 text-sm text-muted-foreground">
            A multimodal AI framework for oceanographic and fishery molecular analysis. Project Work Phase II.
          </p>
        </div>

        {groups.map((g) => (
          <div key={g.title}>
            <h4 className="text-sm font-semibold">{g.title}</h4>
            <ul className="mt-4 space-y-2 text-sm text-muted-foreground">
              {g.items.map((i) => (
                <li key={i.label}>
                  {i.to ? (
                    <Link to={i.to as never} className="transition-colors hover:text-foreground">
                      {i.label}
                    </Link>
                  ) : (
                    <a href={i.href} target="_blank" rel="noreferrer" className="transition-colors hover:text-foreground">
                      {i.label}
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <p className="mx-auto mt-10 max-w-7xl px-4 text-xs text-muted-foreground">
        © {new Date().getFullYear()} AquaIntel. Ocean photographs from Unsplash, used under the Unsplash License.
      </p>
    </footer>
  );
}
