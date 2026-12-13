"""
eDNA Molecular Analysis — Phase II prototype
============================================

What this module does
---------------------
1. Parses and validates FASTA input (DNA only, IUPAC nucleotide codes).
2. Reports basic sequence information (length, GC content, ambiguous bases).
3. Compares each query against a local reference barcode library:
   a) fast k-mer screening (k = 8) over every reference, then
   b) Smith-Waterman local alignment on the best candidates to get
      percent identity and query coverage.
4. Classifies the best hit with commonly used barcoding heuristics
   (>= 98 % identity ~ species-level, >= 90 % ~ related / genus-level).

What it is NOT
--------------
This is a teaching / demonstration prototype. It is not a validated
molecular identification system: the reference library is small, there is
no quality filtering of reads, no taxonomic consensus, and the identity
thresholds are heuristics. Real eDNA work uses curated databases (BOLD,
NCBI GenBank), proper pipelines (e.g. QIIME2, OBITools) and lab controls.

Reference library format
------------------------
FASTA files in data/edna/references/*.fasta with headers:
    >Species name|accession|marker|source
`source` is shown to the user. Files whose source is SYNTHETIC_TEST are
software-test sequences, not real organisms, and are labelled as such.
"""

from __future__ import annotations

import os
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Optional, Tuple

IUPAC_DNA = set("ACGTURYSWKMBDHVN-")
STRICT_BASES = set("ACGT")
MAX_INPUT_BYTES = 2 * 1024 * 1024
MAX_RECORDS = 50
MIN_LENGTH = 100
MAX_ALIGN_LENGTH = 1500
K = 8

SPECIES_IDENTITY = 98.0
RELATED_IDENTITY = 90.0
MIN_COVERAGE = 60.0


class FastaError(ValueError):
    """Raised for input that is not usable FASTA DNA."""


@dataclass
class Record:
    id: str
    description: str
    sequence: str
    species: str = ""
    accession: str = ""
    marker: str = ""
    source: str = ""
    kmers: set = field(default_factory=set, repr=False)


# ---------------------------------------------------------------------------
# Parsing & validation
# ---------------------------------------------------------------------------
def parse_fasta(text: str) -> List[Record]:
    if not text or not text.strip():
        raise FastaError("The file is empty.")
    if len(text.encode("utf-8", "ignore")) > MAX_INPUT_BYTES:
        raise FastaError("File is larger than 2 MB. Please upload fewer or shorter sequences.")

    records: List[Record] = []
    header: Optional[str] = None
    chunks: List[str] = []
    lines = text.replace("\r", "").split("\n")
    if not lines[0].lstrip().startswith(">"):
        raise FastaError("Not a FASTA file: the first line must start with '>' (e.g. >sample_1).")

    def flush():
        if header is None:
            return
        seq = "".join(chunks).upper().replace(" ", "")
        rid = header.split()[0] if header.split() else f"sequence_{len(records) + 1}"
        records.append(Record(id=rid, description=header, sequence=seq))

    for line in lines:
        line = line.strip()
        if not line or line.startswith(";"):
            continue
        if line.startswith(">"):
            flush()
            header = line[1:].strip()
            chunks = []
        else:
            chunks.append(line)
    flush()

    if not records:
        raise FastaError("No sequences found.")
    if len(records) > MAX_RECORDS:
        raise FastaError(f"Too many sequences ({len(records)}). The prototype accepts up to {MAX_RECORDS}.")
    return records


def validate(record: Record) -> Dict:
    seq = record.sequence
    bad = sorted(set(seq) - IUPAC_DNA)
    length = len(seq.replace("-", ""))
    issues: List[str] = []
    if bad:
        issues.append(
            "Contains characters that are not DNA bases: " + ", ".join(bad[:10])
            + (" — this looks like a protein sequence." if set(bad) & set("EFILPQ") else "")
        )
    if length == 0:
        issues.append("Sequence is empty.")
    elif length < MIN_LENGTH:
        issues.append(f"Sequence is only {length} bp; at least {MIN_LENGTH} bp is needed for a barcode comparison.")
    seq_u = seq.replace("U", "T").replace("-", "")
    gc = sum(seq_u.count(b) for b in "GC")
    acgt = sum(seq_u.count(b) for b in "ACGT")
    ambiguous = length - acgt if not bad else 0
    if length and ambiguous / length > 0.05:
        issues.append(f"{ambiguous / length * 100:.1f}% ambiguous bases (N etc.) — results may be unreliable.")
    return {
        "id": record.id,
        "description": record.description,
        "length_bp": length,
        "gc_percent": round(gc / acgt * 100, 2) if acgt else 0.0,
        "ambiguous_bases": ambiguous,
        "is_rna": "U" in seq and "T" not in seq,
        "valid": not bad and length >= MIN_LENGTH,
        "issues": issues,
    }


# ---------------------------------------------------------------------------
# Reference library
# ---------------------------------------------------------------------------
def _kmers(seq: str, k: int = K) -> set:
    seq = seq.replace("-", "")
    return {seq[i:i + k] for i in range(len(seq) - k + 1) if set(seq[i:i + k]) <= STRICT_BASES}


def _ref_dir() -> Path:
    base = Path(os.getenv("PROJECT_ROOT", str(Path(__file__).resolve().parent.parent)))
    return Path(os.getenv("EDNA_REFERENCE_DIR", str(base / "data" / "edna" / "references")))


_LIBRARY: Optional[List[Record]] = None


def load_library(force: bool = False) -> List[Record]:
    global _LIBRARY
    if _LIBRARY is not None and not force:
        return _LIBRARY
    refs: List[Record] = []
    ref_dir = _ref_dir()
    for path in sorted(ref_dir.glob("*.fa*")):
        try:
            recs = parse_fasta(path.read_text(encoding="utf-8", errors="ignore"))
        except FastaError:
            continue
        for r in recs:
            parts = [p.strip() for p in r.description.split("|")]
            r.species = parts[0] if parts else r.id
            r.accession = parts[1] if len(parts) > 1 else ""
            r.marker = parts[2] if len(parts) > 2 else "unknown"
            r.source = parts[3] if len(parts) > 3 else path.name
            r.sequence = r.sequence.replace("U", "T")
            r.kmers = _kmers(r.sequence)
            if r.kmers:
                refs.append(r)
    _LIBRARY = refs
    return refs


def library_summary() -> Dict:
    refs = load_library()
    sources: Dict[str, int] = {}
    for r in refs:
        sources[r.source] = sources.get(r.source, 0) + 1
    synthetic_only = bool(refs) and all(r.source == "SYNTHETIC_TEST" for r in refs)
    return {
        "reference_count": len(refs),
        "species_count": len({r.species for r in refs}),
        "markers": sorted({r.marker for r in refs}),
        "sources": sources,
        "synthetic_only": synthetic_only,
        "species": sorted({r.species for r in refs})[:200],
        "note": (
            "Only the SYNTHETIC test library is loaded. These are artificial sequences for testing the "
            "software, not real organisms. Run training/fetch_coi_references.py to download real COI "
            "barcodes from NCBI GenBank."
            if synthetic_only else
            "Reference library loaded." if refs else
            "No reference library found in data/edna/references."
        ),
    }


# ---------------------------------------------------------------------------
# Alignment (Smith-Waterman, linear gap) — returns identity & coverage
# ---------------------------------------------------------------------------
def smith_waterman(q: str, r: str, match: int = 2, mismatch: int = -1, gap: int = -2) -> Dict:
    q = q[:MAX_ALIGN_LENGTH]
    r = r[:MAX_ALIGN_LENGTH]
    n, m = len(q), len(r)
    # score matrix rows kept for traceback (n*m small enough for barcodes ~650 bp)
    H = [[0] * (m + 1) for _ in range(n + 1)]
    best, bi, bj = 0, 0, 0
    for i in range(1, n + 1):
        qi = q[i - 1]
        Hi, Hp = H[i], H[i - 1]
        for j in range(1, m + 1):
            s = Hp[j - 1] + (match if qi == r[j - 1] else mismatch)
            u = Hp[j] + gap
            if u > s:
                s = u
            left = Hi[j - 1] + gap
            if left > s:
                s = left
            if s < 0:
                s = 0
            Hi[j] = s
            if s > best:
                best, bi, bj = s, i, j
    # traceback
    i, j = bi, bj
    matches = aligned = 0
    while i > 0 and j > 0 and H[i][j] > 0:
        sc = H[i][j]
        diag = H[i - 1][j - 1] + (match if q[i - 1] == r[j - 1] else mismatch)
        if sc == diag:
            aligned += 1
            if q[i - 1] == r[j - 1]:
                matches += 1
            i, j = i - 1, j - 1
        elif sc == H[i - 1][j] + gap:
            aligned += 1
            i -= 1
        else:
            aligned += 1
            j -= 1
    q_start, q_end = i, bi
    return {
        "score": best,
        "aligned_length": aligned,
        "identity_percent": round(matches / aligned * 100, 2) if aligned else 0.0,
        "query_coverage_percent": round((q_end - q_start) / n * 100, 2) if n else 0.0,
        "query_range": [q_start + 1, q_end],
        "reference_range": [j + 1, bj],
    }


def _verdict(identity: float, coverage: float) -> Tuple[str, str]:
    if coverage < MIN_COVERAGE:
        return "no_reliable_match", "Too little of the sequence aligns to any reference."
    if identity >= SPECIES_IDENTITY:
        return "species_level", f">= {SPECIES_IDENTITY:.0f}% identity: consistent with the same species (barcoding heuristic)."
    if identity >= RELATED_IDENTITY:
        return "related", f"{RELATED_IDENTITY:.0f}–{SPECIES_IDENTITY:.0f}% identity: likely a related species / same genus, not a species-level match."
    return "no_reliable_match", f"< {RELATED_IDENTITY:.0f}% identity: no reliable match in this reference library."


def analyze_text(text: str, top_n: int = 3) -> Dict:
    records = parse_fasta(text)
    library = load_library()
    results = []
    for rec in records:
        info = validate(rec)
        entry: Dict = {"sequence": info, "matches": [], "best_match": None}
        if not info["valid"]:
            entry["verdict"] = "invalid"
            entry["explanation"] = " ".join(info["issues"]) or "Invalid sequence."
            results.append(entry)
            continue
        if not library:
            entry["verdict"] = "no_library"
            entry["explanation"] = "No reference library is loaded."
            results.append(entry)
            continue
        q = rec.sequence.replace("U", "T").replace("-", "")
        qk = _kmers(q)
        screened = []
        for ref in library:
            shared = len(qk & ref.kmers)
            containment = shared / len(qk) if qk else 0.0
            screened.append((containment, ref))
        screened.sort(key=lambda t: t[0], reverse=True)
        candidates = [t for t in screened[: max(top_n, 3)] if t[0] > 0]
        for containment, ref in candidates:
            aln = smith_waterman(q, ref.sequence)
            entry["matches"].append({
                "species": ref.species,
                "accession": ref.accession,
                "marker": ref.marker,
                "source": ref.source,
                "synthetic": ref.source == "SYNTHETIC_TEST",
                "kmer_similarity_percent": round(containment * 100, 2),
                **aln,
            })
        entry["matches"].sort(key=lambda mm: (mm["identity_percent"] * min(mm["query_coverage_percent"], 100)), reverse=True)
        entry["matches"] = entry["matches"][:top_n]
        if entry["matches"]:
            best = entry["matches"][0]
            verdict, why = _verdict(best["identity_percent"], best["query_coverage_percent"])
            entry["verdict"] = verdict
            entry["explanation"] = why
            entry["best_match"] = best if verdict != "no_reliable_match" else None
        else:
            entry["verdict"] = "no_reliable_match"
            entry["explanation"] = "No shared 8-mers with any reference sequence."
        results.append(entry)

    return {
        "success": True,
        "method": f"k-mer screening (k={K}) + Smith-Waterman local alignment",
        "thresholds": {"species_level_identity": SPECIES_IDENTITY, "related_identity": RELATED_IDENTITY,
                       "min_query_coverage": MIN_COVERAGE},
        "library": library_summary(),
        "results": results,
        "disclaimer": ("Prototype for demonstration: a similarity search against a small local reference "
                       "library. It is not a validated molecular identification and must not be used for "
                       "regulatory or scientific species confirmation."),
    }
