/**
 * Imagery layer catalogue for the 3D Earth Explorer.
 * All sources are public and keyless. Attribution is shown in the UI.
 *  - NASA GIBS (Global Imagery Browse Services) — public domain NASA/NOAA imagery
 *  - GEBCO Web Map Service — GEBCO Compilation Group, global bathymetry grid
 *  - OpenStreetMap-free: no third-party commercial tiles are used.
 */

export const CESIUM_VERSION = "1.148.1";
export const CESIUM_BASE = `https://cdn.jsdelivr.net/npm/cesium@${CESIUM_VERSION}/Build/Cesium/`;

const GIBS = "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best";

export interface ImagerySpec {
  kind: "gibs" | "wms";
  /** GIBS layer id or WMS layer name */
  layer: string;
  /** For GIBS: "default" for static products, "daily" for products with a date. */
  time?: "default" | "daily";
  maxLevel?: number;
  format?: "jpg" | "png";
  wmsUrl?: string;
  alpha?: number;
  credit: string;
}

export interface EarthMode {
  id: string;
  name: string;
  description: string;
  layers: ImagerySpec[];
  /** Data status shown to the user. */
  status: string;
  resolution: string;
  /** Use bathymetric terrain + exaggeration for this mode. */
  underwater?: boolean;
}

const BLUE_MARBLE: ImagerySpec = {
  kind: "gibs",
  layer: "BlueMarble_ShadedRelief_Bathymetry",
  time: "default",
  maxLevel: 8,
  format: "jpg",
  credit: "NASA Blue Marble (shaded relief + bathymetry) via NASA GIBS",
};
const VIIRS_TRUE: ImagerySpec = {
  kind: "gibs",
  layer: "VIIRS_SNPP_CorrectedReflectance_TrueColor",
  time: "daily",
  maxLevel: 9,
  format: "jpg",
  credit: "NASA/NOAA Suomi NPP VIIRS corrected reflectance via NASA GIBS",
};
const COASTLINES: ImagerySpec = {
  kind: "gibs",
  layer: "Coastlines_15m",
  time: "default",
  maxLevel: 13,
  format: "png",
  credit: "Coastlines © OpenStreetMap contributors / NASA GIBS",
};
const LABELS: ImagerySpec = {
  kind: "gibs",
  layer: "Reference_Labels_15m",
  time: "default",
  maxLevel: 13,
  format: "png",
  credit: "Reference labels © OpenStreetMap contributors / NASA GIBS",
};
export const GEBCO: ImagerySpec = {
  kind: "wms",
  layer: "GEBCO_LATEST",
  wmsUrl: "https://wms.gebco.net/mapserv",
  credit: "GEBCO Compilation Group (2024) GEBCO Grid — www.gebco.net",
};
export const SST: ImagerySpec = {
  kind: "gibs",
  layer: "GHRSST_L4_MUR_Sea_Surface_Temperature",
  time: "daily",
  maxLevel: 7,
  format: "png",
  alpha: 0.85,
  credit: "JPL MUR GHRSST L4 sea-surface temperature via NASA GIBS",
};
const NIGHT: ImagerySpec = {
  kind: "gibs",
  layer: "VIIRS_Black_Marble",
  time: "default",
  maxLevel: 8,
  format: "png",
  credit: "NASA Black Marble (VIIRS night lights) via NASA GIBS",
};

export const EARTH_MODES: EarthMode[] = [
  { id: "default", name: "Default Earth", description: "Blue Marble shaded relief with bathymetry", layers: [BLUE_MARBLE, COASTLINES], status: "Static composite", resolution: "500 m" },
  { id: "satellite", name: "Satellite Earth", description: "Daily VIIRS true-colour satellite pass (shows real clouds)", layers: [BLUE_MARBLE, VIIRS_TRUE], status: "Satellite observation (daily, ~1 day latency)", resolution: "250 m" },
  { id: "terrain", name: "Terrain Earth", description: "Shaded relief with 3D terrain elevation", layers: [BLUE_MARBLE], status: "Static composite + terrain model", resolution: "500 m imagery" },
  { id: "hybrid", name: "Hybrid Earth", description: "Satellite imagery with coastlines and place labels", layers: [BLUE_MARBLE, VIIRS_TRUE, COASTLINES, LABELS], status: "Satellite observation + reference overlays", resolution: "250 m" },
  { id: "physical", name: "Physical Earth", description: "Relief and ocean floor shading with coastlines", layers: [BLUE_MARBLE, COASTLINES, LABELS], status: "Static composite", resolution: "500 m" },
  { id: "bathymetry", name: "Ocean Bathymetry", description: "GEBCO global ocean-floor elevation", layers: [GEBCO, COASTLINES], status: "Gridded bathymetric compilation (not live)", resolution: "15 arc-second grid (~450 m)", underwater: true },
  { id: "night", name: "Night Earth", description: "VIIRS Black Marble night lights", layers: [NIGHT, COASTLINES], status: "Annual composite", resolution: "500 m" },
  { id: "science", name: "Scientific Data Earth", description: "Sea-surface temperature (MUR GHRSST L4) over relief", layers: [BLUE_MARBLE, SST, COASTLINES], status: "Satellite-derived analysis (daily, ~1–2 day latency)", resolution: "~1 km" },
];

/** Daily GIBS products: date the user picked, defaulting to 2 days ago (UTC) for availability. */
export function defaultGibsDate(): string {
  const d = new Date(Date.now() - 2 * 86400000);
  return d.toISOString().slice(0, 10);
}

export function gibsUrl(spec: ImagerySpec, date: string): string {
  const time = spec.time === "daily" ? date : "default";
  return `${GIBS}/${spec.layer}/default/${time}/GoogleMapsCompatible_Level${spec.maxLevel}/{z}/{y}/{x}.${spec.format}`;
}

/** Cesium ion asset id of Cesium World Bathymetry (needs a free ion token). */
export const ION_WORLD_BATHYMETRY = 2426648;
