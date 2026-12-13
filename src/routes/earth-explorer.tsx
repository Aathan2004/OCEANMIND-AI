/* eslint-disable @typescript-eslint/no-explicit-any */
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Bot,
  Globe2,
  Loader2,
  MapPin,
  Pause,
  Play,
  RefreshCw,
  RotateCw,
  Search,
  Waves,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  CESIUM_BASE,
  defaultGibsDate,
  EARTH_MODES,
  gibsUrl,
  ION_WORLD_BATHYMETRY,
  type EarthMode,
} from "@/lib/earth-layers";
import { getHistoryServerFn } from "@/lib/identify-server";
import { OCEAN_LOCATIONS, type MarineConditions, type OceanLocation } from "@/lib/marine-live";
import { marineConditionsServerFn } from "@/lib/marine-live-server";
import {
  globalStationsServerFn,
  ndbcObservationServerFn,
  type GlobalStation,
  type StationObservation,
} from "@/lib/noaa-global-server";
import type { PredictionHistoryRecord } from "@/lib/prediction-history";

type Search = {
  lat?: number | undefined;
  lon?: number | undefined;
  alt?: number | undefined;
  mode?: string | undefined;
  loc?: string | undefined;
};

export const Route = createFileRoute("/earth-explorer")({
  validateSearch: (s: Record<string, unknown>): Search => {
    const n = (v: unknown, lim: number) => {
      const x = Number(v);
      return Number.isFinite(x) && Math.abs(x) <= lim ? x : undefined;
    };
    return {
      lat: n(s["lat"], 90),
      lon: n(s["lon"], 180),
      alt: n(s["alt"], 40_000_000),
      mode: typeof s["mode"] === "string" && EARTH_MODES.some((m) => m.id === s["mode"]) ? (s["mode"] as string) : undefined,
      loc: typeof s["loc"] === "string" && OCEAN_LOCATIONS.some((l) => l.id === s["loc"]) ? (s["loc"] as string) : undefined,
    };
  },
  head: () => ({
    meta: [
      { title: "3D Earth Explorer — AquaIntel AI" },
      {
        name: "description",
        content:
          "Interactive 3D Earth with NASA GIBS satellite imagery, GEBCO bathymetry, day/night lighting and live Open-Meteo marine data.",
      },
    ],
  }),
  component: EarthExplorer,
});

type Perf = "low" | "medium" | "high";
type Selected = { lat: number; lon: number; name: string; description?: string | undefined };

const ION_TOKEN = (import.meta.env["VITE_CESIUM_ION_TOKEN"] as string | undefined)?.trim() || "";

function loadCesium(): Promise<any> {
  const w = window as any;
  if (w.Cesium) return Promise.resolve(w.Cesium);
  if (w.__cesiumLoading) return w.__cesiumLoading;
  w.CESIUM_BASE_URL = CESIUM_BASE;
  w.__cesiumLoading = new Promise((resolve, reject) => {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = `${CESIUM_BASE}Widgets/widgets.css`;
    document.head.appendChild(css);
    const s = document.createElement("script");
    s.src = `${CESIUM_BASE}Cesium.js`;
    s.async = true;
    s.onload = () => resolve(w.Cesium);
    s.onerror = () => reject(new Error("Could not load CesiumJS from the CDN"));
    document.head.appendChild(s);
  });
  return w.__cesiumLoading;
}

function km(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function EarthExplorer() {
  const search = Route.useSearch();
  const el = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<any>(null);
  const CRef = useRef<any>(null);
  const arrowsRef = useRef<any[]>([]);
  const rotateRef = useRef(true);
  const atmoRef = useRef(true);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mode, setMode] = useState<EarthMode>(
    EARTH_MODES.find((m) => m.id === search.mode) ?? EARTH_MODES[0]!,
  );
  const [date, setDate] = useState(defaultGibsDate());
  const [playing, setPlaying] = useState(false);
  const [rotate, setRotate] = useState(true);
  const [lighting, setLighting] = useState(true);
  const [exaggeration, setExaggeration] = useState(1);
  const [overlayAlpha, setOverlayAlpha] = useState(0.85);
  const [perf, setPerf] = useState<Perf>("medium");
  const [terrainNote, setTerrainNote] = useState("Smooth ellipsoid (no terrain token configured)");
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchMsg, setSearchMsg] = useState("");
  const [selected, setSelected] = useState<Selected | null>(null);
  const [conditions, setConditions] = useState<(MarineConditions & { cached?: boolean }) | null>(null);
  const [condLoading, setCondLoading] = useState(false);
  const [sightings, setSightings] = useState<PredictionHistoryRecord[]>([]);
  const [cursor, setCursor] = useState<string>("");
  const [stations, setStations] = useState<GlobalStation[]>([]);
  const [obs, setObs] = useState<Record<string, StationObservation | "loading">>({});

  useEffect(() => {
    rotateRef.current = rotate;
  }, [rotate]);

  // ---- 1. Create the viewer (lazy-loaded CesiumJS) ----
  useEffect(() => {
    let destroyed = false;
    let removeTick: (() => void) | null = null;
    loadCesium()
      .then(async (Cesium) => {
        if (destroyed || !el.current) return;
        CRef.current = Cesium;
        if (ION_TOKEN) Cesium.Ion.defaultAccessToken = ION_TOKEN;
        const viewer = new Cesium.Viewer(el.current, {
          baseLayer: false,
          baseLayerPicker: false,
          geocoder: false,
          homeButton: false,
          sceneModePicker: false,
          navigationHelpButton: false,
          animation: false,
          timeline: false,
          fullscreenButton: false,
          infoBox: false,
          selectionIndicator: false,
          shouldAnimate: true,
          requestRenderMode: false,
        });
        viewerRef.current = viewer;
        (window as any).__aquaViewer = viewer; // diagnostics only
        const scene = viewer.scene;
        scene.globe.enableLighting = true;
        scene.globe.showGroundAtmosphere = true;
        scene.skyAtmosphere.show = true;
        scene.fog.enabled = true;
        scene.globe.baseColor = Cesium.Color.fromCssColorString("#0b2540");
        viewer.clock.currentTime = Cesium.JulianDate.now();
        viewer.clock.multiplier = 1;
        (viewer as any).cesiumWidget.creditContainer.style.fontSize = "10px";

        if (ION_TOKEN) {
          try {
            viewer.scene.setTerrain(
              Cesium.Terrain.fromWorldTerrain({ requestVertexNormals: true, requestWaterMask: true }),
            );
            setTerrainNote("Cesium World Terrain (Cesium ion, free community plan)");
          } catch {
            setTerrainNote("Terrain unavailable — smooth ellipsoid fallback");
          }
        }

        // Auto-rotation, paused while the user interacts
        let lastInput = 0;
        const handler = new Cesium.ScreenSpaceEventHandler(scene.canvas);
        const touch = () => (lastInput = Date.now());
        [
          Cesium.ScreenSpaceEventType.LEFT_DOWN,
          Cesium.ScreenSpaceEventType.WHEEL,
          Cesium.ScreenSpaceEventType.PINCH_START,
          Cesium.ScreenSpaceEventType.RIGHT_DOWN,
        ].forEach((t: any) => handler.setInputAction(touch, t));
        handler.setInputAction((e: any) => {
          const c = viewer.camera.pickEllipsoid(e.position);
          if (!c) return;
          const carto = Cesium.Cartographic.fromCartesian(c);
          const lat = Cesium.Math.toDegrees(carto.latitude);
          const lon = Cesium.Math.toDegrees(carto.longitude);
          setSelected({ lat, lon, name: `${lat.toFixed(2)}°, ${lon.toFixed(2)}°` });
        }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
        handler.setInputAction((e: any) => {
          const c = viewer.camera.pickEllipsoid(e.endPosition);
          if (!c) return;
          const carto = Cesium.Cartographic.fromCartesian(c);
          setCursor(
            `${Cesium.Math.toDegrees(carto.latitude).toFixed(2)}°, ${Cesium.Math.toDegrees(carto.longitude).toFixed(2)}°`,
          );
        }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);
        const tick = () => {
          // The night-side ground-atmosphere tint makes close-up views look murky:
          // keep atmosphere for global views only.
          const h = viewer.camera.positionCartographic.height;
          scene.globe.showGroundAtmosphere = atmoRef.current && h > 1_500_000;
          if (!rotateRef.current || Date.now() - lastInput < 4000) return;
          if (viewer.camera.positionCartographic.height < 2_000_000) return;
          viewer.camera.rotate(Cesium.Cartesian3.UNIT_Z, -0.0006);
        };
        viewer.clock.onTick.addEventListener(tick);
        removeTick = () => {
          viewer.clock.onTick.removeEventListener(tick);
          handler.destroy();
        };

        // Quick locations
        for (const l of OCEAN_LOCATIONS) {
          viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(l.lon, l.lat),
            point: { pixelSize: 6, color: Cesium.Color.fromCssColorString("#facc15") },
            label: {
              text: l.name,
              font: "12px sans-serif",
              pixelOffset: new Cesium.Cartesian2(0, -14),
              fillColor: Cesium.Color.fromCssColorString("#fde68a"),
              distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 16_000_000),
            },
          });
        }

        // Initial camera
        const loc = OCEAN_LOCATIONS.find((l) => l.id === search.loc);
        const lat = search.lat ?? loc?.lat ?? 12;
        const lon = search.lon ?? loc?.lon ?? 80;
        viewer.camera.setView({
          destination: Cesium.Cartesian3.fromDegrees(lon, lat, search.alt ?? loc?.altitude ?? 16_000_000),
        });
        if (search.lat !== undefined || loc) {
          setRotate(false);
          setSelected({ lat, lon, name: loc?.name ?? `${lat.toFixed(2)}°, ${lon.toFixed(2)}°`, description: loc?.description });
        }
        setReady(true);
      })
      .catch((e: Error) => setLoadError(e.message));

    getHistoryServerFn()
      .then((r) => setSightings((r as PredictionHistoryRecord[]).filter((x) => x.latitude != null)))
      .catch(() => setSightings([]));

    return () => {
      destroyed = true;
      removeTick?.();
      if (viewerRef.current && !viewerRef.current.isDestroyed()) viewerRef.current.destroy();
      viewerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- 2. Imagery for the chosen Earth mode + date ----
  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = CRef.current;
    if (!ready || !viewer || !Cesium) return;
    viewer.imageryLayers.removeAll(true);
    mode.layers.forEach((spec, i) => {
      const provider =
        spec.kind === "wms"
          ? new Cesium.WebMapServiceImageryProvider({
              url: spec.wmsUrl,
              layers: spec.layer,
              parameters: { transparent: false, format: "image/png" },
              credit: new Cesium.Credit(spec.credit),
            })
          : new Cesium.UrlTemplateImageryProvider({
              url: gibsUrl(spec, date),
              maximumLevel: spec.maxLevel,
              credit: new Cesium.Credit(spec.credit),
            });
      const layer = viewer.imageryLayers.addImageryProvider(provider);
      if (i > 0 && spec.alpha !== undefined) layer.alpha = overlayAlpha;
    });
    // Terrain: bathymetry for underwater mode when a token exists
    if (ION_TOKEN) {
      (async () => {
        try {
          if (mode.underwater) {
            const tp = await Cesium.CesiumTerrainProvider.fromIonAssetId(ION_WORLD_BATHYMETRY);
            viewer.terrainProvider = tp;
            setTerrainNote("Cesium World Bathymetry (GEBCO-based, via Cesium ion)");
          } else {
            viewer.scene.setTerrain(Cesium.Terrain.fromWorldTerrain({ requestVertexNormals: true }));
            setTerrainNote("Cesium World Terrain (Cesium ion, free community plan)");
          }
        } catch {
          setTerrainNote("Terrain unavailable — smooth ellipsoid fallback");
        }
      })();
    }
    if (mode.underwater) setExaggeration((e) => (e < 10 ? 20 : e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, mode, date]);

  useEffect(() => {
    const v = viewerRef.current;
    if (!v) return;
    const n = v.imageryLayers.length;
    for (let i = 1; i < n; i++) {
      const l = v.imageryLayers.get(i);
      if (mode.layers[i]?.alpha !== undefined) l.alpha = overlayAlpha;
    }
  }, [overlayAlpha, mode]);

  useEffect(() => {
    const v = viewerRef.current;
    if (!v) return;
    v.scene.verticalExaggeration = exaggeration;
  }, [exaggeration, ready]);

  useEffect(() => {
    const v = viewerRef.current;
    if (!v) return;
    v.scene.globe.enableLighting = lighting;
    // Fade day/night shading out when zoomed in so local detail stays readable.
    v.scene.globe.lightingFadeOutDistance = 1_500_000;
    v.scene.globe.lightingFadeInDistance = 4_000_000;
  }, [lighting, ready]);

  // Performance presets
  useEffect(() => {
    const v = viewerRef.current;
    if (!v) return;
    const s = v.scene;
    s.globe.maximumScreenSpaceError = perf === "low" ? 4 : perf === "medium" ? 2 : 1.33;
    v.resolutionScale = perf === "low" ? 0.6 : perf === "medium" ? 1 : Math.min(window.devicePixelRatio, 2);
    s.postProcessStages.fxaa.enabled = perf !== "low";
    s.fog.enabled = perf !== "low";
    atmoRef.current = perf !== "low";
  }, [perf, ready]);

  // Default perf from device
  useEffect(() => {
    const mobile = window.matchMedia("(max-width: 768px)").matches;
    const cores = navigator.hardwareConcurrency || 4;
    setPerf(mobile || cores <= 4 ? "low" : cores >= 8 ? "high" : "medium");
  }, []);

  // Time animation for daily layers (steps back through the last 7 days)
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      setDate((d) => {
        const base = new Date(`${defaultGibsDate()}T00:00:00Z`).getTime();
        const cur = new Date(`${d}T00:00:00Z`).getTime();
        const next = cur - 86400000 < base - 6 * 86400000 ? base : cur - 86400000;
        return new Date(next).toISOString().slice(0, 10);
      });
    }, 2500);
    return () => clearInterval(id);
  }, [playing]);

  // ---- 3. Selected location: fly, fetch live data, draw direction arrows ----
  const flyTo = useCallback((lat: number, lon: number, alt: number) => {
    const v = viewerRef.current;
    const Cesium = CRef.current;
    if (!v || !Cesium) return;
    setRotate(false);
    v.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(lon, lat, alt),
      orientation: { heading: 0, pitch: Cesium.Math.toRadians(-90), roll: 0 },
      duration: 2.5,
    });
  }, []);

  const goTo = useCallback(
    (l: OceanLocation) => {
      flyTo(l.lat, l.lon, l.altitude);
      setSelected({ lat: l.lat, lon: l.lon, name: l.name, description: l.description });
    },
    [flyTo],
  );

  const loadConditions = useCallback((s: Selected) => {
    setCondLoading(true);
    marineConditionsServerFn({ data: { lat: s.lat, lon: s.lon, name: s.name } })
      .then((c) => setConditions(c as MarineConditions & { cached?: boolean }))
      .catch((e: Error) =>
        setConditions({
          lat: s.lat,
          lon: s.lon,
          time: null,
          fetchedAt: new Date().toISOString(),
          status: "model-analysis",
          marine: [],
          weather: [],
          forecast: [],
          sources: [],
          resolution: "",
          errors: [e.message],
        }),
      )
      .finally(() => setCondLoading(false));
  }, []);

  useEffect(() => {
    if (selected) loadConditions(selected);
  }, [selected, loadConditions]);

  // Wave + current direction arrows at the selected point (from retrieved values only)
  useEffect(() => {
    const v = viewerRef.current;
    const Cesium = CRef.current;
    if (!v || !Cesium) return;
    arrowsRef.current.forEach((e) => v.entities.remove(e));
    arrowsRef.current = [];
    if (!conditions || !selected) return;
    const get = (label: string) => conditions.marine.find((m) => m.label === label)?.value ?? null;
    const add = (dirDeg: number | null, color: string, lenKm: number, comingFrom: boolean) => {
      if (dirDeg === null) return;
      // Waves are reported as the direction they come FROM; currents as the direction they flow TO.
      const to = comingFrom ? (dirDeg + 180) % 360 : dirDeg;
      const t = (to * Math.PI) / 180;
      const dLat = (lenKm / 111) * Math.cos(t);
      const dLon = (lenKm / (111 * Math.cos((selected.lat * Math.PI) / 180))) * Math.sin(t);
      const ent = v.entities.add({
        polyline: {
          positions: Cesium.Cartesian3.fromDegreesArray([
            selected.lon,
            selected.lat,
            selected.lon + dLon,
            selected.lat + dLat,
          ]),
          width: 14,
          arcType: Cesium.ArcType.RHUMB,
          material: new Cesium.PolylineArrowMaterialProperty(Cesium.Color.fromCssColorString(color)),
        },
      });
      arrowsRef.current.push(ent);
    };
    add(get("Wave direction"), "#38bdf8", 120, true);
    add(get("Ocean current direction"), "#f472b6", 90, false);
    const marker = v.entities.add({
      position: Cesium.Cartesian3.fromDegrees(selected.lon, selected.lat),
      point: { pixelSize: 12, color: Cesium.Color.fromCssColorString("#f97316"), outlineColor: Cesium.Color.WHITE, outlineWidth: 2 },
    });
    arrowsRef.current.push(marker);
  }, [conditions, selected]);

  // Worldwide NOAA stations (NDBC buoys + CO-OPS tide stations)
  useEffect(() => {
    globalStationsServerFn()
      .then((l) => setStations(l as GlobalStation[]))
      .catch(() => setStations([]));
  }, []);
  useEffect(() => {
    const v = viewerRef.current;
    const Cesium = CRef.current;
    if (!ready || !v || !Cesium || stations.length === 0) return;
    const pts = v.scene.primitives.add(new Cesium.PointPrimitiveCollection());
    for (const st of stations) {
      pts.add({
        position: Cesium.Cartesian3.fromDegrees(st.lon, st.lat),
        pixelSize: st.source === "NDBC" ? 5 : 4,
        color: Cesium.Color.fromCssColorString(st.source === "NDBC" ? "#22d3ee" : "#a78bfa").withAlpha(0.9),
        outlineColor: Cesium.Color.BLACK.withAlpha(0.6),
        outlineWidth: 1,
      });
    }
    return () => {
      if (!v.isDestroyed()) v.scene.primitives.remove(pts);
    };
  }, [stations, ready]);

  const loadObs = (id: string) => {
    setObs((o) => ({ ...o, [id]: "loading" }));
    ndbcObservationServerFn({ data: { id } })
      .then((r) => setObs((o) => ({ ...o, [id]: r as StationObservation })))
      .catch((e: Error) => setObs((o) => ({ ...o, [id]: { id, source: "NDBC", time: null, rows: [], error: e.message } })));
  };

  // Sightings markers
  useEffect(() => {
    const v = viewerRef.current;
    const Cesium = CRef.current;
    if (!ready || !v || !Cesium) return;
    const ents = sightings.map((s) =>
      v.entities.add({
        position: Cesium.Cartesian3.fromDegrees(s.longitude!, s.latitude!),
        point: {
          pixelSize: 8,
          color: Cesium.Color.fromCssColorString(s.demo ? "#a3a3a3" : "#34d399"),
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 1,
        },
        label: {
          text: `${s.common_name}${s.demo ? " (demo)" : ""}`,
          font: "11px sans-serif",
          pixelOffset: new Cesium.Cartesian2(0, 14),
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 1_500_000),
        },
      }),
    );
    return () => ents.forEach((e) => v.entities.remove(e));
  }, [sightings, ready]);

  const doSearch = async () => {
    const q = query.trim();
    if (!q) return;
    const local = OCEAN_LOCATIONS.find((l) => l.name.toLowerCase().includes(q.toLowerCase()));
    if (local) {
      goTo(local);
      setSearchMsg("");
      return;
    }
    setSearching(true);
    setSearchMsg("");
    try {
      const r = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`,
        { headers: { Accept: "application/json" } },
      );
      const j = await r.json();
      if (Array.isArray(j) && j[0]) {
        const lat = Number(j[0].lat);
        const lon = Number(j[0].lon);
        flyTo(lat, lon, 400_000);
        setSelected({ lat, lon, name: String(j[0].display_name).split(",").slice(0, 2).join(",") });
      } else setSearchMsg("No place found.");
    } catch {
      setSearchMsg("Search service unavailable.");
    } finally {
      setSearching(false);
    }
  };

  const nearbyStations = useMemo(
    () =>
      selected
        ? stations
            .map((s) => ({ s, d: km(selected, s) }))
            .filter((x) => x.d < 800)
            .sort((a, b) => a.d - b.d)
            .slice(0, 5)
        : [],
    [selected, stations],
  );
  const nearbySightings = useMemo(
    () =>
      selected
        ? sightings
            .map((s) => ({ s, d: km(selected, { lat: s.latitude!, lon: s.longitude! }) }))
            .filter((x) => x.d < 500)
            .sort((a, b) => a.d - b.d)
            .slice(0, 5)
        : [],
    [selected, sightings],
  );
  const usesDate = mode.layers.some((l) => l.time === "daily");
  const hasOverlay = mode.layers.some((l, i) => i > 0 && l.alpha !== undefined);

  return (
    <div className="mx-auto max-w-[1600px] px-3 py-4 md:px-6">
      {/* Top bar */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Globe2 className="h-6 w-6 text-cyan-400" />
          <div>
            <h1 className="text-xl font-semibold md:text-2xl">3D Earth Explorer</h1>
            <p className="text-xs text-muted-foreground">
              NASA GIBS imagery · GEBCO bathymetry · Open-Meteo marine model data · NOAA NDBC buoys & CO-OPS stations worldwide
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Badge variant="outline">{ready ? "Globe ready" : loadError ? "Globe failed" : "Loading globe…"}</Badge>
          <Badge variant="outline">Terrain: {terrainNote}</Badge>
          <label className="flex items-center gap-1">
            Quality
            <select
              className="rounded border bg-background px-1 py-0.5"
              value={perf}
              onChange={(e) => setPerf(e.target.value as Perf)}
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </label>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-[260px_1fr_320px]">
        {/* Left panel */}
        <aside className="order-2 space-y-3 rounded-xl border bg-card/60 p-3 lg:order-1">
          <div>
            <div className="mb-1 text-xs font-semibold uppercase text-muted-foreground">Search</div>
            <div className="flex gap-1">
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && doSearch()}
                placeholder="Place or ocean…"
                className="h-8"
              />
              <Button size="sm" variant="secondary" onClick={doSearch} disabled={searching} aria-label="Search">
                {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              </Button>
            </div>
            {searchMsg && <p className="mt-1 text-xs text-amber-400">{searchMsg}</p>}
          </div>
          <div>
            <div className="mb-1 text-xs font-semibold uppercase text-muted-foreground">Earth mode</div>
            <div className="grid grid-cols-2 gap-1">
              {EARTH_MODES.map((m) => (
                <button
                  key={m.id}
                  onClick={() => setMode(m)}
                  title={m.description}
                  className={`rounded-md border px-2 py-1.5 text-left text-xs transition ${
                    m.id === mode.id ? "border-cyan-400 bg-cyan-500/15 text-cyan-200" : "hover:bg-muted"
                  }`}
                >
                  {m.name}
                </button>
              ))}
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {mode.description}. Status: {mode.status}. Resolution: {mode.resolution}.
            </p>
          </div>
          <div className="space-y-2 text-xs">
            <label className="block">
              Terrain exaggeration: <b>{exaggeration}×</b>
              <input
                type="range"
                min={1}
                max={50}
                value={exaggeration}
                onChange={(e) => setExaggeration(Number(e.target.value))}
                className="w-full"
              />
            </label>
            {!ION_TOKEN && (
              <p className="text-[11px] text-muted-foreground">
                3D relief needs a free Cesium ion token (VITE_CESIUM_ION_TOKEN). Without it the globe is a
                smooth ellipsoid and exaggeration has no visible effect; imagery still shows relief shading.
              </p>
            )}
            {hasOverlay && (
              <label className="block">
                Data layer opacity: <b>{Math.round(overlayAlpha * 100)}%</b>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={overlayAlpha}
                  onChange={(e) => setOverlayAlpha(Number(e.target.value))}
                  className="w-full"
                />
              </label>
            )}
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={rotate} onChange={(e) => setRotate(e.target.checked)} />
              <RotateCw className="h-3 w-3" /> Auto-rotate
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={lighting} onChange={(e) => setLighting(e.target.checked)} />
              Day/night (real sun position)
            </label>
            <p className="text-[11px] text-muted-foreground">Sea level reference: 0 m = mean sea level (EGM96).</p>
          </div>
          <div>
            <div className="mb-1 text-xs font-semibold uppercase text-muted-foreground">Ocean explorer</div>
            <div className="flex flex-wrap gap-1">
              {OCEAN_LOCATIONS.map((l) => (
                <button
                  key={l.id}
                  onClick={() => goTo(l)}
                  className="rounded-full border px-2 py-0.5 text-[11px] hover:bg-muted"
                >
                  {l.name}
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Globe */}
        <div className="order-1 lg:order-2">
          <div className="relative h-[55vh] overflow-hidden rounded-xl border bg-black md:h-[68vh]">
            <div ref={el} className="absolute inset-0" />
            {!ready && !loadError && (
              <div className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin" /> Loading 3D Earth…
              </div>
            )}
            {loadError && (
              <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-red-300">
                {loadError}. Check your connection; the rest of AquaIntel still works.
              </div>
            )}
            {cursor && (
              <div className="pointer-events-none absolute bottom-2 left-2 rounded bg-black/60 px-2 py-0.5 text-[11px] text-white">
                {cursor}
              </div>
            )}
          </div>
          {/* Bottom time controller */}
          <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border bg-card/60 p-2 text-xs">
            <span className="font-semibold">Time</span>
            {usesDate ? (
              <>
                <input
                  type="date"
                  value={date}
                  max={new Date().toISOString().slice(0, 10)}
                  min="2012-01-20"
                  onChange={(e) => e.target.value && setDate(e.target.value)}
                  className="rounded border bg-background px-1 py-0.5"
                />
                <Button size="sm" variant="secondary" onClick={() => setPlaying((p) => !p)}>
                  {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                  {playing ? "Pause" : "Play last 7 days"}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setDate(defaultGibsDate())}>
                  Latest available
                </Button>
                <span className="text-muted-foreground">Daily satellite layer date (UTC). Historical dates back to 2012.</span>
              </>
            ) : (
              <span className="text-muted-foreground">
                This mode uses static composites; choose Satellite, Hybrid or Scientific Data Earth for dated imagery.
              </span>
            )}
          </div>
        </div>

        {/* Right panel */}
        <aside className="order-3 space-y-3 rounded-xl border bg-card/60 p-3">
          {!selected ? (
            <p className="text-sm text-muted-foreground">
              Click anywhere on the globe or pick a location to see live marine conditions.
            </p>
          ) : (
            <>
              <div>
                <div className="flex items-center gap-1 font-semibold">
                  <MapPin className="h-4 w-4 text-orange-400" /> {selected.name}
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {selected.lat.toFixed(3)}°, {selected.lon.toFixed(3)}°
                </div>
                {selected.description && <p className="mt-1 text-xs">{selected.description}</p>}
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <span className="flex items-center gap-1 text-xs font-semibold uppercase text-muted-foreground">
                    <Waves className="h-3 w-3" /> Marine conditions
                  </span>
                  <Button size="sm" variant="ghost" onClick={() => loadConditions(selected)} aria-label="Refresh">
                    <RefreshCw className={`h-3 w-3 ${condLoading ? "animate-spin" : ""}`} />
                  </Button>
                </div>
                {condLoading && !conditions ? (
                  <p className="text-xs text-muted-foreground">Loading…</p>
                ) : conditions ? (
                  <div className="space-y-1 text-xs">
                    <Badge variant="outline" className="border-amber-400/60 text-amber-300">
                      Model analysis / forecast — not an in-situ measurement
                    </Badge>
                    <div className="text-[11px] text-muted-foreground">
                      Model hour: {conditions.time ? new Date(conditions.time).toUTCString() : "—"}
                      {conditions.cached ? " · cached" : ""}
                    </div>
                    <table className="w-full">
                      <tbody>
                        {[...conditions.marine, ...conditions.weather].map((v) => (
                          <tr key={v.label} className="border-b border-border/40">
                            <td className="py-0.5 text-muted-foreground">{v.label}</td>
                            <td className="py-0.5 text-right font-medium">
                              {v.value === null ? "n/a" : `${v.value} ${v.unit}`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {conditions.forecast.length > 0 && (
                      <div className="text-[11px] text-muted-foreground">
                        24 h wave forecast:{" "}
                        {conditions.forecast
                          .filter((_, i) => i % 6 === 0)
                          .map((f) => `${f.time.slice(11, 16)} ${f.waveHeight ?? "–"} m`)
                          .join(" · ")}
                      </div>
                    )}
                    {conditions.marine.length > 0 && (
                      <p className="text-[11px] text-muted-foreground">
                        Arrows on globe: <span className="text-sky-400">blue = wave travel direction</span>,{" "}
                        <span className="text-pink-400">pink = current flow</span>.
                      </p>
                    )}
                    {conditions.errors.map((e) => (
                      <p key={e} className="text-[11px] text-amber-400">
                        {e}
                      </p>
                    ))}
                    <p className="text-[10px] text-muted-foreground">
                      Source: Open-Meteo Marine & Forecast APIs (CC BY 4.0). {conditions.resolution}.
                    </p>
                  </div>
                ) : null}
              </div>
              <div>
                <div className="mb-1 text-xs font-semibold uppercase text-muted-foreground">
                  Nearby NOAA stations (≤800 km)
                </div>
                {stations.length === 0 ? (
                  <p className="text-xs text-muted-foreground">Loading NOAA station list…</p>
                ) : nearbyStations.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No NOAA buoy or tide station within 800 km. The marine values above still cover this point.
                  </p>
                ) : (
                  nearbyStations.map(({ s, d }) => {
                    const o = obs[s.id];
                    return (
                      <div key={`${s.source}-${s.id}`} className="mb-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span>
                            {s.name} <span className="text-muted-foreground">({s.source} {s.id}) · {Math.round(d)} km</span>
                          </span>
                          {s.source === "NDBC" ? (
                            <button className="shrink-0 text-cyan-300 underline" onClick={() => loadObs(s.id)}>
                              {o === "loading" ? "…" : "Latest"}
                            </button>
                          ) : (
                            <a
                              className="shrink-0 text-cyan-300 underline"
                              href={`https://tidesandcurrents.noaa.gov/stationhome.html?id=${s.id}`}
                              target="_blank"
                              rel="noreferrer"
                            >
                              NOAA page
                            </a>
                          )}
                        </div>
                        {o && o !== "loading" && (
                          <div className="mt-1 rounded border border-border/50 p-1.5">
                            <div className="text-[10px] text-emerald-300">
                              In-situ observation · {o.time ? new Date(o.time).toUTCString() : "time n/a"}
                            </div>
                            {o.error ? (
                              <div className="text-amber-400">{o.error}</div>
                            ) : (
                              o.rows
                                .filter((r) => r.value !== "n/a")
                                .map((r) => (
                                  <div key={r.label} className="flex justify-between">
                                    <span className="text-muted-foreground">{r.label}</span>
                                    <span>{r.value}</span>
                                  </div>
                                ))
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
              <div>
                <div className="mb-1 text-xs font-semibold uppercase text-muted-foreground">Marine sightings (≤500 km)</div>
                {nearbySightings.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No located sightings near this point.</p>
                ) : (
                  nearbySightings.map(({ s, d }) => (
                    <div key={s.id} className="text-xs">
                      {s.common_name}
                      {s.demo ? " (demo)" : ""} · {Math.round(d)} km
                    </div>
                  ))
                )}
              </div>
              <Button asChild size="sm" className="w-full">
                <Link
                  to="/marine-ai"
                  search={{ q: `What are the current ocean conditions near ${selected.name} (${selected.lat.toFixed(2)}, ${selected.lon.toFixed(2)})?` } as never}
                >
                  <Bot className="mr-1 h-4 w-4" /> Ask Marine AI about this place
                </Link>
              </Button>
            </>
          )}
          <p className="border-t pt-2 text-[10px] text-muted-foreground">
            Imagery: {mode.layers.map((l) => l.credit).join(" · ")}. Search: © OpenStreetMap Nominatim.
          </p>
        </aside>
      </div>
    </div>
  );
}
