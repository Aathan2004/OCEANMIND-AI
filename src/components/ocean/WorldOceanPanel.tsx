import { Link } from "@tanstack/react-router";
import { Globe2, Loader2, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { OCEAN_LOCATIONS, type MarineConditions, type MarineForecastPoint } from "@/lib/marine-live";
import { marineConditionsServerFn, marineForecastServerFn } from "@/lib/marine-live-server";
import {
  globalStationsServerFn,
  ndbcHistoryServerFn,
  type GlobalStation,
  type NdbcHistoryPoint,
} from "@/lib/noaa-global-server";

type Place = { name: string; lat: number; lon: number };

function km(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const tickTime = (t: string) => `${t.slice(8, 10)}/${t.slice(5, 7)} ${t.slice(11, 13)}h`;

/** Worldwide ocean conditions: Open-Meteo model data for any point + nearest real NOAA NDBC buoy. */
export function WorldOceanPanel() {
  const [place, setPlace] = useState<Place>({ name: "Chennai", lat: 13.05, lon: 80.35 });
  const [query, setQuery] = useState("");
  const [searchMsg, setSearchMsg] = useState("");
  const [cond, setCond] = useState<MarineConditions | null>(null);
  const [fc, setFc] = useState<MarineForecastPoint[]>([]);
  const [loading, setLoading] = useState(false);
  const [stations, setStations] = useState<GlobalStation[]>([]);
  const [buoy, setBuoy] = useState<{ st: GlobalStation; d: number } | null>(null);
  const [hist, setHist] = useState<{ points: NdbcHistoryPoint[]; error?: string } | null>(null);

  useEffect(() => {
    globalStationsServerFn().then((l) => setStations(l as GlobalStation[])).catch(() => setStations([]));
  }, []);

  useEffect(() => {
    let stale = false;
    setLoading(true);
    setCond(null);
    setFc([]);
    Promise.all([
      marineConditionsServerFn({ data: { lat: place.lat, lon: place.lon, name: place.name } }),
      marineForecastServerFn({ data: { lat: place.lat, lon: place.lon, days: 7 } }),
    ])
      .then(([c, f]) => {
        if (stale) return;
        setCond(c as MarineConditions);
        setFc((f as { points: MarineForecastPoint[] }).points);
      })
      .catch(() => {})
      .finally(() => !stale && setLoading(false));
    return () => {
      stale = true;
    };
  }, [place]);

  const nearest = useMemo(
    () =>
      stations
        .filter((s) => s.source === "NDBC" && s.met)
        .map((s) => ({ st: s, d: km(place, s) }))
        .sort((a, b) => a.d - b.d)
        .slice(0, 5),
    [stations, place],
  );

  // Pick the nearest buoy that actually has recent data (within 1,000 km)
  useEffect(() => {
    let stale = false;
    setBuoy(null);
    setHist(null);
    (async () => {
      for (const n of nearest.filter((x) => x.d < 1000)) {
        const h = (await ndbcHistoryServerFn({ data: { id: n.st.id } })) as { points: NdbcHistoryPoint[]; error?: string };
        if (stale) return;
        if (!h.error && h.points.length) {
          setBuoy(n);
          setHist(h);
          return;
        }
      }
      if (!stale) setHist({ points: [], error: "none" });
    })();
    return () => {
      stale = true;
    };
  }, [nearest]);

  const search = async () => {
    const q = query.trim();
    if (!q) return;
    const local = OCEAN_LOCATIONS.find((l) => l.name.toLowerCase().includes(q.toLowerCase()));
    if (local) return setPlace({ name: local.name, lat: local.lat, lon: local.lon });
    try {
      const j = await (await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=1&name=${encodeURIComponent(q)}`)).json();
      const g = j?.results?.[0];
      if (g) {
        setSearchMsg("");
        setPlace({ name: `${g.name}${g.country ? `, ${g.country}` : ""}`, lat: g.latitude, lon: g.longitude });
      } else setSearchMsg("Place not found.");
    } catch {
      setSearchMsg("Search unavailable.");
    }
  };

  const v = (label: string) => {
    const x = [...(cond?.marine ?? []), ...(cond?.weather ?? [])].find((m) => m.label === label);
    return x?.value == null ? "n/a" : `${x.value} ${x.unit}`;
  };

  return (
    <section className="glass mt-6 rounded-[2rem] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <Globe2 className="size-5 text-ocean-cyan" /> Worldwide ocean conditions
        </h2>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void search();
          }}
        >
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Any coastal place or ocean…" className="h-9 w-56" />
          <Button size="sm" variant="secondary" type="submit" aria-label="Search">
            <Search className="size-4" />
          </Button>
        </form>
      </div>
      {searchMsg && <p className="mt-1 text-xs text-amber-300">{searchMsg}</p>}
      <div className="mt-3 flex flex-wrap gap-1">
        {OCEAN_LOCATIONS.map((l) => (
          <button
            key={l.id}
            onClick={() => setPlace({ name: l.name, lat: l.lat, lon: l.lon })}
            className={`rounded-full border px-2.5 py-0.5 text-xs ${l.name === place.name ? "border-cyan-400 text-cyan-200" : "hover:bg-secondary"}`}
          >
            {l.name}
          </button>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
        <b>{place.name}</b>
        <span className="text-muted-foreground">
          {place.lat.toFixed(2)}°, {place.lon.toFixed(2)}°
        </span>
        <Badge variant="outline" className="border-amber-400/60 text-amber-300">
          Model analysis / forecast (Open-Meteo)
        </Badge>
        {cond?.time && <span className="text-xs text-muted-foreground">model hour {new Date(cond.time).toUTCString()}</span>}
        <Link
          to="/earth-explorer"
          search={{ lat: place.lat, lon: place.lon, alt: 600000 } as never}
          className="ml-auto text-xs underline"
        >
          Open in 3D Earth
        </Link>
      </div>

      {loading ? (
        <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Loading model data…
        </p>
      ) : (
        <>
          <div className="mt-3 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {["Sea surface temperature", "Wave height", "Swell height", "Ocean current speed", "Wind speed", "Air temperature"].map((l) => (
              <div key={l} className="rounded-2xl border border-border/60 p-3">
                <p className="font-display text-xl font-bold tabular-nums">{v(l)}</p>
                <p className="text-xs text-muted-foreground">{l}</p>
              </div>
            ))}
          </div>
          {cond?.errors?.map((e) => (
            <p key={e} className="mt-2 text-xs text-amber-300">
              {e}
            </p>
          ))}
          {fc.length > 0 && (
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              {[
                { key: "waveHeight", label: "Wave height forecast (m)", color: "#38bdf8" },
                { key: "sst", label: "Sea-surface temperature forecast (°C)", color: "#f97316" },
              ].map((c) => (
                <div key={c.key} className="rounded-2xl border border-border/60 p-3">
                  <p className="text-xs font-semibold">{c.label} · next 7 days · hourly model</p>
                  <div className="mt-2 h-48">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={fc}>
                        <CartesianGrid stroke="var(--border)" vertical={false} />
                        <XAxis dataKey="time" tickFormatter={tickTime} tick={{ fontSize: 10 }} minTickGap={40} />
                        <YAxis tick={{ fontSize: 10 }} domain={["auto", "auto"]} width={36} />
                        <Tooltip labelFormatter={(t) => new Date(String(t)).toUTCString()} contentStyle={{ background: "var(--card)", border: "1px solid var(--border)" }} />
                        <Line type="monotone" dataKey={c.key} stroke={c.color} dot={false} strokeWidth={2} connectNulls />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      <div className="mt-5 border-t border-border/60 pt-4">
        <h3 className="text-sm font-semibold">Nearest NOAA buoy with recent in-situ data</h3>
        {hist === null ? (
          <p className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-3 animate-spin" /> Checking nearby NOAA NDBC stations…
          </p>
        ) : !buoy ? (
          <p className="mt-2 text-xs text-muted-foreground">
            No NOAA NDBC buoy within 1,000 km is currently publishing data
            {nearest[0] ? ` (nearest listed: ${nearest[0].st.name || nearest[0].st.id}, ${Math.round(nearest[0].d)} km)` : ""}. The
            model values above still cover this location.
          </p>
        ) : (
          <>
            <p className="mt-1 text-xs text-muted-foreground">
              <Badge variant="outline" className="mr-2 border-emerald-400/60 text-emerald-300">
                In-situ observation
              </Badge>
              {buoy.st.name || buoy.st.id} (NDBC {buoy.st.id}) · {Math.round(buoy.d)} km away · last 5 days ·{" "}
              <a className="underline" href={`https://www.ndbc.noaa.gov/station_page.php?station=${buoy.st.id}`} target="_blank" rel="noreferrer">
                NOAA station page
              </a>
            </p>
            <div className="mt-2 h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={hist!.points}>
                  <CartesianGrid stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="time" tickFormatter={tickTime} tick={{ fontSize: 10 }} minTickGap={40} />
                  <YAxis tick={{ fontSize: 10 }} width={36} />
                  <Tooltip labelFormatter={(t) => new Date(String(t)).toUTCString()} contentStyle={{ background: "var(--card)", border: "1px solid var(--border)" }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Line type="monotone" dataKey="waterTemp" name="Water temp (°C)" stroke="#f97316" dot={false} connectNulls />
                  <Line type="monotone" dataKey="waveHeight" name="Wave height (m)" stroke="#38bdf8" dot={false} connectNulls />
                  <Line type="monotone" dataKey="windSpeed" name="Wind (m/s)" stroke="#a78bfa" dot={false} connectNulls />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </div>
      <p className="mt-3 text-[11px] text-muted-foreground">
        Sources: Open-Meteo Marine &amp; Forecast APIs (model data, CC BY 4.0) · NOAA National Data Buoy Center (in-situ
        observations, public domain).
      </p>
    </section>
  );
}
