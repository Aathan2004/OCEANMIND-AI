---
title: AquaIntel ML Service
emoji: 🐟
colorFrom: blue
colorTo: green
sdk: docker
app_port: 7860
pinned: false
---

# AquaIntel ML service

FastAPI service for AquaIntel (OceanMind AI): EfficientNet-B0 fish identification
(215 species, Top-5, Grad-CAM, quality checks, fish/non-fish check) and eDNA FASTA analysis.

This folder is deployed automatically to Hugging Face Spaces by
`.github/workflows/deploy-ml-hf.yml` in the main GitHub repository.

Endpoints: `GET /health`, `GET /model-info`, `POST /predict?explain=true`,
`GET /edna/library`, `POST /edna/analyze`.
