"""
Promote an evaluated candidate model to the live model used by the API.

Refuses to promote a model that has not been evaluated on the test split,
backs up the current live model, then copies fish_model.pth, classes.json,
model_meta.json, training_history.json and evaluation_report.json into models/.
Also refreshes the class list used by Marine AI (src/data/model-classes.json).

Usage:
    python training/promote_model.py models/candidate
"""
import json
import shutil
import sys
import time
from pathlib import Path

ML_ROOT = Path(__file__).resolve().parent.parent
LIVE = ML_ROOT / "models"
FILES = ["fish_model.pth", "classes.json", "model_meta.json", "training_history.json",
         "evaluation_report.json", "per_class_metrics.csv"]


def main():
    if len(sys.argv) < 2:
        raise SystemExit("Usage: python training/promote_model.py <candidate_dir> [--force]")
    cand = Path(sys.argv[1])
    meta = json.loads((cand / "model_meta.json").read_text())
    if not meta.get("test_evaluation") and "--force" not in sys.argv:
        raise SystemExit("Candidate has no test evaluation. Run: python training/evaluate.py --model-dir "
                         f"{cand} --write-meta   (or pass --force)")
    backup = LIVE / "backups" / time.strftime("%Y%m%d-%H%M%S")
    backup.mkdir(parents=True, exist_ok=True)
    for f in FILES:
        if (LIVE / f).exists():
            shutil.copy2(LIVE / f, backup / f)
    for f in FILES:
        if (cand / f).exists():
            shutil.copy2(cand / f, LIVE / f)
    web_classes = ML_ROOT.parent / "src" / "data" / "model-classes.json"
    if web_classes.parent.exists():
        shutil.copy2(LIVE / "classes.json", web_classes)
    print(f"Promoted {meta.get('model_version')} to {LIVE} (previous model backed up to {backup}).")
    print("Restart the API: uvicorn app.main:app --port 8000")


if __name__ == "__main__":
    main()
