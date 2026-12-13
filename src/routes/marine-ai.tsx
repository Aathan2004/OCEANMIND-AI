import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Bot,
  Copy,
  Download,
  FileUp,
  Loader2,
  Mic,
  MicOff,
  Pin,
  PinOff,
  Plus,
  Send,
  Share2,
  StickyNote,
  Trash2,
  Waves,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import { suggestedPrompts } from "@/lib/ocean-data";
import { getOpenRouterApiKey, getOpenRouterModel } from "@/lib/openrouter-api";
import { marineChatServerFn } from "@/lib/marine-ai-server";
import { copilotServerFn } from "@/lib/copilot-server";
import {
  createNewSession,
  getChatSessions,
  getPinnedTopics,
  pinTopic,
  unpinTopic,
  updateSessionMessages,
  type ChatMessage,
  type ChatSession,
  type PinnedTopic,
} from "@/lib/chat-history";
import { useSpeechRecognition } from "@/hooks/use-speech-recognition";
import { toast } from "sonner";
import { PageBackdrop } from "@/components/visual/Hero";

export const Route = createFileRoute("/marine-ai")({
  validateSearch: (s: Record<string, unknown>): { q?: string | undefined } => ({
    q: typeof s["q"] === "string" ? s["q"].slice(0, 300) : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Marine AI Research Assistant — AquaIntel AI" },
      {
        name: "description",
        content:
          "Ask AI marine research assistant about currents, coral reefs, species migration and oceanography.",
      },
      { property: "og:title", content: "Marine AI Research Assistant — AquaIntel AI" },
      {
        property: "og:description",
        content: "Research-grade ocean science chat assistant.",
      },
    ],
  }),
  component: MarineAI,
});

const seedMessages: ChatMessage[] = [
  {
    role: "assistant",
    content:
      "Hi, I'm the **AquaIntel Research Copilot**. I can fetch live marine model data (Open-Meteo), NOAA station observations, GBIF species records, your identification history and the model's measured accuracy, and open places in the 3D Earth Explorer. Every number I give comes from a tool, with its source.\n\nTry: *What are the current ocean conditions near Chennai?* or *Compare Chennai and Kanyakumari.*",
    timestamp: Date.now(),
  },
];

function formatInlineMarkdown(text: string) {
  const parts = text.split(/(\*\*.*?\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={idx} className="font-semibold text-foreground">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return part;
  });
}

function renderTable(rows: string[], key: number) {
  const parsed = rows
    .map((r) => r.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim()))
    .filter((cells) => !cells.every((c) => /^:?-{2,}:?$/.test(c)));
  if (!parsed.length) return null;
  const [head, ...body] = parsed;
  return (
    <div key={key} className="my-2 overflow-x-auto rounded-xl border border-border/60">
      <table className="w-full text-left text-xs sm:text-sm">
        <thead className="bg-secondary/40">
          <tr>
            {head!.map((c, j) => (
              <th key={j} className="px-3 py-2 font-semibold">
                {formatInlineMarkdown(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((cells, r) => (
            <tr key={r} className="border-t border-border/40">
              {cells.map((c, j) => (
                <td key={j} className={`px-3 py-1.5 ${j === 0 ? "text-foreground" : "tabular-nums text-muted-foreground"}`}>
                  {formatInlineMarkdown(c)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function renderContent(text: string) {
  // Group consecutive Markdown table lines into one real <table>.
  const lines = text.split("\n");
  const out: Array<string | { table: string[] }> = [];
  for (const line of lines) {
    if (line.trim().startsWith("|")) {
      const last = out[out.length - 1];
      if (last && typeof last !== "string") last.table.push(line);
      else out.push({ table: [line] });
    } else out.push(line);
  }
  return out.map((item, i) => {
    if (typeof item !== "string") return renderTable(item.table, i);
    const line = item;
    const trimmed = line.trim();

    if (trimmed.startsWith("### ")) {
      return (
        <h4 key={i} className="mt-3 mb-1 text-sm font-bold text-ocean-cyan">
          {formatInlineMarkdown(trimmed.replace(/^###\s+/, ""))}
        </h4>
      );
    }

    if (trimmed.startsWith("## ")) {
      return (
        <h3 key={i} className="mt-4 mb-2 text-base font-bold text-foreground">
          {formatInlineMarkdown(trimmed.replace(/^##\s+/, ""))}
        </h3>
      );
    }

    if (trimmed.startsWith("# ")) {
      return (
        <h2 key={i} className="mt-4 mb-2 text-lg font-extrabold text-foreground">
          {formatInlineMarkdown(trimmed.replace(/^#\s+/, ""))}
        </h2>
      );
    }

    if (/^[-–*]\s+/.test(trimmed)) {
      return (
        <li key={i} className="ml-4 list-disc text-sm leading-relaxed text-foreground/90">
          {formatInlineMarkdown(trimmed.replace(/^[-–*]\s+/, ""))}
        </li>
      );
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      return (
        <div key={i} className="ml-2 font-medium text-sm leading-relaxed text-foreground mt-1">
          {formatInlineMarkdown(trimmed)}
        </div>
      );
    }

    if (!trimmed) return <div key={i} className="h-2" />;

    return (
      <p key={i} className="text-sm leading-relaxed text-foreground/90">
        {formatInlineMarkdown(line)}
      </p>
    );
  });
}

function MarineAI() {
  const [currentSession, setCurrentSession] = useState<ChatSession>(() => {
    // Try loading last session from storage
    const sessions = getChatSessions();
    if (sessions.length > 0 && sessions[0]!.messages.length > 0) return sessions[0]!;
    const s = createNewSession();
    s.messages = seedMessages;
    return s;
  });

  const [sessions, setSessions] = useState<ChatSession[]>(() => getChatSessions());
  const [pinnedTopics, setPinnedTopics] = useState<PinnedTopic[]>(() => getPinnedTopics());
  const [input, setInput] = useState("");
  const [typing, setTyping] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const messages = currentSession.messages;
  const { q: initialQ } = Route.useSearch();
  const askedRef = useRef(false);
  useEffect(() => {
    if (initialQ && !askedRef.current) {
      askedRef.current = true;
      void send(initialQ);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQ]);

  // Speech recognition
  const {
    isListening,
    isSupported,
    startListening,
    stopListening,
    status: speechStatus,
  } = useSpeechRecognition({
    onResult: (transcript) => {
      setInput((prev) => (prev ? prev + " " + transcript : transcript));
    },
    onError: (err) => {
      toast.error(err);
    },
  });

  // Auto-scroll to the newest message, but not on first load (the page should open at the top)
  const firstScroll = useRef(true);
  useEffect(() => {
    if (firstScroll.current) {
      firstScroll.current = false;
      return;
    }
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages, typing]);

  // Persist sessions list whenever current session changes
  useEffect(() => {
    setSessions(getChatSessions());
    setPinnedTopics(getPinnedTopics());
  }, [currentSession]);

  function startNewChat() {
    const s = createNewSession();
    s.messages = [];
    setCurrentSession(s);
  }

  function loadSession(session: ChatSession) {
    setCurrentSession(session);
    setInput("");
  }

  function handlePinCurrentTopic() {
    const title =
      currentSession.title !== "New Chat"
        ? currentSession.title
        : input.slice(0, 48) || "Pinned Research";
    const topic = pinTopic(title, currentSession.id);
    setPinnedTopics((prev) => [topic, ...prev]);
    toast.success("Topic pinned to sidebar");
  }

  function handleUnpin(topicId: string) {
    unpinTopic(topicId);
    setPinnedTopics(getPinnedTopics());
  }

  function copyLastResponse() {
    const last = [...messages].reverse().find((m) => m.role === "assistant");
    if (!last) return;
    navigator.clipboard.writeText(last.content).then(() => toast.success("Copied to clipboard"));
  }

  async function send(text: string) {
    const q = text.trim();
    if (!q || typing) return;

    const newUserMsg: ChatMessage = { role: "user", content: q, timestamp: Date.now() };
    const updatedMsgs = [...messages, newUserMsg];

    const updatedSession = updateSessionMessages(currentSession, updatedMsgs);
    setCurrentSession(updatedSession);
    setInput("");
    setTyping(true);

    try {
      const history = updatedMsgs
        .filter((m) => !m.error)
        .map((m) => ({ role: m.role, content: m.content }));
      const cop = await copilotServerFn({
        data: { messages: history, clientKey: getOpenRouterApiKey() },
      });
      let assistantMsg: ChatMessage;
      if (cop.success) {
        assistantMsg = {
          role: "assistant",
          content: cop.content,
          timestamp: Date.now(),
          mode: "copilot",
          model: cop.model,
          steps: cop.steps.map((x) => ({ tool: x.tool, ok: x.ok, summary: x.summary })),
          cards: cop.cards,
          actions: cop.actions,
          followUps: cop.followUps,
          sources: cop.sources.map((x) => ({ ref: x.ref, title: x.title, source: x.note, snippet: x.url ?? "" })),
        };
      } else if (cop.error === "NO_KEY") {
        // No AI key: fall back to the Phase II retrieval-only answer.
        const res = await marineChatServerFn({
          data: { messages: history, model: getOpenRouterModel(), clientKey: getOpenRouterApiKey() },
        });
        if (!res.success) throw new Error(res.error);
        assistantMsg = {
          role: "assistant",
          content: res.content,
          timestamp: Date.now(),
          sources: res.sources,
          mode: res.mode,
        };
      } else {
        throw new Error(cop.error);
      }
      const finalMsgs = [...updatedMsgs, assistantMsg];
      const finalSession = updateSessionMessages(updatedSession, finalMsgs);
      setCurrentSession(finalSession);
      setSessions(getChatSessions());
    } catch (err: unknown) {
      const errorMsg: ChatMessage = {
        role: "assistant",
        content: `Marine AI error: ${err instanceof Error ? err.message : String(err)}`,
        error: true,
        timestamp: Date.now(),
      };
      const finalMsgs = [...updatedMsgs, errorMsg];
      const finalSession = updateSessionMessages(updatedSession, finalMsgs);
      setCurrentSession(finalSession);
    } finally {
      setTyping(false);
    }
  }

  return (
    <div className="mx-auto grid max-w-7xl gap-6 px-4 pt-8 lg:grid-cols-[280px_minmax(0,1fr)] lg:pt-12">
      <PageBackdrop photo="bubbles" strength="medium" />
      {/* Sidebar */}
      <aside className="glass hidden h-fit rounded-[2rem] p-5 lg:block">
        <Button variant="ocean" className="w-full" onClick={startNewChat}>
          <Plus className="size-4" /> New chat
        </Button>

        {/* Recent Sessions */}
        <div className="mt-6">
          <h3 className="text-xs uppercase tracking-wide text-muted-foreground">Recent Chats</h3>
          <ul className="mt-3 space-y-1">
            {sessions.length === 0 && (
              <li className="px-2 py-1.5 text-xs text-muted-foreground">No saved chats yet</li>
            )}
            {sessions.slice(0, 8).map((s) => (
              <li
                key={s.id}
                onClick={() => loadSession(s)}
                className={`flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-sm transition-colors ${
                  s.id === currentSession.id
                    ? "bg-secondary text-foreground"
                    : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                }`}
              >
                <span className="truncate">{s.title}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Pinned Topics */}
        <div className="mt-6">
          <h3 className="text-xs uppercase tracking-wide text-muted-foreground">Pinned Research</h3>
          <ul className="mt-3 space-y-1">
            {pinnedTopics.length === 0 && (
              <li className="px-2 py-1.5 text-xs text-muted-foreground">No pinned topics</li>
            )}
            {pinnedTopics.map((t) => (
              <li
                key={t.id}
                className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-sm text-muted-foreground hover:bg-secondary hover:text-foreground group"
              >
                <Pin className="size-3.5 shrink-0" />
                <span className="flex-1 truncate">{t.title}</span>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleUnpin(t.id);
                  }}
                  className="opacity-0 group-hover:opacity-100 transition-opacity"
                  aria-label="Unpin"
                >
                  <PinOff className="size-3 text-muted-foreground hover:text-destructive" />
                </button>
              </li>
            ))}
          </ul>
        </div>

      </aside>

      {/* Main Chat Container */}
      <section className="glass-panel flex min-h-[78vh] flex-col rounded-[2rem] p-5">
        {/* Header */}
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 sm:flex sm:justify-between border-b border-border/50 pb-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-[image:var(--gradient-ocean)] text-primary-foreground shadow-[var(--shadow-glow)]">
              <Waves className="size-5" />
            </span>
            <div>
              <h1 className="truncate font-display text-2xl">Marine AI</h1>
              <p className="text-xs text-muted-foreground mt-0.5">
                {currentSession.title !== "New Chat"
                  ? currentSession.title
                  : "Answers built from live data tools, with sources"}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 gap-1">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Copy response"
              title="Copy last response"
              onClick={copyLastResponse}
            >
              <Copy className="size-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Pin topic"
              title="Pin this topic"
              onClick={handlePinCurrentTopic}
            >
              <Pin className="size-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Clear chat"
              title="Clear current chat"
              onClick={startNewChat}
            >
              <Trash2 className="size-4" />
            </Button>
            <Button variant="ghost" size="icon" aria-label="Share" title="Share research">
              <Share2 className="size-4" />
            </Button>
          </div>
        </div>

        {/* Message History */}
        <ScrollArea className="mt-5 flex-1 pr-3">
          <div className="space-y-6">
            {messages.length === 0 && (
              <div className="text-center py-12 text-muted-foreground">
                <Bot className="size-12 mx-auto text-ocean-cyan opacity-80 mb-3" />
                <p className="font-semibold text-foreground">
                  Welcome to AquaIntel AI Marine Assistant
                </p>
                <p className="text-xs mt-1">
                  Ask any research question about oceanography, sea temperatures, marine biology, or
                  climate change.
                </p>
              </div>
            )}
            {messages.map((m, i) =>
              m.role === "user" ? (
                <div key={i} className="flex justify-end">
                  <p className="max-w-[85%] rounded-2xl bg-[image:var(--gradient-ocean)] px-4 py-3 text-sm text-primary-foreground shadow-[var(--shadow-glow)]">
                    {m.content}
                  </p>
                </div>
              ) : (
                <div
                  key={i}
                  className={`max-w-[92%] rounded-2xl p-4 border ${
                    m.error
                      ? "border-destructive/40 bg-destructive/10 text-destructive"
                      : "border-border/60 bg-secondary/30 text-foreground"
                  }`}
                >
                  <div className="space-y-1">{renderContent(m.content)}</div>
                  {m.steps && m.steps.length > 0 && (
                    <details className="mt-3 rounded-xl border border-border/60 bg-background/30 p-3 text-xs" open>
                      <summary className="cursor-pointer font-semibold text-ocean-cyan">
                        Research steps ({m.steps.length}){m.model ? ` · ${m.model}` : ""}
                      </summary>
                      <ol className="mt-2 list-decimal space-y-1 pl-4">
                        {m.steps.map((st, k) => (
                          <li key={k} className={st.ok ? "" : "text-amber-400"}>
                            {st.summary}
                          </li>
                        ))}
                      </ol>
                    </details>
                  )}
                  {m.cards && m.cards.length > 0 && (
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {m.cards.map((c, k) => (
                        <div key={k} className="rounded-xl border border-border/60 bg-background/40 p-3 text-xs">
                          <div className="font-semibold">{c.title}</div>
                          <div className="mb-1 text-[10px] text-amber-300">
                            {c.status}
                            {c.time ? ` · ${new Date(c.time).toUTCString()}` : ""}
                          </div>
                          <table className="w-full">
                            <tbody>
                              {c.rows.map((r) => (
                                <tr key={r.label} className="border-b border-border/30">
                                  <td className="py-0.5 text-muted-foreground">{r.label}</td>
                                  <td className="py-0.5 text-right">{r.value}</td>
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
                        <Button key={k} asChild size="sm" variant="secondary">
                          <Link
                            to="/earth-explorer"
                            search={{ lat: a.lat, lon: a.lon, alt: a.alt, ...(a.mode ? { mode: a.mode } : {}) } as never}
                          >
                            🌍 {a.label}
                          </Link>
                        </Button>
                      ))}
                    </div>
                  )}
                  {m.followUps && m.followUps.length > 0 && i === messages.length - 1 && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {m.followUps.map((f) => (
                        <button
                          key={f}
                          onClick={() => send(f)}
                          className="rounded-full border border-border/60 px-3 py-1 text-[11px] hover:bg-secondary/50"
                        >
                          {f}
                        </button>
                      ))}
                    </div>
                  )}
                  {m.sources && m.sources.length > 0 && (
                    <details className="mt-3 rounded-xl border border-border/60 bg-background/30 p-3 text-xs">
                      <summary className="cursor-pointer font-semibold text-ocean-cyan">
                        Sources used ({m.sources.length})
                        {m.mode === "retrieval-only"
                          ? " · retrieval only, no AI key"
                          : m.mode === "copilot"
                            ? " · from tools"
                            : " · retrieved from AquaIntel data"}
                      </summary>
                      <ul className="mt-2 space-y-2">
                        {m.sources.map((s) => (
                          <li key={s.ref}>
                            <span className="font-semibold">
                              [{s.ref}] {s.title}
                            </span>
                            <span className="text-muted-foreground"> — {s.source}</span>
                            <p className="mt-0.5 text-muted-foreground">{s.snippet}</p>
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                  {m.sources && m.sources.length === 0 && !m.error && m.mode !== "copilot" && (
                    <p className="mt-2 text-[11px] text-muted-foreground">
                      No matching AquaIntel records — answer is from the model's general knowledge.
                    </p>
                  )}
                </div>
              ),
            )}
            {typing && (
              <div className="flex items-center gap-2 text-muted-foreground p-3 rounded-2xl border border-border/40 bg-secondary/20 w-fit">
                <Loader2 className="size-4 animate-spin text-ocean-cyan" />
                <span className="text-xs">AquaIntel AI analyzing ocean data…</span>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>
        </ScrollArea>

        {/* Suggested Prompts */}
        <div className="mt-4 flex flex-wrap gap-2">
          {suggestedPrompts.map((p) => (
            <button
              key={p}
              onClick={() => send(p)}
              disabled={typing}
              className="rounded-full border border-border/80 bg-secondary/30 px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-ocean-cyan/60 hover:text-foreground disabled:opacity-50"
            >
              {p}
            </button>
          ))}
        </div>

        {/* Speech status banner */}
        {isListening && (
          <div className="mt-2 flex items-center gap-2 rounded-xl border border-ocean-cyan/40 bg-ocean-cyan/10 px-3 py-2">
            <span className="size-2 animate-pulse rounded-full bg-ocean-cyan" />
            <span className="text-xs text-ocean-cyan">Listening… speak your question</span>
          </div>
        )}

        {/* Text Input Area */}
        <div className="mt-2 rounded-2xl border border-border bg-secondary/40 p-3">
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(input);
              }
            }}
            placeholder="Ask AquaIntel AI about species, currents, climate or upload ocean data…"
            className="min-h-20 resize-none border-0 bg-transparent focus-visible:ring-0 text-sm"
          />
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <div className="flex gap-1">
              <Button
                variant={isListening ? "ocean" : "ghost"}
                size="icon"
                aria-label={isListening ? "Stop voice input" : "Start voice input"}
                title={
                  !isSupported
                    ? "Voice input not supported in this browser"
                    : isListening
                      ? "Stop listening"
                      : "Start voice input"
                }
                disabled={!isSupported}
                onClick={() => (isListening ? stopListening() : startListening())}
                className={isListening ? "animate-pulse-glow" : ""}
              >
                {isListening ? <MicOff className="size-4" /> : <Mic className="size-4" />}
              </Button>
            </div>
            <Button
              variant="ocean"
              size="icon"
              disabled={typing || !input.trim()}
              aria-label="Send"
              onClick={() => send(input)}
            >
              <Send className="size-4" />
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
