"""Helpers shared by train.py, evaluate.py and promote_model.py."""
from __future__ import annotations

import os
import random
import re
import sys
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
import torch
from torchvision import datasets  # type: ignore

ML_ROOT = Path(__file__).resolve().parent.parent
if str(ML_ROOT) not in sys.path:
    sys.path.insert(0, str(ML_ROOT))

SPECIES_RE = re.compile(r"^[A-Z][a-z]+_[A-Za-z]+(_[A-Za-z]+)*$")


def is_species_label(name: str) -> bool:
    """Dataset folders like 'A73EGS-P' are not species and are excluded from training."""
    return bool(SPECIES_RE.match(name))


class SpeciesImageFolder(datasets.ImageFolder):
    """ImageFolder that skips non-species folders and can reuse a fixed class list."""

    def __init__(self, root, transform=None, classes: List[str] | None = None):
        self._fixed = classes
        super().__init__(root, transform=transform)

    def find_classes(self, directory: str) -> Tuple[List[str], Dict[str, int]]:
        if self._fixed is not None:
            present = {d.name for d in os.scandir(directory) if d.is_dir()}
            classes = [c for c in self._fixed if c in present]
            return classes, {c: self._fixed.index(c) for c in classes}
        classes = sorted(d.name for d in os.scandir(directory) if d.is_dir() and is_species_label(d.name))
        if not classes:
            raise FileNotFoundError(f"No species folders found in {directory}")
        return classes, {c: i for i, c in enumerate(classes)}


def seed_everything(seed: int) -> None:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    torch.cuda.manual_seed_all(seed)


def macro_prf(y_true: np.ndarray, y_pred: np.ndarray, num_classes: int):
    """Macro precision / recall / F1 over classes present in y_true (no sklearn needed)."""
    present = np.unique(y_true)
    p_list, r_list, f_list, per_class = [], [], [], {}
    for c in present:
        tp = int(np.sum((y_pred == c) & (y_true == c)))
        fp = int(np.sum((y_pred == c) & (y_true != c)))
        fn = int(np.sum((y_pred != c) & (y_true == c)))
        p = tp / (tp + fp) if tp + fp else 0.0
        r = tp / (tp + fn) if tp + fn else 0.0
        f = 2 * p * r / (p + r) if p + r else 0.0
        p_list.append(p)
        r_list.append(r)
        f_list.append(f)
        per_class[int(c)] = {"precision": p, "recall": r, "f1": f, "support": tp + fn}
    return float(np.mean(p_list)), float(np.mean(r_list)), float(np.mean(f_list)), per_class


class ManifestDataset(torch.utils.data.Dataset):
    """Images listed in a split_manifest.json ({"splits": {species: {"test": [relpaths]}}})."""

    def __init__(self, data_root, manifest_path, split, classes, transform=None):
        import json
        from PIL import Image
        self._Image = Image
        splits = json.loads(Path(manifest_path).read_text())["splits"]
        idx = {c: i for i, c in enumerate(classes)}
        self.samples = [(Path(data_root) / p, idx[sp]) for sp, parts in splits.items() if sp in idx
                        for p in parts.get(split, [])]
        self.targets = [t for _, t in self.samples]
        self.transform = transform

    def __len__(self):
        return len(self.samples)

    def __getitem__(self, i):
        path, target = self.samples[i]
        img = self._Image.open(path)
        from PIL import ImageOps
        img = ImageOps.exif_transpose(img).convert("RGB")
        return (self.transform(img) if self.transform else img), target
