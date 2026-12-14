/**
 * AquaIntel PDF reports (Fish identification and eDNA). Pure functions over real results:
 * every number printed here comes from the analysis response passed in.
 * Uses jsPDF's built-in Helvetica, so text is sanitised to the WinAnsi character set.
 */
import { jsPDF } from "jspdf";

const NAVY: [number, number, number] = [8, 30, 52];
const CYAN: [number, number, number] = [14, 116, 144];
const INK: [number, number, number] = [20, 32, 44];
const MUTED: [number, number, number] = [96, 110, 124];
const LINE: [number, number, number] = [214, 222, 230];
const WARN: [number, number, number] = [150, 80, 20];
const W = 210;
const M = 16;

export function clean(s: unknown): string {
  return String(s ?? "")
    .replace(/≥/g, ">=")
    .replace(/≤/g, "<=")
    .replace(/[→⇒]/g, "->")
    .replace(/[ʻ’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x09\x0A\x0D\x20-\x7E -ÿ–—•…€]/g, "");
}

export class Doc {
  pdf: jsPDF;
  y = 0;
  constructor(title: string, subtitle: string, generatedAt: Date) {
    this.pdf = new jsPDF({ unit: "mm", format: "a4", compress: true });
    this.pdf.setProperties({ title: clean(title), creator: "AquaIntel", subject: clean(subtitle) });
    const p = this.pdf;
    p.setFillColor(...NAVY);
    p.rect(0, 0, W, 30, "F");
    p.setTextColor(255, 255, 255);
    p.setFont("helvetica", "bold");
    p.setFontSize(17);
    p.text(clean(title), M, 14);
    p.setFont("helvetica", "normal");
    p.setFontSize(9.5);
    p.text(clean(subtitle), M, 21);
    p.text(`Generated ${generatedAt.toISOString().slice(0, 16).replace("T", " ")} UTC`, W - M, 21, { align: "right" });
    this.y = 38;
  }
  ensure(h: number) {
    if (this.y + h > 297 - 18) {
      this.pdf.addPage();
      this.y = 18;
    }
  }
  heading(t: string) {
    this.ensure(12);
    const p = this.pdf;
    p.setFont("helvetica", "bold");
    p.setFontSize(12);
    p.setTextColor(...NAVY);
    p.text(clean(t), M, this.y);
    p.setDrawColor(...LINE);
    p.line(M, this.y + 2, W - M, this.y + 2);
    this.y += 8;
  }
  para(t: string, size = 9.5, color: [number, number, number] = INK, width = W - 2 * M) {
    const p = this.pdf;
    p.setFont("helvetica", "normal");
    p.setFontSize(size);
    p.setTextColor(...color);
    const lines = p.splitTextToSize(clean(t), width) as string[];
    for (const l of lines) {
      this.ensure(size * 0.45);
      p.text(l, M, this.y);
      this.y += size * 0.45;
    }
    this.y += 1.5;
  }
  kv(rows: Array<[string, string]>, cols = 2) {
    const p = this.pdf;
    const colW = (W - 2 * M) / cols;
    for (let i = 0; i < rows.length; i += cols) {
      this.ensure(11);
      for (let c = 0; c < cols && i + c < rows.length; c++) {
        const [k, v] = rows[i + c]!;
        const x = M + c * colW;
        p.setFont("helvetica", "normal");
        p.setFontSize(8);
        p.setTextColor(...MUTED);
        p.text(clean(k), x, this.y);
        p.setFontSize(10);
        p.setTextColor(...INK);
        p.text((p.splitTextToSize(clean(v), colW - 4) as string[])[0] ?? "", x, this.y + 4.6);
      }
      this.y += 11;
    }
  }
  table(head: string[], rows: string[][], widths: number[], links?: Array<string | null>) {
    const p = this.pdf;
    const total = widths.reduce((a, b) => a + b, 0);
    const scale = (W - 2 * M) / total;
    const ws = widths.map((w) => w * scale);
    const LH = 3.7; // line height (mm) at 8.5 pt
    const row = (cells: string[], bold: boolean, link: string | null = null) => {
      p.setFont("helvetica", bold ? "bold" : "normal");
      p.setFontSize(8.5);
      // wrap every cell instead of cutting it to one line (cells longer than 4 lines are shortened)
      const wrapped = cells.map((c, i) => {
        const ls = p.splitTextToSize(clean(c), ws[i]! - 2) as string[];
        return ls.length > 4 ? [...ls.slice(0, 3), `${ls[3]!.replace(/.{0,3}$/, "")}...`] : ls;
      });
      const n = Math.max(1, ...wrapped.map((l) => l.length));
      this.ensure(n * LH + 3);
      let x = M;
      wrapped.forEach((ls, i) => {
        ls.forEach((txt, k) => {
          if (link && i === 1 && !bold) {
            p.setTextColor(...CYAN);
            p.textWithLink(txt, x + 1, this.y + k * LH, { url: link });
          } else {
            p.setTextColor(...(bold ? NAVY : INK));
            p.text(txt, x + 1, this.y + k * LH);
          }
        });
        x += ws[i]!;
      });
      const bottom = this.y + (n - 1) * LH + 2;
      p.setDrawColor(...LINE);
      p.line(M, bottom, W - M, bottom);
      this.y = bottom + 4.2;
    };
    row(head, true);
    rows.forEach((r, i) => row(r, false, links?.[i] ?? null));
    this.y += 2;
  }
  image(dataUrl: string | null | undefined, x: number, y: number, w: number, h: number, caption: string) {
    const p = this.pdf;
    if (dataUrl) {
      try {
        const fmt = dataUrl.startsWith("data:image/png") ? "PNG" : "JPEG";
        const props = p.getImageProperties(dataUrl);
        const r = Math.min(w / props.width, h / props.height);
        const iw = props.width * r;
        const ih = props.height * r;
        p.addImage(dataUrl, fmt, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
      } catch {
        p.setTextColor(...MUTED);
        p.text("Image could not be embedded", x + 2, y + h / 2);
      }
    } else {
      p.setDrawColor(...LINE);
      p.rect(x, y, w, h);
      p.setFontSize(8.5);
      p.setTextColor(...MUTED);
      p.text("Not available", x + w / 2, y + h / 2, { align: "center" });
    }
    p.setFontSize(8);
    p.setTextColor(...MUTED);
    p.text(clean(caption), x, y + h + 4);
  }
  /** Monospaced block that keeps line breaks (code, sequences). */
  code(text: string) {
    const p = this.pdf;
    p.setFont("courier", "normal");
    p.setFontSize(8);
    p.setTextColor(...INK);
    for (const raw of clean(text).split("\n")) {
      for (const l of p.splitTextToSize(raw || " ", W - 2 * M - 4) as string[]) {
        this.ensure(4);
        p.text(l, M + 2, this.y);
        this.y += 3.5;
      }
    }
    this.y += 2;
    p.setFont("helvetica", "normal");
  }
  /** One line of linked text (truncated to fit). */
  link(label: string, url: string, size = 8.5) {
    this.ensure(5);
    const p = this.pdf;
    p.setFont("helvetica", "normal");
    p.setFontSize(size);
    p.setTextColor(...CYAN);
    const line = (p.splitTextToSize(clean(label), W - 2 * M) as string[])[0] ?? "";
    p.textWithLink(line, M, this.y, { url });
    this.y += size * 0.45 + 1;
  }
  finish(note: string) {
    const p = this.pdf;
    const n = p.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
      p.setPage(i);
      p.setFontSize(7.5);
      p.setTextColor(...MUTED);
      p.text(clean(note), M, 290);
      p.text(`Page ${i} of ${n}`, W - M, 290, { align: "right" });
    }
    return p;
  }
}

/* ------------------------------------------------------------------ */
export interface FishReportInput {
  generatedAt: Date;
  analysedAt: string;
  image: string | null; // data URL
  gradcamOverlay: string | null; // data URL
  identified: boolean;
  engine: string;
  commonName: string;
  scientificName: string;
  confidence: number | null;
  rejection: string | null;
  message: string | null;
  top5: Array<{ rank: number; name: string; scientific: string; confidence: number }>;
  thresholdPercent: number | null;
  modelVersion: string | null;
  supportedSpecies: number | null;
  inferenceSeconds: number | null;
  focusAreaPercent: number | null;
  evaluation: { top1: number; top5: number; macroF1: number; testImages: number; architecture: string } | null;
  fallbackNote: string | null;
  taxonomy: Array<{ rank: string; name: string }>;
  taxonomySource: string | null;
}

export function buildFishReport(d: FishReportInput): jsPDF {
  const doc = new Doc("AquaIntel - Fish Identification Report", "EfficientNet-B0 image classification with Grad-CAM explanation", d.generatedAt);
  const p = doc.pdf;

  doc.image(d.image, M, doc.y, 86, 64, "Uploaded photograph");
  doc.image(d.gradcamOverlay, W - M - 86, doc.y, 86, 64, d.gradcamOverlay ? "Grad-CAM overlay (model input 224 x 224)" : "Grad-CAM not available for this result");
  doc.y += 74;

  doc.heading("Result");
  p.setFont("helvetica", "bold");
  p.setFontSize(16);
  p.setTextColor(...(d.identified ? NAVY : WARN));
  p.text(clean(d.identified ? d.commonName : "Not identified"), M, doc.y);
  doc.y += 6;
  if (d.identified && d.scientificName.toLowerCase() !== d.commonName.toLowerCase()) {
    p.setFont("helvetica", "italic");
    p.setFontSize(11);
    p.setTextColor(...MUTED);
    p.text(clean(d.scientificName), M, doc.y);
    doc.y += 7;
  }
  doc.kv([
    ["Confidence (model output)", d.confidence != null ? `${d.confidence.toFixed(2)} %` : "-"],
    ["Result source", d.engine],
    ["Acceptance threshold", d.thresholdPercent != null ? `${d.thresholdPercent} %` : "-"],
    ["Analysed", `${d.analysedAt.slice(0, 19).replace("T", " ")} UTC`],
  ]);
  if (!d.identified && (d.rejection || d.message)) doc.para(`Why no species is given: ${d.rejection ?? ""}${d.rejection && d.message ? ". " : ""}${d.message ?? ""}`, 9.5, WARN);
  if (d.fallbackNote) doc.para(d.fallbackNote, 8.5, MUTED);

  if (d.top5.length) {
    doc.heading("Top-5 model predictions");
    doc.table(
      ["Rank", "Species", "Scientific name", "Confidence"],
      d.top5.map((t) => [`#${t.rank}`, t.name, t.scientific, `${t.confidence.toFixed(2)} %`]),
      [12, 52, 62, 24],
    );
  }

  if (d.taxonomy.length) {
    doc.heading("Taxonomy");
    doc.kv(d.taxonomy.map((t) => [t.rank[0]!.toUpperCase() + t.rank.slice(1), t.name] as [string, string]), 3);
    if (d.taxonomySource) doc.para(`Source: ${d.taxonomySource}`, 8, MUTED);
  }

  doc.heading("Model information");
  doc.kv([
    ["Architecture", d.evaluation?.architecture || "EfficientNet-B0"],
    ["Model version", d.modelVersion ?? "-"],
    ["Supported species", d.supportedSpecies != null ? String(d.supportedSpecies) : "-"],
    ["Inference time (CPU)", d.inferenceSeconds != null ? `${d.inferenceSeconds} s` : "-"],
    ["Top-1 accuracy (test set)", d.evaluation ? `${d.evaluation.top1.toFixed(2)} %` : "-"],
    ["Top-5 accuracy (test set)", d.evaluation ? `${d.evaluation.top5.toFixed(2)} %` : "-"],
    ["Macro-F1 (test set)", d.evaluation ? `${d.evaluation.macroF1.toFixed(2)} %` : "-"],
    ["Test images", d.evaluation ? d.evaluation.testImages.toLocaleString("en-US") : "-"],
  ]);
  if (d.focusAreaPercent != null) doc.para(`Grad-CAM highlighted ${d.focusAreaPercent}% of the image as most influential.`, 9);

  doc.heading("Limitations");
  doc.para(
    "The test-set figures above describe the model's measured performance on held-out images; they are not the accuracy of this individual prediction. " +
      "The confidence value is the model's softmax output and can be high even when the answer is wrong, especially for species outside the 215 the model was trained on, " +
      "unusual angles, juveniles, or poor lighting. Grad-CAM shows which image regions most influenced the model's output; it is an explanation of model attention, " +
      "not evidence of biological reasoning. Confirm identifications with an expert or a taxonomic key before using them for research, fisheries or regulatory decisions.",
    9,
  );
  return doc.finish("AquaIntel research prototype - results generated by an automated model and not verified by a taxonomist.");
}

/* ------------------------------------------------------------------ */
export interface EdnaMatch {
  species: string;
  accession: string;
  source: string;
  synthetic: boolean;
  identity_percent: number;
  query_coverage_percent: number;
  kmer_similarity_percent: number;
  aligned_length: number;
  query_range?: [number, number];
  reference_range?: [number, number];
}
export interface EdnaReportInput {
  generatedAt: Date;
  method: string;
  thresholds: { species_level_identity: number; related_identity: number; min_query_coverage: number } | null;
  library: { reference_count?: number; species_count?: number; sources?: Record<string, number>; synthetic_only?: boolean } | null;
  disclaimer: string | null;
  analysisSeconds: number | null;
  results: Array<{
    id: string;
    description: string;
    length: number;
    gc: number;
    ambiguous: number;
    valid: boolean;
    issues: string[];
    verdict: string;
    verdictLabel: string;
    explanation: string;
    matches: EdnaMatch[];
  }>;
}

export function genbankUrl(acc: string) {
  return `https://www.ncbi.nlm.nih.gov/nuccore/${encodeURIComponent(acc)}`;
}

export function buildEdnaReport(d: EdnaReportInput): jsPDF {
  const doc = new Doc("AquaIntel - eDNA Barcode Analysis Report", "COI barcode similarity search against a reference library", d.generatedAt);
  doc.heading("Method");
  doc.para(
    `${d.method}. Each valid sequence is screened against every reference by shared 8-letter DNA words (k-mers); the closest candidates are aligned with Smith-Waterman local alignment to give percent identity over the aligned region and query coverage.`,
    9.5,
  );
  if (d.thresholds) {
    doc.kv([
      ["Species-level match", `identity >= ${d.thresholds.species_level_identity} %`],
      ["Related species (genus level)", `identity >= ${d.thresholds.related_identity} %`],
      ["Minimum query coverage", `${d.thresholds.min_query_coverage} %`],
      ["Analysis time", d.analysisSeconds != null ? `${d.analysisSeconds} s` : "-"],
    ]);
  }
  doc.heading("Reference library");
  const src = d.library?.sources ?? {};
  doc.kv([
    ["Reference sequences", String(d.library?.reference_count ?? "-")],
    ["Taxa", String(d.library?.species_count ?? "-")],
    ["From NCBI GenBank", String(Object.entries(src).filter(([k]) => /ncbi|genbank/i.test(k)).reduce((a, [, v]) => a + v, 0))],
    ["Synthetic test references", String(src["SYNTHETIC_TEST"] ?? 0)],
  ]);
  if (d.library?.synthetic_only)
    doc.para("Only the synthetic test library was available for this analysis: no real GenBank references were searched, so no real species can be matched.", 9.5, WARN);
  doc.para(
    "Synthetic references are artificial sequences used only to test the pipeline. They are not real organisms and are labelled 'synthetic' wherever they appear.",
    8.5,
    MUTED,
  );

  for (const r of d.results) {
    doc.heading(`Sample: ${r.id}`);
    if (r.description) doc.para(r.description, 8.5, MUTED);
    doc.kv([
      ["Length", `${r.length} bp`],
      ["GC content", r.valid || r.length ? `${r.gc.toFixed(2)} %` : "-"],
      ["Ambiguous bases", String(r.ambiguous)],
      ["Validation", r.valid ? "Passed" : "Failed"],
    ], 4);
    if (r.issues.length) doc.para(`Validation notes: ${r.issues.join(" ")}`, 9, WARN);
    doc.para(`Result: ${r.verdictLabel}. ${r.explanation}`, 10, r.verdict === "species_level" ? CYAN : INK);
    if (r.matches.length) {
      doc.table(
        ["Species", "Accession", "Source", "Identity", "Coverage", "k-mer", "Aligned"],
        r.matches.map((m) => [
          m.synthetic ? `${m.species} (synthetic)` : m.species,
          m.accession,
          m.synthetic ? "Synthetic test" : "NCBI GenBank",
          `${m.identity_percent.toFixed(2)} %`,
          `${m.query_coverage_percent.toFixed(2)} %`,
          `${m.kmer_similarity_percent.toFixed(1)} %`,
          `${m.aligned_length} bp`,
        ]),
        [48, 26, 26, 18, 18, 14, 16],
        r.matches.map((m) => (m.synthetic ? null : genbankUrl(m.accession))),
      );
      const g = r.matches.filter((m) => !m.synthetic);
      if (g.length) doc.para(`GenBank records: ${g.map((m) => `${m.accession} ${genbankUrl(m.accession)}`).join("  |  ")}`, 7.5, MUTED);
    }
  }

  doc.heading("Limitations");
  doc.para(
    (d.disclaimer ? `${d.disclaimer} ` : "") +
      "The closest match is only the most similar sequence in this limited reference library; species absent from the library cannot be matched, and a high identity does not by itself confirm a species. " +
      "Percent identity is computed over the aligned region only, so read it together with query coverage.",
    9,
  );
  return doc.finish("AquaIntel research prototype - not a validated molecular identification.");
}
