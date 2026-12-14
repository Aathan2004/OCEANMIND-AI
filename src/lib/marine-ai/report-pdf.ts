/**
 * Marine AI research report (PDF). Built only from one question/answer pair in the visitor's
 * conversation: the answer text as written, the sources that answer actually retrieved, and a
 * factual record of how it was produced. Nothing is added to make the report look complete.
 */
import { clean, Doc } from "@/lib/pdf-reports";
import { KIND_LABEL, type ResearchMode, type Source, type Step } from "@/lib/marine-ai/types";

export interface ReportInput {
  question: string;
  answer: string;
  mode: ResearchMode;
  model?: string | undefined;
  answeredAt: number;
  sources: Source[];
  steps: Step[];
  subtopics?: string[] | undefined;
  attachments?: Array<{ name: string; kind: string }> | undefined;
  status?: string | undefined;
}

const MODE_NAME: Record<ResearchMode, string> = { quick: "Quick Chat", deep: "Deep Research", globe: "Globe Copilot" };

function inline(s: string): string {
  return s
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, "$1$2")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, "$1 ($2)")
    .replace(/\\\(|\\\)|\$\$?/g, "");
}

function shortUrl(u: string): string {
  try {
    const x = new URL(u);
    const s = `${x.host}${x.pathname}`;
    return s.length > 70 ? `${s.slice(0, 67)}...` : s + (x.search ? "?..." : "");
  } catch {
    return u.slice(0, 70);
  }
}

/** Minimal Markdown → PDF: headings, paragraphs, bullets, numbered items and tables. */
function renderAnswer(doc: Doc, md: string) {
  const lines = md.replace(/\r/g, "").split("\n");
  let para: string[] = [];
  const flush = () => {
    if (para.length) doc.para(inline(para.join(" ")), 9.5);
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    const t = raw.trim();
    if (/^```/.test(t)) {
      flush();
      const code: string[] = [];
      for (i++; i < lines.length && !/^```/.test(lines[i]!.trim()); i++) code.push(lines[i]!);
      doc.code(code.join("\n"));
      continue;
    }
    if (!t || /^-{3,}$/.test(t)) {
      flush();
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(t);
    if (h) {
      flush();
      doc.heading(inline(h[2]!));
      continue;
    }
    if (t.startsWith("|")) {
      flush();
      const rows: string[][] = [];
      while (i < lines.length && lines[i]!.trim().startsWith("|")) {
        const r = lines[i]!.trim().replace(/^\||\|$/g, "").split("|").map((c) => inline(c.trim()));
        if (!r.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(r);
        i++;
      }
      i--;
      if (rows.length) {
        const cols = Math.min(6, Math.max(...rows.map((r) => r.length)));
        doc.table(rows[0]!.slice(0, cols), rows.slice(1).map((r) => r.slice(0, cols)), Array(cols).fill(1));
      }
      continue;
    }
    const b = /^[-*+]\s+(.*)$/.exec(t);
    const n = /^(\d+)[.)]\s+(.*)$/.exec(t);
    if (b || n) {
      flush();
      doc.para(`${b ? "•" : `${n![1]}.`} ${inline((b ? b[1] : n![2])!)}`, 9.5);
      continue;
    }
    if (t.startsWith(">")) {
      flush();
      doc.para(inline(t.replace(/^>\s?/, "")), 9);
      continue;
    }
    para.push(t);
  }
  flush();
}

export function buildResearchReport(r: ReportInput) {
  const answered = new Date(r.answeredAt);
  const doc = new Doc("AquaIntel - Marine AI Research Report", `${MODE_NAME[r.mode]} answer`, new Date());

  doc.heading("Research question");
  doc.para(r.question, 10.5);

  if (r.status && r.status !== "complete")
    doc.para(`Note: this answer is incomplete (${r.status === "stopped" ? "generation was stopped" : "the connection was interrupted"}). Only the text that was received is included.`, 9, [150, 80, 20]);
  if (!/^#{1,4}\s/m.test(r.answer)) doc.heading(r.mode === "deep" ? "Report" : "Answer");
  renderAnswer(doc, r.answer);

  doc.heading(`Sources (${r.sources.length})`);
  if (!r.sources.length) doc.para("No external sources were retrieved for this answer. Any statements marked as background knowledge are not supported by a retrieved source.", 9);
  for (const s of r.sources) {
    const meta = [
      KIND_LABEL[s.kind],
      s.authors?.length ? `${s.authors.slice(0, 3).join(", ")}${s.authors.length > 3 ? " et al." : ""}` : null,
      s.venue ?? s.org,
      s.date ? `dated ${s.date.slice(0, 16).replace("T", " ")}` : null,
    ]
      .filter(Boolean)
      .join(" - ");
    doc.para(`[${s.ref}] ${s.title}`, 9.5);
    doc.para(meta + (s.note ? `. ${s.note}` : ""), 8, [96, 110, 124]);
    if (s.url) doc.link(shortUrl(s.url), s.url);
  }

  doc.heading("How this answer was produced");
  const facts: Array<[string, string]> = [
    ["Mode", MODE_NAME[r.mode]],
    ["Answered", `${answered.toISOString().slice(0, 16).replace("T", " ")} UTC`],
    ["AI model", r.model || "not recorded"],
    ["Sources retrieved", String(r.sources.length)],
  ];
  doc.kv(facts);
  if (r.subtopics?.length) doc.para(`Sub-questions searched: ${r.subtopics.join("; ")}.`, 9);
  const lit = r.sources.filter((s) => s.org === "OpenAlex").length;
  if (lit)
    doc.para(`${lit} scholarly records were retrieved from OpenAlex. Only titles and abstracts were read, not full texts. "Journal article" means the record is published in a journal; AquaIntel has not verified peer review. Preprints are not peer-reviewed.`, 9);
  if (r.steps.length) doc.para(`Data tools run: ${r.steps.map((s) => `${s.tool} (${s.ok ? "data retrieved" : "no data / failed"})`).join("; ")}.`, 9);
  if (r.attachments?.length) doc.para(`Documents provided by the user: ${r.attachments.map((a) => `${a.name} (${a.kind.toUpperCase()})`).join(", ")}.`, 9);

  doc.heading("Limitations");
  doc.para(
    "This text was written by an AI model from the sources listed above and may contain errors or omissions; check each claim against its source before relying on it. " +
      "NOAA NDBC and CO-OPS values are in-situ observations at a single station; Open-Meteo values are model estimates, not measurements; GBIF record counts reflect sampling effort, not abundance. " +
      "A lack of retrieved data or records is not evidence that something is absent. The literature retrieved is a small, relevance-ranked sample and is not a systematic review.",
    9,
  );
  return doc.finish(clean("AquaIntel research prototype - AI-generated synthesis; verify against the cited sources."));
}
