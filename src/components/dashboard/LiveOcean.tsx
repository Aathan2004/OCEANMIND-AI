import { ArrowUp, Radio, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { chartTheme, fmtTime, KindBadge, SectionHead, Skeleton } from "@/components/dashboard/common";
import { OCEAN_LOCATIONS, type MarineConditions, type OceanLocation } from "@/lib/marine-live";
import { marineConditionsServerFn } from "@/lib/marine-live-server";
import { ndbcObservationServerFn, type GlobalStation, type StationObservation } from "@/lib/noaa-global-server";

type Conditions = MarineConditions & { cached?: boolean };

/** Two offshore points inside dense NOAA buoy coverage, so a measured reading can sit beside the model. */
const BUOY_COVERED: OceanLocation[] = [
  { id: "monterey", name: "Monterey Bay, USA", kind: "bay", lat: 36.75, lon: -122.4, altitude: 250_000, description: "Central California coast, Pacific Ocean (offshore point)." },
  { id: "hilo", name: "Hawaiʻi, USA", kind: "island", lat: 19.6, lon: -156.2, altitude: 400_000, description: "Off the Kona coast of the Island of Hawaiʻi, Pacific Ocean (offshore point)." },
];
export const DASHBOARD_LOCATIONS: OceanLocation[] = [...OCEAN_LOCATIONS, ...BUOY_COVERED];

function km(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function pick(c: Conditions | null, label: string) {
  if (!c) return null;
  return [...c.marine, ...c.weather].find((v) => v.label === label) ?? null;
}

function compass(deg: number) {
  return ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(deg / 45) % 8];
}

function Reading({ label, value, unit, dir, dp = 1 }: { label: string; value: number | null | undefined; unit: string; dir?: number | null | undefined; dp?: number }) {
  return (
    <div className="min-w-0 border-t border-border/60 pt-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 flex items-baseline gap-1.5 font-display text-3xl tabular-nums">
        {value == null ? <span className="text-xl text-muted-foreground">n/a</span> : value.toFixed(value >= 100 ? 0 : dp)}
        {value != null && <span className="font-sans text-sm text-muted-foreground">{unit}</span>}
        {dir != null && (
          <span className="ml-auto inline-flex items-center gap-1 font-sans text-xs text-muted-foreground" title={`From ${Math.round(dir)}°`}>
            <ArrowUp className="size-3.5" style={{ transform: `rotate(${dir + 180}deg)` }} />
            {compass(dir)}
          </span>
        )}
      </p>
    </div>
  );
}

type Buoy = { st: GlobalStation; d: number; obs: StationObservation } | null | "none";

export function LiveOcean({
  location,
  onLocation,
  stations,
  onConditions,
}: {
  location: OceanLocation;
  onLocation: (l: OceanLocation) => void;
  stations: GlobalStation[] | null | undefined;
  onConditions?: (c: Conditions | null) => void;
}) {
  const [cond, setCond] = useState<Conditions | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");
  const [buoy, setBuoy] = useState<Buoy>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let stale = false;
    setState("loading");
    setCond(null);
    onConditions?.(null);
    marineConditionsServerFn({ data: { lat: location.lat, lon: location.lon, name: location.name } })
      .then((c) => {
        if (stale) return;
        const cc = c as Conditions;
        const usable = cc.marine.some((v) => v.value != null);
        setCond(cc);
        setState(usable ? "ok" : "error");
        onConditions?.(usable ? cc : null);
      })
      .catch(() => !stale && setState("error"));
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location, tick]);

  // Nearest NOAA NDBC buoy (with meteorological sensors) that has a recent observation, within 1,000 km
  const nearest = useMemo(
    () =>
      (stations ?? [])
        .filter((s) => s.source === "NDBC" && s.met)
        .map((s) => ({ st: s, d: km(location, s) }))
        .filter((x) => x.d < 1000)
        .sort((a, b) => a.d - b.d)
        .slice(0, 4),
    [stations, location],
  );
  useEffect(() => {
    let stale = false;
    setBuoy(null);
    if (stations === undefined) return;
    (async () => {
      for (const n of nearest) {
        const o = (await ndbcObservationServerFn({ data: { id: n.st.id } }).catch(() => null)) as StationObservation | null;
        if (stale) return;
        const fresh = o?.time && Date.now() - new Date(o.time).getTime() < 24 * 3600_000;
        if (o && !o.error && fresh && o.rows.some((r) => r.value !== "n/a")) {
          setBuoy({ ...n, obs: o });
          return;
        }
      }
      if (!stale) setBuoy("none");
    })();
    return () => {
      stale = true;
    };
  }, [nearest, stations]);

  const closestListed = useMemo(
    () =>
      (stations ?? [])
        .filter((s) => s.source === "NDBC" && s.met)
        .map((s) => ({ st: s, d: km(location, s) }))
        .sort((a, b) => a.d - b.d)[0] ?? null,
    [stations, location],
  );

  const series = (cond?.forecast ?? []).map((f) => ({
    t: new Date(f.time).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }),
    wave: f.waveHeight,
    sst: f.sst,
  }));

  const sst = pick(cond, "Sea surface temperature");
  const wave = pick(cond, "Wave height");
  const period = pick(cond, "Wave period");
  const waveDir = pick(cond, "Wave direction");
  const wind = pick(cond, "Wind speed");
  const windDir = pick(cond, "Wind direction");
  const swell = pick(cond, "Swell height");
  const air = pick(cond, "Air temperature");

  return (
    <section id="live-ocean" className="scroll-mt-6">
      <SectionHead
        title="Live ocean intelligence"
        lede="Model conditions for the chosen place, and the nearest NOAA buoy's own measurements when one is in range. The two are labelled separately because they are different kinds of data."
        to="/ocean-dashboard"
        action="Worldwide ocean intelligence"
      />

      <div className="-mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
        {DASHBOARD_LOCATIONS.map((l) => (
          <button
            key={l.id}
            onClick={() => onLocation(l)}
            aria-pressed={l.id === location.id}
            className={`shrink-0 rounded-full border px-3.5 py-1.5 text-sm transition-colors ${
              l.id === location.id
                ? "border-ocean-cyan/70 bg-ocean-cyan/15 text-foreground"
                : "border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            {l.name}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        {/* Model */}
        <div className="glass-panel rounded-[1.5rem] p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-2xl">{location.name}</h3>
            <KindBadge kind="model" />
            <button
              onClick={() => setTick((t) => t + 1)}
              className="ml-auto inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
              aria-label="Reload model conditions"
            >
              <RefreshCw className={`size-3.5 ${state === "loading" ? "animate-spin" : ""}`} /> Reload
            </button>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {location.lat.toFixed(2)}°, {location.lon.toFixed(2)}° · Open-Meteo marine and weather models ·{" "}
            {state === "ok" ? `model hour ${fmtTime(cond?.time)}` : state === "loading" ? "loading…" : "unavailable"}
          </p>

          {state === "error" ? (
            <p className="mt-6 rounded-xl border border-[color:var(--status-error)]/40 bg-[color:var(--status-error)]/10 p-4 text-sm">
              The marine model returned no values for this point right now
              {cond?.errors.length ? ` (${cond.errors[0]})` : ""}. No numbers are shown rather than estimates.{" "}
              <button className="underline" onClick={() => setTick((t) => t + 1)}>
                Try again
              </button>
            </p>
          ) : (
            <>
              <div className="mt-5 grid grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-3">
                {state === "loading"
                  ? Array.from({ length: 6 }, (_, i) => (
                      <div key={i} className="border-t border-border/60 pt-3">
                        <Skeleton className="h-3 w-20" />
                        <Skeleton className="mt-2 h-8 w-16" />
                      </div>
                    ))
                  : [
                      <Reading key="sst" label="Sea surface temperature" value={sst?.value} unit="°C" />,
                      <Reading key="wave" label="Wave height" value={wave?.value} unit="m" dir={waveDir?.value} dp={2} />,
                      <Reading key="per" label="Wave period" value={period?.value} unit="s" />,
                      <Reading key="wind" label="Wind speed" value={wind?.value} unit="km/h" dir={windDir?.value} />,
                      <Reading key="swell" label="Swell height" value={swell?.value} unit="m" dp={2} />,
                      <Reading key="air" label="Air temperature" value={air?.value} unit="°C" />,
                    ]}
              </div>

              <div className="mt-6">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm">Next 24 hours, model forecast</p>
                  <p className="text-[11px] text-muted-foreground">
                    <span className="mr-3 inline-flex items-center gap-1">
                      <span className="inline-block h-0.5 w-4 rounded bg-[var(--ocean-cyan)]" /> wave height (m)
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="inline-block h-0.5 w-4 rounded bg-[var(--chart-4)]" /> sea surface temp (°C)
                    </span>
                  </p>
                </div>
                <div className="mt-2 h-40">
                  {state === "loading" ? (
                    <Skeleton className="h-full w-full" />
                  ) : series.length ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={series} margin={{ top: 6, right: 0, bottom: 0, left: -6 }}>
                        <defs>
                          <linearGradient id="waveFill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="var(--ocean-cyan)" stopOpacity={0.35} />
                            <stop offset="100%" stopColor="var(--ocean-cyan)" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid stroke={chartTheme.grid} vertical={false} />
                        <XAxis dataKey="t" tick={{ fill: chartTheme.axis, fontSize: 10 }} interval={5} tickLine={false} axisLine={false} />
                        <YAxis yAxisId="w" tick={{ fill: chartTheme.axis, fontSize: 10 }} tickLine={false} axisLine={false} width={40} domain={["auto", "auto"]} tickFormatter={(v: number) => v.toFixed(2)} />
                        <YAxis yAxisId="s" orientation="right" tick={{ fill: chartTheme.axis, fontSize: 10 }} tickLine={false} axisLine={false} width={34} domain={["auto", "auto"]} tickFormatter={(v: number) => v.toFixed(1)} />
                        <Tooltip {...chartTheme.tooltip} />
                        <Area yAxisId="w" type="monotone" dataKey="wave" name="Wave height (m)" stroke="var(--ocean-cyan)" fill="url(#waveFill)" strokeWidth={2} isAnimationActive={false} connectNulls />
                        <Line yAxisId="s" type="monotone" dataKey="sst" name="Sea surface temp (°C)" stroke="var(--chart-4)" strokeWidth={1.5} dot={false} isAnimationActive={false} connectNulls />
                      </ComposedChart>
                    </ResponsiveContainer>
                  ) : (
                    <p className="grid h-full place-items-center text-sm text-muted-foreground">No hourly forecast returned for this point.</p>
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Measured */}
        <div className="glass-panel flex flex-col rounded-[1.5rem] p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <Radio className="size-4 text-[color:var(--status-live)]" />
            <h3 className="font-display text-2xl">Nearest NOAA station</h3>
            <KindBadge kind="measured" />
          </div>
          {stations === undefined || buoy === null ? (
            <div className="mt-5 space-y-3">
              <Skeleton className="h-4 w-48" />
              {Array.from({ length: 5 }, (_, i) => (
                <Skeleton key={i} className="h-6 w-full" />
              ))}
              <p className="text-xs text-muted-foreground">Looking for a NOAA station within 1,000 km with a reading from the last 24 hours…</p>
            </div>
          ) : stations === null ? (
            <p className="mt-5 text-sm text-muted-foreground">The NOAA station list could not be loaded, so no buoy can be matched right now.</p>
          ) : buoy === "none" ? (
            <div className="mt-5 text-sm text-muted-foreground">
              <p>
                No NOAA buoy with weather sensors within 1,000 km of {location.name} has reported in the last 24 hours, so there
                is no measurement to compare with here.
              </p>
              {closestListed && (
                <p className="mt-3">
                  Closest listed NDBC buoy with weather sensors: {closestListed.st.name || closestListed.st.id} ({closestListed.st.id}),{" "}
                  {Math.round(closestListed.d).toLocaleString()} km away.
                </p>
              )}
              <p className="mt-3">The values on the left are model analysis only.</p>
            </div>
          ) : (
            <>
              <p className="mt-1 text-xs text-muted-foreground">
                {buoy.st.name || `Station ${buoy.st.id}`} · NDBC {buoy.st.id} · {Math.round(buoy.d)} km away · observed{" "}
                {fmtTime(buoy.obs.time)}
              </p>
              <dl className="mt-4 divide-y divide-border/60 text-sm">
                {buoy.obs.rows
                  .filter((r) => r.value !== "n/a")
                  .map((r) => (
                    <div key={r.label} className="flex items-baseline justify-between gap-4 py-2">
                      <dt className="text-muted-foreground">{r.label}</dt>
                      <dd className="font-display text-lg tabular-nums">{r.value}</dd>
                    </div>
                  ))}
              </dl>
              <a
                href={`https://www.ndbc.noaa.gov/station_page.php?station=${buoy.st.id}`}
                target="_blank"
                rel="noreferrer"
                className="mt-auto pt-4 text-xs text-ocean-cyan hover:underline"
              >
                Station page on NOAA NDBC
              </a>
            </>
          )}
        </div>
      </div>
      <p className="mt-3 text-[11px] text-muted-foreground">
        Model data: Open-Meteo (CC BY 4.0), MFWAM / ECMWF WAM / Copernicus wave and ocean models. Measured data: NOAA National Data Buoy Center.
      </p>
    </section>
  );
}

