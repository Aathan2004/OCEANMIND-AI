import { Link } from "@tanstack/react-router";
import { Globe2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { loadCesium } from "@/lib/cesium-loader";
import { EARTH_MODES, gibsUrl, defaultGibsDate } from "@/lib/earth-layers";
import { globalStationsServerFn, type GlobalStation } from "@/lib/noaa-global-server";

/**
 * Light, interactive globe for the home page: NASA Blue Marble with every NOAA buoy and
 * tide station plotted from the live station lists. Loads only when visible and the
 * browser is idle; skipped on Save-Data connections.
 */
export function HomeGlobe({ onStations }: { onStations?: (n: number | null) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const report = useRef(onStations);
  report.current = onStations;
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error" | "skipped">("idle");

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const conn = (navigator as any).connection;
    if (conn?.saveData) {
      setState("skipped");
      return;
    }
    let viewer: any = null;
    let stopped = false;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const start = () => {
      setState("loading");
      Promise.all([loadCesium(), globalStationsServerFn().catch(() => null)])
        .then(([Cesium, stations]) => {
          if (stopped || !host.current) return;
          report.current?.(stations ? (stations as GlobalStation[]).length : null);
          viewer = new Cesium.Viewer(host.current, {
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
            contextOptions: { webgl: { alpha: true } },
          });
          const scene = viewer.scene;
          scene.backgroundColor = Cesium.Color.TRANSPARENT;
          scene.skyBox.show = false;
          scene.sun.show = false;
          scene.moon.show = false;
          scene.globe.baseColor = Cesium.Color.fromCssColorString("#0b2540");
          scene.globe.showGroundAtmosphere = true;
          scene.skyAtmosphere.show = false;
          scene.screenSpaceCameraController.enableZoom = false;
          scene.screenSpaceCameraController.enableTilt = false;
          (viewer as any).cesiumWidget.creditContainer.style.display = "none";
          const spec = EARTH_MODES[0]!.layers[0]!;
          viewer.imageryLayers.addImageryProvider(
            new Cesium.UrlTemplateImageryProvider({
              url: gibsUrl(spec, defaultGibsDate()),
              maximumLevel: 5,
              credit: new Cesium.Credit(spec.credit),
            }),
          );
          if (stations) {
            const pts = scene.primitives.add(new Cesium.PointPrimitiveCollection());
            const ndbc = Cesium.Color.fromCssColorString("#7fe3f0");
            const coops = Cesium.Color.fromCssColorString("#5fd3a8");
            for (const s of stations as GlobalStation[]) {
              pts.add({
                position: Cesium.Cartesian3.fromDegrees(s.lon, s.lat, 2000),
                pixelSize: 2.6,
                color: s.source === "NDBC" ? ndbc : coops,
              });
            }
          }
          viewer.camera.setView({ destination: Cesium.Cartesian3.fromDegrees(78, 8, 12_800_000) });
          if (!reduce) {
            let last = Date.now();
            let lastInput = 0;
            const h = new Cesium.ScreenSpaceEventHandler(scene.canvas);
            h.setInputAction(() => (lastInput = Date.now()), Cesium.ScreenSpaceEventType.LEFT_DOWN);
            viewer.clock.onTick.addEventListener(() => {
              const now = Date.now();
              const dt = (now - last) / 1000;
              last = now;
              if (now - lastInput > 4000) viewer.scene.camera.rotate(Cesium.Cartesian3.UNIT_Z, -0.045 * dt);
            });
          }
          setState("ready");
        })
        .catch(() => setState("error"));
    };

    const io = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) return;
        io.disconnect();
        const ric = (window as any).requestIdleCallback ?? ((f: () => void) => setTimeout(f, 300));
        ric(start);
      },
      { rootMargin: "200px" },
    );
    io.observe(el);
    return () => {
      stopped = true;
      io.disconnect();
      try {
        viewer?.destroy();
      } catch {
        /* already gone */
      }
    };
  }, []);

  return (
    <div className="relative aspect-square w-full">
      <div className="pointer-events-none absolute inset-[9%] rounded-full shadow-[0_0_90px_10px_oklch(0.75_0.12_220/0.28)]" />
      <div ref={host} className="home-globe absolute inset-0 [&_.cesium-viewer]:bg-transparent [&_canvas]:outline-none" />
      {state !== "ready" && (
        <div className="absolute inset-[12%] grid place-items-center rounded-full border border-white/10 bg-[radial-gradient(circle_at_35%_30%,oklch(0.45_0.1_230/0.55),oklch(0.16_0.05_250/0.2)_70%)]">
          {(state === "error" || state === "skipped") && (
            <Link to="/earth-explorer" className="flex items-center gap-2 text-sm text-white/85 hover:text-white">
              <Globe2 className="size-4" /> Open the 3D Earth
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
