/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Keyless 3D terrain and seafloor relief for CesiumJS.
 *
 * Source: AWS Open Data "Terrain Tiles" (Mapzen / Tilezen Joerd, "terrarium" encoding),
 * https://registry.opendata.aws/terrain-tiles/ — free, no key, CORS-enabled.
 * Heights are a composite of SRTM, GMTED2010, NED, ETOPO1 and GEBCO among others, and
 * include ocean depths (negative heights), so the seafloor is real relief, not shading.
 * Attribution required: https://github.com/tilezen/joerd/blob/master/docs/attribution.md
 *
 * Decoding: height (m) = R * 256 + G + B / 256 − 32768.
 */

const URL_T = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
export const TERRARIUM_CREDIT =
  "Terrain and bathymetry: AWS Terrain Tiles (Mapzen/Tilezen) from SRTM, GMTED2010, ETOPO1, GEBCO and others";

const SIZE = 65; // heightmap samples per tile edge (Cesium's usual size)
// Level 11+ tiles carry no bathymetry over most open ocean (heights read 0 m), so stop at 10:
// deeper zooms are upsampled by Cesium from level-10 data, keeping the seafloor intact.
export const TERRARIUM_MAX_LEVEL = 10;
const MAX_LEVEL = TERRARIUM_MAX_LEVEL;

async function decodeTile(z: number, x: number, y: number): Promise<Float32Array> {
  const r = await fetch(URL_T.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y)));
  // A rejected request makes Cesium upsample the parent tile instead of inventing heights.
  if (!r.ok) throw new Error(`terrain tile ${z}/${x}/${y}: HTTP ${r.status}`);
  const bmp = await createImageBitmap(await r.blob());
  const canvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(bmp.width, bmp.height) : Object.assign(document.createElement("canvas"), { width: bmp.width, height: bmp.height });
  const ctx = (canvas as any).getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;
  ctx.drawImage(bmp, 0, 0);
  const { data, width, height } = ctx.getImageData(0, 0, bmp.width, bmp.height);
  bmp.close?.();
  const out = new Float32Array(SIZE * SIZE);
  for (let j = 0; j < SIZE; j++) {
    const py = Math.min(height - 1, Math.round((j / (SIZE - 1)) * (height - 1)));
    for (let i = 0; i < SIZE; i++) {
      const px = Math.min(width - 1, Math.round((i / (SIZE - 1)) * (width - 1)));
      const k = (py * width + px) * 4;
      out[j * SIZE + i] = data[k]! * 256 + data[k + 1]! + data[k + 2]! / 256 - 32768;
    }
  }
  return out;
}

/** Create the terrain provider. Returns null if this Cesium build lacks CustomHeightmapTerrainProvider. */
export function createTerrariumTerrain(Cesium: any): any | null {
  if (!Cesium.CustomHeightmapTerrainProvider) return null;
  const provider = new Cesium.CustomHeightmapTerrainProvider({
    width: SIZE,
    height: SIZE,
    tilingScheme: new Cesium.WebMercatorTilingScheme(),
    credit: new Cesium.Credit(TERRARIUM_CREDIT),
    callback: (x: number, y: number, level: number) => decodeTile(level, x, y),
  });
  // Tiles beyond MAX_LEVEL are reported as unavailable so Cesium refines from level-10 data.
  provider.getTileDataAvailable = (_x: number, _y: number, level: number) => level <= MAX_LEVEL;
  return provider;
}
