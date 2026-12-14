import "leaflet/dist/leaflet.css";

import { Link } from "@tanstack/react-router";
import { ExternalLink, Globe2, Loader2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { chartTheme, fmtTime, KindBadge, SectionHead, Skeleton } from "@/components/dashboard/common";
import { EARTH_MODES, gibsUrl, defaultGibsDate } from "@/lib/earth-layers";
import { ndbcObservationServerFn, type GlobalStation, type StationObservation } from "@/lib/noaa-global-server";

const COLORS = { NDBC: "#62d6e8", "CO-OPS": "#5fd3a8" } as const;

export function StationMap({ stations }: { stations: GlobalStation[] | null | undefined }) {
  const host = useRef<HTMLDivElement>(null);
  const mapRef = useRef<import("leaflet").Map | null>(null);
  const layerRef = useRef<import("leaflet").LayerGroup | null>(null);
  const [selected, setSelected] = useState<GlobalStation | null>(null);
  const [obs, setObs] = useState<StationObservation | "loading" | null>(null);
  const [filter, setFilter] = useState<"all" | "NDBC" | "CO-OPS">("all");

  const shown = useMemo(() => (stations ?? []).filter((s) => filter === "all" || s.source === filter), [stations, filter]);

  const counts = useMemo(() => {
    const list = stations ?? [];
    return {
      total: list.length,
      ndbc: list.filter((s) => s.source === "NDBC").length,
      coops: list.filter((s) => s.source === "CO-OPS").length,
      met: list.filter((s) => s.source === "NDBC" && s.met).length,
    };
  }, [stations]);

  // Exact distribution: number of listed stations in each 10° latitude band
  const bands = useMemo(() => {
    const b: Record<number, number> = {};
    for (const s of stations ?? []) {
      const k = Math.floor(s.lat / 10) * 10;
      b[k] = (b[k] ?? 0) + 1;
    }
    return Object.entries(b)
      .map(([k, n]) => ({ band: Number(k), label: `${Math.abs(Number(k))}°${Number(k) >= 0 ? "N" : "S"}`, n }))
      .sort((a, b) => b.band - a.band);
  }, [stations]);

  // Map setup
  useEffect(() => {
    let disposed = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (disposed || !host.current || mapRef.current) return;
      const map = L.map(host.current, {
        center: [20, 0],
        zoom: 2,
        minZoom: 1,
        maxZoom: 8,
        worldCopyJump: true,
        preferCanvas: true,
        attributionControl: true,
        scrollWheelZoom: false,
        // On touch screens one-finger drags should scroll the page, not pan the map
        dragging: !window.matchMedia("(pointer: coarse)").matches,
      });
      const spec = EARTH_MODES[0]!.layers[0]!;
      L.tileLayer(gibsUrl(spec, defaultGibsDate()), {
        maxNativeZoom: 8,
        maxZoom: 8,
        className: "station-tiles",
        attribution: 'Imagery: <a href="https://earthdata.nasa.gov/gibs" target="_blank" rel="noreferrer">NASA GIBS</a> · Stations: NOAA NDBC & CO-OPS',
      }).addTo(map);
      map.on("focus", () => map.scrollWheelZoom.enable());
      map.on("blur", () => map.scrollWheelZoom.disable());
      layerRef.current = L.layerGroup().addTo(map);
      mapRef.current = map;
      setTimeout(() => map.invalidateSize(), 50);
    })();
    return () => {
      disposed = true;
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, []);

  // Markers
  useEffect(() => {
    let alive = true;
    (async () => {
      const L = (await import("leaflet")).default;
      const layer = layerRef.current;
      if (!alive || !layer) return;
      layer.clearLayers();
      const renderer = L.canvas({ padding: 0.3 });
      for (const s of shown) {
        const isSel = selected?.id === s.id && selected.source === s.source;
        L.circleMarker([s.lat, s.lon], {
          renderer,
          radius: isSel ? 7 : 3,
          weight: isSel ? 2 : 0.5,
          color: isSel ? "#ffffff" : "#04121f",
          fillColor: COLORS[s.source],
          fillOpacity: 0.9,
        })
          .bindTooltip(`${s.name || s.id} · ${s.source} ${s.id}`, { direction: "top" })
          .on("click", () => setSelected(s))
          .addTo(layer);
      }
    })();
    return () => {
      alive = false;
    };
  }, [shown, selected, stations]);

  useEffect(() => {
    setObs(null);
    if (!selected || selected.source !== "NDBC") return;
    let stale = false;
    setObs("loading");
    ndbcObservationServerFn({ data: { id: selected.id } })
      .then((o) => !stale && setObs(o as StationObservation))
      .catch(() => !stale && setObs({ id: selected.id, source: "NDBC", time: null, rows: [], error: "Request failed." }));
    return () => {
      stale = true;
    };
  }, [selected]);

  return (
    <section>
      <SectionHead
        title="Global ocean stations"
        lede="Every NOAA buoy and tide station in NOAA's published station lists. Being listed does not mean a station is reporting today; select one to fetch its latest reading."
        to="/earth-explorer"
        action="Open the 3D Earth"
      />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,8fr)_minmax(0,4fr)]">
        <div className="glass-panel relative overflow-hidden rounded-[1.5rem] p-0">
          <div ref={host} className="station-map h-[22rem] w-full sm:h-[28rem] lg:h-[32rem]" aria-label="Map of NOAA stations" />
          {stations === undefined && (
            <div className="absolute inset-0 grid place-items-center bg-background/40 text-sm text-muted-foreground">
              <span className="flex items-center gap-2">
                <Loader2 className="size-4 animate-spin" /> Loading NOAA station lists…
              </span>
            </div>
          )}
          {stations === null && (
            <div className="absolute inset-0 grid place-items-center bg-background/60 p-6 text-center text-sm">
              The NOAA station lists could not be loaded right now. No stations are drawn rather than an old or invented set.
            </div>
          )}
          <div className="absolute right-3 top-3 z-[500] flex gap-1 rounded-full bg-background/80 p-1 text-xs backdrop-blur">
            {(["all", "NDBC", "CO-OPS"] as const).map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                aria-pressed={filter === f}
                className={`rounded-full px-3 py-1 ${filter === f ? "bg-secondary text-foreground" : "text-muted-foreground"}`}
              >
                {f === "all" ? "All" : f === "NDBC" ? "Buoys (NDBC)" : "Tide stations (CO-OPS)"}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-4">
          {selected ? (
            <div className="glass-panel rounded-[1.5rem] p-5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-display text-2xl leading-tight">{selected.name || `Station ${selected.id}`}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {selected.source === "NDBC" ? "NDBC buoy / platform" : "CO-OPS tide station"} {selected.id} · {selected.program} ·{" "}
                    {selected.lat.toFixed(2)}°, {selected.lon.toFixed(2)}°
                  </p>
                </div>
                <button onClick={() => setSelected(null)} aria-label="Close station details" className="rounded-full p-1 text-muted-foreground hover:text-foreground">
                  <X className="size-4" />
                </button>
              </div>
              {selected.source === "NDBC" ? (
                obs === "loading" ? (
                  <div className="mt-4 space-y-2">
                    {Array.from({ length: 4 }, (_, i) => (
                      <Skeleton key={i} className="h-5 w-full" />
                    ))}
                  </div>
                ) : obs && !obs.error && obs.rows.some((r) => r.value !== "n/a") ? (
                  <div className="mt-4">
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <KindBadge kind="measured" /> {fmtTime(obs.time)}
                    </div>
                    <dl className="mt-2 divide-y divide-border/60 text-sm">
                      {obs.rows
                        .filter((r) => r.value !== "n/a")
                        .map((r) => (
                          <div key={r.label} className="flex justify-between gap-3 py-1.5">
                            <dt className="text-muted-foreground">{r.label}</dt>
                            <dd className="tabular-nums">{r.value}</dd>
                          </div>
                        ))}
                    </dl>
                  </div>
                ) : obs ? (
                  <p className="mt-4 text-sm text-muted-foreground">
                    No recent standard meteorological reading is published for this station. It may report other data types, or be offline.
                  </p>
                ) : null
              ) : (
                <p className="mt-4 text-sm text-muted-foreground">
                  Tide-station readings (water level, temperature) are shown on Ocean intelligence for US stations, or on NOAA Tides & Currents.
                </p>
              )}
              <div className="mt-4 flex flex-wrap gap-3 text-xs">
                <Link
                  to="/earth-explorer"
                  search={{ lat: selected.lat, lon: selected.lon, alt: 1_500_000 } as never}
                  className="inline-flex items-center gap-1 text-ocean-cyan hover:underline"
                >
                  <Globe2 className="size-3.5" /> View in 3D Earth
                </Link>
                <a
                  href={
                    selected.source === "NDBC"
                      ? `https://www.ndbc.noaa.gov/station_page.php?station=${selected.id}`
                      : `https://tidesandcurrents.noaa.gov/stationhome.html?id=${selected.id}`
                  }
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
                >
                  <ExternalLink className="size-3.5" /> NOAA station page
                </a>
              </div>
            </div>
          ) : (
            <div className="glass-panel rounded-[1.5rem] p-5 text-sm text-muted-foreground">
              Select a point on the map to see the station and fetch its latest reading.
            </div>
          )}

          <div className="glass-panel rounded-[1.5rem] p-5">
            <div className="grid grid-cols-3 gap-3">
              {[
                ["Listed", counts.total],
                ["Buoys", counts.ndbc],
                ["Tide stations", counts.coops],
              ].map(([k, v]) => (
                <div key={k as string}>
                  <p className="font-display text-2xl tabular-nums">{stations ? (v as number).toLocaleString() : "—"}</p>
                  <p className="text-xs text-muted-foreground">{k}</p>
                </div>
              ))}
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">
              {stations ? `${counts.met.toLocaleString()} of the buoys list weather sensors. ` : ""}Counts are of listed stations, not stations reporting now.
            </p>
            <p className="mt-4 text-xs text-muted-foreground">Listed stations by latitude band</p>
            <div className="mt-1 h-40">
              {stations ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={bands} layout="vertical" margin={{ top: 0, right: 8, bottom: 0, left: -12 }}>
                    <XAxis type="number" hide />
                    <YAxis type="category" dataKey="label" tick={{ fill: chartTheme.axis, fontSize: 10 }} tickLine={false} axisLine={false} width={44} interval={0} />
                    <Tooltip {...chartTheme.tooltip} cursor={{ fill: "color-mix(in oklab, var(--foreground) 6%, transparent)" }} formatter={(v) => [v, "stations"]} />
                    <Bar dataKey="n" fill="var(--ocean-cyan)" radius={[0, 4, 4, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <Skeleton className="h-full w-full" />
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
