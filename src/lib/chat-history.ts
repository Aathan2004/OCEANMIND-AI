/**
 * Marine AI conversation history — stored ONLY in this browser (localStorage).
 * Nothing is sent to or kept on the server, so other visitors can never see it.
 * Uploaded document text and images are never persisted: only their names.
 */
import type { DataCard, GlobeAction, ResearchMode, Source, Step } from "@/lib/marine-ai/types";

const KEY = "aquaintel_chat_sessions"; // same key as before, so the Dashboard keeps listing chats
const LEGACY_PINNED = "aquaintel_pinned_topics";
const MAX_SESSIONS = 40;

export type MessageStatus = "streaming" | "complete" | "stopped" | "interrupted" | "error";

export interface AttachmentMeta {
  name: string;
  kind: "pdf" | "docx" | "text" | "image";
  chars?: number | undefined;
  pages?: number | undefined;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: number;
  status?: MessageStatus | undefined;
  errorMessage?: string | undefined;
  mode?: ResearchMode | undefined;
  model?: string | undefined;
  sources?: Source[] | undefined;
  steps?: Step[] | undefined;
  cards?: DataCard[] | undefined;
  actions?: GlobeAction[] | undefined;
  attachments?: AttachmentMeta[] | undefined;
  subtopics?: string[] | undefined;
  place?: { name: string; lat: number; lon: number } | undefined;
}

export interface ChatSession {
  id: string;
  title: string;
  mode: ResearchMode;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

export const newId = (p: string) => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

function titleOf(messages: ChatMessage[]): string {
  const q = messages.find((m) => m.role === "user")?.content.trim() ?? "";
  if (!q) return "New conversation";
  return q.length > 60 ? `${q.slice(0, 60)}…` : q;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function migrate(raw: any): ChatSession | null {
  if (!raw || typeof raw.id !== "string" || !Array.isArray(raw.messages)) return null;
  const messages: ChatMessage[] = raw.messages
    .filter((m: any) => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string")
    .map((m: any, i: number) => ({
      ...m,
      id: typeof m.id === "string" ? m.id : `${raw.id}_${i}`,
      createdAt: Number(m.createdAt ?? m.timestamp ?? raw.createdAt ?? 0),
      status: m.status ?? (m.error ? "error" : "complete"),
      errorMessage: m.errorMessage ?? (m.error ? m.content : undefined),
      sources: Array.isArray(m.sources)
        ? m.sources.map((s: any) => ("kind" in s ? s : { ref: s.ref, title: s.title, org: s.source ?? "AquaIntel", kind: "knowledge-base", note: s.snippet }))
        : undefined,
    }));
  return {
    id: raw.id,
    title: typeof raw.title === "string" && raw.title !== "New Chat" ? raw.title : titleOf(messages),
    mode: raw.mode === "deep" || raw.mode === "globe" ? raw.mode : "quick",
    messages,
    createdAt: Number(raw.createdAt ?? 0),
    updatedAt: Number(raw.updatedAt ?? raw.createdAt ?? 0),
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export function getChatSessions(): ChatSession[] {
  if (typeof window === "undefined") return [];
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return (Array.isArray(v) ? v : [])
      .map(migrate)
      .filter((s): s is ChatSession => !!s && s.messages.length > 0)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

function write(list: ChatSession[]) {
  let l = list.slice(0, MAX_SESSIONS);
  while (l.length) {
    try {
      localStorage.setItem(KEY, JSON.stringify(l));
      return;
    } catch {
      l = l.slice(0, -1); // storage full: drop the oldest conversation
    }
  }
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

/** Save or update a conversation. Does nothing for a conversation the visitor has deleted. */
export function saveChatSession(s: ChatSession, deleted?: ReadonlySet<string>): void {
  if (typeof window === "undefined" || deleted?.has(s.id) || !s.messages.length) return;
  const clean: ChatSession = {
    ...s,
    title: titleOf(s.messages),
    // never persist a half-written "streaming" state
    messages: s.messages.map((m) => (m.status === "streaming" ? { ...m, status: "interrupted" as const } : m)),
  };
  write([clean, ...getChatSessions().filter((x) => x.id !== s.id)]);
}

export function deleteChatSession(id: string): void {
  if (typeof window === "undefined") return;
  write(getChatSessions().filter((s) => s.id !== id));
}

export function clearChatSessions(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem(LEGACY_PINNED);
  } catch {
    /* ignore */
  }
}

export function searchSessions(list: ChatSession[], q: string): ChatSession[] {
  const t = q.trim().toLowerCase();
  if (!t) return list;
  return list.filter((s) => s.title.toLowerCase().includes(t) || s.messages.some((m) => m.content.toLowerCase().includes(t)));
}

export function emptySession(mode: ResearchMode = "quick"): ChatSession {
  return { id: newId("chat"), title: "New conversation", mode, messages: [], createdAt: Date.now(), updatedAt: Date.now() };
}
