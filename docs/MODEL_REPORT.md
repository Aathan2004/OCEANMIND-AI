# Fish Identification Model — Audit, Fixes and Retraining Guide

## 1. Why predictions were wrong or rejected (root causes)

| # | Finding (from the code and `models/training_history.json`) | Effect |
|---|---|---|
| 1 | `train.py` froze **all** of `model.features` (the docstring said blocks 4+ were unfrozen). Only the final linear layer was trained. | A linear layer on frozen ImageNet features cannot separate ~480 look-alike reef species. |
| 2 | Training ran for **2 epochs** (`EPOCHS` default 2). Best validation accuracy **41.06 %**. | The model is far from converged, so most softmax scores are low and fall below the 60 % threshold. |
| 3 | `LEARNING_RATE` was read but ignored (0.003 hard-coded). | Configuration could not be tuned. |
| 4 | Training/validation and the API used `Resize(256) → CenterCrop(224)`, but `evaluate.py` used `SquarePad → Resize(224×224)`; the paper describes SquarePad. | Evaluation numbers would not describe the deployed model. CenterCrop also cuts off the head/tail of long fish (tuna, sharks, barracuda). |
| 5 | `RandomResizedCrop(224)` with the default scale (0.08–1.0). | Many training crops show only a small part of the fish. |
| 6 | Four dataset folders are not species (`A73EGS-P`, `CUNWCB-Y`, `P1ROZC-Z`, `PQV7DP-S`) and were trained as classes. | Nonsense labels could be predicted. |
| 7 | No class-imbalance handling, no early stopping, no checkpoint metadata, no test evaluation of the deployed model. | Rare species are under-learned; there is no verified accuracy. |
| 8 | The dataset covers 479 mostly Indo-Pacific marine species in 189 genera (Epinephelus 30, Lutjanus 25, Halichoeres 17, Lethrinus 16 …). **Clownfish (*Amphiprion*), marine angelfish (*Pomacanthus*, *Centropyge*), butterflyfish (*Chaetodon*, *Heniochus*) and carp (*Cyprinus*) are not in it.** | These fish can never be identified by this model; softmax still produces a (wrong) best guess, which must be rejected. |

| 9 | Of the 483 classes, **only 215 had any training images** (found when the model was retrained in Sept 2026 in `Aathan2004/OCEANMIND-AI`, commit d5a8328). | 268 output classes were never trained; they still competed in the softmax. |
| 10 | Phone photos were fed to the model sideways: PIL does not apply the EXIF orientation tag (fixed in commit dc8c0d7). | Real uploads scored low confidence even for supported species. |

The class-to-index mapping (`classes.json`) was consistent with the weights, and Top-5/softmax/threshold logic was correct.

## 2. What was changed

| Area | Change |
|---|---|
| `app/preprocessing.py` (new) | One shared preprocessing module used by training, evaluation and the API. Mode is stored per checkpoint in `models/model_meta.json`: the current v1 weights keep `resize256_centercrop224` (what they were trained with); v2 training uses `squarepad224` (pad to a square with the ImageNet mean colour → 224×224, whole fish visible). Grad-CAM uses the same geometry. |
| `training/train.py` (rewritten) | ImageNet-pretrained EfficientNet-B0; 2 head-only warm-up epochs, then **full fine-tuning** with lower backbone LR (AdamW, warm-up + cosine); dropout 0.3; label-smoothed cross-entropy; √-inverse-frequency **class-balanced sampling**; augmentations that keep the fish in view (SquarePad + mild RandomResizedCrop, flip, rotation, colour jitter for underwater colour casts, light blur, random erasing); **early stopping on validation macro-F1**; best + last checkpoints; AMP on GPU; fixed seed; full config saved. Non-species folders excluded. Writes to `models/candidate/` so the live model is untouched until evaluated. |
| `training/evaluate.py` (rewritten) | Test split only, same preprocessing as the API. Top-1, Top-5, macro precision/recall/F1, per-species CSV, top confusions, **confidence-threshold table** (coverage vs accuracy of accepted predictions) and calibration error. `--write-meta` stores the summary in `model_meta.json`, shown in the app. |
| `training/promote_model.py` (new) | Refuses un-evaluated models, backs up the live model, installs the candidate, refreshes the Marine AI class list. |
| `notebooks/train_colab.ipynb` (new) | One-click GPU training on Google Colab (T4). |
| `app/fish_gate.py` (new) | Independent "is there a fish?" check with the standard ImageNet EfficientNet-B0 (16 ImageNet fish classes + underwater scenes). Used only when the species model is not confident: → `not_a_fish` or `unsupported_species` instead of a generic rejection. Never overrides a confident prediction. Weights (~21 MB) download once; if unavailable, the check is skipped and reported. |
| `app/predictor.py` / `main.py` | Reads model version + preprocessing from metadata; supports v2 checkpoints; returns rejection reason (`image_quality`, `not_a_fish`, `unsupported_species`, `low_confidence`), fish-check result, model version and supported-species count; `/model-info` exposes training and test-evaluation summary. |
| AI vision fallback (`src/lib/identify-server.ts`) | Explicit status: `not_needed`, `skipped`, `not_configured` (with setup instructions), `failed`, `uncertain`, `not_a_fish`, `used`. Prompt asks the vision model to say when there is no fish or it is unsure, to report only visible features and not invent facts; answers are labelled *AI-generated, not verified*; model configurable with `OPENROUTER_VISION_MODEL`. Not called for non-fish or poor-quality images. |
| Fish ID page | Diagnostics show result source, model version, supported species, rejection reason, fish check, fallback status, inference time, uncertainty, image quality. When nothing is identified, the 17 "Unknown" profile fields are hidden and the reason is shown instead. |
| `training/evaluate_field_images.py` (new) | Real-photo test suite (supported / unseen / non-fish, optional blurred + low-light copies) → `field_test_report.md`. |

The confidence threshold was **not** lowered.

## 3. Results — the deployed model, measured

The live model is now **`v1.1-215sp-30ep`**: the EfficientNet-B0 retrained in Sept 2026 (two-phase fine-tuning, 30 epochs, class-balanced sampling, temperature calibration T = 0.956) on **215 species / 22,296 training images** built from GBIF occurrence photos (`training/build_dataset_gbif.py`), with the EXIF-orientation fix. It replaces the 483-class 2-epoch checkpoint (41.06 % validation accuracy).

Evaluated with `training/evaluate.py` on the **held-out test split** (4,789 images, 215 species, listed in `models/split_manifest.json`, never used for training or model selection), with exactly the API's preprocessing:

| Metric | Result |
|---|---|
| Top-1 accuracy | **71.33 %** |
| Top-5 accuracy | **88.01 %** |
| Macro precision / recall / F1 | 71.53 % / 70.74 % / **70.57 %** |
| Expected calibration error | 0.0144 (well calibrated) |

Confidence threshold analysis (same test set):

| Threshold | Images accepted | Accuracy of accepted |
|---|---|---|
| ≥ 30 % | 87.83 % | 78.22 % |
| ≥ 40 % | 80.27 % | 82.13 % |
| ≥ 50 % | 71.81 % | 86.04 % |
| ≥ 60 % | 64.06 % | 89.86 % |
| ≥ 70 % | 57.36 % | 92.86 % |
| ≥ 80 % | 49.84 % | 94.97 % |
| ≥ 90 % | 37.9 % | 97.47 % |

The app keeps **60 %**: it answers for about 64 % of test images and ~90 % of those answers are correct; the rest are rejected instead of guessed. Per-species results: `ml-py/models/per_class_metrics.csv`; full report: `ml-py/models/evaluation_report.json`.

**Caveats.** Test images come from the same GBIF sources as the training images (exact duplicates removed), so accuracy on very different photos (fish markets, low-light phone photos) may be lower — measure it with the field test suite. Species outside the 215 (see SUPPORTED_SPECIES.md) cannot be identified.
* The v2 training pipeline (`train.py`) was verified end-to-end; it has not yet been used to produce the deployed model.
* Pipeline verified here: unit tests (`pytest`) for preprocessing, rejection reasons, fish-check rules, checkpoint loading; an end-to-end smoke run of train → evaluate → promote → predict on a tiny synthetic dataset (to check the code runs, not to measure accuracy).
* The ImageNet fish-check weights could not be downloaded in the build sandbox; its decision rules are unit-tested with a stand-in. On a normal internet connection it loads automatically on first start.

## 4. How to retrain and get real numbers

1. Open `notebooks/train_colab.ipynb` in Google Colab → Runtime → **T4 GPU**.
2. Put `archive.zip` in Google Drive at `MyDrive/aquaintel/archive.zip`, run all cells.
3. Copy the printed **test** metrics (Top-1, Top-5, macro-F1, threshold table) — these are the numbers to report.
4. On your laptop: unzip into `ml-py/models/`, then `python training/promote_model.py models/candidate`, restart the API.
5. Choose `FISH_CONFIDENCE_THRESHOLD` from the threshold table (the lowest threshold whose "accuracy of accepted" meets your target).
6. Run the field test suite on real photos: `python training/evaluate_field_images.py field_tests --degrade`.

Local CPU training is possible (`python training/train.py --data dataset`) but slow.

## 5. Expanding species coverage (research)

| Dataset | Size | Fit for AquaIntel |
|---|---|---|
| **FishNet** (Khan et al., ICCV 2023) | 94,532 images, 17,357 species, with order/family/genus labels and bounding boxes | Best source to add species (e.g. *Thunnus*, *Amphiprion*, *Pomacanthus*, *Chaetodon*); check its licence. Many species have only a few images — keep a minimum (e.g. ≥ 20 per species) and use the taxonomy for genus-level fallback. |
| **Fish4Knowledge** recognition ground truth | 27,370 underwater images, 23 species (Taiwan), very imbalanced | Good for underwater robustness; small species set. |
| **Fish-Vista** (2024) | 69,126 images, 4,154 species | Museum-style specimen images; useful for clean side-on views. |
| **Fishnet Open Images** (fisheries EM) | 86,029 images, 34 classes | On-deck catch images (tuna longline); useful if the app targets catch monitoring. |

Rules for adding data: only expert-labelled images, one folder per *Genus_species* (check names against FishBase / WoRMS so synonyms are merged), no mixing of species under one label, keep test images from the same source out of training, and re-run evaluation before promoting.
