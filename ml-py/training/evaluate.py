"""
Evaluate a trained checkpoint on the held-out TEST split (never used in training).

Uses exactly the same preprocessing as the live API (read from model_meta.json).

Reports
  * Top-1 / Top-5 accuracy, macro precision / recall / F1
  * Per-species metrics (CSV) and the most frequent confusions
  * Confidence-threshold analysis: for each threshold, how many test images are
    accepted (coverage) and how accurate the accepted ones are. Use this to pick
    FISH_CONFIDENCE_THRESHOLD from data instead of guessing.
  * Expected calibration error (ECE)

Writes <model-dir>/evaluation_report.json and per_class_metrics.csv, and (with
--write-meta) stores the summary in model_meta.json so the app can display it.

Usage:
    python training/evaluate.py --model-dir models/candidate --data dataset --write-meta
"""
from __future__ import annotations

import argparse
import csv
import json
import time
from collections import Counter
from pathlib import Path

import numpy as np
import torch
from torch.utils.data import DataLoader

from common import ML_ROOT, ManifestDataset, SpeciesImageFolder, is_species_label, macro_prf  # noqa: E402
from app.preprocessing import LEGACY_MODE, describe, eval_transform  # noqa: E402
from torchvision.models import efficientnet_b0  # type: ignore  # noqa: E402


def load(model_dir: Path, device):
    classes_map = json.loads((model_dir / "classes.json").read_text())
    classes = [classes_map[str(i)] for i in range(len(classes_map))]
    meta_path = model_dir / "model_meta.json"
    meta = json.loads(meta_path.read_text()) if meta_path.exists() else {"preprocessing": LEGACY_MODE}
    model = efficientnet_b0()
    model.classifier[1] = torch.nn.Linear(model.classifier[1].in_features, len(classes))
    state = torch.load(model_dir / "fish_model.pth", map_location=device, weights_only=True)
    if isinstance(state, dict) and "model_state_dict" in state:
        if state.get("idx_to_class") and {str(k): v for k, v in state["idx_to_class"].items()} != classes_map:
            raise SystemExit("Checkpoint class order differs from classes.json")
        meta.setdefault("temperature", state.get("temperature"))
        state = state["model_state_dict"]
    elif isinstance(state, dict) and "state_dict" in state:
        state = state["state_dict"]
    model.load_state_dict(state)
    return model.to(device).eval(), classes, meta


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model-dir", default=str(ML_ROOT / "models" / "candidate"))
    ap.add_argument("--data", default=str(ML_ROOT / "dataset"))
    ap.add_argument("--split", default="test")
    ap.add_argument("--batch-size", type=int, default=128)
    ap.add_argument("--write-meta", action="store_true")
    ap.add_argument("--manifest", default=None, help="split_manifest.json for a flat dataset/<species>/ layout")
    ap.add_argument("--workers", type=int, default=2)
    a = ap.parse_args()

    model_dir = Path(a.model_dir)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model, classes, meta = load(model_dir, device)
    mode = meta.get("preprocessing", LEGACY_MODE)
    valid_idx = [i for i, c in enumerate(classes) if is_species_label(c)]
    mask = torch.full((len(classes),), float("-inf"), device=device)
    mask[valid_idx] = 0.0

    if a.manifest:
        ds = ManifestDataset(a.data, a.manifest, a.split, classes, transform=eval_transform(mode))
    else:
        ds = SpeciesImageFolder(Path(a.data) / a.split, transform=eval_transform(mode), classes=[c for c in classes])
    loader = DataLoader(ds, batch_size=a.batch_size, shuffle=False, num_workers=a.workers)
    temperature = float(meta.get("temperature") or 1.0)
    print(f"Evaluating {model_dir} on {len(ds)} {a.split} images, {len(set(ds.targets))} species, "
          f"preprocessing: {describe(mode)}, temperature {temperature:.4f}")

    probs_all, y_all = [], []
    t0 = time.time()
    with torch.no_grad():
        for x, y in loader:
            p = torch.softmax(model(x.to(device)) / temperature + mask, dim=1)
            probs_all.append(p.cpu())
            y_all.append(y)
    secs = time.time() - t0
    probs = torch.cat(probs_all).numpy()
    y = torch.cat(y_all).numpy()
    pred = probs.argmax(1)
    conf = probs.max(1)
    top5 = np.argsort(-probs, axis=1)[:, :5]

    top1_acc = float((pred == y).mean() * 100)
    top5_acc = float((top5 == y[:, None]).any(1).mean() * 100)
    mp, mr, mf, per_class = macro_prf(y, pred, len(classes))

    # threshold analysis
    thresholds = []
    for t in [0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]:
        acc_mask = conf >= t
        cov = float(acc_mask.mean() * 100)
        acc = float((pred[acc_mask] == y[acc_mask]).mean() * 100) if acc_mask.any() else None
        thresholds.append({"threshold": t, "coverage_percent": round(cov, 2),
                           "accuracy_of_accepted_percent": round(acc, 2) if acc is not None else None})

    # expected calibration error (10 bins)
    bins = np.linspace(0, 1, 11)
    ece = 0.0
    for lo, hi in zip(bins[:-1], bins[1:]):
        m = (conf > lo) & (conf <= hi)
        if m.any():
            ece += m.mean() * abs((pred[m] == y[m]).mean() - conf[m].mean())

    confusions = Counter((classes[t], classes[p]) for t, p in zip(y, pred) if t != p).most_common(15)

    with open(model_dir / "per_class_metrics.csv", "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["species", "support", "precision", "recall", "f1"])
        for c, m in sorted(per_class.items(), key=lambda kv: kv[1]["f1"]):
            w.writerow([classes[c], m["support"], round(m["precision"], 4), round(m["recall"], 4), round(m["f1"], 4)])

    report = {
        "model_version": meta.get("model_version"),
        "split": a.split,
        "test_images": int(len(y)),
        "species_evaluated": int(len(np.unique(y))),
        "top1_accuracy_percent": round(top1_acc, 2),
        "top5_accuracy_percent": round(top5_acc, 2),
        "macro_precision_percent": round(mp * 100, 2),
        "macro_recall_percent": round(mr * 100, 2),
        "macro_f1_percent": round(mf * 100, 2),
        "expected_calibration_error": round(float(ece), 4),
        "threshold_analysis": thresholds,
        "top_confusions": [{"true": t, "predicted": p, "count": n} for (t, p), n in confusions],
        "worst_species_by_f1": [classes[c] for c, _ in sorted(per_class.items(), key=lambda kv: kv[1]["f1"])[:15]],
        "preprocessing": mode,
        "temperature": temperature,
        "device": str(device),
        "seconds": round(secs, 1),
    }
    (model_dir / "evaluation_report.json").write_text(json.dumps(report, indent=2))

    print(json.dumps({k: report[k] for k in ["top1_accuracy_percent", "top5_accuracy_percent", "macro_f1_percent",
                                             "expected_calibration_error"]}, indent=2))
    print("Threshold analysis (pick the threshold that gives the accuracy you need):")
    for t in thresholds:
        print(f"  >= {t['threshold']:.1f}: accepts {t['coverage_percent']:5.1f}% of images, "
              f"accuracy of accepted {t['accuracy_of_accepted_percent']}%")
    print(f"Saved {model_dir / 'evaluation_report.json'} and per_class_metrics.csv")

    if a.write_meta:
        meta["test_evaluation"] = {k: report[k] for k in [
            "split", "test_images", "species_evaluated", "top1_accuracy_percent", "top5_accuracy_percent",
            "macro_f1_percent", "expected_calibration_error"]}
        (model_dir / "model_meta.json").write_text(json.dumps(meta, indent=2))
        print("Summary written to model_meta.json")


if __name__ == "__main__":
    main()
