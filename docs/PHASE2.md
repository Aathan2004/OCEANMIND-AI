# AquaIntel — Phase II Upgrade Notes

> **Model audit, retraining and evaluation:** see [MODEL_REPORT.md](MODEL_REPORT.md) · supported species: [SUPPORTED_SPECIES.md](SUPPORTED_SPECIES.md) · Colab training: `notebooks/train_colab.ipynb`

## 1. Run it

```bash
# Terminal 1 — ML + eDNA service (Python 3.10+)
cd ml-py
pip install -r requirements.txt
python training/make_edna_test_data.py          # synthetic test library + example FASTA files (offline)
python training/fetch_coi_references.py         # REAL COI barcodes from NCBI (needs internet, ~1 min)
uvicorn app.main:app --port 8000                # API docs: http://127.0.0.1:8000/docs

# Terminal 2 — web app (Node 20+)
cp .env.example .env                            # add OPENROUTER_API_KEY (optional)
npm install
npm run dev                                     # http://localhost:3000  (or the port Vite prints)
```

Tests: `cd ml-py && python -m pytest -q test_phase2.py test_fastapi.py` · Type-check: `npx tsc --noEmit` · Build: `npm run build`

## 2. Environment variables

| Variable | Where | Required | Purpose |
|---|---|---|---|
| `OPENROUTER_API_KEY` | `.env` | optional | Marine AI answers + vision fallback. Server-only. Without it, Marine AI runs in retrieval-only mode and the vision fallback is skipped. |
| `ML_SERVICE_URL` | `.env` | no | FastAPI URL (default `http://127.0.0.1:8000`) |
| `VITE_NOAA_API_KEY` | `.env` | no | Only for the NOAA NCEI dataset check; CO-OPS live data needs no key |
| `HISTORY_FILE` / `SHOW_DEMO_RECORDS` | `.env` | no | History location / hide demo records |
| `FISH_CONFIDENCE_THRESHOLD` | shell running uvicorn | no | Acceptance threshold (default 0.60) |

`VITE_OPENROUTER_API_KEY` is no longer read by browser code (anything with the `VITE_` prefix that browser code reads is published in the JavaScript bundle). It is still accepted on the server for backwards compatibility — rename it to `OPENROUTER_API_KEY`.

## 3. What changed

### Fish identification (ml-py/app/predictor.py, main.py, src/routes/fish-identification.tsx)
- **Real Grad-CAM** computed from EfficientNet-B0 `features[-1]` gradients, returned as model-input / heatmap / overlay images. The previous "Grad-CAM" was a radial gradient drawn from the confidence number — removed.
- **Top-5 predictions** with ranks; normalised **entropy** (uncertainty).
- **Image-quality checks** before the model: tiny/blank images rejected; dark, over-exposed or blurry images flagged.
- **Non-species labels masked**: `A73EGS-P`, `CUNWCB-Y`, `P1ROZC-Z`, `PQV7DP-S` stay in the weights but can never be predicted.
- **Model warm-up** at start-up (first prediction ~0.2 s instead of ~12 s on CPU).
- Images rejected for quality are no longer sent to the vision model. Vision-model answers are labelled "unverified" and their confidence "self-reported".
- Removed hard-coded "Disease Check (0.9% risk)", "Freshness grade A" and fake habitat tiles; replaced with real **Model Diagnostics**.
- Species profiles now carry a source badge (curated / genus-level / generic placeholder / vision model). The generic fallback no longer invents a family name or "Least Concern" status.
- Optional "attach my location" (browser geolocation, opt-in) for the Sightings Map.

### eDNA molecular analysis — NEW (ml-py/app/edna.py, src/routes/edna-analysis.tsx)
- FASTA upload or paste; validation (IUPAC DNA, ≥100 bp, protein detection, size limits).
- Length, GC %, ambiguous bases.
- 8-mer screening of every reference → Smith-Waterman local alignment of the best candidates → % identity, coverage, aligned length.
- Verdicts: ≥98 % species-level, 90–98 % related, else no reliable match; invalid input explained.
- Reference library: `data/edna/references/*.fasta`. `training/fetch_coi_references.py` downloads real COI barcodes from NCBI GenBank; `synthetic_test_set.fasta` is artificial DNA for offline testing and is labelled as such everywhere.
- Endpoints: `POST /edna/analyze`, `GET /edna/library`, `POST /edna/reload`.

### Marine AI — retrieval-augmented (src/lib/marine-knowledge.ts, marine-ai-server.ts)
- BM25 retrieval over: curated species, genus→family table, the model's 215-species class list, NOAA station list, project documentation, the user's recent identifications.
- Top passages are given to DeepSeek (OpenRouter) with rules: cite [S1]…, separate general knowledge, never invent numbers/references. Sources are shown under every answer.
- Runs on the server with a server-side key; without a key it returns the retrieved records (retrieval-only mode).

### Ocean Intelligence (src/lib/noaa-api.ts, ocean-dashboard.tsx)
- Every value now comes from NOAA CO-OPS in the request: water temp, air temp, wind, pressure, water level, marked **LIVE** or **N/A**.
- Trend charts use **real NOAA hourly observations** (24 h / 7 d / 30 d).
- Removed values that were computed from latitude/longitude formulas (salinity, wave height, current, chlorophyll, dissolved O₂), the sine-wave trend, hard-coded deltas, "Observation Confidence 96 %", the decorative "Habitat & Upwelling Model (Suitability 0.88)" and the hard-coded "Thermal Anomaly" panel.
- Alerts are simple documented rules on live values (wind ≥ 22 kn / ≥ 34 kn, water ≥ 30 °C).
- Removed four placeholder station IDs (9010010, 9010020, 9020010, 9030010) that are not NOAA stations.

### New pages
- **Main Dashboard** (`/dashboard`): live service status, real counts, module launcher, recent identifications.
- **Marine Sightings Map** (`/sightings-map`): Leaflet, species + place filters, marker details with coordinates, demo records in amber.
- **Analytics** (`/analytics`): species distribution, confidence histogram, engine usage, per-day activity, NOAA 7-day temperature, CSV export.
- **About / Project information** (`/about`): modules, technology, data and limitations.

### Data honesty
- Identification history persisted to `.data/prediction-history.json`; demo records flagged `demo: true` and shown in amber.
- Homepage stats replaced (was "4,820 species / 97.4 % accuracy / 18.6k articles") with real values.
- Population Trends and Research Library carry an "Illustrative sample data" banner.

### Security
- No API key is read by browser code. Leaflet CSS bundled locally (no CDN dependency for the map layout).

## 4. Status

| Feature | Status |
|---|---|
| Fish ID: Top-5, quality checks, rejection, real Grad-CAM | Done, tested |
| eDNA prototype (validation, k-mer + alignment, verdicts) | Done, tested (synthetic library); NCBI fetch script tested offline only |
| Marine AI retrieval + sources | Done, retrieval tested; LLM call not testable in the build sandbox |
| NOAA live dashboard | Rewritten; NOAA not reachable from the build sandbox — test on your machine |
| Sightings map, Analytics, Dashboard, About | Done, tested |
| Model accuracy | **Measured**: 215-species model, test Top-1 71.33 %, Top-5 88.01 %, macro-F1 70.57 % (4,789 held-out images); see MODEL_REPORT.md |
| SquarePad preprocessing | Implemented for v2 training; v1 weights keep their own CenterCrop pipeline (stored per checkpoint) |
| Real population trend data (FAO FishStat) | **Planned** — page labelled sample data |
| Curated profiles for all 215 species | **Partial** — 2 curated, ~30 genus-level |
| NOAA calls server-side / NCEI token server-side | Planned (NOAA key still `VITE_`) |
| Hydration warning on /marine-ai (chat restored from localStorage) | Pre-existing, cosmetic |

## 5. Demo script (≈8 minutes)

1. **Dashboard** — "Every number here is read live: ML service online, 215 species, eDNA library, NOAA stations."
2. **Fish ID** — tick *Attach my location*, upload a clear side-on fish photo. Show species + confidence, **Top-5**, click **Show Grad-CAM** ("red = what the model used"), open **Model Diagnostics**. Then upload a blurry/non-fish image → **rejected**, explain the 60 % threshold.
3. **eDNA** — upload `data/edna/examples/real_query_*.fasta` (created by the NCBI script) → species-level match with % identity. Then *Load example file* → shows all four outcomes (match / related / no match / invalid protein). Say: "prototype, not validated identification".
4. **Marine AI** — ask "Which Lutjanus species can the model recognise?" and "How does Grad-CAM work?" → open **Sources used**.
5. **Ocean** — pick Honolulu or San Diego: live NOAA values, hourly trend, rule-based alerts; explain N/A.
6. **Sightings Map** — your new marker (cyan) vs demo records (amber); filter by species; click a marker.
7. **Analytics** — confidence histogram (threshold), engine split, CSV export.
8. **About** — limitations slide: retraining planned, sample-data pages labelled.

## 6. Viva explanations

- **Grad-CAM**: take the gradient of the predicted class score with respect to the last conv feature maps (1280×7×7), average each map's gradient to get its importance weight, weighted-sum the maps, ReLU, upscale to 224×224, overlay. Shows *where* the model looked.
- **Top-5 + threshold**: softmax gives a probability per species; we show the five highest. Accept only if the best ≥ 60 %; otherwise reject or ask the vision model. Entropy (0–100 %) shows how spread-out the probabilities are.
- **Quality checks**: size, contrast (blank), brightness, Laplacian variance (blur) — computed before the model.
- **eDNA**: COI ≈ 650 bp mitochondrial "barcode" gene. 8-mers = all 8-letter DNA words; references sharing many words are candidates. Smith-Waterman finds the best local alignment → identity % and coverage. ≥98 % ≈ same species (common barcoding rule of thumb). Limitations: small library, no read QC, heuristics.
- **RAG**: BM25 ranks project documents by word overlap weighted by rarity; top 5 go into the prompt; the model must cite [S#] and mark general knowledge. Sources are displayed so answers can be checked.
- **NOAA**: CO-OPS REST API, products water_temperature, air_temperature, wind, air_pressure, water_level, hourly interval; alerts are fixed rules.
- **Why masked classes**: four dataset folders were not species; masking removes them at inference without retraining.
