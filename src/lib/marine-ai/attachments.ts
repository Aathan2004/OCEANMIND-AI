/**
 * Research attachments for Marine AI (browser side).
 * Files are checked by their real signature (magic bytes) and size before anything is read.
 * Text is extracted locally — PDFs with PDF.js, DOCX with Mammoth — and nothing is executed.
 * The server validates the extracted text/image again before it reaches the model.
 */
import { LIMITS, type AttachmentPayload } from "@/lib/marine-ai/types";

export interface PreparedAttachment {
  id: string;
  name: string;
  kind: AttachmentPayload["kind"];
  status: "reading" | "ready" | "error";
  error?: string | undefined;
  note?: string | undefined; // e.g. "12 pages, 18,420 characters (first 30,000 used)"
  payload?: AttachmentPayload | undefined;
  previewUrl?: string | undefined;
}

export const ACCEPT = ".pdf,.docx,.txt,.md,.csv,.tsv,.json,.fasta,.fa,image/png,image/jpeg,image/webp";
const TEXT_EXT = /\.(txt|md|csv|tsv|json|fasta|fa)$/i;

async function head(file: File, n = 8): Promise<Uint8Array> {
  return new Uint8Array(await file.slice(0, n).arrayBuffer());
}
const starts = (b: Uint8Array, sig: number[]) => sig.every((x, i) => b[i] === x);

export function kindOf(file: File): AttachmentPayload["kind"] | null {
  const n = file.name.toLowerCase();
  if (n.endsWith(".pdf")) return "pdf";
  if (n.endsWith(".docx")) return "docx";
  if (TEXT_EXT.test(n)) return "text";
  if (/^image\/(png|jpeg|webp)$/.test(file.type) || /\.(png|jpe?g|webp)$/.test(n)) return "image";
  return null;
}

const fmt = (n: number) => n.toLocaleString("en-US");

function clip(text: string): { text: string; note: string } {
  const t = text.replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return t.length > LIMITS.attachmentChars
    ? { text: t.slice(0, LIMITS.attachmentChars), note: `${fmt(t.length)} characters; the first ${fmt(LIMITS.attachmentChars)} are used` }
    : { text: t, note: `${fmt(t.length)} characters` };
}

async function readPdf(file: File): Promise<{ payload: AttachmentPayload; note: string }> {
  if (file.size > LIMITS.pdfFileBytes) throw new Error(`PDF is larger than ${LIMITS.pdfFileBytes / 1024 / 1024} MB.`);
  if (!starts(await head(file), [0x25, 0x50, 0x44, 0x46])) throw new Error("This file is not a valid PDF.");
  const pdfjs = await import("pdfjs-dist");
  const worker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  // isEvalSupported:false — never evaluate code from the document (fonts are parsed, not executed)
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, disableFontFace: true }).promise;
  const pages = Math.min(doc.numPages, LIMITS.pdfPages);
  const parts: string[] = [];
  let total = 0;
  for (let i = 1; i <= pages && total < LIMITS.attachmentChars * 1.2; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    const t = tc.items.map((it) => ("str" in it ? it.str + (it.hasEOL ? "\n" : " ") : "")).join("");
    parts.push(`[page ${i}]\n${t}`);
    total += t.length;
  }
  const raw = parts.join("\n\n");
  const letters = raw.replace(/\[page \d+\]/g, "").replace(/\s/g, "").length;
  if (letters < 40 * Math.max(1, Math.min(pages, 3)))
    throw new Error("No text layer was found — this looks like a scanned PDF. OCR is not available here, so it cannot be read.");
  const c = clip(raw);
  return {
    payload: { name: file.name, kind: "pdf", text: c.text, pages: doc.numPages },
    note: `${doc.numPages} page${doc.numPages === 1 ? "" : "s"}${doc.numPages > LIMITS.pdfPages ? ` (first ${LIMITS.pdfPages} read)` : ""}, ${c.note}`,
  };
}

async function readDocx(file: File): Promise<{ payload: AttachmentPayload; note: string }> {
  if (file.size > LIMITS.docxFileBytes) throw new Error(`DOCX is larger than ${LIMITS.docxFileBytes / 1024 / 1024} MB.`);
  if (!starts(await head(file), [0x50, 0x4b, 0x03, 0x04])) throw new Error("This file is not a valid DOCX (Word) document.");
  const mod = await import("mammoth/mammoth.browser.js");
  const mammoth = ((mod as unknown as { default?: typeof mod }).default ?? mod) as typeof mod;
  // extractRawText reads paragraphs only; embedded macros/objects are ignored, never run
  const r = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
  const text: string = r?.value ?? "";
  if (!text.trim()) throw new Error("No readable text was found in this document.");
  const c = clip(text);
  return { payload: { name: file.name, kind: "docx", text: c.text }, note: c.note };
}

async function readText(file: File): Promise<{ payload: AttachmentPayload; note: string }> {
  if (file.size > LIMITS.textFileBytes) throw new Error("Text files are limited to 1 MB.");
  const buf = new Uint8Array(await file.arrayBuffer());
  if (buf.subarray(0, 4096).includes(0)) throw new Error("This file contains binary data, not plain text.");
  const text = new TextDecoder("utf-8", { fatal: false }).decode(buf);
  if (!text.trim()) throw new Error("The file is empty.");
  const c = clip(text);
  return { payload: { name: file.name, kind: "text", text: c.text }, note: c.note };
}

async function readImage(file: File): Promise<{ payload: AttachmentPayload; note: string; preview: string }> {
  if (file.size > LIMITS.imageFileBytes) throw new Error("Images are limited to 8 MB.");
  const b = await head(file, 12);
  const ok = starts(b, [0x89, 0x50, 0x4e, 0x47]) || starts(b, [0xff, 0xd8, 0xff]) || (starts(b, [0x52, 0x49, 0x46, 0x46]) && String.fromCharCode(...b.slice(8, 12)) === "WEBP");
  if (!ok) throw new Error("Only PNG, JPEG and WEBP images are supported.");
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  const dataUrl = c.toDataURL("image/jpeg", 0.85);
  if ((dataUrl.length * 3) / 4 > LIMITS.imageBytes) throw new Error("The image is too large even after resizing.");
  return { payload: { name: file.name, kind: "image", dataUrl }, note: `${bmp.width} × ${bmp.height} px${scale < 1 ? `, resized to ${c.width} × ${c.height}` : ""}`, preview: dataUrl };
}

export async function prepareAttachment(file: File): Promise<PreparedAttachment> {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const kind = kindOf(file);
  if (!kind)
    return { id, name: file.name, kind: "text", status: "error", error: "Unsupported file type. Attach a PDF, DOCX, plain-text/CSV file, or a PNG/JPEG/WEBP image." };
  try {
    if (kind === "pdf") {
      const r = await readPdf(file);
      return { id, name: file.name, kind, status: "ready", note: r.note, payload: r.payload };
    }
    if (kind === "docx") {
      const r = await readDocx(file);
      return { id, name: file.name, kind, status: "ready", note: r.note, payload: r.payload };
    }
    if (kind === "image") {
      const r = await readImage(file);
      return { id, name: file.name, kind, status: "ready", note: r.note, payload: r.payload, previewUrl: r.preview };
    }
    const r = await readText(file);
    return { id, name: file.name, kind, status: "ready", note: r.note, payload: r.payload };
  } catch (e) {
    return { id, name: file.name, kind, status: "error", error: e instanceof Error ? e.message : "The file could not be read." };
  }
}
