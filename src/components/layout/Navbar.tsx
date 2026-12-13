import { Link } from "@tanstack/react-router";
import { Bot, Dna, Fish, LayoutDashboard, Menu, Moon, ScanSearch, Sun, User, Waves, X } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";

const links = [
  { to: "/dashboard", label: "Dashboard" },
  { to: "/fish-identification", label: "Fish ID" },
  { to: "/edna-analysis", label: "eDNA" },
  { to: "/marine-ai", label: "Marine AI" },
  { to: "/ocean-dashboard", label: "Ocean" },
  { to: "/earth-explorer", label: "3D Earth" },
  { to: "/sightings-map", label: "Sightings" },
  { to: "/analytics", label: "Analytics" },
  { to: "/about", label: "About" },
] as const;

const moreLinks = [
  { to: "/species-compare", label: "Species Compare" },
  { to: "/population-trends", label: "Occurrence Trends (GBIF)" },
  { to: "/research", label: "Research Library (OpenAlex)" },
] as const;

export function Navbar() {
  const [open, setOpen] = useState(false);
  const [light, setLight] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle("light", light);
  }, [light]);

  return (
    <header className="sticky top-0 z-50">
      <div className="glass mx-auto mt-3 flex max-w-7xl items-center gap-3 rounded-2xl px-4 py-3 sm:mx-4 lg:mx-auto">
        <Link to="/" className="flex min-w-0 items-center gap-2">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[image:var(--gradient-ocean)] text-primary-foreground">
            <Waves className="size-5" />
          </span>
          <span className="truncate font-display text-lg font-bold">AquaIntel AI</span>
        </Link>

        <nav className="ml-4 hidden flex-1 items-center gap-1 lg:flex">
          {links.map((l) => (
            <Link
              key={l.to}
              to={l.to}
              activeProps={{ className: "bg-secondary text-foreground" }}
              className="whitespace-nowrap rounded-lg px-2.5 py-2 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              {l.label}
            </Link>
          ))}
          <details className="relative">
            <summary className="cursor-pointer list-none rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-secondary hover:text-foreground">
              More ▾
            </summary>
            <div className="glass absolute right-0 z-50 mt-2 grid w-56 gap-1 rounded-xl p-2">
              {moreLinks.map((l) => (
                <Link
                  key={l.to}
                  to={l.to}
                  className="rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-secondary hover:text-foreground"
                >
                  {l.label}
                </Link>
              ))}
            </div>
          </details>
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Toggle theme"
            onClick={() => setLight((v) => !v)}
          >
            {light ? <Moon className="size-4" /> : <Sun className="size-4" />}
          </Button>
          <Button variant="ghost" size="icon" aria-label="Profile" asChild>
            <Link to="/dashboard">
              <User className="size-4" />
            </Link>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            aria-label="Menu"
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X className="size-4" /> : <Menu className="size-4" />}
          </Button>
        </div>
      </div>

      {open && (
        <div className="glass mx-3 mt-2 grid gap-1 rounded-2xl p-3 lg:hidden">
          {[...links, ...moreLinks].map((l) => (
            <Link
              key={l.to}
              to={l.to}
              onClick={() => setOpen(false)}
              className="rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              {l.label}
            </Link>
          ))}
        </div>
      )}
    </header>
  );
}

export function MobileTabBar() {
  const items = [
    { to: "/", label: "Home", icon: Waves },
    { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { to: "/fish-identification", label: "Identify", icon: ScanSearch },
    { to: "/edna-analysis", label: "eDNA", icon: Dna },
    { to: "/marine-ai", label: "AI", icon: Bot },
  ] as const;

  return (
    <nav aria-label="Primary" className="glass-panel fixed inset-x-3 bottom-3 z-50 grid grid-cols-5 rounded-2xl p-1 sm:hidden">
      {items.map((i) => (
        <Link
          key={i.label}
          to={i.to}
          activeProps={{ className: "text-ocean-cyan" }}
          activeOptions={{ exact: i.to === "/" }}
          className="flex flex-col items-center gap-1 rounded-xl py-2 text-[11px] text-muted-foreground"
        >
          <i.icon className="size-4" />
          {i.label}
        </Link>
      ))}
    </nav>
  );
}
