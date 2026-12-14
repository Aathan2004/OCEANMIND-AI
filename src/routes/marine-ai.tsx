import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  BookOpenText,
  Check,
  Copy,
  FileDown,
  FileText,
  Globe2,
  History,
  ImageIcon,
  Loader2,
  Mic,
  MicOff,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Send,
  Square,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Markdown } from "@/components/marine/Markdown";
import { SourceList } from "@/components/marine/SourceList";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { PageBackdrop } from "@/components/visual/Hero";
import { useSpeechRecognition } from "@/hooks/use-speech-recognition";
import {
  clearChatSessions,
  deleteChatSession,
  emptySession,
  getChatSessions,
  newId,
  saveChatSession,
  searchSessions,
  type ChatMessage,
  type ChatSession,
} from "@/lib/chat-history";
import { ACCEPT, prepareAttachment, type PreparedAttachment } from "@/lib/marine-ai/attachments";
import { getAiStatus, planResearch, searchLiterature, streamChat, StreamFailure } from "@/lib/marine-ai/client";
import type { AttachmentPayload, EvidenceWork, ResearchMode, StreamEvent } from "@/lib/marine-ai/types";
import { cn } from "@/lib/utils";

type Search = { q?: string | undefined; mode?: ResearchMode | undefined; lat?: number | undefined; lon?: number | undefined; place?: string | undefined };

export const Route = createFileRoute("/marine-ai")({
  validateSearch: (s: Record<string, unknown>): Search => {
    const n = (v: unknown, lim: number) => {
      const x = Number(v);
      return v !== undefined && v !== "" && Number.isFinite(x) && Math.abs(x) <= lim ? x : undefined;
    };
    const mode = s["mode"] === "deep" || s["mode"] === "globe" || s["mode"] === "quick" ? (s["mode"] as ResearchMode) : undefined;
    return {
      q: typeof s["q"] === "string" ? s["q"].slice(0, 500) : undefined,
      mode,
      lat: n(s["lat"], 90),
      lon: n(s["lon"], 180),
      place: typeof s["place"] === "string" ? s["place"].slice(0, 80) : undefined,
    };
  },
  head: () => ({
    meta: [
      { title: "Marine AI Research Assistant — AquaIntel" },
      {
        name: "description",
        content:
          "A marine science research assistant: quick answers, cited literature reports from OpenAlex, and live NOAA, Open-Meteo, GBIF and bathymetry data for places on the 3D globe.",
      },
      { property: "og:title", content: "Marine AI Research Assistant — AquaIntel" },
    ],
  }),
  component: MarineAI,
});

const MODES: Array<{ id: ResearchMode; label: string; icon: typeof Zap; blurb: string }> = [
  { id: "quick", label: "Quick Chat", icon: Zap, blurb: "Short answers, with live data tools and a few relevant papers." },
  { id: "deep", label: "Deep Research", icon: BookOpenText, blurb: "Splits the question, searches OpenAlex, and writes a cited report." },
  { id: "globe", label: "Globe Copilot", icon: Globe2, blurb: "NOAA buoys and tide stations, modelled sea state, depth and GBIF records for a place." },
];

const STARTERS: Record<ResearchMode, string[]> = {
  quick: ["What drives coastal upwelling?", "How is sea-surface temperature measured from satellites?", "What are the current ocean conditions near Chennai?"],
  deep: ["How does ocean acidification affect coral calcification?", "What evidence links marine heatwaves to fish distribution shifts?", "How reliable is eDNA metabarcoding for estimating fish biodiversity?"],
  globe: ["What does the nearest NOAA buoy to Monterey Bay report right now?", "How deep is the seafloor at 11.35, 142.20?", "Which fish species have GBIF records near Lakshadweep?"],
};

function MarineAI() {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/marine-ai" });

  // Browser-only state starts empty and is filled after mount, so the server HTML and the
  // first browser render are identical (this was the cause of React error #418).
  const [mounted, setMounted] = useState(false);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [current, setCurrent] = useState<ChatSession | null>(null);
  const [mode, setMode] = useState<ResearchMode>(search.mode ?? "quick");
  const [place, setPlace] = useState<{ name: string; lat: number; lon: number } | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [statusText, setStatusText] = useState("");
  const [ai, setAi] = useState<{ ai: boolean; visionModels: string[] } | null | undefined>(undefined);
  const [query, setQuery] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [pending, setPending] = useState<PreparedAttachment[]>([]);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const deletedRef = useRef<Set<string>>(new Set());
  const payloadsRef = useRef<Map<string, AttachmentPayload[]>>(new Map()); // in memory only, never stored
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const askedRef = useRef(false);
  const currentRef = useRef<ChatSession | null>(null);
  currentRef.current = current;

  useEffect(() => {
    setMounted(true);
    setSessions(getChatSessions());
    void getAiStatus().then((s) => setAi(s ? { ai: s.ai, visionModels: s.visionModels } : null));
  }, []);

  // Place handed over from the 3D Earth Explorer (?mode=globe&lat=…&lon=…&place=…)
  useEffect(() => {
    if (search.lat !== undefined && search.lon !== undefined) {
      setPlace({ name: search.place || `${search.lat.toFixed(3)}, ${search.lon.toFixed(3)}`, lat: search.lat, lon: search.lon });
      setMode("globe");
    }
  }, [search.lat, search.lon, search.place]);

  const { isListening, isSupported, startListening, stopListening } = useSpeechRecognition({
    onResult: (t) => setInput((p) => (p ? `${p} ${t}` : t)),
    onError: (e) => toast.error(e),
  });

  const messages = current?.messages ?? [];
  const filtered = useMemo(() => searchSessions(sessions, query), [sessions, query]);

  const nearBottom = () => typeof window !== "undefined" && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 260;
  const scrollToEnd = useCallback((force = false) => {
    if (force || nearBottom()) endRef.current?.scrollIntoView({ block: "end" });
  }, []);

  /** Update the current conversation; persist when asked (not on every streamed token). */
  const update = useCallback((fn: (s: ChatSession) => ChatSession, persist = false) => {
    setCurrent((prev) => {
      if (!prev) return prev;
      const next = { ...fn(prev), updatedAt: Date.now() };
      if (persist) {
        saveChatSession(next, deletedRef.current);
        queueMicrotask(() => setSessions(getChatSessions()));
      }
      return next;
    });
  }, []);

  const patchMsg = useCallback(
    (id: string, fn: (m: ChatMessage) => ChatMessage, persist = false) =>
      update((s) => ({ ...s, messages: s.messages.map((m) => (m.id === id ? fn(m) : m)) }), persist),
    [update],
  );

  function newConversation() {
    abortRef.current?.abort();
    setCurrent(null);
    setInput("");
    setPending([]);
    setHistoryOpen(false);
  }

  function openSession(s: ChatSession) {
    abortRef.current?.abort();
    setCurrent(s);
    setMode(s.mode);
    setPending([]);
    setHistoryOpen(false);
    requestAnimationFrame(() => window.scrollTo({ top: 0 }));
  }

  function removeSession(id: string) {
    deletedRef.current.add(id);
    if (current?.id === id) {
      abortRef.current?.abort();
      setCurrent(null);
    }
    deleteChatSession(id);
    setSessions(getChatSessions());
    setConfirm(null);
    toast.success("Conversation deleted from this browser");
  }

  function clearAll() {
    abortRef.current?.abort();
    for (const s of sessions) deletedRef.current.add(s.id);
    if (current) deletedRef.current.add(current.id);
    clearChatSessions();
    setSessions([]);
    setCurrent(null);
    setConfirm(null);
    toast.success("All Marine AI conversations were deleted from this browser");
  }

  async function addFiles(files: FileList | null) {
    if (!files?.length) return;
    const used = pending.filter((p) => p.status !== "error").length; // rejected files don't use up a slot
    const list = Array.from(files).slice(0, Math.max(0, 3 - used));
    if (files.length > list.length) toast.error("Up to 3 attachments per question.");
    for (const f of list) {
      const tmp: PreparedAttachment = { id: `${f.name}-${Date.now()}`, name: f.name, kind: "text", status: "reading" };
      setPending((p) => [...p, tmp]);
      const ready = await prepareAttachment(f);
      if (ready.kind === "image" && ready.status === "ready" && ai && !ai.visionModels.length)
        Object.assign(ready, { status: "error", error: "Image analysis is not available with the configured AI model.", payload: undefined });
      setPending((p) => p.map((x) => (x.id === tmp.id ? ready : x)));
    }
  }

  /** Run one assistant turn for the conversation `base` whose last message is the user question. */
  async function runTurn(base: ChatSession, question: ChatMessage, payloads: AttachmentPayload[]) {
    const assistantId = newId("msg");
    const turnMode = base.mode;
    const turnPlace = turnMode === "globe" ? (question.place ?? null) : null;
    const assistant: ChatMessage = { id: assistantId, role: "assistant", content: "", createdAt: Date.now(), status: "streaming", mode: turnMode, sources: [], steps: [], cards: [], actions: [] };
    const withAssistant = { ...base, messages: [...base.messages, assistant], updatedAt: Date.now() };
    setCurrent(withAssistant);
    saveChatSession({ ...withAssistant, messages: base.messages }, deletedRef.current);
    setSessions(getChatSessions());
    setBusy(true);
    setStatusText("Starting…");
    requestAnimationFrame(() => scrollToEnd(true));

    const ac = new AbortController();
    abortRef.current = ac;
    let evidence: EvidenceWork[] = [];
    let subtopics: string[] = [];
    try {
      if (ai && !ai.ai) {
        // AI not configured: skip the literature search; the server answers with a clear unavailable message
      } else if (turnMode === "deep") {
        setStatusText("Planning sub-questions…");
        const plan = await planResearch(question.content, ac.signal);
        subtopics = plan.map((p) => p.title);
        patchMsg(assistantId, (m) => ({ ...m, subtopics }));
        const seen = new Set<string>();
        for (const [i, p] of plan.entries()) {
          setStatusText(`Searching OpenAlex ${i + 1}/${plan.length}: “${p.query}”`);
          try {
            const works = await searchLiterature(p.query, 5, ac.signal, p.title);
            for (const w of works) if (!seen.has(w.id) && evidence.length < 20) (seen.add(w.id), evidence.push(w));
            patchMsg(assistantId, (m) => ({ ...m, steps: [...(m.steps ?? []), { tool: "OpenAlex literature search", ok: true, summary: `“${p.query}” — ${works.length} records` }] }));
          } catch (e) {
            if (ac.signal.aborted) throw e;
            patchMsg(assistantId, (m) => ({ ...m, steps: [...(m.steps ?? []), { tool: "OpenAlex literature search", ok: false, summary: `“${p.query}” — search failed (${e instanceof Error ? e.message : "network"})` }] }));
          }
        }
      } else if (turnMode === "quick" && question.content.split(/\s+/).length >= 4) {
        setStatusText("Looking for relevant papers…");
        try {
          evidence = await searchLiterature(question.content.slice(0, 200), 3, ac.signal);
        } catch (e) {
          if (ac.signal.aborted) throw e; // literature is optional in Quick Chat
        }
      }

      const history = base.messages
        .filter((m) => m.status !== "error" && m.content.trim())
        .map((m) => ({ role: m.role, content: m.content }));
      setStatusText("Thinking…");
      await streamChat(
        { mode: turnMode, messages: history, attachments: payloads, evidence, subtopics, place: turnPlace ?? undefined },
        (e: StreamEvent) => {
          switch (e.type) {
            case "status":
              setStatusText(e.text);
              break;
            case "delta":
              patchMsg(assistantId, (m) => ({ ...m, content: m.content + e.text }));
              requestAnimationFrame(() => scrollToEnd());
              break;
            case "reset":
              patchMsg(assistantId, (m) => ({ ...m, content: "" }));
              break;
            case "step":
              patchMsg(assistantId, (m) => ({ ...m, steps: [...(m.steps ?? []), e.step] }));
              break;
            case "card":
              patchMsg(assistantId, (m) => ({ ...m, cards: [...(m.cards ?? []), e.card] }));
              break;
            case "action":
              patchMsg(assistantId, (m) => ({ ...m, actions: [...(m.actions ?? []), e.action] }));
              break;
            case "sources":
              patchMsg(assistantId, (m) => ({ ...m, sources: e.sources }));
              break;
            case "done":
              patchMsg(assistantId, (m) => ({ ...m, status: "complete", model: e.model }), true);
              break;
            case "error":
              patchMsg(assistantId, (m) => ({ ...m, status: m.content ? "interrupted" : "error", errorMessage: e.message }), true);
              if (e.code === "AI_UNAVAILABLE") setAi((a) => (a ? { ...a, ai: false } : { ai: false, visionModels: [] }));
              break;
          }
        },
        ac.signal,
      );
      // stream ended without done/error (connection closed early)
      patchMsg(assistantId, (m) => (m.status === "streaming" ? { ...m, status: m.content ? "interrupted" : "error", errorMessage: "The connection closed before the answer finished." } : m), true);
    } catch (e) {
      if (ac.signal.aborted) {
        patchMsg(assistantId, (m) => ({ ...m, status: "stopped", errorMessage: m.content ? undefined : "Stopped before any text arrived." }), true);
      } else {
        const msg = e instanceof StreamFailure ? e.message : "Something went wrong. Please try again.";
        if (e instanceof StreamFailure && e.code === "AI_UNAVAILABLE") setAi((a) => (a ? { ...a, ai: false } : { ai: false, visionModels: [] }));
        patchMsg(assistantId, (m) => ({ ...m, status: m.content ? "interrupted" : "error", errorMessage: msg }), true);
      }
    } finally {
      if (abortRef.current === ac) abortRef.current = null;
      setBusy(false);
      setStatusText("");
    }
  }

  async function ask(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    if (pending.some((p) => p.status === "reading")) {
      toast.error("Wait for the attachments to finish reading.");
      return;
    }
    const ready = pending.filter((p) => p.status === "ready" && p.payload);
    const payloads = ready.map((p) => p.payload!);
    const userMsg: ChatMessage = {
      id: newId("msg"),
      role: "user",
      content: q,
      createdAt: Date.now(),
      mode,
      attachments: ready.map((p) => ({ name: p.name, kind: p.kind, chars: p.payload?.text?.length, pages: p.payload?.pages })),
      ...(mode === "globe" && place ? { place } : {}),
    };
    if (payloads.length) payloadsRef.current.set(userMsg.id, payloads);
    const base: ChatSession = current ? { ...current, mode, messages: [...current.messages, userMsg] } : { ...emptySession(mode), messages: [userMsg] };
    setInput("");
    setPending([]);
    await runTurn(base, userMsg, payloads);
  }

  async function regenerate() {
    if (!current || busy) return;
    const lastUserIdx = current.messages.map((m) => m.role).lastIndexOf("user");
    if (lastUserIdx < 0) return;
    const q = current.messages[lastUserIdx]!;
    const payloads = payloadsRef.current.get(q.id) ?? [];
    if (q.attachments?.length && !payloads.length) toast("The attachment contents are not kept after a reload, so this answer is regenerated without them.");
    const base = { ...current, mode: q.mode ?? current.mode, messages: current.messages.slice(0, lastUserIdx + 1) };
    await runTurn(base, q, payloads);
  }

  function stop() {
    abortRef.current?.abort();
  }

  async function copy(m: ChatMessage) {
    try {
      await navigator.clipboard.writeText(m.content);
      setCopied(m.id);
      setTimeout(() => setCopied((c) => (c === m.id ? null : c)), 1500);
    } catch {
      toast.error("Copy failed: the browser blocked clipboard access.");
    }
  }

  async function exportReport(m: ChatMessage) {
    const idx = messages.findIndex((x) => x.id === m.id);
    const q = [...messages.slice(0, idx)].reverse().find((x) => x.role === "user");
    const { buildResearchReport } = await import("@/lib/marine-ai/report-pdf");
    const doc = buildResearchReport({
      question: q?.content ?? "(question not found)",
      answer: m.content,
      mode: m.mode ?? "quick",
      model: m.model,
      answeredAt: m.createdAt,
      sources: m.sources ?? [],
      steps: m.steps ?? [],
      subtopics: m.subtopics,
      attachments: q?.attachments,
      status: m.status,
    });
    const slug = (q?.content ?? "report").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40).replace(/-$/, "");
    doc.save(`aquaintel-marine-ai-${slug}-${new Date(m.createdAt).toISOString().slice(0, 10)}.pdf`);
  }

  // Ask the question handed over in the URL (?q=…) once, after mount.
  useEffect(() => {
    if (mounted && search.q && !askedRef.current) {
      askedRef.current = true;
      const q = search.q;
      void navigate({ search: (s: Search) => ({ ...s, q: undefined }), replace: true });
      setTimeout(() => void ask(q), 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, search.q]);

  const lastAssistantId = [...messages].reverse().find((m) => m.role === "assistant")?.id;
  const modeInfo = MODES.find((m) => m.id === mode)!;

  const historyPanel = (
    <div className="flex h-full flex-col">
      <Button variant="ocean" className="w-full" onClick={newConversation}>
        <Plus className="size-4" /> New conversation
      </Button>
      <label className="relative mt-4 block">
        <span className="sr-only">Search conversations</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search conversations"
          className="w-full rounded-xl border border-border bg-background/60 py-2 pl-9 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[var(--ocean-cyan)]"
        />
      </label>
      <p className="mt-3 text-[11px] text-muted-foreground">Saved only in this browser. Other visitors can't see them.</p>
      <ul className="mt-2 min-h-0 flex-1 space-y-1 overflow-y-auto" aria-label="Conversations">
        {!mounted ? null : filtered.length === 0 ? (
          <li className="px-2 py-3 text-xs text-muted-foreground">{query ? "No conversations match." : "No conversations yet."}</li>
        ) : (
          filtered.map((s) => (
            <li key={s.id} className={cn("group flex items-center gap-1 rounded-lg", s.id === current?.id ? "bg-secondary" : "hover:bg-secondary/60")}>
              <button onClick={() => openSession(s)} className="min-w-0 flex-1 px-2 py-2 text-left" aria-current={s.id === current?.id ? "true" : undefined}>
                <span className="block truncate text-sm">{s.title}</span>
                <span className="block text-[11px] text-muted-foreground">
                  {MODES.find((m) => m.id === s.mode)?.label} · {new Date(s.updatedAt).toLocaleDateString()}
                </span>
              </button>
              {confirm === s.id ? (
                <span className="flex shrink-0 items-center gap-1 pr-1">
                  <button onClick={() => removeSession(s.id)} className="rounded-md bg-red-500/15 px-2 py-1 text-[11px] text-red-600 dark:text-red-300">
                    Delete
                  </button>
                  <button onClick={() => setConfirm(null)} className="rounded-md p-1 text-muted-foreground" aria-label="Cancel">
                    <X className="size-3.5" />
                  </button>
                </span>
              ) : (
                <button
                  onClick={() => setConfirm(s.id)}
                  className="shrink-0 rounded-md p-2 text-muted-foreground opacity-60 hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100"
                  aria-label={`Delete conversation: ${s.title}`}
                >
                  <Trash2 className="size-3.5" />
                </button>
              )}
            </li>
          ))
        )}
      </ul>
      {mounted && sessions.length > 0 && (
        <div className="mt-3 border-t border-border pt-3">
          {confirm === "__all" ? (
            <div className="flex items-center gap-2 text-xs">
              <span className="flex-1">Delete all {sessions.length} conversations?</span>
              <button onClick={clearAll} className="rounded-md bg-red-500/15 px-2 py-1 text-red-600 dark:text-red-300">
                Delete all
              </button>
              <button onClick={() => setConfirm(null)} className="rounded-md p-1 text-muted-foreground" aria-label="Cancel">
                <X className="size-3.5" />
              </button>
            </div>
          ) : (
            <button onClick={() => setConfirm("__all")} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
              <Trash2 className="size-3.5" /> Clear all history
            </button>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="mx-auto grid max-w-7xl gap-6 px-4 pb-6 pt-8 lg:grid-cols-[17rem_minmax(0,1fr)] lg:pt-12">
      <PageBackdrop photo="bubbles" strength="medium" />

      <aside className="glass sticky top-6 hidden h-[calc(100vh-3rem)] rounded-[1.75rem] p-4 lg:block" aria-label="Conversation history">
        {historyPanel}
      </aside>
      <Sheet open={historyOpen} onOpenChange={setHistoryOpen}>
        <SheetContent side="left" className="w-[19rem] p-4">
          <SheetHeader className="mb-3">
            <SheetTitle>Conversations</SheetTitle>
          </SheetHeader>
          {historyPanel}
        </SheetContent>
      </Sheet>

      <section className="min-w-0" aria-label="Marine AI">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-display text-4xl leading-tight sm:text-5xl">Marine AI</h1>
            <p className="mt-2 max-w-xl text-sm text-muted-foreground">
              A research assistant for oceanography, fisheries and marine biology. Answers cite the sources they were built from.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="glass" size="sm" className="lg:hidden" onClick={() => setHistoryOpen(true)}>
              <History className="size-4" /> History
            </Button>
            <span
              className={cn(
                "rounded-full border px-3 py-1 text-xs",
                ai === undefined ? "text-muted-foreground" : ai?.ai ? "border-emerald-400/50 text-emerald-700 dark:text-emerald-300" : "border-amber-400/50 text-amber-700 dark:text-amber-300",
              )}
              role="status"
            >
              {ai === undefined ? "Checking AI service…" : ai?.ai ? "AI service available" : "AI service unavailable"}
            </span>
          </div>
        </header>

        <div role="radiogroup" aria-label="Research mode" className="mt-6 grid grid-cols-3 gap-2">
          {MODES.map((m) => (
            <button
              key={m.id}
              role="radio"
              aria-checked={mode === m.id}
              onClick={() => setMode(m.id)}
              disabled={busy}
              className={cn(
                "flex min-w-0 flex-col items-start gap-1 rounded-2xl border p-3 text-left transition-colors disabled:opacity-60",
                mode === m.id ? "border-[var(--ocean-cyan)] bg-[color-mix(in_oklab,var(--ocean-cyan)_10%,transparent)]" : "border-border hover:border-[var(--ocean-cyan)]/50",
              )}
            >
              <span className="flex w-full min-w-0 items-center gap-1.5 text-sm font-medium">
                <m.icon className="size-4 shrink-0 text-[var(--ocean-cyan)]" />
                <span className="min-w-0 break-words leading-tight sm:truncate">{m.label}</span>
              </span>
              <span className="hidden text-xs text-muted-foreground sm:block">{m.blurb}</span>
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted-foreground sm:hidden">{modeInfo.blurb}</p>

        {mode === "globe" && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            {place ? (
              <span className="flex items-center gap-1.5 rounded-full border border-border px-3 py-1">
                <Globe2 className="size-3.5 text-[var(--ocean-cyan)]" /> Place from 3D Earth: {place.name} ({place.lat.toFixed(3)}, {place.lon.toFixed(3)})
                <button onClick={() => setPlace(null)} aria-label="Clear selected place" className="ml-1 text-muted-foreground hover:text-foreground">
                  <X className="size-3" />
                </button>
              </span>
            ) : (
              <span className="text-muted-foreground">
                Name a place or give coordinates, or pick one on the{" "}
                <Link to="/earth-explorer" className="text-[var(--ocean-cyan)] underline">
                  3D Earth Explorer
                </Link>{" "}
                and choose “Ask Marine AI”.
              </span>
            )}
          </div>
        )}

        {/* ------------------------------------------------ conversation */}
        <div className="mt-6 space-y-6" aria-live="polite" aria-busy={busy}>
          {mounted && ai && !ai.ai && (
            <div className="flex gap-3 rounded-2xl border border-amber-400/40 bg-amber-400/10 p-4 text-sm" role="alert">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" />
              <div>
                <p className="font-medium">Marine AI is not available right now</p>
                <p className="mt-1 text-muted-foreground">
                  The AI service has not been configured on this server, so questions cannot be answered. Live data is still available on the{" "}
                  <Link to="/ocean-dashboard" className="underline">Ocean Intelligence</Link> and <Link to="/earth-explorer" className="underline">3D Earth</Link> pages.
                </p>
              </div>
            </div>
          )}

          {messages.length === 0 && (
            <div className="glass-panel rounded-[1.75rem] p-6 sm:p-8">
              <p className="font-display text-2xl">{modeInfo.label}</p>
              <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{modeInfo.blurb}</p>
              <div className="mt-5 flex flex-wrap gap-2">
                {STARTERS[mode].map((s) => (
                  <button
                    key={s}
                    onClick={() => setInput(s)}
                    className="rounded-full border border-border px-3 py-1.5 text-left text-xs hover:border-[var(--ocean-cyan)]/60"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m) =>
            m.role === "user" ? (
              <div key={m.id} className="flex justify-end">
                <div className="max-w-[min(42rem,90%)] rounded-2xl rounded-br-md bg-[image:var(--gradient-ocean)] px-4 py-3 text-sm text-primary-foreground">
                  <p className="whitespace-pre-wrap break-words">{m.content}</p>
                  {(m.attachments?.length || m.place) && (
                    <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] opacity-90">
                      {m.place && <span className="rounded-full bg-black/20 px-2 py-0.5">📍 {m.place.name}</span>}
                      {m.attachments?.map((a) => (
                        <span key={a.name} className="rounded-full bg-black/20 px-2 py-0.5">
                          {a.kind === "image" ? "🖼" : "📄"} {a.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <article key={m.id} className="glass-panel min-w-0 rounded-[1.5rem] p-5 sm:p-6" aria-label="Marine AI answer">
                <div className="mb-3 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                  <span className="rounded-full border border-border px-2 py-0.5">{MODES.find((x) => x.id === m.mode)?.label ?? "Answer"}</span>
                  {m.model && <span>{m.model}</span>}
                  <span>{new Date(m.createdAt).toLocaleString()}</span>
                  {m.status === "stopped" && <span className="text-amber-600 dark:text-amber-300">Stopped — partial answer</span>}
                  {m.status === "interrupted" && <span className="text-amber-600 dark:text-amber-300">Interrupted — partial answer</span>}
                </div>

                {m.subtopics?.length ? (
                  <div className="mb-3 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">Sub-questions:</span> {m.subtopics.join(" · ")}
                  </div>
                ) : null}

                {m.content ? (
                  <Markdown text={m.content} sources={m.sources} anchor={`src-${m.id}`} />
                ) : m.status === "streaming" ? null : null}
                {m.status === "streaming" && (
                  <p className="mt-2 flex items-center gap-2 text-xs text-muted-foreground" role="status">
                    <Loader2 className="size-3.5 motion-safe:animate-spin" /> {statusText || "Working…"}
                  </p>
                )}

                {(m.status === "error" || m.status === "interrupted") && m.errorMessage && (
                  <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-amber-400/40 bg-amber-400/10 p-3 text-sm" role="alert">
                    <AlertTriangle className="size-4 shrink-0 text-amber-500" />
                    <span className="min-w-0 flex-1">{m.errorMessage}</span>
                    {m.id === lastAssistantId && !busy && (
                      <Button size="sm" variant="glass" onClick={() => void regenerate()}>
                        <RefreshCw className="size-3.5" /> Retry
                      </Button>
                    )}
                  </div>
                )}

                {m.cards && m.cards.length > 0 && (
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    {m.cards.map((c, k) => (
                      <div key={k} className="min-w-0 rounded-xl border border-border/70 p-3 text-xs">
                        <p className="font-medium text-foreground">{c.title}</p>
                        <p className="mt-0.5 text-muted-foreground">
                          {c.status}
                          {c.time ? ` · ${c.time.replace("T", " ").slice(0, 16)} UTC` : ""}
                          {c.sourceRef ? ` · ${c.sourceRef}` : ""}
                        </p>
                        <table className="mt-2 w-full">
                          <tbody>
                            {c.rows.slice(0, 10).map((r) => (
                              <tr key={r.label} className="border-b border-border/40 last:border-0">
                                <td className="py-1 pr-2 text-muted-foreground">{r.label}</td>
                                <td className="py-1 text-right tabular-nums">{r.value}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ))}
                  </div>
                )}

                {m.actions && m.actions.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {m.actions.map((a, k) => (
                      <Button key={k} size="sm" variant="glass" asChild>
                        <Link to="/earth-explorer" search={{ lat: a.lat, lon: a.lon, alt: a.alt, ...(a.mode ? { mode: a.mode } : {}) } as never}>
                          <Globe2 className="size-3.5" /> {a.label}
                        </Link>
                      </Button>
                    ))}
                  </div>
                )}

                <SourceList sources={m.sources ?? []} anchor={`src-${m.id}`} />

                {m.steps && m.steps.length > 0 && (
                  <details className="mt-3 text-xs text-muted-foreground">
                    <summary className="cursor-pointer select-none">How this answer was produced ({m.steps.length} steps)</summary>
                    <ul className="mt-2 space-y-1">
                      {m.steps.map((s, k) => (
                        <li key={k} className={s.ok ? "" : "text-amber-600 dark:text-amber-300"}>
                          {s.ok ? "✓" : "✗"} <span className="font-medium">{s.tool}</span> — {s.summary}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}

                {m.status !== "streaming" && m.content && (
                  <div className="mt-4 flex flex-wrap gap-2 border-t border-border/60 pt-3">
                    <Button size="sm" variant="ghost" onClick={() => void copy(m)} aria-label="Copy this answer">
                      {copied === m.id ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copied === m.id ? "Copied" : "Copy"}
                    </Button>
                    {m.id === lastAssistantId && (
                      <Button size="sm" variant="ghost" onClick={() => void regenerate()} disabled={busy}>
                        <RefreshCw className="size-3.5" /> Regenerate
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => void exportReport(m)}>
                      <FileDown className="size-3.5" /> Export report (PDF)
                    </Button>
                  </div>
                )}
              </article>
            ),
          )}
          <div ref={endRef} />
        </div>

        {/* ------------------------------------------------ composer */}
        <div className="sticky bottom-[5.25rem] z-30 mt-6 sm:bottom-4">
          <form
            className="rounded-[1.5rem] border border-border bg-[var(--glass-bg-strong)] p-3 shadow-lg backdrop-blur-xl supports-[backdrop-filter]:bg-[var(--glass-bg-strong)]"
            onSubmit={(e) => {
              e.preventDefault();
              void ask(input);
            }}
          >
            {pending.length > 0 && (
              <ul className="mb-2 flex flex-wrap gap-2" aria-label="Attachments">
                {pending.map((p) => (
                  <li
                    key={p.id}
                    className={cn(
                      "flex max-w-full items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs",
                      p.status === "error" ? "border-red-400/50 bg-red-500/10" : "border-border",
                    )}
                  >
                    {p.kind === "image" ? <ImageIcon className="size-3.5 shrink-0" /> : <FileText className="size-3.5 shrink-0" />}
                    <span className="min-w-0">
                      <span className="block max-w-[14rem] truncate font-medium">{p.name}</span>
                      <span className={cn("block", p.status === "error" ? "text-red-600 dark:text-red-300" : "text-muted-foreground")}>
                        {p.status === "reading" ? "Reading…" : p.status === "error" ? p.error : `Read: ${p.note}`}
                      </span>
                    </span>
                    <button type="button" onClick={() => setPending((l) => l.filter((x) => x.id !== p.id))} aria-label={`Remove ${p.name}`} className="rounded p-0.5 text-muted-foreground hover:text-foreground">
                      <X className="size-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex items-end gap-2">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={busy || pending.filter((p) => p.status !== "error").length >= 3}
                className="grid size-10 shrink-0 place-items-center rounded-xl text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-40"
                aria-label="Attach a PDF, Word document, text file or image"
                title="Attach PDF, DOCX, text/CSV or image (max 3)"
              >
                <Paperclip className="size-4" />
              </button>
              <input ref={fileRef} type="file" multiple accept={ACCEPT} className="hidden" aria-hidden tabIndex={-1} onChange={(e) => { void addFiles(e.target.files); e.target.value = ""; }} />
              <label className="min-w-0 flex-1">
                <span className="sr-only">Your question</span>
                <textarea
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void ask(input);
                    }
                  }}
                  rows={1}
                  maxLength={6000}
                  placeholder={mode === "deep" ? "Ask a research question…" : mode === "globe" ? "Ask about a place, buoy, tide station or depth…" : "Ask a marine science question…"}
                  className="block max-h-48 min-h-10 w-full resize-none bg-transparent px-1 py-2 text-sm outline-none [field-sizing:content]"
                />
              </label>
              {mounted && isSupported && (
                <button
                  type="button"
                  onClick={isListening ? stopListening : startListening}
                  className="grid size-10 shrink-0 place-items-center rounded-xl text-muted-foreground hover:bg-secondary hover:text-foreground"
                  aria-label={isListening ? "Stop voice input" : "Start voice input"}
                >
                  {isListening ? <MicOff className="size-4 text-red-500" /> : <Mic className="size-4" />}
                </button>
              )}
              {busy ? (
                <Button type="button" variant="glass" onClick={stop} aria-label="Stop generating">
                  <Square className="size-3.5 fill-current" /> Stop
                </Button>
              ) : (
                <Button type="submit" variant="ocean" disabled={!input.trim() || pending.some((p) => p.status === "reading")} aria-label="Send">
                  <Send className="size-4" />
                </Button>
              )}
            </div>
          </form>
          <p className="mt-1.5 rounded-lg bg-[var(--glass-bg-strong)] px-2 py-0.5 text-[11px] text-muted-foreground">
            AI answers can be wrong; check the cited sources. Attachments are read in your browser and are not saved with the conversation.
          </p>
        </div>
      </section>
    </div>
  );
}
