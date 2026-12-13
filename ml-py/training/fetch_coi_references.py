"""
Download REAL COI barcode reference sequences from NCBI GenBank.

Run this on a computer with internet access (it uses the free NCBI
E-utilities API; no key needed for small requests):

    python training/fetch_coi_references.py                 # default species list
    python training/fetch_coi_references.py --per-species 3
    python training/fetch_coi_references.py --species "Rastrelliger kanagurta" "Thunnus albacares"
    python training/fetch_coi_references.py --from-classes 40   # first 40 species in models/classes.json

Output:
    data/edna/references/ncbi_coi.fasta        (header: >Species|Accession|COI|NCBI GenBank)
    data/edna/examples/real_query_<species>.fasta
        a query made from one downloaded barcode with 1% simulated sequencing errors,
        so you can demonstrate a species-level match on real data.

Please respect NCBI usage rules (max 3 requests/second without an API key).
"""
import argparse
import json
import random
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "edna" / "references" / "ncbi_coi.fasta"
EX = ROOT / "data" / "edna" / "examples"
EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils"

DEFAULT_SPECIES = [
    "Rastrelliger kanagurta", "Sardinella longiceps", "Thunnus albacares", "Katsuwonus pelamis",
    "Scomberomorus commerson", "Lutjanus argentimaculatus", "Epinephelus coioides", "Lates calcarifer",
    "Chanos chanos", "Mugil cephalus", "Euthynnus affinis", "Pampus argenteus",
    "Carcharhinus falciformis", "Coryphaena hippurus", "Sphyraena barracuda", "Caranx ignobilis",
]


def get(url, params, retries=3):
    q = url + "?" + urllib.parse.urlencode(params)
    for attempt in range(retries):
        try:
            with urllib.request.urlopen(q, timeout=30) as r:
                return r.read().decode("utf-8", "ignore")
        except Exception as e:  # network hiccup / rate limit
            if attempt == retries - 1:
                raise
            time.sleep(1.5 * (attempt + 1))


def fetch_species(species, per_species):
    term = f'"{species}"[Organism] AND (COI[Gene] OR COX1[Gene] OR CO1[Gene]) AND 500:800[SLEN]'
    ids = json.loads(get(f"{EUTILS}/esearch.fcgi", {"db": "nuccore", "term": term, "retmax": per_species,
                                                     "retmode": "json"}))["esearchresult"]["idlist"]
    time.sleep(0.4)
    if not ids:
        return []
    fasta = get(f"{EUTILS}/efetch.fcgi", {"db": "nuccore", "id": ",".join(ids), "rettype": "fasta",
                                          "retmode": "text"})
    time.sleep(0.4)
    out = []
    for block in fasta.strip().split(">")[1:]:
        lines = block.strip().split("\n")
        acc = lines[0].split()[0]
        seq = re.sub(r"[^ACGTUNRYSWKMBDHV]", "", "".join(lines[1:]).upper())
        if len(seq) >= 400:
            out.append((acc, seq))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--species", nargs="*")
    ap.add_argument("--from-classes", type=int, default=0)
    ap.add_argument("--per-species", type=int, default=2)
    a = ap.parse_args()

    species = a.species or list(DEFAULT_SPECIES)
    if a.from_classes:
        classes = json.loads((ROOT / "models" / "classes.json").read_text())
        names = [v.replace("_", " ").capitalize() for v in classes.values()
                 if re.fullmatch(r"[A-Z][a-z]+_[A-Za-z]+", v)]
        species = names[: a.from_classes]

    OUT.parent.mkdir(parents=True, exist_ok=True)
    EX.mkdir(parents=True, exist_ok=True)
    total, made_example = 0, 0
    with OUT.open("w") as f:
        for sp in species:
            try:
                recs = fetch_species(sp, a.per_species)
            except Exception as e:
                print(f"  ! {sp}: {e}")
                continue
            print(f"  {sp}: {len(recs)} sequence(s)")
            for acc, seq in recs:
                f.write(f">{sp}|{acc}|COI|NCBI GenBank\n")
                f.write("\n".join(seq[i:i + 70] for i in range(0, len(seq), 70)) + "\n")
                total += 1
            if recs and made_example < 3:
                rng = random.Random(made_example)
                acc, seq = recs[0]
                q = "".join(rng.choice([c for c in "ACGT" if c != b]) if b in "ACGT" and rng.random() < 0.01 else b
                            for b in seq)
                slug = sp.lower().replace(" ", "_")
                (EX / f"real_query_{slug}.fasta").write_text(
                    f">query_from_{acc} real {sp} COI barcode with 1% simulated sequencing errors\n"
                    + "\n".join(q[i:i + 70] for i in range(0, len(q), 70)) + "\n")
                made_example += 1
    print(f"\nSaved {total} real COI reference sequences to {OUT}")
    if total == 0:
        print("Nothing downloaded — check your internet connection.", file=sys.stderr)
        sys.exit(1)
    print("Restart the FastAPI service (or call POST /edna/reload) to load them.")


if __name__ == "__main__":
    main()
