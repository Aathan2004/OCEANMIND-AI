"""
"Is there a fish in this image?" check (Phase II).

Uses the standard ImageNet-pretrained EfficientNet-B0 from torchvision as an
independent second opinion. ImageNet has 16 fish categories (tench, goldfish,
great white / tiger / hammerhead shark, electric ray, stingray, barracouta,
eel, coho, rock beauty, anemone fish, sturgeon, gar, lionfish, puffer) and some
underwater-scene categories (coral reef, scuba diver, sea anemone, snorkel).

How the API uses it (see predictor.py):
  * It NEVER overrides a confident species prediction.
  * When the species model is NOT confident:
      - fish-related probability < NON_FISH_BELOW  -> "no fish detected"
      - fish probability >= FISH_ABOVE            -> "fish detected, but not one
        of the species this model was trained on"
The ImageNet weights (~21 MB) are downloaded once by torchvision on first use
and cached. If they cannot be loaded (offline), the check is skipped and the
API reports that it is unavailable. Disable with FISH_GATE=off.
"""
from __future__ import annotations

import logging
import os
import threading
import time
from typing import Any, Dict, Optional

import torch

logger = logging.getLogger("fish_ml_service")

FISH_NAMES = ["tench", "goldfish", "great white shark", "tiger shark", "hammerhead", "electric ray", "stingray",
              "barracouta", "eel", "coho", "rock beauty", "anemone fish", "sturgeon", "gar", "lionfish", "puffer"]
AQUATIC_NAMES = ["coral reef", "scuba diver", "sea anemone", "snorkel"]
NON_FISH_BELOW = float(os.getenv("FISH_GATE_NON_FISH_BELOW", "0.10"))
FISH_ABOVE = float(os.getenv("FISH_GATE_FISH_ABOVE", "0.30"))


class FishGate:
    def __init__(self):
        self.model = None
        self.categories: list[str] = []
        self.fish_idx: list[int] = []
        self.aquatic_idx: list[int] = []
        self.status = "not_loaded"
        self.error: Optional[str] = None
        self._lock = threading.Lock()
        self._last_attempt = 0.0

    @property
    def enabled(self) -> bool:
        return os.getenv("FISH_GATE", "auto").lower() != "off"

    def load(self) -> bool:
        if not self.enabled:
            self.status = "disabled"
            return False
        if self.model is not None:
            return True
        if not self._lock.acquire(blocking=False):
            # another thread is downloading/loading the weights: never block a request
            return False
        try:
            if self.model is not None:
                return True
            if time.time() - self._last_attempt < 600 and self.status == "unavailable":
                return False
            self._last_attempt = time.time()
            self.status = "loading"
            try:
                from torchvision.models import EfficientNet_B0_Weights, efficientnet_b0  # type: ignore
                weights = EfficientNet_B0_Weights.IMAGENET1K_V1
                model = efficientnet_b0(weights=weights).eval()
                self.categories = list(weights.meta["categories"])
                self.fish_idx = [self.categories.index(n) for n in FISH_NAMES if n in self.categories]
                self.aquatic_idx = [self.categories.index(n) for n in AQUATIC_NAMES if n in self.categories]
                self.model = model
                self.status = "ready"
                self.error = None
                logger.info("Fish check (ImageNet EfficientNet-B0) ready.")
                return True
            except Exception as e:  # offline, no cache, etc.
                self.status = "unavailable"
                self.error = f"{type(e).__name__}: {e}"[:200]
                logger.warning(f"Fish check unavailable: {self.error}")
                return False
        finally:
            self._lock.release()

    def load_in_background(self) -> None:
        if self.model is None and self.enabled and not self._lock.locked():
            threading.Thread(target=self.load, daemon=True).start()

    def assess(self, tensor_224: torch.Tensor) -> Dict[str, Any]:
        """tensor_224: 1x3x224x224 ImageNet-normalised image. Never blocks on downloading weights."""
        if not self.enabled:
            return {"available": False, "status": "disabled", "error": None}
        if self.model is None:
            self.load_in_background()  # retried at most every 10 minutes
            return {"available": False, "status": self.status if self.status != "not_loaded" else "loading", "error": self.error}
        with torch.no_grad():
            p = torch.softmax(self.model(tensor_224.cpu()), dim=1)[0]
        return self.summarise(p)

    def summarise(self, p: torch.Tensor) -> Dict[str, Any]:
        fish_p = float(p[self.fish_idx].sum())
        aquatic_p = float(p[self.aquatic_idx].sum())
        top = int(p.argmax())
        best_fish = max(self.fish_idx, key=lambda i: float(p[i])) if self.fish_idx else None
        return {
            "available": True,
            "status": "ready",
            "fish_probability": round(fish_p, 4),
            "fish_or_underwater_probability": round(fish_p + aquatic_p, 4),
            "imagenet_top_label": self.categories[top],
            "imagenet_top_probability": round(float(p[top]), 4),
            "closest_imagenet_fish": self.categories[best_fish] if best_fish is not None else None,
            "verdict": classify(fish_p, fish_p + aquatic_p),
        }


def classify(fish_p: float, fish_or_aquatic_p: float) -> str:
    if fish_or_aquatic_p < NON_FISH_BELOW:
        return "no_fish"
    if fish_p >= FISH_ABOVE:
        return "fish"
    return "uncertain"


_gate: Optional[FishGate] = None


def get_fish_gate() -> FishGate:
    global _gate
    if _gate is None:
        _gate = FishGate()
    return _gate
