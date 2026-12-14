/**
 * Browser side of Marine AI: reads the server-sent event stream, asks for a
 * Deep Research plan, and searches OpenAlex (from the browser — OpenAlex
 * rate-limits shared server IPs, which is why the Research Library does the same).
 */
import type { ChatRequest, ErrorCode, EvidenceWork, StreamEvent } from "@/lib/marine-ai/types";

const API = "/api/marine-chat";

export async function getAiStatus(): Promise<{ ai: boolean; models: string[]; visionModels: string[] } | null> {
  try {
    const r = await fetch(API, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10000) });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

export class StreamFailure extends Error {
  constructor(public code: ErrorCode | "NETWORK", message: string) {
    super(message);
  }
}

/** POSTs the request and calls onEvent for every server event as it arrives. Resolves when the stream ends. */
export async function streamChat(req: ChatRequest, onEvent: (e: StreamEvent) => void, signal: AbortSignal): Promise<void> {
  let res: Response;
  try {
    res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req), signal });
  } catch (e) {
    if (signal.aborted) throw e;
    throw new StreamFailure("NETWORK", "Could not reach AquaIntel. Check your connection and try again.");
  }
  if (!res.ok || !res.body) {
    let msg = `Request failed (HTTP ${res.status}).`;
    let code: ErrorCode = "INTERNAL";
    try {
      const j = await res.json();
      msg = j.message ?? msg;
      code = j.error ?? code;
    } catch {
      /* ignore */
    }
    throw new StreamFailure(code, msg);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i: number;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const chunk = buf.slice(0, i);
        buf = buf.slice(i + 2);
        for (const line of chunk.split("\n")) {
          if (!line.startsWith("data:")) continue;
          try {
            onEvent(JSON.parse(line.slice(5).trim()) as StreamEvent);
          } catch {
            /* ignore malformed line */
          }
        }
      }
    }
  } catch (e) {
    if (signal.aborted) throw e;
    throw new StreamFailure("NETWORK", "The connection dropped while the answer was streaming. The partial answer was kept.");
  }
}

export async function planResearch(question: string, signal: AbortSignal): Promise<{ title: string; query: string }[]> {
  let r: Response;
  try {
    r = await fetch(`${API}?stage=plan`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "deep", messages: [{ role: "user", content: question }] }),
      signal,
    });
  } catch (e) {
    if (signal.aborted) throw e;
    throw new StreamFailure("NETWORK", "Could not reach AquaIntel to plan the research.");
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !Array.isArray(j.subtopics)) throw new StreamFailure(j.error ?? "UPSTREAM", j.message ?? "The research plan could not be generated.");
  return j.subtopics;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function rebuildAbstract(inv: Record<string, number[]> | null | undefined, maxWords = 180): string | null {
  if (!inv) return null;
  const words: Array<[number, string]> = [];
  for (const [w, pos] of Object.entries(inv)) for (const p of pos) words.push([p, w]);
  if (!words.length) return null;
  words.sort((a, b) => a[0] - b[0]);
  const t = words.slice(0, maxWords).map((x) => x[1]).join(" ");
  return words.length > maxWords ? `${t}…` : t;
}

/** Real OpenAlex works for a query (published, title/abstract match, relevance-ranked). */
export async function searchLiterature(query: string, perQuery: number, signal: AbortSignal, subtopic?: string): Promise<EvidenceWork[]> {
  const today = new Date().toISOString().slice(0, 10);
  const url =
    `https://api.openalex.org/works?search=${encodeURIComponent(query)}` +
    `&filter=to_publication_date:${today},has_abstract:true,is_retracted:false` +
    `&sort=relevance_score:desc&per_page=${perQuery}` +
    `&select=id,display_name,publication_year,publication_date,authorships,primary_location,doi,type,abstract_inverted_index,cited_by_count` +
    `&mailto=aquaintel@users.noreply.github.com`;
  const r = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]), headers: { Accept: "application/json" } });
  if (!r.ok) throw new Error(`OpenAlex HTTP ${r.status}`);
  const j: any = await r.json();
  return (j?.results ?? []).map(
    (w: any): EvidenceWork => ({
      id: String(w.id),
      title: String(w.display_name ?? "(untitled)"),
      year: w.publication_year ?? null,
      date: w.publication_date ?? null,
      authors: (w.authorships ?? []).slice(0, 6).map((a: any) => a?.author?.display_name).filter(Boolean),
      venue: w.primary_location?.source?.display_name ?? null,
      doi: w.doi ?? null,
      type: w.type ?? null,
      sourceType: w.primary_location?.source?.type ?? null,
      abstract: rebuildAbstract(w.abstract_inverted_index),
      citedBy: Number(w.cited_by_count ?? 0),
      subtopic,
    }),
  );
}
/* eslint-enable @typescript-eslint/no-explicit-any */
