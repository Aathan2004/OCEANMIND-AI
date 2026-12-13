import { CESIUM_BASE } from "@/lib/earth-layers";

/** Lazy-load CesiumJS from the CDN once per page (shared by 3D Earth and the home globe). */
export function loadCesium(): Promise<any> {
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
    s.onerror = () => {
      w.__cesiumLoading = null;
      reject(new Error("Could not load CesiumJS from the CDN"));
    };
    document.head.appendChild(s);
  });
  return w.__cesiumLoading;
}
