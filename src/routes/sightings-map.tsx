import "leaflet/dist/leaflet.css";
import { createFileRoute } from "@tanstack/react-router";
import { Info, Loader2, MapPin } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { localHistoryAsRecords } from "@/lib/local-identifications";
import type { PredictionHistoryRecord } from "@/lib/prediction-history";
import { HeroBand } from "@/components/visual/Hero";

export const Route = createFileRoute("/sightings-map")({
  head: () => ({
    meta: [
      { title: "Marine Sightings Map — AquaIntel AI" },
      {
        name: "description",
        content: "Map of your own fish identifications saved with a location, kept in your browser.",
      },
    ],
  }),
  component: SightingsMap,
});

function SightingsMap() {
  const [records, setRecords] = useState<PredictionHistoryRecord[] | null>(null);
  const [species, setSpecies] = useState("all");
  const [place, setPlace] = useState("");
  const [selected, setSelected] = useState<PredictionHistoryRecord | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<import("leaflet").Map | null>(null);
  const layerRef = useRef<import("leaflet").LayerGroup | null>(null);
  const LRef = useRef<typeof import("leaflet") | null>(null);

  useEffect(() => {
    // Only this browser's own identifications: nothing is shared between visitors
    setRecords(localHistoryAsRecords() as PredictionHistoryRecord[]);
  }, []);

  const located = useMemo(
    () =>
      (records ?? []).filter(
        (r) => typeof r.latitude === "number" && typeof r.longitude === "number",
      ),
    [records],
  );
  const speciesOptions = useMemo(
    () =>
      [...new Set(located.filter((r) => r.identified !== false).map((r) => r.common_name))].sort(),
    [located],
  );
  const filtered = useMemo(
    () =>
      located.filter(
        (r) =>
          !r.demo &&
          (species === "all" || r.common_name === species) &&
          (!place.trim() ||
            (r.location_label ?? "").toLowerCase().includes(place.trim().toLowerCase())),
      ),
    [located, species, place],
  );

  // init map once
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!mapEl.current || mapRef.current) return;
      const L = (await import("leaflet")).default;
      if (cancelled || !mapEl.current) return;
      LRef.current = L;
      const map = L.map(mapEl.current, { center: [11, 78], zoom: 5, minZoom: 2, maxZoom: 14 });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        subdomains: "abcd",
      }).addTo(map);
      layerRef.current = L.layerGroup().addTo(map);
      mapRef.current = map;
      setMapReady(true);
      setTimeout(() => map.invalidateSize(), 50);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // redraw markers on filter change
  useEffect(() => {
    const L = LRef.current;
    const layer = layerRef.current;
    if (!L || !layer || !mapRef.current) return;
    layer.clearLayers();
    for (const r of filtered) {
      const color = r.demo ? "#f59e0b" : r.identified === false ? "#94a3b8" : "#22d3ee";
      const m = L.circleMarker([r.latitude!, r.longitude!], {
        radius: 8,
        color,
        weight: 2,
        fillColor: color,
        fillOpacity: 0.55,
      });
      m.bindTooltip(`${r.common_name}${r.demo ? " (demo)" : ""}`);
      m.on("click", () => setSelected(r));
      m.addTo(layer);
    }
    if (filtered.length > 0) {
      const b = L.latLngBounds(
        filtered.map((r) => [r.latitude!, r.longitude!] as [number, number]),
      );
      mapRef.current.fitBounds(b.pad(0.3), { maxZoom: 8 });
    }
  }, [filtered, records, mapReady]);

  return (
    <div className="pb-24">
      <HeroBand
        photo="turtle"
        title="Sightings"
        lede={'Your own identifications saved with a location, kept only in this browser. A location is recorded only when you tick "Save my location with this result" on the Fish identification page, and it is never sent to the server.'}
      />
      <div className="mx-auto max-w-7xl px-4">

      <div className="glass mt-6 flex flex-wrap items-center gap-3 rounded-2xl p-4 text-sm">
        <label className="flex items-center gap-2">
          Species
          <select
            value={species}
            onChange={(e) => setSpecies(e.target.value)}
            className="rounded-lg border border-border bg-secondary/40 px-2 py-1.5"
          >
            <option value="all">All species</option>
            {speciesOptions.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <Input
          value={place}
          onChange={(e) => setPlace(e.target.value)}
          placeholder="Filter by place name…"
          className="h-9 w-56"
        />
        <span className="ml-auto flex flex-wrap items-center gap-3 text-xs">
          <span className="flex items-center gap-1">
            <span className="size-3 rounded-full bg-cyan-400" /> Real identification
          </span>
          <span className="flex items-center gap-1">
            <span className="size-3 rounded-full bg-slate-400" /> Rejected / unidentified
          </span>
        </span>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="glass relative overflow-hidden rounded-[2rem] p-2">
          {records === null && (
            <div className="absolute inset-0 z-[500] grid place-items-center bg-background/50">
              <Loader2 className="size-6 animate-spin" />
            </div>
          )}
          <div ref={mapEl} className="h-[520px] w-full rounded-[1.5rem]" />
        </div>
        <div className="glass rounded-[2rem] p-5 text-sm">
          <h3 className="flex items-center gap-2 font-semibold">
            <MapPin className="size-4" /> Selected sighting
          </h3>
          {selected ? (
            <dl className="mt-4 space-y-3">
              {selected.demo && (
                <Badge variant="outline" className="border-amber-400/60 text-amber-300">
                  Demo record — not a real sighting
                </Badge>
              )}
              <div>
                <dt className="text-xs uppercase text-muted-foreground">Species</dt>
                <dd className="font-semibold">{selected.common_name}</dd>
                <dd className="italic text-muted-foreground">{selected.scientific_name}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase text-muted-foreground">Confidence</dt>
                <dd>{selected.confidence}%</dd>
              </div>
              <div>
                <dt className="text-xs uppercase text-muted-foreground">Engine</dt>
                <dd>{selected.engine ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase text-muted-foreground">Coordinates</dt>
                <dd className="tabular-nums">
                  {selected.latitude!.toFixed(4)}°, {selected.longitude!.toFixed(4)}°
                </dd>
              </div>
              {selected.location_label && (
                <div>
                  <dt className="text-xs uppercase text-muted-foreground">Place</dt>
                  <dd>{selected.location_label}</dd>
                </div>
              )}
              <div>
                <dt className="text-xs uppercase text-muted-foreground">Date</dt>
                <dd>{new Date(selected.created_at).toLocaleString()}</dd>
              </div>
            </dl>
          ) : (
            <p className="mt-4 text-muted-foreground">Click a marker to see its details.</p>
          )}
          <div className="mt-6 border-t border-border/60 pt-4 text-xs text-muted-foreground">
            <p>
              <b className="text-foreground">{filtered.length}</b> shown ·{" "}
              {located.length} of your located identifications
            </p>
            <p className="mt-2 flex gap-1">
              <Info className="mt-0.5 size-3.5 shrink-0" />
              Real records appear after identifying a fish with location sharing on.
            </p>
          </div>
        </div>
      </div>
      </div>
    </div>
  );
}
