"""
Fish Predictor Engine
Step 13 & Step 14 Implementation

Loads trained EfficientNet-B0 PyTorch model (models/fish_model.pth) and
class mapping (models/classes.json) to perform fish species prediction
with confidence threshold enforcement.
"""

import os
import sys
import json
import io
from pathlib import Path
from typing import Union, Dict, Any, List

import base64
import math

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
from PIL import Image, ImageOps, UnidentifiedImageError
from torchvision import transforms  # type: ignore
from torchvision.models import efficientnet_b0  # type: ignore

from app.fish_gate import get_fish_gate
from app.preprocessing import LEGACY_MODE, describe, eval_transform, geometry_transform

def get_project_paths():
    script_dir = Path(__file__).resolve().parent
    base_dir = Path(os.getenv("PROJECT_ROOT", str(script_dir.parent)))
    models_dir = Path(os.getenv("MODELS_DIR", str(base_dir / "models")))
    return base_dir, models_dir

class FishPredictor:
    def __init__(self):
        self.base_dir, self.models_dir = get_project_paths()
        self.model_path = self.models_dir / "fish_model.pth"
        self.classes_path = self.models_dir / "classes.json"
        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        
        self.model = None
        self.classes_map: Dict[str, str] = {}
        self.num_classes = 0

        # Phase II: preprocessing + version come from models/model_meta.json so
        # inference always matches how the checkpoint was trained.
        self.meta = self._load_meta()
        self.preprocessing = self.meta.get("preprocessing", LEGACY_MODE)
        self.transform = eval_transform(self.preprocessing)
        self.imagenet_transform = eval_transform(LEGACY_MODE)  # standard ImageNet framing for the fish check
        self.geometry = geometry_transform(self.preprocessing)

        self.load_model()

    def _load_meta(self) -> Dict[str, Any]:
        meta_path = self.models_dir / "model_meta.json"
        if meta_path.exists():
            try:
                return json.loads(meta_path.read_text(encoding="utf-8"))
            except Exception:
                pass
        return {"model_version": "unknown", "preprocessing": LEGACY_MODE}

    def info(self) -> Dict[str, Any]:
        valid = self.num_classes - len(self.invalid_class_indices)
        return {
            "model_version": self.meta.get("model_version", "unknown"),
            "architecture": self.meta.get("architecture", "efficientnet_b0"),
            "preprocessing": describe(self.preprocessing),
            "output_classes": self.num_classes,
            "supported_species": valid,
            "training": self.meta.get("training"),
            "test_evaluation": self.meta.get("test_evaluation"),
        }

    def load_model(self):
        """Load class mapping and trained model state dict."""
        if not self.classes_path.exists():
            raise FileNotFoundError(f"Classes mapping file missing at {self.classes_path}")
        
        with open(self.classes_path, 'r', encoding='utf-8') as f:
            self.classes_map = json.load(f)
        self.num_classes = len(self.classes_map)
        # Phase II: some dataset folders are not species (e.g. "A73EGS-P").
        # They stay in the weights (the model was trained with them) but are
        # masked at inference so they can never be returned as a prediction.
        import re
        excluded = set(getattr(self, "meta", {}).get("excluded_labels", []))
        self.invalid_class_indices = sorted(
            int(k) for k, v in self.classes_map.items()
            if v in excluded or not re.fullmatch(r"[A-Z][a-z]+_[A-Za-z]+(_[A-Za-z]+)*", v)
        )

        if not self.model_path.exists():
            raise FileNotFoundError(f"Model file missing at {self.model_path}")

        # Initialize EfficientNet-B0 architecture
        self.model = efficientnet_b0()
        num_features = self.model.classifier[1].in_features
        num_classes = len(self.classes_map)
        self.model.classifier[1] = nn.Linear(num_features, num_classes)

        # Ensure strict mapping consistency
        if self.model.classifier[1].out_features != len(self.classes_map):
            raise RuntimeError(f"Model/class mapping mismatch: model outputs {self.model.classifier[1].out_features}, but classes mapping has {len(self.classes_map)}")

        state = torch.load(self.model_path, map_location=self.device, weights_only=True)
        if isinstance(state, dict) and "model_state_dict" in state:  # self-describing checkpoint (format 2)
            ckpt_classes = state.get("idx_to_class")
            if ckpt_classes and {str(k): v for k, v in ckpt_classes.items()} != self.classes_map:
                raise RuntimeError("Checkpoint class order differs from classes.json - refusing to predict with mismatched labels")
            if state.get("temperature") and not self.meta.get("temperature"):
                self.meta["temperature"] = float(state["temperature"])
            state = state["model_state_dict"]
        elif isinstance(state, dict) and "state_dict" in state:  # train.py v2 checkpoints
            state = state["state_dict"]
        self.model.load_state_dict(state)
        # temperature scaling (calibration): softmax(logits / T)
        self.temperature = float(self.meta.get("temperature") or 1.0)
        self.model = self.model.to(self.device)
        self.model.eval()

    def _prepare_image(self, image_input: Union[str, Path, bytes, Image.Image]) -> Image.Image:
        """Convert input path, bytes, or PIL image safely to RGB PIL Image."""
        if isinstance(image_input, (str, Path)):
            img_path = Path(image_input)
            if not img_path.exists():
                raise FileNotFoundError(f"Image file not found at {img_path}")
            img = Image.open(img_path)
        elif isinstance(image_input, bytes):
            img = Image.open(io.BytesIO(image_input))
        elif isinstance(image_input, Image.Image):
            img = image_input
        else:
            raise ValueError("Unsupported image input format. Expected file path, bytes, or PIL Image.")

        # Apply the EXIF orientation tag: phone photos are often stored sideways and
        # PIL does not rotate them on load (fix from Aathan2004/OCEANMIND-AI dc8c0d7).
        img = ImageOps.exif_transpose(img)
        # Always convert to RGB (handles RGBA, Grayscale, etc.)
        img = img.convert("RGB")

        return img

    # ------------------------------------------------------------------
    # Phase II: image quality checks (run before the model)
    # ------------------------------------------------------------------
    @staticmethod
    def assess_quality(image: Image.Image) -> Dict[str, Any]:
        """Cheap checks that catch images the model should not be trusted on.

        Returns metrics plus a list of human-readable issues. `blocking` is True
        when the image is unusable (too small / blank), in which case the model
        is not run at all.
        """
        w, h = image.size
        gray = np.asarray(image.convert("L").resize((256, 256)), dtype=np.float32)
        brightness = float(gray.mean())
        contrast = float(gray.std())
        # Variance of a 3x3 Laplacian = standard sharpness/blur measure
        lap = (gray[1:-1, :-2] + gray[1:-1, 2:] + gray[:-2, 1:-1] + gray[2:, 1:-1]
               - 4.0 * gray[1:-1, 1:-1])
        sharpness = float(lap.var())

        issues: List[str] = []
        blocking = False
        if min(w, h) < 64:
            issues.append(f"Image is too small ({w}x{h}px); at least 64px on each side is needed.")
            blocking = True
        if contrast < 8:
            issues.append("Image is almost blank (no visible detail).")
            blocking = True
        if brightness < 25:
            issues.append("Image is very dark.")
        elif brightness > 235:
            issues.append("Image is over-exposed.")
        if sharpness < 30:
            issues.append("Image looks blurry.")
        return {
            "width": w, "height": h,
            "brightness": round(brightness, 1),
            "contrast": round(contrast, 1),
            "sharpness": round(sharpness, 1),
            "issues": issues,
            "blocking": blocking,
        }

    # ------------------------------------------------------------------
    # Phase II: Grad-CAM (Selvaraju et al., 2017) on the last conv block
    # ------------------------------------------------------------------
    def _gradcam(self, tensor_img: torch.Tensor, class_idx: int) -> np.ndarray:
        """Return a 224x224 Grad-CAM map in [0, 1] for `class_idx`."""
        assert self.model is not None
        target_layer = self.model.features[-1]  # 1280 x 7 x 7 for B0
        store: Dict[str, torch.Tensor] = {}

        def fwd_hook(_m, _inp, out):
            store["act"] = out
            out.register_hook(lambda g: store.__setitem__("grad", g))

        handle = target_layer.register_forward_hook(fwd_hook)
        try:
            self.model.zero_grad(set_to_none=True)
            with torch.enable_grad():
                x = tensor_img.clone().requires_grad_(True)
                logits = self.model(x)
                logits[0, class_idx].backward()
        finally:
            handle.remove()

        act = store["act"].detach()[0]            # C x h x w
        grad = store["grad"].detach()[0]          # C x h x w
        weights = grad.mean(dim=(1, 2))           # global-average-pooled gradients
        cam = torch.relu((weights[:, None, None] * act).sum(dim=0))
        cam = F.interpolate(cam[None, None], size=(224, 224), mode="bilinear", align_corners=False)[0, 0]
        cam = cam - cam.min()
        if float(cam.max()) > 0:
            cam = cam / cam.max()
        return cam.cpu().numpy()

    @staticmethod
    def _jet(v: np.ndarray) -> np.ndarray:
        """Map values in [0,1] to an RGB 'jet' colour map (uint8)."""
        r = np.clip(1.5 - np.abs(4 * v - 3), 0, 1)
        g = np.clip(1.5 - np.abs(4 * v - 2), 0, 1)
        b = np.clip(1.5 - np.abs(4 * v - 1), 0, 1)
        return (np.stack([r, g, b], axis=-1) * 255).astype(np.uint8)

    @staticmethod
    def _to_data_url(img: Image.Image) -> str:
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=88)
        return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode("ascii")

    def _explain(self, image: Image.Image, tensor_img: torch.Tensor, class_idx: int) -> Dict[str, Any]:
        cam = self._gradcam(tensor_img, class_idx)
        # Same geometry the model saw: Resize(256) -> CenterCrop(224)
        model_view = self.geometry(image)
        base = np.asarray(model_view, dtype=np.float32)
        heat = self._jet(cam).astype(np.float32)
        alpha = 0.45 * cam[..., None] + 0.15            # stronger where attention is high
        overlay = (base * (1 - alpha) + heat * alpha).clip(0, 255).astype(np.uint8)
        return {
            "method": "Grad-CAM on EfficientNet-B0 features[-1] (7x7 -> 224x224)",
            "preprocessing": self.preprocessing,
            "original": self._to_data_url(model_view),
            "heatmap": self._to_data_url(Image.fromarray(self._jet(cam))),
            "overlay": self._to_data_url(Image.fromarray(overlay)),
            "focus_area_percent": round(float((cam > 0.5).mean() * 100), 1),
        }

    def predict(self, image_input: Union[str, Path, bytes, Image.Image], top_k: int = 5,
                explain: bool = False) -> Dict[str, Any]:
        """
        Run inference and return Top-K predictions, image-quality report,
        confidence-based rejection and (optionally) a Grad-CAM explanation.
        """
        if self.model is None:
            self.load_model()

        try:
            image = self._prepare_image(image_input)
        except Exception as e:
            return {"success": False, "error": f"Invalid or unreadable image file: {str(e)}"}

        quality = self.assess_quality(image)
        threshold = float(os.getenv("FISH_CONFIDENCE_THRESHOLD", "0.60"))
        if quality["blocking"]:
            return {
                "success": True,
                "identified": False,
                "rejection_reason": "image_quality",
                "message": "Image rejected before classification: " + " ".join(quality["issues"]),
                "prediction": None,
                "top_candidate": None,
                "alternatives": [],
                "top_predictions": [],
                "quality": quality,
                "threshold": threshold,
            }

        tensor_img = self.transform(image).unsqueeze(0).to(self.device)

        assert self.model is not None
        with torch.no_grad():
            outputs = self.model(tensor_img) / getattr(self, "temperature", 1.0)
            if self.invalid_class_indices:
                outputs[:, self.invalid_class_indices] = float("-inf")
            probabilities = torch.softmax(outputs, dim=1)[0]

        # Normalised entropy: 0 = certain, 1 = completely uncertain
        p = probabilities[probabilities > 0].clamp_min(1e-12)
        valid = self.num_classes - len(self.invalid_class_indices)
        entropy = float(-(p * p.log()).sum() / math.log(valid))

        k = min(top_k, self.num_classes)
        top_probs, top_indices = torch.topk(probabilities, k=k)
        top_probs = top_probs.cpu().numpy().tolist()
        top_indices = top_indices.cpu().numpy().tolist()

        top_predictions = [
            {"rank": r + 1, "name": self.classes_map.get(str(idx), "Unknown Species"),
             "confidence": round(float(prob), 4)}
            for r, (idx, prob) in enumerate(zip(top_indices, top_probs))
        ]
        top_species_name = top_predictions[0]["name"]
        top_confidence = float(top_probs[0])
        alternatives = [{"name": t["name"], "confidence": t["confidence"]} for t in top_predictions[1:]]

        is_identified = top_confidence >= threshold

        # Phase II: independent "is this a fish?" check (never overrides a confident prediction)
        try:
            gate = get_fish_gate().assess(self.imagenet_transform(image).unsqueeze(0))
        except Exception as e:  # pragma: no cover - defensive
            gate = {"available": False, "status": "error", "error": str(e)}
        if is_identified and gate.get("verdict") == "no_fish":
            quality["issues"].append("The general fish check did not find a fish; double-check this result.")

        result: Dict[str, Any] = {
            "success": True,
            "identified": is_identified,
            "top_predictions": top_predictions,
            "alternatives": alternatives,
            "quality": quality,
            "uncertainty": round(entropy, 4),
            "threshold": threshold,
            "fish_check": gate,
            "model_version": self.meta.get("model_version", "unknown"),
            "supported_species": self.num_classes - len(self.invalid_class_indices),
        }
        if is_identified:
            result["prediction"] = {"name": top_species_name, "confidence": round(top_confidence, 4)}
        else:
            result["prediction"] = None
            verdict = gate.get("verdict")
            n = result["supported_species"]
            if verdict == "no_fish":
                result["rejection_reason"] = "not_a_fish"
                result["message"] = (f"No fish detected in this image (general check: '{gate.get('imagenet_top_label')}'). "
                                     "Please upload a photo of a fish.")
            elif verdict == "fish":
                result["rejection_reason"] = "unsupported_species"
                result["message"] = (f"A fish was detected (closest general category: {gate.get('closest_imagenet_fish')}), "
                                     f"but it does not confidently match any of the {n} species this model was trained on "
                                     f"(best match {top_confidence*100:.1f}% < {threshold*100:.0f}%). It may be a species "
                                     "outside the training data, or the photo may be unclear.")
            else:
                result["rejection_reason"] = "low_confidence"
                result["message"] = (f"Unable to confidently identify this fish (confidence {top_confidence*100:.2f}% "
                                     f"< {threshold*100:.0f}% threshold). Please upload a clearer, side-on photo.")
            result["top_candidate"] = {"name": top_species_name, "confidence": round(top_confidence, 4)}

        if explain:
            try:
                result["gradcam"] = self._explain(image, tensor_img, int(top_indices[0]))
            except Exception as e:  # never fail the prediction because of the explanation
                result["gradcam_error"] = str(e)
        return result

# Global singleton instance for high performance API loading
_predictor_instance = None

def get_predictor() -> FishPredictor:
    global _predictor_instance
    if _predictor_instance is None:
        _predictor_instance = FishPredictor()
    return _predictor_instance
