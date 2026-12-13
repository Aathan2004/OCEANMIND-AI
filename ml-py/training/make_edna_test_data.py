"""
Create the SYNTHETIC eDNA test library and example query files.

These sequences are random, artificial DNA generated with a fixed seed. They
are NOT real organisms and are labelled SYNTHETIC_TEST everywhere. They exist
only so the eDNA pipeline can be tested and demonstrated offline.

For real barcodes run:  python training/fetch_coi_references.py

Usage:  python training/make_edna_test_data.py
"""
import random
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REF = ROOT / "data" / "edna" / "references" / "synthetic_test_set.fasta"
EX = ROOT / "data" / "edna" / "examples"

rng = random.Random(2026)


def rand_seq(n):
    return "".join(rng.choice("ACGT") for _ in range(n))


def mutate(seq, rate):
    out = []
    for b in seq:
        out.append(rng.choice([c for c in "ACGT" if c != b]) if rng.random() < rate else b)
    return "".join(out)


def wrap(s, w=70):
    return "\n".join(s[i:i + w] for i in range(0, len(s), w))


def main():
    REF.parent.mkdir(parents=True, exist_ok=True)
    EX.mkdir(parents=True, exist_ok=True)
    refs = {f"SYNTHETIC-TEST-{c}": rand_seq(650) for c in "ABCDEF"}
    with REF.open("w") as f:
        for name, s in refs.items():
            f.write(f">{name} (artificial sequence, not a real species)|SYN-{name[-1]}|COI-like|SYNTHETIC_TEST\n{wrap(s)}\n")

    examples = {
        "example_species_level_match.fasta": (
            "query_1 simulated from SYNTHETIC-TEST-A with 1% random mutations",
            mutate(refs["SYNTHETIC-TEST-A"], 0.01)[20:620]),
        "example_related_match.fasta": (
            "query_2 simulated from SYNTHETIC-TEST-C with 6% random mutations",
            mutate(refs["SYNTHETIC-TEST-C"], 0.06)),
        "example_no_match.fasta": ("query_3 random sequence, not in the library", rand_seq(600)),
        "example_invalid_protein.fasta": (
            "not_dna this is a protein sequence and must be rejected",
            "MTHQTHAYHMVNPSPWPLTGALSALLMTSGLAMWFHFHSMTLLMLGLLTNTLTMYQWWRDVTRESTYQGHHTPPVQKGLRYGMILFI"),
    }
    for fname, (hdr, s) in examples.items():
        (EX / fname).write_text(f">{hdr}\n{wrap(s)}\n")
    multi = "".join((EX / f).read_text() for f in examples)
    (EX / "example_all_cases.fasta").write_text(multi)
    print(f"Wrote {REF} and {len(examples) + 1} example files in {EX}")


if __name__ == "__main__":
    main()
