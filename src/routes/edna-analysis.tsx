import { createFileRoute } from "@tanstack/react-router";
import {
  AlertTriangle,
  CheckCircle2,
  Dna,
  FileUp,
  FlaskConical,
  Info,
  Loader2,
  XCircle,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { analyzeEdnaServerFn, ednaLibraryServerFn } from "@/lib/edna-server";
import { PageBackdrop } from "@/components/visual/Hero";
import { recordLocalActivity } from "@/lib/local-activity";

export const Route = createFileRoute("/edna-analysis")({
  head: () => ({
    meta: [
      { title: "eDNA Molecular Analysis — AquaIntel AI" },
      {
        name: "description",
        content: "Upload a FASTA DNA barcode and compare it with a reference COI library.",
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
  thresholds?: {
    species_level_identity: number;
    related_identity: number;
    min_query_coverage: number;
  };
  library?: Library;
  results?: SeqResult[];
  disclaimer?: string;
  analysis_time_seconds?: number;
};

const VERDICT: Record<
  SeqResult["verdict"],
  { label: string; cls: string; icon: typeof CheckCircle2 }
> = {
  species_level: {
    label: "Species-level match",
    cls: "border-emerald-400/50 text-emerald-300",
    icon: CheckCircle2,
  },
  related: {
    label: "Related species (genus-level)",
    cls: "border-sky-400/50 text-sky-300",
    icon: Info,
  },
  no_reliable_match: {
    label: "No reliable match",
    cls: "border-amber-400/50 text-amber-300",
    icon: AlertTriangle,
  },
  invalid: { label: "Invalid sequence", cls: "border-red-400/50 text-red-300", icon: XCircle },
  no_library: {
    label: "No reference library",
    cls: "border-red-400/50 text-red-300",
    icon: XCircle,
  },
};

function EdnaAnalysis() {
  const [library, setLibrary] = useState<Library | null>(null);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Analysis | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    ednaLibraryServerFn()
      .then((l) => setLibrary(l as Library))
      .catch(() => setLibrary({ online: false }));
  }, []);

  async function loadExample() {
    const res = await fetch("/samples/edna_example_all_cases.fasta");
    setText(await res.text());
    setFile(null);
  }

  async function run() {
    setBusy(true);
    setResult(null);
    const fd = new FormData();
    if (file) fd.append("file", file);
    else fd.append("sequence_text", text);
    try {
      const r = (await analyzeEdnaServerFn({ data: fd })) as Analysis;
      setResult(r);
      if (r.success && r.results?.length) {
        const first = r.results[0]!;
        recordLocalActivity({
          kind: "edna",
          at: new Date().toISOString(),
          sequences: r.results.length,
          verdict: first.verdict,
          bestMatch: first.best_match?.species ?? null,
        });
      }
    } catch (e: unknown) {
      setResult({ success: false, error: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl px-4 pb-24 pt-14 sm:pt-20">
      <PageBackdrop photo="jelly" grid />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end">
        <div>
          <h1 className="display-xl">eDNA analysis</h1>
          <p className="mt-5 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
            Paste a COI barcode in FASTA format. AquaIntel screens it against the reference library by k-mer
            overlap, then aligns the closest candidates with Smith-Waterman.
          </p>
        </div>
        <div className="flex items-center gap-3 lg:justify-end">
          <span className="grid size-11 place-items-center rounded-xl border border-ocean-cyan/40 text-ocean-cyan">
            <Dna className="size-5" />
          </span>
          <Badge variant="outline" className="border-amber-400/50 text-amber-300">
            Phase II prototype
          </Badge>
        </div>
      </div>

      {/* Library status */}
      <div className="glass mt-6 rounded-2xl p-4 text-sm">
        {!library ? (
          <span className="flex items-center gap-2 text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Checking reference library…
          </span>
        ) : library.online === false ? (
          <span className="text-red-300">{library.error || "eDNA service offline."}</span>
        ) : (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <span>
              <b>{library.reference_count}</b> reference sequences · <b>{library.species_count}</b>{" "}
              taxa
            </span>
            {library.sources &&
              Object.entries(library.sources).map(([src, n]) => (
                <Badge
                  key={src}
                  variant="outline"
                  className={
                    src === "SYNTHETIC_TEST"
                      ? "border-amber-400/50 text-amber-300"
                      : "border-emerald-400/50 text-emerald-300"
                  }
                >
                  {src === "SYNTHETIC_TEST" ? "Synthetic test set" : src}: {n}
                </Badge>
              ))}
            {library.synthetic_only && (
              <p className="basis-full text-amber-300/90">{library.note}</p>
            )}
          </div>
        )}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_1.4fr]">
        {/* Input */}
        <div className="glass rounded-[2rem] p-6">
          <h2 className="font-semibold">1. Input sequence</h2>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="ocean" size="sm" onClick={() => inputRef.current?.click()}>
              <FileUp className="size-4" /> Upload .fasta / .fa
            </Button>
            <Button variant="glass" size="sm" onClick={loadExample}>
              <FlaskConical className="size-4" /> Load example file
            </Button>
            <input
              ref={inputRef}
              type="file"
              accept=".fasta,.fa,.fna,.fas,.txt"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null;
                setFile(f);
                if (f) setText("");
              }}
            />
          </div>
          {file && (
            <p className="mt-3 text-sm">
              Selected file: <b>{file.name}</b> ({(file.size / 1024).toFixed(1)} KB)
            </p>
          )}
          <Textarea
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setFile(null);
            }}
            placeholder={
              ">sample_1 water sample, Kanyakumari\nACTTTATACCTAGTATTCGGTGCCTGAGCCGGAATAGTCGG..."
            }
            className="mt-4 h-56 font-mono text-xs"
          />
          <Button
            className="mt-4 w-full"
            variant="ocean"
            disabled={busy || (!file && !text.trim())}
            onClick={run}
          >
            {busy ? (
              <>
                <Loader2 className="size-4 animate-spin" /> Analysing…
              </>
            ) : (
              <>
                <Dna className="size-4" /> Analyse sequence(s)
              </>
            )}
          </Button>
          <div className="mt-6 space-y-2 text-xs text-muted-foreground">
            <p className="font-semibold text-foreground">How it works</p>
            <p>1. Validate FASTA (DNA letters only, ≥ 100 bp).</p>
            <p>2. Fast screening: count shared 8-letter DNA words (k-mers) with every reference.</p>
            <p>
              3. Smith-Waterman local alignment on the best candidates → % identity and coverage.
            </p>
            <p>
              4. ≥ 98% identity → species-level; 90–98% → related species; below → no reliable
              match.
            </p>
          </div>
        </div>

        {/* Results */}
        <div className="space-y-4">
          {!result && !busy && (
            <div className="glass grid h-full min-h-60 place-items-center rounded-[2rem] p-6 text-center text-muted-foreground">
              Results will appear here. Try "Load example file" to see all four outcomes.
            </div>
          )}
          {busy && (
            <div className="glass rounded-[2rem] p-6">
              <p className="flex items-center gap-2">
                <Loader2 className="size-4 animate-spin" /> Screening k-mers and aligning…
              </p>
              <Progress value={60} className="mt-4" />
            </div>
          )}
          {result && !result.success && (
            <div className="glass rounded-[2rem] border-red-500/30 p-6 text-red-200">
              <p className="flex items-center gap-2 font-semibold">
                <XCircle className="size-5" /> Could not analyse input
              </p>
              <p className="mt-2 text-sm">{result.error}</p>
            </div>
          )}
          {result?.success &&
            result.results?.map((r, i) => {
              const v = VERDICT[r.verdict];
              const Icon = v.icon;
              return (
                <div key={`${r.sequence.id}-${i}`} className="glass rounded-[2rem] p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-mono text-sm font-semibold">{r.sequence.id}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {r.sequence.description}
                      </p>
                    </div>
                    <Badge variant="outline" className={v.cls}>
                      <Icon className="mr-1 size-3.5" />
                      {v.label}
                    </Badge>
                  </div>
                  <div className="mt-4 grid grid-cols-3 gap-3 text-sm">
                    <div>
                      <p className="text-xs uppercase text-muted-foreground">Length</p>
                      <p>{r.sequence.length_bp} bp</p>
                    </div>
                    <div>
                      <p className="text-xs uppercase text-muted-foreground">GC content</p>
                      <p>{r.sequence.gc_percent}%</p>
                    </div>
                    <div>
                      <p className="text-xs uppercase text-muted-foreground">Ambiguous bases</p>
                      <p>{r.sequence.ambiguous_bases}</p>
                    </div>
                  </div>
                  <p className="mt-4 text-sm">{r.explanation}</p>
                  {r.best_match && (
                    <div className="mt-4 rounded-xl border border-white/10 p-4">
                      <p className="text-xs uppercase text-muted-foreground">Closest match</p>
                      <p className="mt-1 font-semibold italic">{r.best_match.species}</p>
                      <p className="text-xs text-muted-foreground">
                        {r.best_match.synthetic ? (
                          r.best_match.accession
                        ) : (
                          <a
                            className="underline"
                            href={`https://www.ncbi.nlm.nih.gov/nuccore/${encodeURIComponent(r.best_match.accession)}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            GenBank {r.best_match.accession}
                          </a>
                        )}{" "}
                        · {r.best_match.marker} · source:{" "}
                        {r.best_match.synthetic
                          ? "synthetic test set (not a real organism)"
                          : r.best_match.source}
                      </p>
                    </div>
                  )}
                  {r.matches.length > 0 && (
                    <div className="mt-4 overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="text-muted-foreground">
                          <tr>
                            <th className="py-1 pr-3">Reference</th>
                            <th className="pr-3">Identity</th>
                            <th className="pr-3">Coverage</th>
                            <th className="pr-3">k-mer sim.</th>
                            <th>Aligned</th>
                          </tr>
                        </thead>
                        <tbody>
                          {r.matches.map((m) => (
                            <tr key={m.accession + m.species} className="border-t border-white/5">
                              <td className="py-1.5 pr-3 italic">
                                {m.species}
                                {m.synthetic ? (
                                  <span className="ml-1 not-italic text-amber-300">
                                    (synthetic)
                                  </span>
                                ) : (
                                  <a
                                    className="ml-1 not-italic text-cyan-300 underline"
                                    href={`https://www.ncbi.nlm.nih.gov/nuccore/${encodeURIComponent(m.accession)}`}
                                    target="_blank"
                                    rel="noreferrer"
                                  >
                                    {m.accession}
                                  </a>
                                )}
                              </td>
                              <td className="pr-3 tabular-nums">{m.identity_percent}%</td>
                              <td className="pr-3 tabular-nums">{m.query_coverage_percent}%</td>
                              <td className="pr-3 tabular-nums">{m.kmer_similarity_percent}%</td>
                              <td className="tabular-nums">{m.aligned_length} bp</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {r.sequence.issues.length > 0 && r.verdict !== "invalid" && (
                    <p className="mt-3 text-xs text-amber-300/90">{r.sequence.issues.join(" ")}</p>
                  )}
                </div>
              );
            })}
          {result?.success && (
            <p className="text-xs text-muted-foreground">
              {result.method} · {result.analysis_time_seconds}s · {result.disclaimer}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
