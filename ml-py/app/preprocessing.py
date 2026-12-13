"""
Shared image preprocessing for training, evaluation and inference.

Training, evaluation and the live API MUST use the same geometry, otherwise
the model sees differently-framed images at prediction time than it learned
from. The mode used to train a checkpoint is stored in models/model_meta.json
and read back by the predictor, so old and new checkpoints both work.

Modes
-----
"resize256_centercrop224"  Legacy (checkpoint v1). Resize shorter side to 256,
                           centre-crop 224x224. Crops away the head/tail of
                           long fish (tuna, sharks, barracuda).
"squarepad224"             Phase II (checkpoint v2+). Pad to a square with the
                           ImageNet mean colour, then resize to 224x224, so the
                           whole fish is always visible and proportions are kept.
"""
from __future__ import annotations

from typing import Callable

from PIL import Image
from torchvision import transforms  # type: ignore

IMAGENET_MEAN = [0.485, 0.456, 0.406]
IMAGENET_STD = [0.229, 0.224, 0.225]
# ImageNet mean as RGB 0-255: normalises to ~0, so padding adds no signal
PAD_FILL = (124, 116, 104)
INPUT_SIZE = 224

LEGACY_MODE = "resize256_centercrop224"
SQUAREPAD_MODE = "squarepad224"
MODES = (LEGACY_MODE, SQUAREPAD_MODE)


class SquarePad:
    """Pad a PIL image to a square, keeping it centred (aspect ratio preserved)."""

    def __init__(self, fill=PAD_FILL):
        self.fill = fill

    def __call__(self, img: Image.Image) -> Image.Image:
        w, h = img.size
        if w == h:
            return img
        side = max(w, h)
        canvas = Image.new("RGB", (side, side), self.fill)
        canvas.paste(img, ((side - w) // 2, (side - h) // 2))
        return canvas

    def __repr__(self) -> str:
        return f"SquarePad(fill={self.fill})"


class ToRGB:
    def __call__(self, img: Image.Image) -> Image.Image:
        return img.convert("RGB")

    def __repr__(self) -> str:
        return "ToRGB()"


def geometry_transform(mode: str) -> Callable[[Image.Image], Image.Image]:
    """The PIL-only part (what the model 'sees'), also used for Grad-CAM overlays."""
    if mode == LEGACY_MODE:
        return transforms.Compose([ToRGB(), transforms.Resize(256), transforms.CenterCrop(INPUT_SIZE)])
    if mode == SQUAREPAD_MODE:
        return transforms.Compose([ToRGB(), SquarePad(), transforms.Resize((INPUT_SIZE, INPUT_SIZE))])
    raise ValueError(f"Unknown preprocessing mode '{mode}'. Expected one of {MODES}.")


def eval_transform(mode: str):
    """Deterministic transform for validation, test and live inference."""
    return transforms.Compose([
        geometry_transform(mode),
        transforms.ToTensor(),
        transforms.Normalize(IMAGENET_MEAN, IMAGENET_STD),
    ])


def train_transform(mode: str = SQUAREPAD_MODE):
    """Augmented transform for training. Augmentations keep the whole fish in view."""
    if mode == LEGACY_MODE:
        geo = [ToRGB(), transforms.RandomResizedCrop(INPUT_SIZE, scale=(0.6, 1.0))]
    else:
        geo = [
            ToRGB(),
            SquarePad(),
            transforms.RandomResizedCrop(INPUT_SIZE, scale=(0.7, 1.0), ratio=(0.85, 1.18)),
        ]
    return transforms.Compose(geo + [
        transforms.RandomHorizontalFlip(p=0.5),
        transforms.RandomApply([transforms.RandomRotation(12, fill=PAD_FILL)], p=0.4),
        # simulate underwater colour casts / lighting
        transforms.ColorJitter(brightness=0.3, contrast=0.3, saturation=0.25, hue=0.04),
        transforms.RandomApply([transforms.GaussianBlur(3, sigma=(0.1, 1.5))], p=0.15),
        transforms.ToTensor(),
        transforms.Normalize(IMAGENET_MEAN, IMAGENET_STD),
        transforms.RandomErasing(p=0.15, scale=(0.02, 0.1)),
    ])


def describe(mode: str) -> str:
    return {
        LEGACY_MODE: "Resize(256) -> CenterCrop(224) -> ToTensor -> Normalize(ImageNet)",
        SQUAREPAD_MODE: "SquarePad(ImageNet-mean fill) -> Resize(224x224) -> ToTensor -> Normalize(ImageNet)",
    }[mode]
