"""
Real-world ("field") test suite for the live fish identification pipeline.

Unlike evaluate.py (held-out dataset split), this runs the FULL API pipeline
(quality check -> fish check -> EfficientNet-B0 -> threshold) on photos you
collect yourself, organised like this:

field_tests/
  supported/<Genus_species>/*.jpg     species the model was trained on
                                      (folder name must match models/classes.json,
                                       e.g. Thunnus_Albacares, Lutjanus_Bohar)
  unseen/<any_name>/*.jpg             fish NOT in the model (clownfish, angelfish,
                                      butterflyfish, common carp ...)
  non_fish/*.jpg                      no fish at all (people, cars, food, landscapes)

Scoring (what "correct" means for each group):
  supported : correct = accepted AND top-1 is the right species
              rejected = refused to answer (safe, but a miss)
              incorrect = accepted with the WRONG species (the dangerous case)
  unseen    : correct = rejected (any reason); incorrect = accepted as some species
  non_fish  : correct = rejected; best = rejected as "not_a_fish"
With --degrade, each supported image is also tested blurred and darkened
(blur/low-light robustness); for those, rejection counts as safe.

Writes field_test_report.json and field_test_report.md.

Usage:
    python training/evaluate_field_images.py field_tests
    python training/evaluate_field_images.py field_tests --degrade
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from collections import defaultdict
from pathlib import Path

from PIL import Image, ImageEnhance, ImageFilter

ML_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ML_ROOT))
from app.predictor import get_predictor  # noqa: E402

EXTS = {".jpg", ".jpeg", ".png", ".webp"}


def images(folder: Path):
    return sorted(p for p in folder.rglob("*") if p.suffix.lower() in EXTS)


def norm(name: str) -> str:
    return name.lower().replace(" ", "_")


def run_one(pred, img: Image.Image, group: str, expected: str | None):
    r = pred.predict(img, top_k=5)
    if not r.get("success"):
        return {"outcome": "error", "detail": r.get("error")}
    top = [t["name"] for t in r.get("top_predictions", [])]
    accepted = bool(r.get("identified"))
    predicted = r["prediction"]["name"] if accepted else None
    conf = r["prediction"]["confidence"] if accepted else (r.get("top_candidate") or {}).get("confidence")
    out = {
        "accepted": accepted,
        "predicted": predicted,
        "confidence": conf,
        "rejection_reason": r.get("rejection_reason"),
        "top5": top,
        "fish_check": (r.get("fish_check") or {}).get("verdict"),
    }
    if group == "supported":
        if accepted:
            out["outcome"] = "correct" if norm(predicted) == norm(expected) else "incorrect"
        else:
            out["outcome"] = "rejected"
        out["top5_hit"] = norm(expected) in [norm(t) for t in top]
    else:  # unseen / non_fish / degraded-unsafe
        out["outcome"] = "correct" if not accepted else "incorrect"
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("root", help="field_tests folder")
    ap.add_argument("--degrade", action="store_true", help="also test blurred and darkened copies")
    a = ap.parse_args()
    root = Path(a.root)
    pred = get_predictor()
    known = {norm(v) for v in pred.classes_map.values()}
    rows = []
    t0 = time.time()

    for sp_dir in sorted((root / "supported").glob("*")) if (root / "supported").exists() else []:
        if not sp_dir.is_dir():
            continue
        if norm(sp_dir.name) not in known:
            print(f"! supported/{sp_dir.name} is not a model class name — move it to unseen/ or rename it.")
            continue
        for f in images(sp_dir):
            img = Image.open(f).convert("RGB")
            rows.append({"file": str(f.relative_to(root)), "group": "supported", "expected": sp_dir.name,
                         **run_one(pred, img, "supported", sp_dir.name)})
            if a.degrade:
                blurred = img.filter(ImageFilter.GaussianBlur(radius=max(2, img.width // 150)))
                dark = ImageEnhance.Brightness(img).enhance(0.25)
                for kind, im in [("blurred", blurred), ("low_light", dark)]:
                    r = run_one(pred, im, "supported", sp_dir.name)
                    if r["outcome"] == "rejected":
                        r["outcome"] = "safe_rejection"
                    rows.append({"file": f"{f.relative_to(root)} [{kind}]", "group": f"degraded_{kind}",
                                 "expected": sp_dir.name, **r})
    for group in ["unseen", "non_fish"]:
        g = root / group
        if g.exists():
            for f in images(g):
                rows.append({"file": str(f.relative_to(root)), "group": group, "expected": f.parent.name if group == "unseen" else None,
                             **run_one(pred, Image.open(f).convert("RGB"), group, None)})

    if not rows:
        raise SystemExit(f"No images found under {root}. See the docstring for the folder layout.")

    summary = defaultdict(lambda: defaultdict(int))
    for r in rows:
        summary[r["group"]][r["outcome"]] += 1
        summary[r["group"]]["total"] += 1
        if r.get("top5_hit"):
            summary[r["group"]]["top5_hit"] += 1
        if r.get("rejection_reason") == "not_a_fish":
            summary[r["group"]]["rejected_as_not_a_fish"] += 1
    s = {g: dict(v) for g, v in summary.items()}
    sup = s.get("supported", {})
    headline = {}
    if sup:
        n = sup["total"]
        acc = sup.get("correct", 0)
        headline = {
            "supported_images": n,
            "top1_accuracy_all_percent": round(acc / n * 100, 1),
            "top5_hit_percent": round(sup.get("top5_hit", 0) / n * 100, 1),
            "accepted_percent": round((acc + sup.get("incorrect", 0)) / n * 100, 1),
            "precision_of_accepted_percent": round(acc / max(1, acc + sup.get("incorrect", 0)) * 100, 1),
        }
    for g in ["unseen", "non_fish"]:
        if g in s:
            headline[f"{g}_correctly_rejected_percent"] = round(s[g].get("correct", 0) / s[g]["total"] * 100, 1)

    meta = pred.info()
    report = {"model_version": meta["model_version"], "preprocessing": meta["preprocessing"],
              "headline": headline, "by_group": s, "results": rows, "seconds": round(time.time() - t0, 1)}
    (root / "field_test_report.json").write_text(json.dumps(report, indent=2))

    md = [f"# Field test report — model {meta['model_version']}", "",
          f"Preprocessing: {meta['preprocessing']}  ", f"Images tested: {len(rows)}", "", "## Headline", ""]
    md += [f"- **{k.replace('_', ' ')}**: {v}" for k, v in headline.items()]
    md += ["", "## By group", "", "| Group | Total | Correct | Incorrect | Rejected | Safe rejection |", "|---|---|---|---|---|---|"]
    for g, v in s.items():
        md.append(f"| {g} | {v.get('total', 0)} | {v.get('correct', 0)} | {v.get('incorrect', 0)} | {v.get('rejected', 0)} | {v.get('safe_rejection', 0)} |")
    md += ["", "## Every image", "", "| File | Group | Expected | Outcome | Predicted | Confidence | Reason |", "|---|---|---|---|---|---|---|"]
    for r in rows:
        c = r.get("confidence")
        md.append(f"| {r['file']} | {r['group']} | {r.get('expected') or ''} | {r['outcome']} | {r.get('predicted') or ''} | "
                  f"{'' if c is None else f'{c * 100:.1f}%'} | {r.get('rejection_reason') or ''} |")
    (root / "field_test_report.md").write_text("\n".join(md) + "\n")
    print("\n".join(md[:20]))
    print(f"\nFull report: {root / 'field_test_report.md'}")


if __name__ == "__main__":
    main()
