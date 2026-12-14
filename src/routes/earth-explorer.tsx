/* eslint-disable @typescript-eslint/no-explicit-any */
import { createFileRoute } from "@tanstack/react-router";
import {
  Compass,
  Globe2,
  Layers,
  Loader2,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import {
  colorFor,
  Kind,
  Legend,
  ModelTimeBar,
  Panel,
  PlacePanel,
  StationPanel,
  utc,
  WAVE_STOPS,
  WIND_STOPS,
  type Place,
} from "@/components/earth/EarthPanels";
import { loadCesium } from "@/lib/cesium-loader";
import {
  defaultGibsDate,
  EARTH_MODES,
  GEBCO,
  gibsUrl,
  ION_WORLD_BATHYMETRY,
  SST,
  type EarthMode,
  type ImagerySpec,
} from "@/lib/earth-layers";
import { getHistoryServerFn } from "@/lib/identify-server";
import { OCEAN_LOCATIONS, type MarineConditions } from "@/lib/marine-live";
import { marineConditionsServerFn } from "@/lib/marine-live-server";
import type { GlobalStation } from "@/lib/noaa-global-server";
import { oceanGridServerFn, type OceanGrid } from "@/lib/ocean-grid-server";
import type { PredictionHistoryRecord } from "@/lib/prediction-history";
import { getStationsOnce } from "@/lib/stations-client";
import { createTerrariumTerrain, TERRARIUM_CREDIT, TERRARIUM_MAX_LEVEL } from "@/lib/terrain-terrarium";
import { cn } from "@/lib/utils";

type SearchParams = {
  lat?: number | undefined;
  lon?: number | undefined;
  alt?: number | undefined;
  mode?: string | undefined;
  loc?: string | undefined;
};

export const Route = createFileRoute("/earth-explorer")({
  validateSearch: (s: Record<string, unknown>): SearchParams => {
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
      { title: "3D Earth Explorer — AquaIntel" },
      {
        name: "description",
        content:
          "Interactive 3D Earth with NASA imagery, real terrain and seafloor relief, NOAA buoys and tide stations, and Open-Meteo wave and wind models.",
      },
    ],
  }),
  component: EarthExplorer,
});

type Perf = "low" | "medium" | "high";
type LayerKey = "buoys" | "tides" | "sst" | "waves" | "wind" | "depth" | "sightings";
type Selection = { kind: "place"; place: Place } | { kind: "station"; st: GlobalStation } | null;

const ION_TOKEN = (import.meta.env["VITE_CESIUM_ION_TOKEN"] as string | undefined)?.trim() || "";
const HOME = { lat: 12, lon: 80, alt: 13_500_000 };

const PRESETS = [
  { id: "global", label: "Global view", lat: 12, lon: 80, alt: 13_500_000, pitch: -90, heading: 0 },
  { id: "regional", label: "Regional: Indian Ocean", lat: -8, lon: 75, alt: 7_500_000, pitch: -90, heading: 0 },
  { id: "coastal", label: "Coastal: Chennai", lat: 12.6, lon: 80.6, alt: 160_000, pitch: -50, heading: 0 },
  { id: "seafloor", label: "Seafloor: Mariana Trench", lat: 7.0, lon: 141.0, alt: 320_000, pitch: -28, heading: 30 },
  { id: "ridge", label: "Seafloor: Mid-Atlantic Ridge", lat: 21.0, lon: -50.0, alt: 600_000, pitch: -32, heading: 60 },
  { id: "arctic", label: "Polar: Arctic Ocean", lat: 89.9, lon: 0, alt: 7_500_000, pitch: -90, heading: 0 },
  { id: "antarctic", label: "Polar: Southern Ocean", lat: -89.9, lon: 0, alt: 8_500_000, pitch: -90, heading: 0 },
] as const;

function km(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function ToolButton({ label, onClick, children, active }: { label: string; onClick: () => void; children: ReactNode; active?: boolean }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        "grid size-9 shrink-0 place-items-center rounded-full transition-colors hover:bg-secondary/70",
        active && "bg-ocean-cyan/20 text-ocean-cyan",
      )}
    >
      {children}
    </button>
  );
}

function Toggle({ on, onChange, label, children, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; children?: ReactNode; disabled?: boolean }) {
  return (
    <div className={cn("rounded-xl border border-transparent px-2 py-1.5", on && "border-border/60 bg-secondary/30", disabled && "opacity-60")}>
      <label className="flex cursor-pointer items-center justify-between gap-2 text-sm">
        <span>{label}</span>
        <input type="checkbox" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-[var(--ocean-cyan)]" />
      </label>
      {children && <div className="mt-1 text-[11px] leading-snug text-muted-foreground">{children}</div>}
    </div>
  );
}

function EarthExplorer() {
  const search = Route.useSearch();
  const root = useRef<HTMLDivElement>(null);
  const el = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<any>(null);
  const CRef = useRef<any>(null);
  const terrariumRef = useRef<any>(null);
  const arrowsRef = useRef<any[]>([]);
  const gridPrimRef = useRef<any>(null);
  const buoyPts = useRef<any>(null);
  const tidePts = useRef<any>(null);
  const rotateRef = useRef(true);
  const atmoRef = useRef(true);
  const reduceMotion = useRef(false);
  const layersRef = useRef<Record<string, boolean>>({});

  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mode, setMode] = useState<EarthMode>(EARTH_MODES.find((m) => m.id === search.mode) ?? EARTH_MODES[0]!);
  const [date, setDate] = useState(defaultGibsDate());
  const [playing, setPlaying] = useState(false);
  const [rotate, setRotate] = useState(true);
  const [lighting, setLighting] = useState(true);
  const [relief, setRelief] = useState(true);
  const [exaggeration, setExaggeration] = useState(1);
  const [overlayAlpha, setOverlayAlpha] = useState(0.8);
  const [perf, setPerf] = useState<Perf>("medium");
  const [terrainNote, setTerrainNote] = useState("Loading terrain…");
  const [layers, setLayers] = useState<Record<LayerKey, boolean>>({
    buoys: true,
    tides: true,
    sst: false,
    waves: false,
    wind: false,
    depth: false,
    sightings: false,
  });
  const [grid, setGrid] = useState<OceanGrid | null | "loading" | "error">(null);
  const [hourIdx, setHourIdx] = useState(0);
  const [stations, setStations] = useState<GlobalStation[] | null | undefined>(undefined);
  const [sightings, setSightings] = useState<PredictionHistoryRecord[]>([]);
  const [sel, setSel] = useState<Selection>(null);
  const [conditions, setConditions] = useState<(MarineConditions & { cached?: boolean }) | null>(null);
  const [condLoading, setCondLoading] = useState(false);
  const [depth, setDepth] = useState<{ value: number | null; state: "idle" | "loading" | "ok" | "off" }>({ value: null, state: "off" });
  const [cursor, setCursor] = useState("");
  const [camAlt, setCamAlt] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchMsg, setSearchMsg] = useState("");
  const [panelOpen, setPanelOpen] = useState(true);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [underwater, setUnderwater] = useState(false);

  const setLayer = (k: LayerKey, v: boolean) => setLayers((l) => ({ ...l, [k]: v }));
  layersRef.current = layers;

  useEffect(() => {
    rotateRef.current = rotate;
  }, [rotate]);

  // Device defaults: lighter rendering and closed panels on phones; no auto-rotation for reduced motion
  useEffect(() => {
    const mobile = window.matchMedia("(max-width: 768px)").matches;
    const cores = navigator.hardwareConcurrency || 4;
    reduceMotion.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setPerf(mobile || cores <= 4 ? "low" : cores >= 8 ? "high" : "medium");
    if (mobile) {
      setPanelOpen(false);
      setRelief(false);
    }
    if (reduceMotion.current) setRotate(false);
    const onFs = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  // ---- 1. Viewer (shared lazy CesiumJS loader) ----
  useEffect(() => {
    let destroyed = false;
    let cleanup: (() => void) | null = null;
    loadCesium()
      .then((Cesium) => {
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
          // Only re-render when something changes: big GPU/battery saving when the globe is idle
          requestRenderMode: true,
          maximumRenderTimeChange: 60,
        });
        viewerRef.current = viewer;
        (window as any).__aquaViewer = viewer; // diagnostics only
        const scene = viewer.scene;
        scene.globe.enableLighting = true;
        scene.globe.showGroundAtmosphere = true;
        scene.globe.depthTestAgainstTerrain = true;
        scene.skyAtmosphere.show = true;
        scene.skyAtmosphere.atmosphereLightIntensity = 12;
        scene.fog.enabled = true;
        scene.globe.baseColor = Cesium.Color.fromCssColorString("#0b2540");
        scene.screenSpaceCameraController.minimumZoomDistance = 50;
        viewer.clock.currentTime = Cesium.JulianDate.now();
        (viewer as any).cesiumWidget.creditContainer.style.fontSize = "10px";

        let lastInput = 0;
        const handler = new Cesium.ScreenSpaceEventHandler(scene.canvas);
        const touch = () => (lastInput = Date.now());
        [
          Cesium.ScreenSpaceEventType.LEFT_DOWN,
          Cesium.ScreenSpaceEventType.WHEEL,
          Cesium.ScreenSpaceEventType.PINCH_START,
          Cesium.ScreenSpaceEventType.RIGHT_DOWN,
        ].forEach((t: any) => handler.setInputAction(touch, t));

        const globePoint = (pos: any) => {
          const ray = viewer.camera.getPickRay(pos);
          return (ray && scene.globe.pick(ray, scene)) || viewer.camera.pickEllipsoid(pos);
        };
        handler.setInputAction((e: any) => {
          const picked = scene.pick(e.position);
          const st = picked?.id?.station as GlobalStation | undefined;
          // Hidden point collections can still be picked: ignore stations whose layer is off
          const visible = st && (st.source === "NDBC" ? layersRef.current["buoys"] : layersRef.current["tides"]);
          if (st && visible) {
            setSel({ kind: "station", st });
            setRotate(false);
            return;
          }
          const c = globePoint(e.position);
          if (!c) return;
          const carto = Cesium.Cartographic.fromCartesian(c);
          const lat = Cesium.Math.toDegrees(carto.latitude);
          const lon = Cesium.Math.toDegrees(carto.longitude);
          setSel({ kind: "place", place: { lat, lon, name: `${lat.toFixed(2)}°, ${lon.toFixed(2)}°` } });
        }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
        handler.setInputAction((e: any) => {
          const c = viewer.camera.pickEllipsoid(e.endPosition);
          if (!c) return setCursor("");
          const carto = Cesium.Cartographic.fromCartesian(c);
          setCursor(`${Cesium.Math.toDegrees(carto.latitude).toFixed(2)}°, ${Cesium.Math.toDegrees(carto.longitude).toFixed(2)}°`);
        }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);

        let lastAltReport = 0;
        let wasUnder = false;
        const sky = scene.skyBox;
        const tick = () => {
          const h = viewer.camera.positionCartographic.height;
          // Close-up views look murky with the night-side ground atmosphere: global views only
          scene.globe.showGroundAtmosphere = atmoRef.current && h > 1_500_000;
          // Below sea level: hide the sky so the seafloor reads as an underwater scene
          const under = h < 0;
          if (under !== wasUnder) {
            wasUnder = under;
            scene.skyAtmosphere.show = !under;
            if (sky) sky.show = !under;
            scene.backgroundColor = under ? Cesium.Color.fromCssColorString("#02101d") : Cesium.Color.BLACK;
            setUnderwater(under);
            scene.requestRender();
          }
          if (Date.now() - lastAltReport > 250) {
            lastAltReport = Date.now();
            // Only update React when the height changed noticeably (avoids re-rendering every frame)
            setCamAlt((prev) => (prev == null || Math.abs(prev - h) > Math.max(50, Math.abs(prev) * 0.01) ? Math.round(h) : prev));
          }
          if (!rotateRef.current || Date.now() - lastInput < 4000 || h < 2_000_000) return;
          viewer.camera.rotate(Cesium.Cartesian3.UNIT_Z, -0.0006);
          scene.requestRender();
        };
        viewer.clock.onTick.addEventListener(tick);
        cleanup = () => {
          viewer.clock.onTick.removeEventListener(tick);
          handler.destroy();
        };

        // Named places
        for (const l of OCEAN_LOCATIONS) {
          viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(l.lon, l.lat),
            point: { pixelSize: 5, color: Cesium.Color.fromCssColorString("#fde68a") },
            label: {
              text: l.name,
              font: "12px sans-serif",
              pixelOffset: new Cesium.Cartesian2(0, -12),
              fillColor: Cesium.Color.fromCssColorString("#fde68a"),
              outlineColor: Cesium.Color.BLACK,
              outlineWidth: 3,
              style: Cesium.LabelStyle.FILL_AND_OUTLINE,
              distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 14_000_000),
            },
          });
        }

        const loc = OCEAN_LOCATIONS.find((l) => l.id === search.loc);
        const lat = search.lat ?? loc?.lat ?? HOME.lat;
        const lon = search.lon ?? loc?.lon ?? HOME.lon;
        viewer.camera.setView({ destination: Cesium.Cartesian3.fromDegrees(lon, lat, search.alt ?? loc?.altitude ?? HOME.alt) });
        if (search.lat !== undefined || loc) {
          setRotate(false);
          setSel({ kind: "place", place: { lat, lon, name: loc?.name ?? `${lat.toFixed(2)}°, ${lon.toFixed(2)}°`, description: loc?.description } });
        }
        setReady(true);
      })
      .catch((e: Error) => setLoadError(e.message));

    getStationsOnce().then((s) => !destroyed && setStations(s));
    return () => {
      destroyed = true;
      cleanup?.();
      if (viewerRef.current && !viewerRef.current.isDestroyed()) viewerRef.current.destroy();
      viewerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const render = () => viewerRef.current?.scene.requestRender();

  // ---- 2. Imagery: base mode + optional overlays ----
  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = CRef.current;
    if (!ready || !viewer || !Cesium) return;
    viewer.imageryLayers.removeAll(true);
    const add = (spec: ImagerySpec, alpha?: number) => {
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
      if (alpha !== undefined) layer.alpha = alpha;
    };
    mode.layers.forEach((spec, i) => add(spec, i > 0 && spec.alpha !== undefined ? overlayAlpha : undefined));
    if (layers.depth && !mode.layers.includes(GEBCO)) add(GEBCO, overlayAlpha);
    if (layers.sst && !mode.layers.includes(SST)) add(SST, overlayAlpha);
    render();
  }, [ready, mode, date, layers.depth, layers.sst, overlayAlpha]);

  // ---- 3. Terrain: Cesium ion when a token exists, otherwise keyless AWS Terrain Tiles ----
  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = CRef.current;
    if (!ready || !viewer || !Cesium) return;
    let cancelled = false;
    (async () => {
      if (!relief) {
        viewer.terrainProvider = new Cesium.EllipsoidTerrainProvider();
        setTerrainNote("3D relief off: smooth globe (imagery shading only)");
        render();
        return;
      }
      if (ION_TOKEN) {
        try {
          const tp = mode.underwater
            ? await Cesium.CesiumTerrainProvider.fromIonAssetId(ION_WORLD_BATHYMETRY)
            : await Cesium.createWorldTerrainAsync({ requestVertexNormals: true });
          if (cancelled) return;
          viewer.terrainProvider = tp;
          setTerrainNote(mode.underwater ? "Cesium World Bathymetry (via Cesium ion)" : "Cesium World Terrain (via Cesium ion)");
          render();
          return;
        } catch {
          /* fall through to keyless terrain */
        }
      }
      if (!terrariumRef.current) terrariumRef.current = createTerrariumTerrain(Cesium);
      if (cancelled) return;
      if (terrariumRef.current) {
        viewer.terrainProvider = terrariumRef.current;
        setTerrainNote("3D terrain and seafloor: AWS Terrain Tiles (no key needed)");
      } else {
        viewer.terrainProvider = new Cesium.EllipsoidTerrainProvider();
        setTerrainNote("3D relief unavailable in this browser: smooth globe");
      }
      render();
    })();
    return () => {
      cancelled = true;
    };
  }, [ready, relief, mode.underwater]);

  useEffect(() => {
    const v = viewerRef.current;
    if (!v) return;
    v.scene.verticalExaggeration = exaggeration;
    render();
  }, [exaggeration, ready]);

  useEffect(() => {
    const v = viewerRef.current;
    if (!v) return;
    v.scene.globe.enableLighting = lighting;
    v.scene.globe.lightingFadeOutDistance = 1_500_000;
    v.scene.globe.lightingFadeInDistance = 4_000_000;
    render();
  }, [lighting, ready]);

  useEffect(() => {
    const v = viewerRef.current;
    if (!v) return;
    const s = v.scene;
    s.globe.maximumScreenSpaceError = perf === "low" ? 4 : perf === "medium" ? 2 : 1.33;
    v.resolutionScale = perf === "low" ? 0.7 : perf === "medium" ? 1 : Math.min(window.devicePixelRatio, 2);
    s.postProcessStages.fxaa.enabled = perf !== "low";
    s.fog.enabled = perf !== "low";
    atmoRef.current = perf !== "low";
    render();
  }, [perf, ready]);

  // Daily imagery animation: last 7 days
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

  // ---- 4. NOAA stations: one point collection per network, pickable ----
  useEffect(() => {
    const v = viewerRef.current;
    const Cesium = CRef.current;
    if (!ready || !v || !Cesium || !stations) return;
    const big = window.matchMedia("(pointer: coarse)").matches ? 1.5 : 1;
    const scale = new Cesium.NearFarScalar(1.0e6, 1.6, 2.0e7, 0.75);
    const mk = (src: "NDBC" | "CO-OPS", color: string) => {
      const pts = v.scene.primitives.add(new Cesium.PointPrimitiveCollection());
      for (const st of stations.filter((s) => s.source === src)) {
        pts.add({
          position: Cesium.Cartesian3.fromDegrees(st.lon, st.lat, 50),
          pixelSize: (src === "NDBC" ? 6 : 5) * big,
          color: Cesium.Color.fromCssColorString(color).withAlpha(0.92),
          outlineColor: Cesium.Color.BLACK.withAlpha(0.65),
          outlineWidth: 1,
          scaleByDistance: scale,
          disableDepthTestDistance: 5_000_000,
          id: { station: st },
        });
      }
      return pts;
    };
    buoyPts.current = mk("NDBC", "#22d3ee");
    tidePts.current = mk("CO-OPS", "#a78bfa");
    render();
    return () => {
      if (!v.isDestroyed()) {
        v.scene.primitives.remove(buoyPts.current);
        v.scene.primitives.remove(tidePts.current);
      }
    };
  }, [stations, ready]);
  useEffect(() => {
    if (buoyPts.current) buoyPts.current.show = layers.buoys;
    if (tidePts.current) tidePts.current.show = layers.tides;
    render();
  }, [layers.buoys, layers.tides, stations, ready]);

  // ---- 5. Model wave / wind field (lazy: fetched the first time either layer is switched on) ----
  useEffect(() => {
    if (!(layers.waves || layers.wind) || grid !== null) return;
    setGrid("loading");
    oceanGridServerFn()
      .then((g) => {
        const gg = g as OceanGrid;
        if (!gg.points.length) return setGrid("error");
        setGrid(gg);
        setHourIdx(gg.nowIndex);
      })
      .catch(() => setGrid("error"));
  }, [layers.waves, layers.wind, grid]);

  useEffect(() => {
    const v = viewerRef.current;
    const Cesium = CRef.current;
    if (!ready || !v || !Cesium) return;
    if (gridPrimRef.current) {
      v.scene.primitives.remove(gridPrimRef.current);
      gridPrimRef.current = null;
    }
    if (!grid || typeof grid === "string" || !(layers.waves || layers.wind)) return render();
    const coll = new Cesium.PolylineCollection();
    const mats = new Map<string, any>();
    const mat = (c: string) => {
      if (!mats.has(c)) mats.set(c, Cesium.Material.fromType("PolylineArrow", { color: Cesium.Color.fromCssColorString(c) }));
      return mats.get(c);
    };
    const arrow = (lat: number, lon: number, towardDeg: number, lenKm: number, color: string, width: number) => {
      const t = (towardDeg * Math.PI) / 180;
      const dLat = (lenKm / 111) * Math.cos(t);
      const dLon = (lenKm / (111 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)))) * Math.sin(t);
      coll.add({
        positions: Cesium.Cartesian3.fromDegreesArrayHeights([lon - dLon / 2, lat - dLat / 2, 20_000, lon + dLon / 2, lat + dLat / 2, 20_000]),
        width,
        material: mat(color),
      });
    };
    for (const p of grid.points) {
      if (layers.waves) {
        const h = p.waveHeight[hourIdx];
        const d = p.waveDir[hourIdx];
        // Wave direction is where waves come FROM; draw where they travel TO
        if (h != null && d != null) arrow(p.lat, p.lon, (d + 180) % 360, Math.min(1100, 380 + h * 120), colorFor(h, WAVE_STOPS), 11);
      }
      if (layers.wind) {
        const s = p.windSpeed[hourIdx];
        const d = p.windDir[hourIdx];
        if (s != null && d != null) arrow(p.lat + (layers.waves ? 2.5 : 0), p.lon, (d + 180) % 360, Math.min(950, 320 + s * 8), colorFor(s, WIND_STOPS), 7);
      }
    }
    gridPrimRef.current = v.scene.primitives.add(coll);
    render();
  }, [grid, hourIdx, layers.waves, layers.wind, ready]);

  const stepHour = useCallback(
    (i: number) => setHourIdx((prev) => (i === -1 ? (grid && typeof grid !== "string" ? (prev + 1) % grid.times.length : prev) : i)),
    [grid],
  );

  // ---- 6. Located identifications (opt-in layer) ----
  useEffect(() => {
    if (!layers.sightings || sightings.length) return;
    getHistoryServerFn()
      .then((r) => setSightings((r as PredictionHistoryRecord[]).filter((x) => x.latitude != null && !x.demo)))
      .catch(() => setSightings([]));
  }, [layers.sightings, sightings.length]);
  useEffect(() => {
    const v = viewerRef.current;
    const Cesium = CRef.current;
    if (!ready || !v || !Cesium || !layers.sightings) return;
    const ents = sightings.map((s) =>
      v.entities.add({
        position: Cesium.Cartesian3.fromDegrees(s.longitude!, s.latitude!),
        point: { pixelSize: 8, color: Cesium.Color.fromCssColorString("#34d399"), outlineColor: Cesium.Color.BLACK, outlineWidth: 1 },
        label: {
          text: s.common_name,
          font: "11px sans-serif",
          pixelOffset: new Cesium.Cartesian2(0, 14),
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 1_500_000),
        },
      }),
    );
    render();
    return () => ents.forEach((e) => v.entities.remove(e));
  }, [sightings, layers.sightings, ready]);

  // ---- 7. Camera ----
  const flyTo = useCallback((lat: number, lon: number, alt: number, pitchDeg = -90, headingDeg = 0) => {
    const v = viewerRef.current;
    const Cesium = CRef.current;
    if (!v || !Cesium) return;
    setRotate(false);
    v.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(lon, lat, alt),
      orientation: { heading: Cesium.Math.toRadians(headingDeg), pitch: Cesium.Math.toRadians(pitchDeg), roll: 0 },
      duration: reduceMotion.current ? 0 : 2.5,
    });
  }, []);

  const preset = (p: (typeof PRESETS)[number]) => {
    setPresetsOpen(false);
    const seafloor = p.id === "seafloor" || p.id === "ridge";
    if (seafloor) {
      setMode(EARTH_MODES.find((m) => m.id === "bathymetry") ?? mode);
      setRelief(true);
      setExaggeration(5);
      setLighting(false);
    } else if (p.id === "global") setRotate(!reduceMotion.current);
    flyTo(p.lat, p.lon, p.alt, p.pitch, p.heading);
    if (!seafloor && p.id !== "global") setSel({ kind: "place", place: { lat: p.lat, lon: p.lon, name: p.label.split(": ")[1] ?? p.label } });
  };

  const zoom = (dir: 1 | -1) => {
    const v = viewerRef.current;
    if (!v) return;
    const h = Math.abs(v.camera.positionCartographic.height);
    if (dir > 0) v.camera.zoomIn(h * 0.45);
    else v.camera.zoomOut(h * 0.8);
    render();
  };

  const reset = () => {
    setSel(null);
    setExaggeration(1);
    flyTo(HOME.lat, HOME.lon, HOME.alt);
    setRotate(!reduceMotion.current);
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void root.current?.requestFullscreen?.();
  };

  // ---- 8. Selection data ----
  const place = sel?.kind === "place" ? sel.place : null;
  const loadConditions = useCallback((p: Place) => {
    setCondLoading(true);
    marineConditionsServerFn({ data: { lat: p.lat, lon: p.lon, name: p.name } })
      .then((c) => setConditions(c as MarineConditions & { cached?: boolean }))
      .catch((e: Error) =>
        setConditions({
          lat: p.lat,
          lon: p.lon,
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
    setConditions(null);
    if (place) loadConditions(place);
  }, [place, loadConditions]);

  // Terrain height at the selected point (only meaningful with 3D relief on)
  useEffect(() => {
    const v = viewerRef.current;
    const Cesium = CRef.current;
    if (!place || !v || !Cesium || !relief) return setDepth({ value: null, state: "off" });
    let stale = false;
    setDepth({ value: null, state: "loading" });
    const tp = v.terrainProvider;
    const pos = [Cesium.Cartographic.fromDegrees(place.lon, place.lat)];
    // Custom (keyless) terrain has no availability metadata: sample at its finest reliable level
    (tp.availability ? Cesium.sampleTerrainMostDetailed(tp, pos) : Cesium.sampleTerrain(tp, TERRARIUM_MAX_LEVEL, pos))
      .then((r: any[]) => !stale && setDepth({ value: Number.isFinite(r[0]?.height) ? r[0].height : null, state: "ok" }))
      .catch(() => !stale && setDepth({ value: null, state: "ok" }));
    return () => {
      stale = true;
    };
  }, [place, relief, terrainNote]);

  // Direction arrows and marker at the selected place, from retrieved values only
  useEffect(() => {
    const v = viewerRef.current;
    const Cesium = CRef.current;
    if (!v || !Cesium) return;
    arrowsRef.current.forEach((e) => v.entities.remove(e));
    arrowsRef.current = [];
    if (sel?.kind === "station") {
      arrowsRef.current.push(
        v.entities.add({
          position: Cesium.Cartesian3.fromDegrees(sel.st.lon, sel.st.lat, 60),
          point: { pixelSize: 16, color: Cesium.Color.TRANSPARENT, outlineColor: Cesium.Color.WHITE, outlineWidth: 2, disableDepthTestDistance: 5_000_000 },
        }),
      );
      return render();
    }
    if (!place) return render();
    const get = (label: string) => conditions?.marine.find((m) => m.label === label)?.value ?? null;
    const add = (dirDeg: number | null, color: string, lenKm: number, comingFrom: boolean) => {
      if (dirDeg === null) return;
      const to = comingFrom ? (dirDeg + 180) % 360 : dirDeg;
      const t = (to * Math.PI) / 180;
      const dLat = (lenKm / 111) * Math.cos(t);
      const dLon = (lenKm / (111 * Math.cos((place.lat * Math.PI) / 180))) * Math.sin(t);
      arrowsRef.current.push(
        v.entities.add({
          polyline: {
            positions: Cesium.Cartesian3.fromDegreesArray([place.lon, place.lat, place.lon + dLon, place.lat + dLat]),
            width: 14,
            arcType: Cesium.ArcType.RHUMB,
            clampToGround: false,
            material: new Cesium.PolylineArrowMaterialProperty(Cesium.Color.fromCssColorString(color)),
          },
        }),
      );
    };
    add(get("Wave direction"), "#38bdf8", 120, true);
    add(get("Ocean current direction"), "#f472b6", 90, false);
    arrowsRef.current.push(
      v.entities.add({
        position: Cesium.Cartesian3.fromDegrees(place.lon, place.lat),
        point: {
          pixelSize: 12,
          color: Cesium.Color.fromCssColorString("#f97316"),
          outlineColor: Cesium.Color.WHITE,
          outlineWidth: 2,
          heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
          disableDepthTestDistance: 5_000_000,
        },
      }),
    );
    render();
  }, [conditions, sel, place]);

  const nearby = useMemo(
    () =>
      place && stations
        ? stations
            .map((s) => ({ s, d: km(place, s) }))
            .filter((x) => x.d < 800)
            .sort((a, b) => a.d - b.d)
            .slice(0, 5)
        : [],
    [place, stations],
  );
  const nearbySightings = useMemo(
    () =>
      place && layers.sightings
        ? sightings
            .map((s) => ({ name: s.common_name, d: km(place, { lat: s.latitude!, lon: s.longitude! }) }))
            .filter((x) => x.d < 500)
            .sort((a, b) => a.d - b.d)
            .slice(0, 5)
        : [],
    [place, sightings, layers.sightings],
  );

  const doSearch = async () => {
    const q = query.trim();
    if (!q) return;
    const local = OCEAN_LOCATIONS.find((l) => l.name.toLowerCase().includes(q.toLowerCase()));
    if (local) {
      flyTo(local.lat, local.lon, local.altitude);
      setSel({ kind: "place", place: { lat: local.lat, lon: local.lon, name: local.name, description: local.description } });
      setSearchMsg("");
      return;
    }
    setSearching(true);
    setSearchMsg("");
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`, {
        headers: { Accept: "application/json" },
      });
      const j = await r.json();
      if (Array.isArray(j) && j[0]) {
        const lat = Number(j[0].lat);
        const lon = Number(j[0].lon);
        flyTo(lat, lon, 400_000);
        setSel({ kind: "place", place: { lat, lon, name: String(j[0].display_name).split(",").slice(0, 2).join(",") } });
      } else setSearchMsg("No place found.");
    } catch {
      setSearchMsg("Search service unavailable.");
    } finally {
      setSearching(false);
    }
  };

  const usesDate = mode.layers.some((l) => l.time === "daily") || layers.sst;
  const hasOverlay = mode.layers.some((l, i) => i > 0 && l.alpha !== undefined) || layers.sst || layers.depth;
  const gridReady = grid && typeof grid !== "string" ? grid : null;
  const credits = [...mode.layers.map((l) => l.credit), ...(layers.depth ? [GEBCO.credit] : []), ...(layers.sst ? [SST.credit] : []), ...(relief && !ION_TOKEN ? [TERRARIUM_CREDIT] : [])];
  const reliefSupported = mode.id !== "night";

  /* ---------------- UI ---------------- */
  const layerPanel = (
    <div className="space-y-4 p-4">
      <div>
        <p className="mb-2 text-xs font-medium text-muted-foreground">Base imagery</p>
        <div className="grid grid-cols-2 gap-1">
          {EARTH_MODES.map((m) => (
            <button
              key={m.id}
              onClick={() => setMode(m)}
              title={m.description}
              aria-pressed={m.id === mode.id}
              className={cn(
                "rounded-lg border px-2 py-1.5 text-left text-xs transition-colors",
                m.id === mode.id ? "border-ocean-cyan/70 bg-ocean-cyan/15" : "border-border/60 hover:bg-secondary/50",
              )}
            >
              {m.name}
            </button>
          ))}
        </div>
        <p className="mt-1.5 text-[11px] leading-snug text-muted-foreground">
          {mode.description}. {mode.status}. Resolution {mode.resolution}.
        </p>
      </div>

      <div className="space-y-1">
        <p className="mb-1 text-xs font-medium text-muted-foreground">Ocean data layers</p>
        <Toggle on={layers.buoys} onChange={(v) => setLayer("buoys", v)} label="NOAA buoys (NDBC)">
          <span className="flex flex-wrap items-center gap-1.5">
            <Kind kind="listed" /> {stations ? `${stations.filter((s) => s.source === "NDBC").length.toLocaleString()} listed · select one for its latest measurement` : stations === null ? "Station list unavailable" : "Loading…"}
          </span>
        </Toggle>
        <Toggle on={layers.tides} onChange={(v) => setLayer("tides", v)} label="NOAA tide stations (CO-OPS)">
          <span className="flex flex-wrap items-center gap-1.5">
            <Kind kind="listed" /> {stations ? `${stations.filter((s) => s.source === "CO-OPS").length.toLocaleString()} listed, US and territories` : "Loading…"}
          </span>
        </Toggle>
        <Toggle on={layers.sst} onChange={(v) => setLayer("sst", v)} label="Sea surface temperature">
          <span className="flex flex-wrap items-center gap-1.5">
            <Kind kind="satellite" /> JPL MUR GHRSST L4 daily analysis via NASA GIBS · {date} (UTC)
          </span>
        </Toggle>
        <Toggle on={layers.waves} onChange={(v) => setLayer("waves", v)} label="Wave height and direction">
          <span className="flex flex-wrap items-center gap-1.5">
            <Kind kind="model" /> Open-Meteo marine model, {gridReady ? `${gridReady.spacingDeg}° grid · ${utc(gridReady.times[hourIdx])}` : grid === "loading" ? "loading…" : grid === "error" ? "unavailable right now" : "15° grid, hourly"}
          </span>
        </Toggle>
        <Toggle on={layers.wind} onChange={(v) => setLayer("wind", v)} label="Wind conditions">
          <span className="flex flex-wrap items-center gap-1.5">
            <Kind kind="model" /> Open-Meteo weather model, 10 m wind{gridReady ? ` · ${utc(gridReady.times[hourIdx])}` : ""}
          </span>
        </Toggle>
        <Toggle on={layers.depth} onChange={(v) => setLayer("depth", v)} label="Ocean depth">
          <span className="flex flex-wrap items-center gap-1.5">
            <Kind kind="derived" /> GEBCO 2024 grid shading; select a point for its depth (needs 3D relief)
          </span>
        </Toggle>
        <Toggle on={layers.sightings} onChange={(v) => setLayer("sightings", v)} label="Located identifications">
          <span>Fish identifications saved with a location{layers.sightings ? ` · ${sightings.length} shown` : ""}</span>
        </Toggle>
        <Toggle on={false} onChange={() => undefined} label="eDNA sampling locations" disabled>
          <span>Not available: no eDNA sample in AquaIntel has a recorded location, so none are plotted.</span>
        </Toggle>
        {grid === "error" && (layers.waves || layers.wind) && (
          <p className="px-2 text-[11px] text-[color:var(--status-error)]">The model grid could not be loaded (Open-Meteo unavailable or rate-limited). No arrows are drawn rather than old values.</p>
        )}
      </div>

      <div className="space-y-2">
        <p className="text-xs font-medium text-muted-foreground">Relief and lighting</p>
        <Toggle on={relief} onChange={setRelief} label="3D terrain and seafloor" disabled={!reliefSupported}>
          {terrainNote}
        </Toggle>
        <label className={cn("block px-2 text-xs", !relief && "opacity-50")}>
          Vertical exaggeration <b>{exaggeration}×</b>
          <input type="range" min={1} max={20} value={exaggeration} disabled={!relief} onChange={(e) => setExaggeration(Number(e.target.value))} className="mt-1 w-full accent-[var(--ocean-cyan)]" />
        </label>
        {hasOverlay && (
          <label className="block px-2 text-xs">
            Overlay opacity <b>{Math.round(overlayAlpha * 100)}%</b>
            <input type="range" min={0.2} max={1} step={0.05} value={overlayAlpha} onChange={(e) => setOverlayAlpha(Number(e.target.value))} className="mt-1 w-full accent-[var(--ocean-cyan)]" />
          </label>
        )}
        <Toggle on={lighting} onChange={setLighting} label="Day and night (real sun position)" />
        <Toggle on={rotate} onChange={setRotate} label="Auto-rotate" />
        <label className="flex items-center justify-between px-2 text-xs">
          Rendering quality
          <select className="rounded-md border border-border bg-background px-1.5 py-1" value={perf} onChange={(e) => setPerf(e.target.value as Perf)}>
            <option value="low">Light (phones)</option>
            <option value="medium">Balanced</option>
            <option value="high">High</option>
          </select>
        </label>
      </div>

      <div>
        <p className="mb-1.5 text-xs font-medium text-muted-foreground">Places</p>
        <div className="flex flex-wrap gap-1">
          {OCEAN_LOCATIONS.map((l) => (
            <button
              key={l.id}
              onClick={() => {
                flyTo(l.lat, l.lon, l.altitude);
                setSel({ kind: "place", place: { lat: l.lat, lon: l.lon, name: l.name, description: l.description } });
              }}
              className="rounded-full border border-border/60 px-2 py-0.5 text-[11px] hover:bg-secondary/50"
            >
              {l.name}
            </button>
          ))}
        </div>
      </div>
      <div className="sm:hidden">
        <Legend waves={layers.waves} wind={layers.wind} sst={layers.sst} depth={layers.depth || mode.id === "bathymetry"} stations={layers.buoys || layers.tides} />
      </div>
      <p className="border-t border-border/50 pt-2 text-[10px] leading-snug text-muted-foreground">
        {credits.join(" · ")}. Search © OpenStreetMap Nominatim.
      </p>
    </div>
  );

  const infoPanel =
    sel?.kind === "station" ? (
      <StationPanel
        st={sel.st}
        onClose={() => setSel(null)}
        onConditions={() => setSel({ kind: "place", place: { lat: sel.st.lat, lon: sel.st.lon, name: sel.st.name || sel.st.id } })}
      />
    ) : place ? (
      <PlacePanel
        place={place}
        conditions={conditions}
        loading={condLoading}
        onReload={() => loadConditions(place)}
        onClose={() => setSel(null)}
        depth={depth}
        nearby={nearby}
        onStation={(s) => {
          setSel({ kind: "station", st: s });
          flyTo(s.lat, s.lon, 600_000);
        }}
        sightings={nearbySightings}
      />
    ) : null;

  return (
    <div ref={root} className="earth-root relative h-[calc(100svh-4.75rem)] overflow-hidden bg-black lg:h-[100svh]">
      {/* Globe */}
      <div ref={el} className="absolute inset-0" />
      {underwater && <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,transparent_30%,rgba(2,16,29,0.55))]" />}
      {!ready && !loadError && (
        <div className="absolute inset-0 grid place-items-center">
          <div className="flex flex-col items-center gap-3 text-sm text-white/80">
            <span className="relative grid size-16 place-items-center">
              <span className="absolute inset-0 animate-ping rounded-full border border-cyan-300/30 motion-reduce:animate-none" />
              <Globe2 className="size-7 text-cyan-300" />
            </span>
            Loading the 3D Earth…
          </div>
        </div>
      )}
      {loadError && (
        <div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-red-200">
          {loadError}. Check your connection; the rest of AquaIntel still works.
        </div>
      )}

      {/* Title chip */}
      <div className="pointer-events-none absolute left-3 top-3 z-20 hidden max-w-[16rem] lg:block">
        <Panel className="pointer-events-auto px-4 py-2.5">
          <h1 className="font-display text-2xl leading-none">3D Earth</h1>
          <p className="mt-1 text-[11px] text-muted-foreground">{ready ? (underwater ? "Below sea level: seafloor relief" : "Drag to rotate · click the globe or a station") : "Loading…"}</p>
        </Panel>
      </div>

      {/* Toolbar */}
      <div className="pointer-events-none absolute inset-x-2 top-2 z-30 flex justify-center sm:inset-x-3 sm:top-3 lg:justify-end">
        <Panel className="pointer-events-auto flex max-w-full items-center gap-1 rounded-full p-1">
          <div className="flex min-w-0 items-center gap-1 pl-2">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && doSearch()}
              placeholder="Search a place or ocean"
              aria-label="Search a place or ocean"
              className="w-28 min-w-0 bg-transparent py-1.5 text-sm outline-none placeholder:text-muted-foreground sm:w-56"
            />
            {searching && <Loader2 className="size-4 shrink-0 animate-spin" />}
          </div>
          <span className="mx-0.5 h-5 w-px bg-border" />
          <div className="relative">
            <ToolButton label="Camera presets" onClick={() => setPresetsOpen((o) => !o)} active={presetsOpen}>
              <Compass className="size-4" />
            </ToolButton>
            {presetsOpen && (
              <Panel className="absolute right-0 top-11 z-40 w-60 p-1.5 sm:left-1/2 sm:right-auto sm:-translate-x-1/2">
                {PRESETS.map((p) => (
                  <button key={p.id} onClick={() => preset(p)} className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-secondary/60">
                    {p.label}
                  </button>
                ))}
                <p className="px-3 pb-1 pt-1 text-[10px] text-muted-foreground">Seafloor views remove the water and exaggerate depth 5×, using real heights from the terrain tiles.</p>
              </Panel>
            )}
          </div>
          <ToolButton label="Zoom in" onClick={() => zoom(1)}>
            <Plus className="size-4" />
          </ToolButton>
          <ToolButton label="Zoom out" onClick={() => zoom(-1)}>
            <Minus className="size-4" />
          </ToolButton>
          <ToolButton label="Reset globe" onClick={reset}>
            <RotateCcw className="size-4" />
          </ToolButton>
          <ToolButton label={fullscreen ? "Exit full screen" : "Full screen"} onClick={toggleFullscreen}>
            {fullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
          </ToolButton>
          <ToolButton label={panelOpen ? "Hide layers" : "Layers"} onClick={() => setPanelOpen((o) => !o)} active={panelOpen}>
            <Layers className="size-4" />
          </ToolButton>
        </Panel>
      </div>
      {searchMsg && (
        <div className="absolute left-1/2 top-16 z-30 -translate-x-1/2">
          <Panel className="px-3 py-1.5 text-xs text-[color:var(--status-model)]">{searchMsg}</Panel>
        </div>
      )}

      {/* Layer panel: left column on desktop, bottom sheet on phones */}
      {panelOpen && (
        <Panel className="absolute inset-x-2 bottom-[5.25rem] z-30 max-h-[58%] overflow-y-auto sm:bottom-auto sm:left-3 sm:right-auto sm:top-[5.25rem] sm:max-h-[calc(100%-14.5rem)] sm:w-[19rem] lg:top-[6.5rem]">
          <div className="sticky top-0 z-10 flex items-center justify-between border-b border-border/50 bg-[var(--glass-bg-strong)] px-4 py-2 backdrop-blur">
            <span className="flex items-center gap-2 text-sm font-medium">
              <SlidersHorizontal className="size-4" /> Layers
            </span>
            <button onClick={() => setPanelOpen(false)} aria-label="Close layers" className="rounded-full p-1 text-muted-foreground hover:text-foreground">
              <X className="size-4" />
            </button>
          </div>
          {layerPanel}
        </Panel>
      )}

      {/* Details: right column on desktop, bottom sheet on phones */}
      {infoPanel && (
        <Panel className={cn("absolute inset-x-2 bottom-[5.25rem] z-30 max-h-[55%] overflow-y-auto sm:bottom-auto sm:left-auto sm:right-3 sm:top-[5.25rem] sm:max-h-[calc(100%-11rem)] sm:w-[21rem]", panelOpen && "max-sm:hidden")}>
          {infoPanel}
        </Panel>
      )}

      {/* Bottom: legend, time and readouts */}
      <div className="pointer-events-none absolute inset-x-2 bottom-[5.25rem] z-20 flex flex-col gap-2 sm:inset-x-3 sm:bottom-9 lg:flex-row lg:items-end">
        <div className="pointer-events-auto hidden max-w-sm sm:block">
          <Legend waves={layers.waves} wind={layers.wind} sst={layers.sst} depth={layers.depth || mode.id === "bathymetry"} stations={layers.buoys || layers.tides} />
        </div>
        <div className="pointer-events-auto mx-auto w-full max-w-2xl lg:flex-1">
          {(gridReady && (layers.waves || layers.wind)) || usesDate ? (
            <Panel className="space-y-2 px-3 py-2">
              {gridReady && (layers.waves || layers.wind) && <ModelTimeBar grid={gridReady} idx={hourIdx} onIdx={stepHour} />}
              {usesDate && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Kind kind="satellite" />
                  <input
                    type="date"
                    value={date}
                    max={new Date().toISOString().slice(0, 10)}
                    min="2012-01-20"
                    onChange={(e) => e.target.value && setDate(e.target.value)}
                    className="rounded-md border border-border bg-background px-1.5 py-0.5"
                    aria-label="Satellite imagery date"
                  />
                  <button onClick={() => setPlaying((p) => !p)} className="rounded-full border border-border px-2.5 py-0.5 hover:border-ocean-cyan/60">
                    {playing ? "Pause" : "Play last 7 days"}
                  </button>
                  {date !== defaultGibsDate() && (
                    <button onClick={() => setDate(defaultGibsDate())} className="text-ocean-cyan hover:underline">
                      Latest available
                    </button>
                  )}
                  <span className="text-muted-foreground">Daily satellite products, back to 2012</span>
                </div>
              )}
            </Panel>
          ) : null}
        </div>
        <div className="pointer-events-auto hidden text-right lg:block">
          <Panel className="px-3 py-1.5 text-[11px] tabular-nums text-muted-foreground">
            {cursor ? `${cursor} · ` : ""}camera {camAlt == null ? "—" : camAlt < 0 ? `${Math.abs(camAlt).toLocaleString()} m below sea level` : camAlt > 100_000 ? `${Math.round(camAlt / 1000).toLocaleString()} km` : `${camAlt.toLocaleString()} m`}
          </Panel>
        </div>
      </div>
    </div>
  );
}
