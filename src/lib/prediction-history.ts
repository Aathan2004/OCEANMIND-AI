/**
 * Prediction History Module (Step 24, upgraded in Phase II)
 *
 * - Every identification made on the server is stored here.
 * - Phase II: records are persisted to a JSON file on the server
 *   (default: ./.data/prediction-history.json, override with HISTORY_FILE)
 *   so the Sightings Map and Analytics survive restarts.
 * - AquaIntel 3.0: no demo records. Only real identifications are stored
 *   (Cloudflare KV in production, a local JSON file in development).
 * - Location is only stored when the user explicitly allowed the browser
 *   to share it for that identification.
 */

export interface PredictionHistoryRecord {
  id: string;
  user_id?: string;
  species_id: number;
  common_name: string;
  scientific_name: string;
  confidence: number;
  image_url?: string;
  created_at: string;
  /** Which engine produced the answer, e.g. "PyTorch EfficientNet-B0 ML" */
  engine?: string;
  identified?: boolean;
  latitude?: number;
  longitude?: number;
  location_label?: string;
  /** true = demonstration record, not a real sighting */
  demo?: boolean;
}

let STORE: PredictionHistoryRecord[] | null = null;

function isServer() {
  return typeof window === "undefined";
}

function historyFile(): string {
  return (
    (typeof process !== "undefined" && process.env?.["HISTORY_FILE"]) ||
    ".data/prediction-history.json"
  );
}

/** Cloudflare KV binding (production). Undefined in local Node dev. */
async function kv(): Promise<{ get(k: string): Promise<string | null>; put(k: string, v: string): Promise<void> } | undefined> {
  if (!isServer()) return undefined;
  try {
    const spec = "cloudflare:workers";
    const mod = await import(/* @vite-ignore */ spec);
    return (mod as { env?: Record<string, unknown> }).env?.["HISTORY_KV"] as never;
  } catch {
    return undefined;
  }
}
const KV_KEY = "prediction-history";

async function loadStore(): Promise<PredictionHistoryRecord[]> {
  const store = await kv();
  if (store) {
    // Always read fresh from KV so every Worker instance sees the same records.
    try {
      const raw = await store.get(KV_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      STORE = Array.isArray(parsed) ? parsed.filter((r: PredictionHistoryRecord) => !r.demo) : [];
    } catch {
      STORE = STORE ?? [];
    }
    return STORE!;
  }
  if (STORE) return STORE;
  STORE = [];
  if (isServer()) {
    try {
      const fs = await import("node:fs/promises");
      const raw = await fs.readFile(historyFile(), "utf-8");
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) STORE = parsed;
    } catch {
      // first run: no file yet
    }
  }
  return STORE;
}

async function persist() {
  if (!isServer() || !STORE) return;
  const store = await kv();
  if (store) {
    try {
      await store.put(KV_KEY, JSON.stringify(STORE.slice(0, 2000)));
    } catch (e) {
      console.warn("Could not write prediction history to KV:", e);
    }
    return;
  }
  try {
    const fs = await import("node:fs/promises");
    const path = await import("node:path");
    const file = historyFile();
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify(STORE.slice(0, 2000), null, 2), "utf-8");
  } catch (e) {
    console.warn("Could not persist prediction history:", e);
  }
}

export async function savePredictionHistory(
  record: Omit<PredictionHistoryRecord, "id" | "created_at">,
): Promise<PredictionHistoryRecord> {
  const store = await loadStore();
  const newRecord: PredictionHistoryRecord = {
    ...record,
    id: `hist_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    created_at: new Date().toISOString(),
  };
  store.unshift(newRecord);
  await persist();
  return newRecord;
}

export async function getPredictionHistory(options?: {
  userId?: string;
  /** Kept for API compatibility; demo records no longer exist. */
  includeDemo?: boolean;
}): Promise<PredictionHistoryRecord[]> {
  const store = await loadStore();
  let all = store.filter((r) => !r.demo);
  if (options?.userId) all = all.filter((r) => r.user_id === options.userId);
  return all;
}
