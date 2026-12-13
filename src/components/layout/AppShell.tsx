import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  BarChart3,
  BookOpen,
  Bot,
  ChevronsLeft,
  ChevronsRight,
  Dna,
  Fish,
  Globe2,
  Info,
  LayoutDashboard,
  MapPin,
  Menu,
  Palette,
  Scale,
  Search,
  TrendingUp,
  Waves,
} from "lucide-react";
import { useEffect, useState, type ComponentType, type ReactNode } from "react";

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { applyTheme, getTheme, THEMES, type ThemeId } from "@/lib/theme";
import { cn } from "@/lib/utils";

type NavItem = { to: string; label: string; icon: ComponentType<{ className?: string }>; keywords?: string };

export const NAV_GROUPS: Array<{ label: string; items: NavItem[] }> = [
  {
    label: "Overview",
    items: [
      { to: "/", label: "Home", icon: Waves, keywords: "landing start" },
      { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard, keywords: "status command centre" },
    ],
  },
  {
    label: "Analyse",
    items: [
      { to: "/fish-identification", label: "Fish ID", icon: Fish, keywords: "image classify efficientnet gradcam" },
      { to: "/edna-analysis", label: "eDNA", icon: Dna, keywords: "fasta dna barcode ncbi" },
      { to: "/marine-ai", label: "Marine AI", icon: Bot, keywords: "copilot chat assistant" },
      { to: "/species-compare", label: "Species Compare", icon: Scale, keywords: "compare fish" },
    ],
  },
  {
    label: "Ocean",
    items: [
      { to: "/ocean-dashboard", label: "Ocean Intelligence", icon: Waves, keywords: "noaa buoy forecast waves sst" },
      { to: "/earth-explorer", label: "3D Earth", icon: Globe2, keywords: "globe cesium bathymetry map" },
      { to: "/sightings-map", label: "Sightings", icon: MapPin, keywords: "map locations" },
    ],
  },
  {
    label: "Research",
    items: [
      { to: "/population-trends", label: "Occurrence Trends", icon: TrendingUp, keywords: "gbif records" },
      { to: "/research", label: "Research Library", icon: BookOpen, keywords: "openalex papers doi" },
      { to: "/analytics", label: "Analytics", icon: BarChart3, keywords: "model metrics accuracy" },
      { to: "/about", label: "About", icon: Info, keywords: "project info" },
    ],
  },
];

const COLLAPSE_KEY = "aquaintel_sidebar_collapsed";

function useTheme(): [ThemeId, (t: ThemeId) => void] {
  const [theme, setTheme] = useState<ThemeId>("ocean");
  useEffect(() => {
    setTheme(getTheme());
    const on = (e: Event) => setTheme((e as CustomEvent<ThemeId>).detail);
    window.addEventListener("aquaintel-theme", on);
    return () => window.removeEventListener("aquaintel-theme", on);
  }, []);
  return [theme, applyTheme];
}

function Brand({ collapsed }: { collapsed?: boolean }) {
  return (
    <Link to="/" className="flex min-w-0 items-center gap-2.5" aria-label="AquaIntel home">
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[image:var(--gradient-ocean)] text-primary-foreground shadow-[var(--shadow-glow)]">
        <Waves className="size-5" />
      </span>
      {!collapsed && (
        <span className="min-w-0">
          <span className="block truncate font-display text-base font-bold leading-tight">AquaIntel</span>
          <span className="block truncate text-[10px] uppercase tracking-[0.14em] text-muted-foreground">Ocean intelligence</span>
        </span>
      )}
    </Link>
  );
}

function NavLinks({ collapsed, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  return (
    <nav aria-label="Main" className="flex flex-col gap-4">
      {NAV_GROUPS.map((g) => (
        <div key={g.label}>
          {!collapsed && (
            <p className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">{g.label}</p>
          )}
          <ul className="flex flex-col gap-0.5">
            {g.items.map((it) => (
              <li key={it.to}>
                <Link
                  to={it.to as never}
                  onClick={onNavigate}
                  activeOptions={{ exact: it.to === "/" }}
                  title={collapsed ? it.label : undefined}
                  className={cn(
                    "group relative flex items-center gap-3 rounded-xl px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-secondary/70 hover:text-foreground",
                    collapsed && "justify-center px-0",
                  )}
                  activeProps={{
                    className:
                      "bg-[color-mix(in_oklab,var(--ocean-cyan)_14%,transparent)] text-foreground before:absolute before:left-0 before:top-1/2 before:h-5 before:w-[3px] before:-translate-y-1/2 before:rounded-full before:bg-ocean-cyan",
                  }}
                >
                  <it.icon className="size-[18px] shrink-0" />
                  {!collapsed && <span className="truncate">{it.label}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function ThemeMenu({ collapsed }: { collapsed?: boolean }) {
  const [theme, setTheme] = useTheme();
  if (collapsed) {
    const next = THEMES[(THEMES.findIndex((t) => t.id === theme) + 1) % THEMES.length]!;
    return (
      <button
        onClick={() => setTheme(next.id)}
        title={`Theme: ${THEMES.find((t) => t.id === theme)?.name} (switch to ${next.name})`}
        aria-label="Switch theme"
        className="mx-auto grid size-9 place-items-center rounded-xl text-muted-foreground hover:bg-secondary hover:text-foreground"
      >
        <Palette className="size-[18px]" />
      </button>
    );
  }
  return (
    <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-1 rounded-xl bg-secondary/50 p-1">
      {THEMES.map((t) => (
        <button
          key={t.id}
          role="radio"
          aria-checked={theme === t.id}
          title={t.description}
          onClick={() => setTheme(t.id)}
          className={cn(
            "rounded-lg px-1.5 py-1 text-[11px] transition-colors",
            theme === t.id ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {t.name.split(" ")[t.id === "light" ? 0 : 1]}
        </button>
      ))}
    </div>
  );
}

function SearchButton({ collapsed, onOpen }: { collapsed?: boolean; onOpen: () => void }) {
  return (
    <button
      onClick={onOpen}
      aria-label="Search and navigate (Ctrl+K)"
      className={cn(
        "flex items-center gap-2 rounded-xl border border-border/70 bg-background/30 text-sm text-muted-foreground transition-colors hover:text-foreground",
        collapsed ? "mx-auto size-9 justify-center" : "w-full px-3 py-2",
      )}
    >
      <Search className="size-4" />
      {!collapsed && (
        <>
          <span className="flex-1 text-left">Search…</span>
          <kbd className="rounded border border-border px-1.5 text-[10px]">⌘K</kbd>
        </>
      )}
    </button>
  );
}

function CommandPalette({ open, setOpen }: { open: boolean; setOpen: (v: boolean) => void }) {
  const navigate = useNavigate();
  const [, setTheme] = useTheme();
  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput placeholder="Go to a module or switch theme…" />
      <CommandList>
        <CommandEmpty>No matches.</CommandEmpty>
        {NAV_GROUPS.map((g) => (
          <CommandGroup key={g.label} heading={g.label}>
            {g.items.map((it) => (
              <CommandItem
                key={it.to}
                value={`${it.label} ${it.keywords ?? ""}`}
                onSelect={() => {
                  setOpen(false);
                  void navigate({ to: it.to as never });
                }}
              >
                <it.icon className="mr-2 size-4" /> {it.label}
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
        <CommandSeparator />
        <CommandGroup heading="Theme">
          {THEMES.map((t) => (
            <CommandItem
              key={t.id}
              value={`theme ${t.name}`}
              onSelect={() => {
                setTheme(t.id);
                setOpen(false);
              }}
            >
              <Palette className="mr-2 size-4" /> {t.name}
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [palette, setPalette] = useState(false);
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(COLLAPSE_KEY) === "1");
    } catch {
      /* ignore */
    }
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => setDrawer(false), [pathname]);

  const toggle = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, c ? "0" : "1");
      } catch {
        /* ignore */
      }
      return !c;
    });

  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-lg focus:bg-background focus:px-3 focus:py-2">
        Skip to content
      </a>

      {/* Desktop floating sidebar */}
      <aside
        className={cn(
          "glass-panel fixed inset-y-3 left-3 z-40 hidden flex-col rounded-3xl p-3 transition-[width] duration-300 lg:flex",
          collapsed ? "w-[4.5rem]" : "w-60",
        )}
      >
        <div className={cn("mb-4 flex items-center", collapsed ? "justify-center" : "justify-between px-1")}>
          <Brand collapsed={collapsed} />
        </div>
        <SearchButton collapsed={collapsed} onOpen={() => setPalette(true)} />
        <div className="mt-4 min-h-0 flex-1 overflow-y-auto pr-0.5">
          <NavLinks collapsed={collapsed} />
        </div>
        <div className="mt-3 flex flex-col gap-2 border-t border-border/60 pt-3">
          <ThemeMenu collapsed={collapsed} />
          <button
            onClick={toggle}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className={cn(
              "flex items-center gap-2 rounded-xl px-3 py-2 text-xs text-muted-foreground hover:bg-secondary hover:text-foreground",
              collapsed && "justify-center px-0",
            )}
          >
            {collapsed ? <ChevronsRight className="size-4" /> : <ChevronsLeft className="size-4" />}
            {!collapsed && "Collapse"}
          </button>
        </div>
      </aside>

      {/* Mobile / tablet top bar */}
      <header className="sticky top-0 z-40 px-3 pt-3 lg:hidden">
        <div className="glass-panel flex items-center gap-2 rounded-2xl px-3 py-2">
          <button onClick={() => setDrawer(true)} aria-label="Open navigation" className="grid size-9 place-items-center rounded-xl hover:bg-secondary">
            <Menu className="size-5" />
          </button>
          <Brand />
          <button onClick={() => setPalette(true)} aria-label="Search" className="ml-auto grid size-9 place-items-center rounded-xl hover:bg-secondary">
            <Search className="size-5" />
          </button>
        </div>
      </header>

      <Sheet open={drawer} onOpenChange={setDrawer}>
        <SheetContent side="left" className="glass-strong w-72 overflow-y-auto border-r-0 p-4">
          <SheetHeader className="mb-4 text-left">
            <SheetTitle asChild>
              <div>
                <Brand />
              </div>
            </SheetTitle>
          </SheetHeader>
          <NavLinks onNavigate={() => setDrawer(false)} />
          <div className="mt-6 border-t border-border/60 pt-4">
            <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Theme</p>
            <ThemeMenu />
          </div>
        </SheetContent>
      </Sheet>

      <CommandPalette open={palette} setOpen={setPalette} />

      <div className={cn("transition-[padding] duration-300", collapsed ? "lg:pl-[5.75rem]" : "lg:pl-[16.25rem]")}>
        <main id="main" className="min-h-screen">
          {children}
        </main>
      </div>
    </>
  );
}
