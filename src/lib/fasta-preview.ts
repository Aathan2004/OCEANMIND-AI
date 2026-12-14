/**
 * Client-side FASTA preview. Mirrors the server's parsing rules (ml-py/app/edna.py) so visitors
 * see problems while typing; the server's validation is still the one that decides.
 */
export const IUPAC_DNA = new Set("ACGTURYSWKMBDHVN-".split(""));
export const MIN_LENGTH = 100;
export const MAX_RECORDS = 50;
export const MAX_BYTES = 2 * 1024 * 1024;
export const K = 8;

export interface PreviewRecord {
  id: string;
  description: string;
  sequence: string;
  length: number;
  counts: { A: number; C: number; G: number; T: number; other: number };
  gc: number | null;
  invalidChars: string[];
  looksProtein: boolean;
  tooShort: boolean;
  ok: boolean;
  distinctKmers: number;
}

export interface Preview {
  error: string | null;
  records: PreviewRecord[];
  bytes: number;
}

export function previewFasta(text: string): Preview {
  const bytes = new TextEncoder().encode(text).length;
  if (!text.trim()) return { error: null, records: [], bytes };
  if (bytes > MAX_BYTES) return { error: "Larger than 2 MB. Use fewer or shorter sequences.", records: [], bytes };
  const lines = text.replace(/\r/g, "").split("\n");
  if (!lines[0]!.trimStart().startsWith(">"))
    return { error: "Not FASTA yet: the first line must start with '>' (for example >sample_1).", records: [], bytes };
  const out: PreviewRecord[] = [];
  let header: string | null = null;
  let chunks: string[] = [];
  const flush = () => {
    if (header === null) return;
    const seq = chunks.join("").toUpperCase().replace(/ /g, "");
    out.push(describe(header.split(/\s+/)[0] || `sequence_${out.length + 1}`, header, seq));
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith(";")) continue;
    if (line.startsWith(">")) {
      flush();
      header = line.slice(1).trim();
      chunks = [];
    } else chunks.push(line);
  }
  flush();
  if (!out.length) return { error: "No sequences found.", records: [], bytes };
  if (out.length > MAX_RECORDS) return { error: `${out.length} sequences; the limit is ${MAX_RECORDS}.`, records: out.slice(0, MAX_RECORDS), bytes };
  return { error: null, records: out, bytes };
}

function describe(id: string, description: string, seq: string): PreviewRecord {
  const bad = [...new Set(seq.split("").filter((c) => !IUPAC_DNA.has(c)))].sort();
  const clean = seq.replace(/-/g, "").replace(/U/g, "T");
  const counts = { A: 0, C: 0, G: 0, T: 0, other: 0 };
  for (const c of clean) {
    if (c === "A" || c === "C" || c === "G" || c === "T") counts[c]++;
    else counts.other++;
  }
  const acgt = counts.A + counts.C + counts.G + counts.T;
  const kmers = new Set<string>();
  if (!bad.length) for (let i = 0; i + K <= clean.length; i++) kmers.add(clean.slice(i, i + K));
  return {
    id,
    description,
    sequence: seq,
    length: clean.length,
    counts,
    gc: acgt ? ((counts.G + counts.C) / acgt) * 100 : null,
    invalidChars: bad,
    looksProtein: bad.some((c) => "EFILPQ".includes(c)),
    tooShort: clean.length < MIN_LENGTH,
    ok: !bad.length && clean.length >= MIN_LENGTH,
    distinctKmers: kmers.size,
  };
}
