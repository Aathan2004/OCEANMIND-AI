/**
 * Prediction History Module (Step 24, upgraded in Phase II)
 *
 * - Every identification made on the server is stored here.
 * - Phase II: records are persisted to a JSON file on the server
 *   (default: ./.data/prediction-history.json, override with HISTORY_FILE)
 *   so the Sightings Map and Analytics survive restarts.
 * - Records with `demo: true` are clearly-labelled DEMONSTRATION records,
 *   not real observations. They can be hidden with SHOW_DEMO_RECORDS=false.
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

// Clearly labelled demonstration records (NOT real sightings).
const DEMO_RECORDS: PredictionHistoryRecord[] = [
  {
    id: "demo_001",
    user_id: "user_demo",
    species_id: 17,
    common_name: "Indian Mackerel",
    scientific_name: "Rastrelliger kanagurta",
    confidence: 94.32,
    engine: "Demo record",
    identified: true,
    latitude: 8.08,
    longitude: 77.55,
    location_label: "Kanyakumari coast (demo)",
    demo: true,
    created_at: "2026-12-01T06:30:00.000Z",
  },
  {
    id: "demo_002",
    user_id: "user_demo",
    species_id: 460,
    common_name: "Yellowfin Tuna",
    scientific_name: "Thunnus albacares",
    confidence: 91.15,
    engine: "Demo record",
    identified: true,
    latitude: 9.93,
    longitude: 76.26,
    location_label: "Kochi harbour (demo)",
    demo: true,
    created_at: "2026-12-02T08:10:00.000Z",
  },
  {
    id: "demo_003",
    user_id: "user_demo",
    species_id: 409,
    common_name: "Goldstripe Sardinella",
    scientific_name: "Sardinella gibbosa",
    confidence: 88.7,
    engine: "Demo record",
    identified: true,
    latitude: 13.08,
    longitude: 80.29,
    location_label: "Chennai (Kasimedu) (demo)",
    demo: true,
    created_at: "2026-12-03T05:45:00.000Z",
  },
  {
    id: "demo_004",
    user_id: "user_demo",
    species_id: 17,
    common_name: "Indian Mackerel",
    scientific_name: "Rastrelliger kanagurta",
    confidence: 82.4,
    engine: "Demo record",
    identified: true,
    latitude: 11.93,
    longitude: 79.83,
    location_label: "Puducherry (demo)",
    demo: true,
    created_at: "2026-12-05T07:00:00.000Z",
  },
  {
    id: "demo_005",
    user_id: "user_demo",
    species_id: 120,
    common_name: "Mangrove Red Snapper",
    scientific_name: "Lutjanus argentimaculatus",
    confidence: 76.9,
    engine: "Demo record",
    identified: true,
    latitude: 9.28,
    longitude: 79.31,
    location_label: "Rameswaram (demo)",
    demo: true,
    created_at: "2026-12-06T09:20:00.000Z",
  },
  {
    id: "demo_006",
    user_id: "user_demo",
    species_id: 0,
    common_name: "Unidentified",
    scientific_name: "—",
    confidence: 31.2,
    engine: "Demo record",
    identified: false,
    latitude: 8.76,
    longitude: 78.13,
    location_label: "Thoothukudi (demo)",
    demo: true,
    created_at: "2026-12-07T10:05:00.000Z",
  },
];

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

async function loadStore(): Promise<PredictionHistoryRecord[]> {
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
  includeDemo?: boolean;
}): Promise<PredictionHistoryRecord[]> {
  const store = await loadStore();
  const envDemo = typeof process !== "undefined" ? process.env?.["SHOW_DEMO_RECORDS"] : undefined;
  const includeDemo = options?.includeDemo ?? envDemo !== "false";
  let all = includeDemo ? [...store, ...DEMO_RECORDS] : [...store];
  if (options?.userId) all = all.filter((r) => r.user_id === options.userId);
  return all;
}
