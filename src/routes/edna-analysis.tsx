import { createFileRoute } from "@tanstack/react-router";
import {
  AlertTriangle,
  CheckCircle2,
  Dna,
  ExternalLink,
  FileText,
  FileUp,
  FlaskConical,
  Info,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageBackdrop } from "@/components/visual/Hero";
import { analyzeEdnaServerFn, ednaLibraryServerFn } from "@/lib/edna-server";
import { K, MIN_LENGTH, previewFasta, type PreviewRecord } from "@/lib/fasta-preview";
import { recordLocalActivity } from "@/lib/local-activity";
import { clearLocalEdnaRuns, deleteLocalEdnaRun, getLocalEdnaRuns, saveLocalEdnaRun, type LocalEdnaRun } from "@/lib/local-edna";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/edna-analysis")({
  head: () => ({
    meta: [
      { title: "eDNA Barcode Analysis — AquaIntel" },
      {
        name: "description",
        content:
          "Paste or upload a COI barcode in FASTA format and compare it with NCBI GenBank reference sequences using k-mer screening and Smith-Waterman alignment.",
      },
    ],
  }),
  component: EdnaAnalysis,
});

type Match = {
  species: string;
  accession: string;
  marker: string;
  source: string;
  synthetic: boolean;
  kmer_similarity_percent: number;
  identity_percent: number;
  query_coverage_percent: number;
  aligned_length: number;
  score?: number;
  query_range: [number, number];
  reference_range: [number, number];
};

type SeqResult = {
  sequence: {
    id: string;
    description: string;
    length_bp: number;
    gc_percent: number;
    ambiguous_bases: number;
    is_rna?: boolean;
    valid: boolean;
    issues: string[];
  };
  verdict: "species_level" | "related" | "no_reliable_match" | "invalid" | "no_library";
  explanation: string;
  best_match: Match | null;
  matches: Match[];
};

type Library = {
  online?: boolean;
  error?: string;
  reference_count?: number;
  species_count?: number;
  sources?: Record<string, number>;
  synthetic_only?: boolean;
  note?: string;
};

type Analysis = {
  success: boolean;
  error?: string;
  method?: string;
  thresholds?: { species_level_identity: number; related_identity: number; min_query_coverage: number };
  library?: Library;
  results?: SeqResult[];
  disclaimer?: string;
  analysis_time_seconds?: number;
};

const VERDICT: Record<SeqResult["verdict"], { label: string; cls: string; icon: typeof CheckCircle2 }> = {
  species_level: { label: "Species-level match", cls: "border-emerald-400/50 text-emerald-600 dark:text-emerald-300", icon: CheckCircle2 },
  related: { label: "Related species (genus level)", cls: "border-sky-400/50 text-sky-600 dark:text-sky-300", icon: Info },
  no_reliable_match: { label: "No reliable match", cls: "border-amber-400/50 text-amber-600 dark:text-amber-300", icon: AlertTriangle },
  invalid: { label: "Invalid sequence", cls: "border-red-400/50 text-red-600 dark:text-red-300", icon: XCircle },
  no_library: { label: "No reference library", cls: "border-red-400/50 text-red-600 dark:text-red-300", icon: XCircle },
};

const isGenbank = (k: string) => /ncbi|genbank/i.test(k);
const genbankUrl = (acc: string) => `https://www.ncbi.nlm.nih.gov/nuccore/${encodeURIComponent(acc)}`;

function EdnaAnalysis() {
  const [library, setLibrary] = useState<Library | null>(null);
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [result, setResult] = useState<Analysis | null>(null);
  const [resultInput, setResultInput] = useState("");
  const [resultAt, setResultAt] = useState("");
  const [history, setHistory] = useState<LocalEdnaRun[]>([]);
  const [pdfBusy, setPdfBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  const preview = useMemo(() => previewFasta(text), [text]);
  const resultPreview = useMemo(() => previewFasta(resultInput), [resultInput]);

  useEffect(() => {
    setHistory(getLocalEdnaRuns());
    ednaLibraryServerFn()
      .then((l) => setLibrary(l as Library))
      .catch(() => setLibrary({ online: false }));
  }, []);

  useEffect(() => {
    if (!busy) return;
    const t0 = Date.now();
    const id = window.setInterval(() => setElapsed(Math.round((Date.now() - t0) / 1000)), 500);
    return () => window.clearInterval(id);
  }, [busy]);

  async function loadFile(f?: File | null) {
    if (!f) return;
    setFileError(null);
    if (f.size > 2 * 1024 * 1024) {
      setFileError(`${f.name} is ${(f.size / 1024 / 1024).toFixed(1)} MB; the limit is 2 MB.`);
      return;
    }
    if (!/\.(fa|fasta|fas|fna|txt)$/i.test(f.name) && f.type && !f.type.startsWith("text")) {
      setFileError(`${f.name} doesn't look like a FASTA text file (.fasta, .fa, .fas, .fna or .txt).`);
      return;
    }
    setText(await f.text());
    setFileName(f.name);
  }

  async function loadExample() {
    const res = await fetch("/samples/edna_example_all_cases.fasta");
    setText(await res.text());
    setFileName("edna_example_all_cases.fasta");
  }

  async function run() {
    setBusy(true);
    setElapsed(0);
    setResult(null);
    const fd = new FormData();
    fd.append("sequence_text", text);
    let r: Analysis;
    try {
      r = (await analyzeEdnaServerFn({ data: fd })) as Analysis;
    } catch (e: unknown) {
      r = { success: false, error: e instanceof Error ? e.message : String(e) };
    }
    const at = new Date().toISOString();
    setResult(r);
    setResultInput(text);
    setResultAt(at);
    setBusy(false);
    requestAnimationFrame(() => resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    if (r.success && r.results?.length) {
      const first = r.results[0]!;
      recordLocalActivity({ kind: "edna", at, sequences: r.results.length, verdict: first.verdict, bestMatch: first.best_match?.species ?? null });
      saveLocalEdnaRun({
        id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        at,
        label: fileName ?? r.results.map((x) => x.sequence.id).slice(0, 2).join(", "),
        sequences: r.results.length,
        speciesLevel: r.results.filter((x) => x.verdict === "species_level").length,
        input: text,
        analysis: r,
      });
      setHistory(getLocalEdnaRuns());
    }
  }

  function openRun(h: LocalEdnaRun) {
    setResult(h.analysis as Analysis);
    setResultInput(h.input ?? "");
    setResultAt(h.at);
    requestAnimationFrame(() => resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  async function downloadPdf() {
    if (!result?.success || !result.results) return;
    setPdfBusy(true);
    try {
      const { buildEdnaReport } = await import("@/lib/pdf-reports");
      const doc = buildEdnaReport({
        generatedAt: new Date(),
        method: result.method ?? "k-mer screening + Smith-Waterman local alignment",
        thresholds: result.thresholds ?? null,
        library: result.library ?? null,
        disclaimer: result.disclaimer ?? null,
        analysisSeconds: result.analysis_time_seconds ?? null,
        results: result.results.map((r) => ({
          id: r.sequence.id,
          description: r.sequence.description,
          length: r.sequence.length_bp,
          gc: r.sequence.gc_percent,
          ambiguous: r.sequence.ambiguous_bases,
          valid: r.sequence.valid,
          issues: r.sequence.issues,
          verdict: r.verdict,
          verdictLabel: VERDICT[r.verdict].label,
          explanation: r.explanation,
          matches: r.matches,
        })),
      });
      doc.save(`aquaintel-edna-${resultAt.slice(0, 10)}.pdf`);
    } finally {
      setPdfBusy(false);
    }
  }

  const lib = result?.library ?? library;
  const genbankRefs = Object.entries(lib?.sources ?? {}).filter(([k]) => isGenbank(k)).reduce((a, [, v]) => a + v, 0);
  const syntheticRefs = lib?.sources?.["SYNTHETIC_TEST"] ?? 0;
  const results = result?.results ?? [];
  const counts = {
    species: results.filter((r) => r.verdict === "species_level").length,
    related: results.filter((r) => r.verdict === "related").length,
    none: results.filter((r) => r.verdict === "no_reliable_match").length,
    invalid: results.filter((r) => r.verdict === "invalid" || r.verdict === "no_library").length,
  };

  return (
    <div className="mx-auto max-w-7xl px-4 pb-24 pt-14 sm:pt-20">
      <PageBackdrop photo="jelly" grid />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end">
        <div>
          <h1 className="display-xl">eDNA analysis</h1>
          <p className="mt-5 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
            Paste a COI barcode in FASTA format. AquaIntel screens it against every reference sequence by shared {K}-letter words, then aligns the
            closest candidates with Smith-Waterman to measure identity and coverage.
          </p>
        </div>

        <aside className="glass-panel rounded-[1.5rem] p-5" aria-label="Reference library">
          <div className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl border border-[var(--ocean-cyan)]/40 text-[var(--ocean-cyan)]">
              <FlaskConical className="size-5" />
            </span>
            <div>
              <p className="text-sm font-medium">Reference library</p>
              <p className="text-xs text-muted-foreground">
                {library === null ? "Checking the eDNA service…" : library.online === false ? "The eDNA service is not responding" : "Loaded on the eDNA service"}
              </p>
            </div>
          </div>
          {library?.online !== false && library && (
            <dl className="mt-4 grid grid-cols-3 gap-3">
              <LibStat label="Sequences" value={String(library.reference_count ?? "—")} />
              <LibStat label="From GenBank" value={String(genbankRefs)} />
              <LibStat label="Synthetic tests" value={String(syntheticRefs)} />
            </dl>
          )}
          {library?.synthetic_only && (
            <p className="mt-3 rounded-xl border border-amber-400/40 bg-amber-400/10 p-2.5 text-xs">
              Only synthetic test sequences are loaded, so no real species can be matched right now.
            </p>
          )}
          {library?.online === false && <p className="mt-3 text-xs text-muted-foreground">The free server sleeps when idle; it usually wakes within a minute. Try again shortly.</p>}
        </aside>
      </div>

      {/* ----------------------------- input ----------------------------- */}
      <section className="mt-10 grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]" aria-label="Sequence input">
        <div
          className={cn("glass-panel rounded-[1.5rem] p-5 transition-colors sm:p-6", dragging && "border-[var(--ocean-cyan)]")}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void loadFile(e.dataTransfer.files?.[0]);
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="fasta" className="font-display text-2xl">
              FASTA sequence
            </label>
            <div className="flex flex-wrap gap-2">
              <Button variant="glass" size="sm" onClick={() => inputRef.current?.click()}>
                <FileUp className="size-4" /> Upload file
              </Button>
              <Button variant="ghost" size="sm" onClick={() => void loadExample()}>
                Load example
              </Button>
              {text && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setText("");
                    setFileName(null);
                  }}
                >
                  <X className="size-4" /> Clear
                </Button>
              )}
            </div>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Drop a .fasta file here or paste sequences. DNA (IUPAC codes), at least {MIN_LENGTH} bp each, up to 50 sequences and 2 MB.
            {fileName && <span className="ml-1 text-foreground">Loaded: {fileName}</span>}
          </p>
          <textarea
            id="fasta"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setFileName(null);
            }}
            spellCheck={false}
            placeholder={">sample_1 river water, site A\nACTTTATACTTTATTTTTGGTGCATGAGCAGGAATAGTAGGAACAGCCCTAAGCCTACTTATTCGAGCCGAACTAAG…"}
            className="mt-4 h-64 w-full resize-y rounded-2xl border border-border bg-background/60 p-4 font-mono text-xs leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-[var(--ocean-cyan)] sm:h-72"
          />
          <input ref={inputRef} type="file" accept=".fa,.fasta,.fas,.fna,.txt,text/plain" className="hidden" aria-label="Upload a FASTA file" onChange={(e) => { void loadFile(e.target.files?.[0]); e.target.value = ""; }} />
          {fileError && (
            <p role="alert" className="mt-3 flex gap-2 text-sm text-amber-600 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {fileError}
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button variant="ocean" disabled={busy || !text.trim() || !!preview.error} onClick={() => void run()}>
              <Dna className="size-4" /> {busy ? "Analysing…" : "Analyse sequences"}
            </Button>
            {preview.records.length > 0 && !preview.error && (
              <span className="text-xs text-muted-foreground">
                {preview.records.length} sequence{preview.records.length === 1 ? "" : "s"}, {preview.records.filter((r) => r.ok).length} pass the preview checks
              </span>
            )}
          </div>
          {busy && (
            <div className="mt-4" role="status" aria-live="polite">
              <div className="indeterminate-bar h-1.5 rounded-full bg-secondary" />
              <p className="mt-2 text-xs text-muted-foreground">
                Screening and aligning on the eDNA service, {elapsed}s elapsed.
                {elapsed >= 8 ? " The free server sleeps when idle; the first request can take about 30 seconds." : ""}
              </p>
            </div>
          )}
        </div>

        <div className="glass-panel rounded-[1.5rem] p-5 sm:p-6" aria-live="polite">
          <h2 className="font-display text-2xl">Preview</h2>
          <p className="mt-1 text-xs text-muted-foreground">Calculated in your browser as you type. The eDNA service checks again and its result is final.</p>
          {preview.error ? (
            <p className="mt-4 flex gap-2 text-sm text-amber-600 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {preview.error}
            </p>
          ) : preview.records.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">Nothing to preview yet. Paste a sequence or load the example to see each record's length, GC content and checks.</p>
          ) : (
            <ul className="mt-4 max-h-80 space-y-3 overflow-y-auto pr-1">
              {preview.records.map((r, i) => (
                <li key={`${r.id}-${i}`} className="rounded-xl border border-border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-xs">{r.id}</span>
                    {r.ok ? (
                      <span className="flex shrink-0 items-center gap-1 text-xs text-emerald-600 dark:text-emerald-300"><CheckCircle2 className="size-3.5" /> Looks valid</span>
                    ) : (
                      <span className="flex shrink-0 items-center gap-1 text-xs text-red-600 dark:text-red-300"><XCircle className="size-3.5" /> Will be rejected</span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {r.length} bp{r.gc != null ? `, GC ${r.gc.toFixed(1)}%` : ""}
                  </p>
                  {r.invalidChars.length > 0 && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-300">
                      Not DNA: {r.invalidChars.slice(0, 10).join(", ")}
                      {r.looksProtein ? " (looks like a protein sequence)" : ""}
                    </p>
                  )}
                  {r.invalidChars.length === 0 && r.tooShort && <p className="mt-1 text-xs text-red-600 dark:text-red-300">Shorter than {MIN_LENGTH} bp</p>}
                  {r.invalidChars.length === 0 && r.length > 0 && <Composition r={r} className="mt-2" />}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* ----------------------------- results ----------------------------- */}
      <div ref={resultsRef} className="scroll-mt-24">
        {result && !result.success && (
          <div role="alert" className="glass-panel mt-8 rounded-[1.5rem] p-6">
            <p className="flex items-center gap-2 font-display text-2xl"><AlertTriangle className="size-5 text-amber-500" /> The analysis did not run</p>
            <p className="mt-2 text-sm text-muted-foreground">{result.error}</p>
          </div>
        )}

        {result?.success && (
          <section className="mt-10" aria-label="Results">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="font-display text-3xl sm:text-4xl">Results</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {new Date(resultAt).toLocaleString()} · {result.method}
                  {result.analysis_time_seconds != null ? ` · ${result.analysis_time_seconds}s` : ""}
                </p>
              </div>
              <Button variant="ocean" onClick={() => void downloadPdf()} disabled={pdfBusy}>
                <FileText className="size-4" /> {pdfBusy ? "Building PDF…" : "Download PDF report"}
              </Button>
            </div>

            <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <SummaryStat label="Species-level matches" value={counts.species} tone="text-emerald-600 dark:text-emerald-300" />
              <SummaryStat label="Related (genus level)" value={counts.related} tone="text-sky-600 dark:text-sky-300" />
              <SummaryStat label="No reliable match" value={counts.none} tone="text-amber-600 dark:text-amber-300" />
              <SummaryStat label="Invalid" value={counts.invalid} tone="text-red-600 dark:text-red-300" />
            </dl>

            {result.thresholds && (
              <p className="mt-4 text-xs text-muted-foreground">
                Rules used: species level at ≥ {result.thresholds.species_level_identity}% identity, related at ≥ {result.thresholds.related_identity}%, and at least{" "}
                {result.thresholds.min_query_coverage}% of the query must align. Each valid sequence was screened against all {result.library?.reference_count ?? "—"} references; the 3
                with the most shared {K}-mers were aligned.
              </p>
            )}
            {result.library?.synthetic_only && (
              <p className="mt-3 rounded-xl border border-amber-400/40 bg-amber-400/10 p-3 text-sm">
                Only the synthetic test library was searched. These are artificial sequences for testing the software, so none of these matches is a real organism.
              </p>
            )}

            <div className="mt-6 space-y-5">
              {results.map((r, i) => (
                <SampleCard key={`${r.sequence.id}-${i}`} r={r} local={resultPreview.records.find((p) => p.id === r.sequence.id) ?? resultPreview.records[i]} />
              ))}
            </div>

            <section className="glass-panel mt-6 rounded-[1.5rem] p-6">
              <h3 className="font-display text-xl">What these results can and can't tell you</h3>
              <ul className="mt-3 space-y-2 text-sm leading-relaxed text-muted-foreground">
                <li>The closest match is only the most similar sequence in this library ({result.library?.reference_count ?? "—"} sequences, {result.library?.species_count ?? "—"} taxa). A species that isn't in the library can't be matched, and its nearest relative may appear instead.</li>
                <li>Identity is measured over the aligned region only. Read it together with coverage: high identity over a short stretch is weak evidence.</li>
                <li>The 98% and 90% cut-offs are common barcoding rules of thumb, not proof. Closely related species can share nearly identical COI sequences.</li>
                <li>Results marked synthetic come from artificial test sequences and never describe a real organism.</li>
                {result.disclaimer && <li>{result.disclaimer}</li>}
              </ul>
            </section>
          </section>
        )}
      </div>

      {/* ----------------------------- history ----------------------------- */}
      <section className="mt-12" aria-label="Your analyses">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-3xl">Your analyses</h2>
            <p className="mt-1 text-sm text-muted-foreground">Kept only in this browser. Nobody else can see them.</p>
          </div>
          {history.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                clearLocalEdnaRuns();
                setHistory([]);
              }}
            >
              <Trash2 className="size-4" /> Clear history
            </Button>
          )}
        </div>
        {history.length === 0 ? (
          <p className="glass-panel mt-5 rounded-[1.5rem] p-6 text-sm text-muted-foreground">No analyses yet. Each run you do here is saved in this browser so you can reopen it.</p>
        ) : (
          <ul className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {history.map((h) => (
              <li key={h.id} className="glass-panel flex items-start gap-2 rounded-2xl p-4">
                <button className="min-w-0 flex-1 text-left" onClick={() => openRun(h)}>
                  <span className="block truncate text-sm font-medium">{h.label || "Untitled run"}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {new Date(h.at).toLocaleString()} · {h.sequences} sequence{h.sequences === 1 ? "" : "s"} · {h.speciesLevel} species-level
                  </span>
                </button>
                <button
                  onClick={() => {
                    deleteLocalEdnaRun(h.id);
                    setHistory(getLocalEdnaRuns());
                  }}
                  className="rounded-full p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
                  aria-label="Delete this saved analysis"
                >
                  <X className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function LibStat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className="font-display text-2xl tabular-nums">{value}</dd>
    </div>
  );
}

function SummaryStat({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="glass-panel rounded-2xl p-4">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("mt-1 font-display text-3xl tabular-nums", value > 0 ? tone : "text-muted-foreground")}>{value}</dd>
    </div>
  );
}

const BASE_COLORS: Record<string, string> = { A: "#2bb673", C: "#3a8dde", G: "#f2b134", T: "#e0525c", other: "#8a94a6" };

function Composition({ r, className }: { r: PreviewRecord; className?: string }) {
  const total = r.counts.A + r.counts.C + r.counts.G + r.counts.T + r.counts.other;
  if (!total) return null;
  const parts = (["A", "C", "G", "T", "other"] as const).filter((b) => r.counts[b] > 0);
  return (
    <div className={className}>
      <div className="flex h-2 overflow-hidden rounded-full" role="img" aria-label={parts.map((b) => `${b} ${((r.counts[b] / total) * 100).toFixed(1)}%`).join(", ")}>
        {parts.map((b) => (
          <span key={b} style={{ width: `${(r.counts[b] / total) * 100}%`, background: BASE_COLORS[b] }} />
        ))}
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 text-[10px] text-muted-foreground">
        {parts.map((b) => (
          <span key={b} className="tabular-nums">
            <span className="mr-1 inline-block size-2 rounded-full" style={{ background: BASE_COLORS[b] }} />
            {b === "other" ? "Ambiguous" : b} {((r.counts[b] / total) * 100).toFixed(1)}%
          </span>
        ))}
      </div>
    </div>
  );
}

function SampleCard({ r, local }: { r: SeqResult; local: PreviewRecord | undefined }) {
  const v = VERDICT[r.verdict];
  const Icon = v.icon;
  const best = r.matches[0] ?? null;
  const qLen = Math.max(1, Math.min(r.sequence.length_bp, 1500));
  return (
    <article className="glass-panel rounded-[1.5rem] p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-mono text-sm">{r.sequence.id}</p>
          {r.sequence.description && r.sequence.description !== r.sequence.id && <p className="mt-0.5 truncate text-xs text-muted-foreground">{r.sequence.description}</p>}
        </div>
        <Badge variant="outline" className={cn("gap-1", v.cls)}>
          <Icon className="size-3.5" /> {v.label}
        </Badge>
      </div>

      {r.verdict === "species_level" || r.verdict === "related" ? (
        best && (
          <div className="mt-4">
            <p className="font-display text-3xl leading-tight">
              <span className="italic">{best.species}</span>
            </p>
            <p className="mt-1 text-xs text-muted-foreground">{r.verdict === "species_level" ? "Closest reference in this library" : "Closest reference; consistent with a related species, not this exact one"}</p>
          </div>
        )
      ) : null}
      <p className="mt-3 text-sm text-muted-foreground">{r.explanation}</p>

      <dl className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Field label="Length (server)" value={`${r.sequence.length_bp} bp`} />
        <Field label="GC content (server)" value={r.sequence.valid ? `${r.sequence.gc_percent.toFixed(2)}%` : "—"} />
        <Field label="Ambiguous bases" value={String(r.sequence.ambiguous_bases)} />
        <Field label={`Distinct ${K}-mers (browser)`} value={local && local.invalidChars.length === 0 ? String(local.distinctKmers) : "—"} />
      </dl>
      {r.sequence.issues.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm text-red-600 dark:text-red-300">
          {r.sequence.issues.map((i) => (
            <li key={i} className="flex gap-2"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {i}</li>
          ))}
        </ul>
      )}
      {local && local.invalidChars.length === 0 && local.length > 0 && (
        <div className="mt-4">
          <p className="text-xs text-muted-foreground">Base composition (calculated in your browser from the submitted text)</p>
          <Composition r={local} className="mt-1.5" />
        </div>
      )}

      {r.matches.length > 0 && (
        <div className="mt-6">
          <p className="text-sm font-medium">Aligned candidates</p>
          <div className="mt-3 space-y-4">
            {r.matches.map((m, i) => (
              <div key={`${m.accession}-${i}`} className={cn("rounded-2xl border border-border p-4", i === 0 && r.best_match && "border-[var(--ocean-cyan)]/50")}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-sm">
                    <span className="italic">{m.species}</span>
                  </span>
                  <span className="flex flex-wrap items-center gap-2 text-xs">
                    {m.synthetic ? (
                      <Badge variant="outline" className="border-amber-400/50 text-amber-600 dark:text-amber-300">Synthetic test reference</Badge>
                    ) : (
                      <Badge variant="outline" className="border-[var(--ocean-cyan)]/50 text-[var(--ocean-cyan)]">NCBI GenBank</Badge>
                    )}
                    {m.synthetic ? (
                      <span className="font-mono text-muted-foreground">{m.accession}</span>
                    ) : (
                      <a href={genbankUrl(m.accession)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-[var(--ocean-cyan)] hover:underline">
                        {m.accession} <ExternalLink className="size-3" />
                      </a>
                    )}
                  </span>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Field label="Identity" value={`${m.identity_percent.toFixed(2)}%`} />
                  <Field label="Query coverage" value={`${m.query_coverage_percent.toFixed(2)}%`} />
                  <Field label={`Shared ${K}-mers`} value={`${m.kmer_similarity_percent.toFixed(1)}%`} />
                  <Field label="Aligned length" value={`${m.aligned_length} bp`} />
                </dl>
                {m.query_range && (
                  <div className="mt-3">
                    <div className="relative h-3 rounded-full bg-secondary" role="img" aria-label={`Aligned region: query bases ${m.query_range[0]} to ${m.query_range[1]} of ${qLen}`}>
                      <span
                        className={cn("absolute inset-y-0 rounded-full", m.synthetic ? "bg-amber-400/70" : "bg-[var(--ocean-cyan)]")}
                        style={{ left: `${((m.query_range[0] - 1) / qLen) * 100}%`, width: `${Math.max(0.5, ((m.query_range[1] - m.query_range[0] + 1) / qLen) * 100)}%` }}
                      />
                    </div>
                    <p className="mt-1 text-[11px] text-muted-foreground tabular-nums">
                      Query {m.query_range[0]}–{m.query_range[1]} of {qLen} bp aligned to reference {m.reference_range[0]}–{m.reference_range[1]}
                      {r.sequence.length_bp > 1500 ? " (alignment uses the first 1,500 bp)" : ""}
                    </p>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </article>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 truncate text-sm tabular-nums">{value}</dd>
    </div>
  );
}
