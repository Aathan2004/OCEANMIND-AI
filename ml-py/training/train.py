"""
AquaIntel fish classifier training — v2 (Phase II)
==================================================

Fixes the Phase I training problems:
  * Phase I froze the whole EfficientNet backbone (only the last layer learned)
    and stopped after 2 epochs (41% val acc). v2 does a short head-only warm-up,
    then fine-tunes the whole network with a lower learning rate.
  * Same preprocessing as inference (SquarePad -> 224), shared via app/preprocessing.py.
  * Non-species folders (e.g. "A73EGS-P") are excluded.
  * Class imbalance: square-root inverse-frequency sampling (or class weights).
  * Label-smoothed cross-entropy, AdamW, warm-up + cosine schedule,
    early stopping on validation macro-F1, best + last checkpoints,
    mixed precision on GPU, fixed seed, config saved for reproducibility.

Output goes to models/candidate/ (NOT the live model). Evaluate it with
evaluate.py, then promote it with promote_model.py.

Usage (GPU strongly recommended — see notebooks/train_colab.ipynb):
    python training/train.py --data dataset --epochs 30
    python training/train.py --data dataset --epochs 2 --batch-size 16 --no-pretrained   # smoke test
"""
from __future__ import annotations

import argparse
import json
import math
import time
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
from torch.utils.data import DataLoader, WeightedRandomSampler

from common import ML_ROOT, SpeciesImageFolder, macro_prf, seed_everything  # noqa: E402
from app.preprocessing import SQUAREPAD_MODE, describe, eval_transform, train_transform  # noqa: E402
from torchvision.models import EfficientNet_B0_Weights, efficientnet_b0  # type: ignore  # noqa: E402


def parse_args():
    ap = argparse.ArgumentParser(description="Train the AquaIntel EfficientNet-B0 fish classifier (v2)")
    ap.add_argument("--data", default=str(ML_ROOT / "dataset"), help="folder with train/ validation/ test/")
    ap.add_argument("--out", default=str(ML_ROOT / "models" / "candidate"))
    ap.add_argument("--epochs", type=int, default=30, help="maximum epochs (early stopping may stop sooner)")
    ap.add_argument("--warmup-epochs", type=int, default=2, help="head-only epochs before unfreezing")
    ap.add_argument("--batch-size", type=int, default=64)
    ap.add_argument("--lr-head", type=float, default=1e-3)
    ap.add_argument("--lr-backbone", type=float, default=2e-4)
    ap.add_argument("--weight-decay", type=float, default=1e-4)
    ap.add_argument("--label-smoothing", type=float, default=0.1)
    ap.add_argument("--dropout", type=float, default=0.3)
    ap.add_argument("--patience", type=int, default=5, help="early-stopping patience (epochs)")
    ap.add_argument("--balance", choices=["sampler", "weights", "none"], default="sampler")
    ap.add_argument("--workers", type=int, default=2)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--no-pretrained", action="store_true", help="random init (only for offline smoke tests)")
    ap.add_argument("--version", default=None, help="model version label, default v2.0-<date>")
    return ap.parse_args()


def run_epoch(model, loader, device, criterion, optimizer=None, scaler=None, scheduler=None):
    train = optimizer is not None
    model.train(train)
    total, loss_sum, preds, targets, top5_hits = 0, 0.0, [], [], 0
    for images, labels in loader:
        images, labels = images.to(device, non_blocking=True), labels.to(device, non_blocking=True)
        with torch.set_grad_enabled(train), torch.autocast(device.type, enabled=scaler is not None):
            out = model(images)
            loss = criterion(out, labels)
        if train:
            optimizer.zero_grad(set_to_none=True)
            if scaler is not None:
                scaler.scale(loss).backward()
                scaler.unscale_(optimizer)
                nn.utils.clip_grad_norm_(model.parameters(), 2.0)
                scaler.step(optimizer)
                scaler.update()
            else:
                loss.backward()
                nn.utils.clip_grad_norm_(model.parameters(), 2.0)
                optimizer.step()
            if scheduler is not None:
                scheduler.step()
        total += labels.size(0)
        loss_sum += loss.item() * labels.size(0)
        preds.append(out.argmax(1).cpu())
        targets.append(labels.cpu())
        k = min(5, out.size(1))
        top5_hits += (out.topk(k, 1).indices == labels[:, None]).any(1).sum().item()
    y_pred = torch.cat(preds).numpy()
    y_true = torch.cat(targets).numpy()
    _, _, f1, _ = macro_prf(y_true, y_pred, int(max(y_true.max(), y_pred.max()) + 1))
    return {
        "loss": loss_sum / max(total, 1),
        "top1": float((y_pred == y_true).mean() * 100),
        "top5": top5_hits / max(total, 1) * 100,
        "macro_f1": f1 * 100,
    }


def main():
    a = parse_args()
    seed_everything(a.seed)
    data, out = Path(a.data), Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    device = torch.device("cuda" if torch.cuda.is_available() else "mps" if torch.backends.mps.is_available() else "cpu")
    print(f"Device: {device}")

    train_ds = SpeciesImageFolder(data / "train", transform=train_transform(SQUAREPAD_MODE))
    classes = train_ds.classes
    val_ds = SpeciesImageFolder(data / "validation", transform=eval_transform(SQUAREPAD_MODE), classes=classes)
    print(f"Species: {len(classes)} | train images: {len(train_ds)} | validation images: {len(val_ds)}")

    counts = Counter(train_ds.targets)
    per_class = np.array([counts.get(i, 0) for i in range(len(classes))], dtype=np.float64)
    print(f"Images per species: min {int(per_class.min())}, median {int(np.median(per_class))}, max {int(per_class.max())}")

    sampler, class_weights = None, None
    if a.balance == "sampler":
        w_class = 1.0 / np.sqrt(np.maximum(per_class, 1))
        sample_w = [w_class[t] for t in train_ds.targets]
        sampler = WeightedRandomSampler(sample_w, num_samples=len(sample_w), replacement=True)
    elif a.balance == "weights":
        w = 1.0 / np.sqrt(np.maximum(per_class, 1))
        class_weights = torch.tensor(w / w.mean(), dtype=torch.float32, device=device)

    pin = device.type == "cuda"
    train_loader = DataLoader(train_ds, batch_size=a.batch_size, sampler=sampler, shuffle=sampler is None,
                              num_workers=a.workers, pin_memory=pin, drop_last=len(train_ds) > a.batch_size)
    val_loader = DataLoader(val_ds, batch_size=a.batch_size * 2, shuffle=False, num_workers=a.workers, pin_memory=pin)

    if a.no_pretrained:
        model = efficientnet_b0(weights=None)
    else:
        try:
            model = efficientnet_b0(weights=EfficientNet_B0_Weights.IMAGENET1K_V1)
        except Exception as e:  # no internet
            raise SystemExit(f"Could not download ImageNet weights ({e}). Connect to the internet or use --no-pretrained for a smoke test.")
    model.classifier = nn.Sequential(nn.Dropout(a.dropout), nn.Linear(model.classifier[1].in_features, len(classes)))
    model = model.to(device)

    criterion = nn.CrossEntropyLoss(weight=class_weights, label_smoothing=a.label_smoothing)
    scaler = torch.amp.GradScaler("cuda") if device.type == "cuda" else None

    def make_optimizer(stage: str):
        if stage == "head":
            for p in model.features.parameters():
                p.requires_grad = False
            return torch.optim.AdamW(model.classifier.parameters(), lr=a.lr_head, weight_decay=a.weight_decay)
        for p in model.parameters():
            p.requires_grad = True
        return torch.optim.AdamW([
            {"params": model.features.parameters(), "lr": a.lr_backbone},
            {"params": model.classifier.parameters(), "lr": a.lr_head * 0.5},
        ], weight_decay=a.weight_decay)

    history = []
    best = {"macro_f1": -1.0}
    bad_epochs = 0
    version = a.version or f"v2.0-{datetime.now(timezone.utc).strftime('%Y%m%d')}"
    steps_per_epoch = max(1, len(train_loader))
    start = time.time()
    stage = None
    optimizer = scheduler = None

    for epoch in range(1, a.epochs + 1):
        new_stage = "head" if epoch <= a.warmup_epochs else "full"
        if new_stage != stage:
            stage = new_stage
            bad_epochs = 0
            optimizer = make_optimizer(stage)
            remaining = (a.epochs - epoch + 1) * steps_per_epoch
            warm = steps_per_epoch if stage == "full" else 0

            def lr_lambda(step, warm=warm, remaining=remaining):
                if step < warm:
                    return (step + 1) / warm
                progress = (step - warm) / max(1, remaining - warm)
                return 0.02 + 0.98 * 0.5 * (1 + math.cos(math.pi * min(1.0, progress)))

            scheduler = torch.optim.lr_scheduler.LambdaLR(optimizer, lr_lambda)
            print(f"--- stage: {'head only (backbone frozen)' if stage == 'head' else 'full fine-tuning'} ---")

        t0 = time.time()
        tr = run_epoch(model, train_loader, device, criterion, optimizer, scaler, scheduler)
        va = run_epoch(model, val_loader, device, criterion)
        row = {"epoch": epoch, "stage": stage, "train": tr, "val": va, "seconds": round(time.time() - t0, 1)}
        history.append(row)
        print(f"Epoch {epoch:3d} [{stage}] {row['seconds']}s | train loss {tr['loss']:.3f} top1 {tr['top1']:.1f}% | "
              f"val loss {va['loss']:.3f} top1 {va['top1']:.2f}% top5 {va['top5']:.2f}% macroF1 {va['macro_f1']:.2f}%")

        torch.save({"state_dict": model.state_dict(), "epoch": epoch, "optimizer": optimizer.state_dict()}, out / "last.pt")
        if va["macro_f1"] > best["macro_f1"]:
            best = {**va, "epoch": epoch}
            bad_epochs = 0
            torch.save({"state_dict": model.state_dict(), "classes": classes, "version": version}, out / "fish_model.pth")
            print(f"  -> new best (val macro-F1 {va['macro_f1']:.2f}%) saved")
        else:
            bad_epochs += 1
            if stage == "full" and bad_epochs >= a.patience:
                print(f"Early stopping: no improvement for {a.patience} epochs.")
                break

    (out / "classes.json").write_text(json.dumps({str(i): c for i, c in enumerate(classes)}, indent=2))
    config = {k: v for k, v in vars(a).items()}
    meta = {
        "model_version": version,
        "architecture": "efficientnet_b0",
        "preprocessing": SQUAREPAD_MODE,
        "preprocessing_description": describe(SQUAREPAD_MODE),
        "num_outputs": len(classes),
        "excluded_labels": [],
        "training": {
            "epochs_run": len(history),
            "best_epoch": best.get("epoch"),
            "backbone": f"head-only for {a.warmup_epochs} epochs, then full fine-tuning",
            "best_val_top1_percent": round(best.get("top1", 0), 2),
            "best_val_top5_percent": round(best.get("top5", 0), 2),
            "best_val_macro_f1_percent": round(best.get("macro_f1", 0), 2),
            "train_images": len(train_ds),
            "val_images": len(val_ds),
            "minutes": round((time.time() - start) / 60, 1),
            "device": str(device),
            "config": config,
        },
        "test_evaluation": None,
    }
    (out / "model_meta.json").write_text(json.dumps(meta, indent=2))
    (out / "training_history.json").write_text(json.dumps(history, indent=2))
    print(f"\nDone. Best val macro-F1 {best.get('macro_f1', 0):.2f}% at epoch {best.get('epoch')}. Saved to {out}")
    print("Next: python training/evaluate.py --model-dir", out)


if __name__ == "__main__":
    main()
