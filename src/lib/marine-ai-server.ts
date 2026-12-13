import { createServerFn } from "@tanstack/react-start";

import { retrieve, type KnowledgeDoc } from "@/lib/marine-knowledge";
import { getPredictionHistory } from "@/lib/prediction-history";
import { getServerOpenRouterKey } from "@/lib/server-env";

const OPENROUTER_ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
const ALLOWED_MODELS = new Set(["deepseek/deepseek-chat", "deepseek/deepseek-r1"]);

export interface ChatSource {
  ref: string;
  title: string;
  source: string;
  snippet: string;
}

type ChatInput = {
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  model?: string;
  clientKey?: string;
};

export type MarineChatResult =
  | {
      success: true;
      content: string;
      model: string;
      sources: ChatSource[];
      grounded: boolean;
      mode: "llm" | "retrieval-only";
    }
  | { success: false; error: string; sources: ChatSource[] };

async function historyDoc(): Promise<KnowledgeDoc[]> {
  const recent = (await getPredictionHistory({ includeDemo: false })).slice(0, 10);
  if (recent.length === 0) return [];
  return [
    {
      id: "history",
      title: "Your recent identifications",
      source: "AquaIntel identification history",
      text:
        "My recent fish identifications history last identified: " +
        recent
          .map(
            (r) =>
              `${r.common_name} (${r.scientific_name}) ${r.confidence}% via ${r.engine ?? "model"} on ${r.created_at.slice(0, 10)}`,
          )
          .join("; "),
    },
  ];
}

export const marineChatServerFn = createServerFn({ method: "POST" })
  .validator((input: ChatInput) => {
    if (!input || !Array.isArray(input.messages) || input.messages.length === 0) {
      throw new Error("messages are required");
    }
    const messages = input.messages
      .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
      .slice(-12)
      .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
    const model =
      input.model && ALLOWED_MODELS.has(input.model) ? input.model : "deepseek/deepseek-chat";
    return {
      messages,
      model,
      clientKey: typeof input.clientKey === "string" ? input.clientKey : "",
    };
  })
  .handler(async ({ data }): Promise<MarineChatResult> => {
    const question = [...data.messages].reverse().find((m) => m.role === "user")?.content ?? "";
    const docs = retrieve(question, 5, await historyDoc());
    const sources: ChatSource[] = docs.map((d, i) => ({
      ref: `S${i + 1}`,
      title: d.title,
      source: d.source,
      snippet: d.text.length > 260 ? `${d.text.slice(0, 260)}…` : d.text,
    }));

    const apiKey = getServerOpenRouterKey(data.clientKey);
    if (!apiKey) {
      // Retrieval-only mode: still useful and honest without an LLM key.
      if (docs.length === 0) {
        return {
          success: false,
          error:
            "No OpenRouter API key is configured (set OPENROUTER_API_KEY in .env or use AI Settings), and no matching project data was found for this question.",
          sources,
        };
      }
      return {
        success: true,
        mode: "retrieval-only",
        grounded: true,
        model: "none (retrieval only)",
        sources,
        content:
          "**No AI model key is configured, so here are the most relevant records from the AquaIntel knowledge base:**\n\n" +
          docs.map((d, i) => `**[S${i + 1}] ${d.title}**\n${d.text}`).join("\n\n"),
      };
    }

    const context = docs.length
      ? docs.map((d, i) => `[S${i + 1}] ${d.title} — source: ${d.source}\n${d.text}`).join("\n\n")
      : "(no matching AquaIntel records were found)";

    const system =
      "You are the AquaIntel Marine AI assistant for marine biology, fish identification and oceanography.\n" +
      "Rules:\n" +
      "1. Use the CONTEXT below first. When a sentence uses it, cite it like [S1].\n" +
      "2. If the context does not answer the question, you may use general scientific knowledge, but put it under a heading 'General knowledge (not from AquaIntel data)'.\n" +
      "3. Never invent numbers, studies, URLs, accuracy figures or references. If you are not sure, say so.\n" +
      "4. Be concise and clear (Markdown allowed).\n\nCONTEXT:\n" +
      context;

    try {
      const res = await fetch(OPENROUTER_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
          "HTTP-Referer": "https://aquaintel.ai",
          "X-Title": "AquaIntel AI Marine Assistant",
        },
        body: JSON.stringify({
          model: data.model,
          messages: [{ role: "system", content: system }, ...data.messages],
          temperature: 0.3,
          max_tokens: 1200,
        }),
        signal: AbortSignal.timeout(60000),
      });
      if (!res.ok) {
        const t = await res.text();
        let msg = `OpenRouter API error (HTTP ${res.status})`;
        try {
          msg = JSON.parse(t)?.error?.message || msg;
        } catch {
          /* ignore */
        }
        return { success: false, error: msg, sources };
      }
      const json = await res.json();
      const content = json?.choices?.[0]?.message?.content;
      if (!content) return { success: false, error: "Empty response from the AI model.", sources };
      return {
        success: true,
        mode: "llm",
        grounded: docs.length > 0,
        model: json.model || data.model,
        content,
        sources,
      };
    } catch (e: unknown) {
      return {
        success: false,
        error: `Could not reach OpenRouter: ${e instanceof Error ? e.message : String(e)}`,
        sources,
      };
    }
  });
