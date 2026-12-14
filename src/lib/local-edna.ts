/**
 * This visitor's own eDNA analyses, stored only in this browser (localStorage).
 * Nothing here is sent to the server or shared with other visitors.
 */
export interface LocalEdnaRun {
  id: string;
  at: string;
  label: string;
  sequences: number;
  speciesLevel: number;
  /** the FASTA text, kept only when small, so composition can be recomputed */
  input?: string;
  analysis: unknown;
}

const KEY = "aquaintel_edna_runs_v1";
const MAX = 15;
const MAX_INPUT = 60_000;

export function getLocalEdnaRuns(): LocalEdnaRun[] {
  if (typeof window === "undefined") return [];
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? (v as LocalEdnaRun[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalEdnaRun(run: LocalEdnaRun) {
  const r = { ...run };
  if (r.input && r.input.length > MAX_INPUT) delete r.input;
  let list = [r, ...getLocalEdnaRuns().filter((x) => x.id !== r.id)].slice(0, MAX);
  while (list.length) {
    try {
      localStorage.setItem(KEY, JSON.stringify(list));
      return;
    } catch {
      list = list.slice(0, -1); // storage full: drop the oldest
    }
  }
}

export function deleteLocalEdnaRun(id: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify(getLocalEdnaRuns().filter((x) => x.id !== id)));
  } catch {
    /* ignore */
  }
}

export function clearLocalEdnaRuns() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
