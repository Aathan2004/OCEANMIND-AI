import { Link } from "@tanstack/react-router";
import { Bot, ExternalLink, Loader2, MapPin, Pause, Play, Radio, RefreshCw, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { chartTheme } from "@/components/dashboard/common";
import type { MarineConditions } from "@/lib/marine-live";
import {
  coopsLatestServerFn,
  ndbcHistoryServerFn,
  ndbcObservationServerFn,
  type GlobalStation,
  type NdbcHistoryPoint,
  type StationObservation,
} from "@/lib/noaa-global-server";
import type { OceanGrid } from "@/lib/ocean-grid-server";
import { cn } from "@/lib/utils";

/* ---------- colour scales shared by globe arrows and legends ---------- */
export const WAVE_STOPS: Array<[number, string]> = [
  [0, "#7dd3fc"],
  [1, "#22d3ee"],
  [2, "#34d399"],
  [3, "#facc15"],
  [4.5, "#fb923c"],
  [6, "#ef4444"],
];
export const WIND_STOPS: Array<[number, string]> = [
  [0, "#e2e8f0"],
  [20, "#a5b4fc"],
  [40, "#c084fc"],
  [60, "#f472b6"],
  [80, "#ef4444"],
];
export function colorFor(v: number, stops: Array<[number, string]>) {
  let c = stops[0]![1];
  for (const [t, col] of stops) if (v >= t) c = col;
  return c;
}

export function utc(iso: string | null | undefined) {
  if (!iso) return "time unknown";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "time unknown";
  return `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

/* ---------- small building blocks ---------- */
export function Kind({ kind }: { kind: "measured" | "model" | "forecast" | "hindcast" | "satellite" | "derived" | "listed" }) {
  const map = {
    measured: ["Measured", "text-[color:var(--status-live)] border-[color:var(--status-live)]/50"],
    model: ["Model analysis", "text-[color:var(--status-model)] border-[color:var(--status-model)]/50"],
    forecast: ["Model forecast", "text-[color:var(--status-model)] border-[color:var(--status-model)]/50"],
    hindcast: ["Model, past hours", "text-[color:var(--status-model)] border-[color:var(--status-model)]/50"],
    satellite: ["Satellite-derived", "text-ocean-cyan border-ocean-cyan/50"],
    derived: ["Derived dataset", "text-muted-foreground border-border"],
    listed: ["Listed station", "text-muted-foreground border-border"],
  } as const;
  const [label, cls] = map[kind];
  return <span className={cn("whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-medium", cls)}>{label}</span>;
}

export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  // Over the moving globe, panels need a denser background than elsewhere to stay readable
  return <div className={cn("glass-panel rounded-2xl bg-[var(--glass-bg-strong)] text-sm", className)}>{children}</div>;
}

/* ---------- legend ---------- */
export function Legend({ waves, wind, sst, depth, stations }: { waves: boolean; wind: boolean; sst: boolean; depth: boolean; stations: boolean }) {
  const scale = (stops: Array<[number, string]>, unit: string, last: string) => (
    <div className="mt-1 flex items-center gap-1">
      {stops.map(([v, c], i) => (
        <div key={v} className="flex flex-col items-center">
          <span className="h-2 w-7 first:rounded-l last:rounded-r" style={{ background: c }} />
          <span className="mt-0.5 text-[9px] text-muted-foreground">{i === stops.length - 1 ? last : v}</span>
        </div>
      ))}
      <span className="ml-1 text-[9px] text-muted-foreground">{unit}</span>
    </div>
  );
  if (!waves && !wind && !sst && !depth && !stations) return null;
  return (
    <Panel className="space-y-2.5 px-3 py-2.5 text-xs">
      {waves && (
        <div>
          <p>Significant wave height · arrows show travel direction</p>
          {scale(WAVE_STOPS, "m", "6+")}
        </div>
      )}
      {wind && (
        <div>
          <p>Wind at 10 m · arrows point downwind</p>
          {scale(WIND_STOPS, "km/h", "80+")}
        </div>
      )}
      {sst && <p>Sea surface temperature · NASA GIBS MUR colour scale (cold purple/blue → warm orange/red)</p>}
      {depth && <p>Ocean depth · GEBCO shading, darker blue is deeper</p>}
      {stations && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1">
            <span className="size-2 rounded-full bg-[#22d3ee]" /> NDBC buoy / platform
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-2 rounded-full bg-[#a78bfa]" /> CO-OPS tide station
          </span>
        </p>
      )}
    </Panel>
  );
}

/* ---------- model time bar ---------- */
export function ModelTimeBar({ grid, idx, onIdx }: { grid: OceanGrid; idx: number; onIdx: (i: number) => void }) {
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => onIdx(-1), 900);
    return () => clearInterval(id);
  }, [playing, onIdx]);
  const t = grid.times[idx];
  const kind = idx < grid.nowIndex ? "hindcast" : idx === grid.nowIndex ? "model" : "forecast";
  const pct = (grid.nowIndex / Math.max(1, grid.times.length - 1)) * 100;
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
      <button
        onClick={() => setPlaying((p) => !p)}
        className="grid size-8 shrink-0 place-items-center rounded-full border border-border hover:border-ocean-cyan/60"
        aria-label={playing ? "Pause model animation" : "Play model hours"}
      >
        {playing ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
      </button>
      <div className="relative min-w-[10rem] flex-1">
        <div
          className="pointer-events-none absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full"
          style={{
            background: `linear-gradient(90deg, color-mix(in oklab, var(--muted-foreground) 35%, transparent) ${pct}%, color-mix(in oklab, var(--status-model) 55%, transparent) ${pct}%)`,
          }}
        />
        <input
          type="range"
          min={0}
          max={grid.times.length - 1}
          value={idx}
          onChange={(e) => onIdx(Number(e.target.value))}
          aria-label="Model hour"
          className="relative w-full accent-[var(--ocean-cyan)]"
        />
      </div>
      <span className="text-xs tabular-nums">{utc(t)}</span>
      <Kind kind={kind} />
      {idx !== grid.nowIndex && (
        <button onClick={() => onIdx(grid.nowIndex)} className="text-xs text-ocean-cyan hover:underline">
          Now
        </button>
      )}
    </div>
  );
}

/* ---------- station panel ---------- */
function status(time: string | null | undefined) {
  if (!time) return { label: "No current data published", cls: "text-muted-foreground" };
  const h = (Date.now() - new Date(time).getTime()) / 3600_000;
  if (h <= 3) return { label: "Reporting (last 3 h)", cls: "text-[color:var(--status-live)]" };
  if (h <= 24) return { label: `Last report ${Math.round(h)} h ago`, cls: "text-[color:var(--status-model)]" };
  return { label: `Stale: last report ${Math.round(h / 24)} days ago`, cls: "text-[color:var(--status-error)]" };
}

export function StationPanel({ st, onClose, onConditions }: { st: GlobalStation; onClose: () => void; onConditions: () => void }) {
  const [obs, setObs] = useState<StationObservation | null | "loading">("loading");
  const [hist, setHist] = useState<NdbcHistoryPoint[] | null | "loading">(null);
  useEffect(() => {
    let stale = false;
    setObs("loading");
    setHist(st.source === "NDBC" ? "loading" : null);
    const fn = st.source === "NDBC" ? ndbcObservationServerFn : coopsLatestServerFn;
    fn({ data: { id: st.id } })
      .then((o) => !stale && setObs(o as StationObservation))
      .catch(() => !stale && setObs(null));
    if (st.source === "NDBC") {
      ndbcHistoryServerFn({ data: { id: st.id } })
        .then((h) => !stale && setHist((h as { points: NdbcHistoryPoint[] }).points))
        .catch(() => !stale && setHist(null));
    }
    return () => {
      stale = true;
    };
  }, [st]);

  const o = obs && obs !== "loading" ? obs : null;
  const rows = o?.rows.filter((r) => r.value !== "n/a") ?? [];
  const s = status(rows.length ? o?.time : null);
  const series =
    hist && hist !== "loading"
      ? hist.map((p) => ({ t: p.time.slice(5, 13).replace("T", " "), water: p.waterTemp, wave: p.waveHeight, wind: p.windSpeed }))
      : [];
  const has = (k: "water" | "wave" | "wind") => series.some((p) => p[k] != null);

  return (
    <div className="space-y-3 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-display text-xl leading-tight">{st.name || `Station ${st.id}`}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {st.source === "NDBC" ? "NDBC buoy or platform" : "CO-OPS tide station"} · ID {st.id} · {st.program}
          </p>
          <p className="text-xs text-muted-foreground">
            {st.lat.toFixed(3)}°, {st.lon.toFixed(3)}°{st.source === "NDBC" ? ` · ${st.met ? "lists weather sensors" : "no weather sensors listed"}` : ""}
          </p>
        </div>
        <button onClick={onClose} aria-label="Close station details" className="rounded-full p-1 text-muted-foreground hover:text-foreground">
          <X className="size-4" />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Kind kind="listed" />
        {obs !== "loading" && (
          <span className={cn("inline-flex items-center gap-1", s.cls)}>
            <Radio className="size-3" /> {s.label}
          </span>
        )}
      </div>

      <div>
        <div className="flex items-center gap-2">
          <p className="text-xs font-medium">Latest observation</p>
          <Kind kind="measured" />
        </div>
        {obs === "loading" ? (
          <p className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> Fetching from NOAA…
          </p>
        ) : rows.length ? (
          <>
            <p className="mt-1 text-[11px] text-muted-foreground">Observed {utc(o?.time)}</p>
            <dl className="mt-1 divide-y divide-border/50">
              {rows.map((r) => (
                <div key={r.label} className="flex justify-between gap-3 py-1 text-xs">
                  <dt className="text-muted-foreground">{r.label}</dt>
                  <dd className="tabular-nums">{r.value}</dd>
                </div>
              ))}
            </dl>
          </>
        ) : (
          <p className="mt-2 text-xs text-muted-foreground">
            {o?.error ?? "NOAA could not be reached for this station."} Being listed does not mean a station is reporting now.
          </p>
        )}
      </div>

      {st.source === "NDBC" && (
        <div>
          <p className="text-xs font-medium">Last 5 days · historical observations</p>
          {hist === "loading" ? (
            <div className="mt-2 h-28 animate-pulse rounded-lg bg-secondary/60" />
          ) : series.length > 1 && (has("water") || has("wave") || has("wind")) ? (
            <div className="mt-1 h-32">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={series} margin={{ top: 4, right: 4, bottom: 0, left: -22 }}>
                  <CartesianGrid stroke={chartTheme.grid} vertical={false} />
                  <XAxis dataKey="t" tick={{ fill: chartTheme.axis, fontSize: 9 }} interval="preserveStartEnd" minTickGap={40} tickLine={false} axisLine={false} />
                  <YAxis tick={{ fill: chartTheme.axis, fontSize: 9 }} tickLine={false} axisLine={false} />
                  <Tooltip {...chartTheme.tooltip} />
                  {has("water") && <Line dataKey="water" name="Water temp (°C)" stroke="var(--chart-4)" dot={false} strokeWidth={1.5} isAnimationActive={false} connectNulls />}
                  {has("wave") && <Line dataKey="wave" name="Wave height (m)" stroke="var(--ocean-cyan)" dot={false} strokeWidth={1.5} isAnimationActive={false} connectNulls />}
                  {has("wind") && <Line dataKey="wind" name="Wind (m/s)" stroke="var(--ocean-teal)" dot={false} strokeWidth={1.2} isAnimationActive={false} connectNulls />}
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="mt-1 text-xs text-muted-foreground">No hourly history published for this station.</p>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-x-4 gap-y-2 border-t border-border/50 pt-3 text-xs">
        <a
          href={st.source === "NDBC" ? `https://www.ndbc.noaa.gov/station_page.php?station=${st.id}` : `https://tidesandcurrents.noaa.gov/stationhome.html?id=${st.id}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-ocean-cyan hover:underline"
        >
          <ExternalLink className="size-3.5" /> NOAA station page
        </a>
        <button onClick={onConditions} className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
          <MapPin className="size-3.5" /> Model conditions here
        </button>
      </div>
    </div>
  );
}

/* ---------- place panel ---------- */
export type Place = { lat: number; lon: number; name: string; description?: string | undefined };

export function PlacePanel({
  place,
  conditions,
  loading,
  onReload,
  onClose,
  depth,
  nearby,
  onStation,
  sightings,
}: {
  place: Place;
  conditions: (MarineConditions & { cached?: boolean }) | null;
  loading: boolean;
  onReload: () => void;
  onClose: () => void;
  depth: { value: number | null; state: "idle" | "loading" | "ok" | "off" };
  nearby: Array<{ s: GlobalStation; d: number }>;
  onStation: (s: GlobalStation) => void;
  sightings: Array<{ name: string; d: number }>;
}) {
  const values = conditions ? [...conditions.marine, ...conditions.weather] : [];
  return (
    <div className="space-y-3 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 font-display text-xl leading-tight">
            <MapPin className="size-4 shrink-0 text-ocean-cyan" /> {place.name}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {place.lat.toFixed(3)}°, {place.lon.toFixed(3)}°
          </p>
          {place.description && <p className="mt-1 text-xs">{place.description}</p>}
        </div>
        <button onClick={onClose} aria-label="Close location details" className="rounded-full p-1 text-muted-foreground hover:text-foreground">
          <X className="size-4" />
        </button>
      </div>

      {depth.state !== "off" && (
        <div className="rounded-xl border border-border/60 p-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span>{depth.value != null && depth.value < 0 ? "Seafloor depth" : "Ground elevation"}</span>
            <Kind kind="derived" />
          </div>
          <p className="mt-1 font-display text-2xl tabular-nums">
            {depth.state === "loading" ? "…" : depth.value == null ? "n/a" : `${Math.abs(Math.round(depth.value)).toLocaleString()} m`}
          </p>
          <p className="text-[10px] text-muted-foreground">From AWS Terrain Tiles (ETOPO1/GEBCO/SRTM composite) at this zoom level; not a survey sounding.</p>
        </div>
      )}

      <div>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <p className="text-xs font-medium">Marine conditions</p>
            <Kind kind="model" />
          </div>
          <button onClick={onReload} aria-label="Reload conditions" className="rounded-full p-1 text-muted-foreground hover:text-foreground">
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
          </button>
        </div>
        {loading && !conditions ? (
          <div className="mt-2 space-y-1.5">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="h-4 animate-pulse rounded bg-secondary/60" />
            ))}
          </div>
        ) : conditions ? (
          <>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Model hour {utc(conditions.time)}
              {conditions.cached ? " · cached" : ""}
            </p>
            <dl className="mt-1 divide-y divide-border/50">
              {values.map((v) => (
                <div key={v.label} className="flex justify-between gap-3 py-1 text-xs">
                  <dt className="text-muted-foreground">{v.label}</dt>
                  <dd className="tabular-nums">{v.value === null ? "n/a" : `${v.value} ${v.unit}`}</dd>
                </div>
              ))}
            </dl>
            {conditions.forecast.length > 0 && (
              <p className="mt-2 text-[11px] text-muted-foreground">
                Wave forecast:{" "}
                {conditions.forecast
                  .filter((_, i) => i % 6 === 0)
                  .map((f) => `${f.time.slice(11, 16)} ${f.waveHeight ?? "–"} m`)
                  .join(" · ")}
              </p>
            )}
            {conditions.marine.some((m) => m.value != null) && (
              <p className="mt-1 text-[11px] text-muted-foreground">
                On the globe: <span className="text-sky-400">blue arrow = wave travel</span>, <span className="text-pink-400">pink = current flow</span>.
              </p>
            )}
            {conditions.errors.map((e) => (
              <p key={e} className="mt-1 text-[11px] text-[color:var(--status-model)]">
                {e}
              </p>
            ))}
            <p className="mt-1 text-[10px] text-muted-foreground">Open-Meteo Marine and Forecast APIs (CC BY 4.0). {conditions.resolution}</p>
          </>
        ) : null}
      </div>

      <div>
        <p className="text-xs font-medium">NOAA stations within 800 km</p>
        {nearby.length === 0 ? (
          <p className="mt-1 text-xs text-muted-foreground">None listed. The model values above still cover this point.</p>
        ) : (
          <ul className="mt-1 space-y-1">
            {nearby.map(({ s, d }) => (
              <li key={`${s.source}-${s.id}`}>
                <button onClick={() => onStation(s)} className="flex w-full items-center justify-between gap-2 rounded-lg px-1 py-1 text-left text-xs hover:bg-secondary/50">
                  <span className="truncate">
                    {s.name || s.id} <span className="text-muted-foreground">· {s.source} {s.id}</span>
                  </span>
                  <span className="shrink-0 text-muted-foreground">{Math.round(d)} km</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {sightings.length > 0 && (
        <div>
          <p className="text-xs font-medium">Located identifications within 500 km</p>
          {sightings.map((x, i) => (
            <p key={i} className="text-xs text-muted-foreground">
              {x.name} · {Math.round(x.d)} km
            </p>
          ))}
        </div>
      )}

      <Link
        to="/marine-ai"
        search={{
          mode: "globe",
          lat: Number(place.lat.toFixed(4)),
          lon: Number(place.lon.toFixed(4)),
          place: place.name,
          q: `What do the available observations and models show for ${place.name} right now?`,
        } as never}
        className="flex items-center justify-center gap-1.5 rounded-xl bg-[image:var(--gradient-ocean)] px-3 py-2 text-xs font-medium text-primary-foreground"
      >
        <Bot className="size-4" /> Ask Marine AI about this place
      </Link>
    </div>
  );
}
