/**
 * Marine AI (Stage F) — types shared by the streaming server route and the page.
 * Nothing here is secret; the OpenRouter key never leaves the server.
 */

export type ResearchMode = "quick" | "deep" | "globe";

/** What kind of evidence a source is. Drives the labels shown next to every citation. */
export type SourceKind =
  | "journal-article" // OpenAlex work published in a journal (peer-review status not verified by AquaIntel)
  | "preprint" // posted content / repository version — not peer-reviewed
  | "research-record" // other scholarly record (book chapter, dataset, report, dissertation…)
  | "observation" // in-situ measurement (NOAA NDBC / CO-OPS)
  | "model" // modelled analysis or forecast (Open-Meteo)
  | "database" // curated database record (GBIF, NCBI, elevation tiles)
  | "document" // a file the visitor attached
  | "knowledge-base"; // AquaIntel's own documentation

export interface Source {
  ref: string; // "S1", "S2" … used inline as [S1]
  title: string;
  org: string; // publisher / organisation
  kind: SourceKind;
  url?: string | undefined;
  date?: string | undefined; // publication date or observation timestamp
  note?: string | undefined; // short provenance note
  authors?: string[] | undefined;
  venue?: string | undefined;
  doi?: string | undefined;
}

export interface Step {
  tool: string;
  ok: boolean;
  summary: string;
}

export interface DataCard {
  title: string;
  status: string; // "In-situ observation" / "Model analysis (Open-Meteo)" …
  time: string | null;
  rows: Array<{ label: string; value: string }>;
  sourceRef?: string | undefined;
}

export interface GlobeAction {
  label: string;
  lat: number;
  lon: number;
  alt: number;
  mode?: string | undefined;
}

/** An OpenAlex work retrieved in the visitor's browser for Deep Research / Quick Chat. */
export interface EvidenceWork {
  id: string; // https://openalex.org/W…
  title: string;
  year: number | null;
  date: string | null;
  authors: string[];
  venue: string | null;
  doi: string | null;
  type: string | null;
  sourceType: string | null; // journal / repository / conference …
  abstract: string | null;
  citedBy: number;
  subtopic?: string | undefined;
}

export interface AttachmentPayload {
  name: string;
  kind: "pdf" | "docx" | "text" | "image";
  /** extracted text (pdf/docx/text) */
  text?: string | undefined;
  /** data URL for images (only sent with the newest question) */
  dataUrl?: string | undefined;
  pages?: number | undefined;
}

export interface ChatRequest {
  mode: ResearchMode;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  attachments?: AttachmentPayload[] | undefined;
  evidence?: EvidenceWork[] | undefined;
  place?: { name: string; lat: number; lon: number } | undefined;
  subtopics?: string[] | undefined;
}

/** Server-sent events emitted by /api/marine-chat. */
export type StreamEvent =
  | { type: "status"; text: string }
  | { type: "step"; step: Step }
  | { type: "sources"; sources: Source[] }
  | { type: "card"; card: DataCard }
  | { type: "action"; action: GlobeAction }
  | { type: "delta"; text: string }
  | { type: "reset" } // discard partial text (the model switched to tool use after starting to write)
  | { type: "done"; model: string; finish: string }
  | { type: "error"; code: ErrorCode; message: string };

export type ErrorCode =
  | "AI_UNAVAILABLE"
  | "BAD_REQUEST"
  | "RATE_LIMITED"
  | "UPSTREAM"
  | "TIMEOUT"
  | "INTERNAL";

export const LIMITS = {
  messages: 12,
  messageChars: 6000,
  attachments: 3,
  attachmentChars: 30_000,
  attachmentTotalChars: 60_000,
  imageBytes: 4 * 1024 * 1024, // decoded size
  evidence: 24,
  abstractChars: 1200,
  pdfFileBytes: 15 * 1024 * 1024,
  docxFileBytes: 10 * 1024 * 1024,
  textFileBytes: 1 * 1024 * 1024,
  imageFileBytes: 8 * 1024 * 1024,
  pdfPages: 80,
} as const;

export const KIND_LABEL: Record<SourceKind, string> = {
  "journal-article": "Journal article",
  preprint: "Preprint, not peer-reviewed",
  "research-record": "Research record",
  observation: "In-situ observation",
  model: "Model data",
  database: "Database record",
  document: "Your document",
  "knowledge-base": "AquaIntel documentation",
};
