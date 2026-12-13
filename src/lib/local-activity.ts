/**
 * This visitor's own recent activity, kept only in this browser (localStorage).
 * Nothing here is sent to the server or shared with other visitors.
 */
export type ActivityItem =
  | { kind: "fish"; at: string; species: string; scientific: string; confidence: number; identified: boolean; located?: boolean }
  | { kind: "edna"; at: string; sequences: number; verdict: string; bestMatch: string | null };

const KEY = "aquaintel_activity_v1";
const MAX = 40;

export function getLocalActivity(): ActivityItem[] {
  if (typeof window === "undefined") return [];
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? (v as ActivityItem[]) : [];
  } catch {
    return [];
  }
}

export function recordLocalActivity(item: ActivityItem) {
  if (typeof window === "undefined") return;
  try {
    const list = [item, ...getLocalActivity()].slice(0, MAX);
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* storage full or unavailable: activity is optional */
  }
}

export function clearLocalActivity() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
