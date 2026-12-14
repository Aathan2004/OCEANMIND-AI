/**
 * This visitor's own identification history, stored only in this browser (localStorage).
 * Nothing here is sent to the server or visible to other visitors. Locations are kept only
 * when the visitor chose to attach one, and only on this device.
 */
export interface LocalIdentification {
  id: string;
  at: string;
  identified: boolean;
  engine: string;
  common_name: string;
  scientific_name: string;
  confidence: number | null;
  rejection: string | null;
  top5: Array<{ rank: number; name: string; scientific: string; confidence: number }>;
  latitude?: number;
  longitude?: number;
  /** small JPEG data URLs so results can be revisited; dropped first if storage is full */
  thumb?: string;
  gradcam?: string;
  /** full server response for revisiting (images stripped) */
  result?: unknown;
}

const KEY = "aquaintel_identifications_v1";
const MAX = 25;

export function getLocalIdentifications(): LocalIdentification[] {
  if (typeof window === "undefined") return [];
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? (v as LocalIdentification[]) : [];
  } catch {
    return [];
  }
}

function write(list: LocalIdentification[]) {
  // Try with images; if storage is full, drop images from older entries, then entries.
  for (let keepImages = list.length; keepImages >= 0; keepImages--) {
    const slim = list.map((r, i) => (i < keepImages ? r : { ...r, thumb: undefined, gradcam: undefined }));
    try {
      localStorage.setItem(KEY, JSON.stringify(slim));
      return true;
    } catch {
      /* quota: retry with fewer images */
    }
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, 5).map((r) => ({ ...r, thumb: undefined, gradcam: undefined, result: undefined }))));
    return true;
  } catch {
    return false;
  }
}

export function saveLocalIdentification(rec: LocalIdentification) {
  if (typeof window === "undefined") return;
  write([rec, ...getLocalIdentifications().filter((r) => r.id !== rec.id)].slice(0, MAX));
}

export function deleteLocalIdentification(id: string) {
  write(getLocalIdentifications().filter((r) => r.id !== id));
}

export function clearLocalIdentifications() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

/** Downscale an image (object URL or data URL) to a small JPEG data URL for local storage. */
export async function makeThumbnail(src: string, max = 320, quality = 0.72): Promise<string | undefined> {
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = src;
    await img.decode();
    const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.naturalWidth * s));
    c.height = Math.max(1, Math.round(img.naturalHeight * s));
    c.getContext("2d")?.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", quality);
  } catch {
    return undefined;
  }
}

/** Same shape the Sightings, Analytics, Dashboard and 3D Earth pages already use. */
export function localHistoryAsRecords() {
  return getLocalIdentifications().map((r) => ({
    id: r.id,
    species_id: 0,
    common_name: r.common_name,
    scientific_name: r.scientific_name,
    confidence: r.confidence ?? 0,
    created_at: r.at,
    engine: r.engine,
    identified: r.identified,
    ...(r.latitude !== undefined && r.longitude !== undefined ? { latitude: r.latitude, longitude: r.longitude } : {}),
  }));
}
