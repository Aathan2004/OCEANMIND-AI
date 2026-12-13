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

Deployed on Render (free, Docker) from this folder: https://aquaintel-ml.onrender.com

Endpoints: `GET /health`, `GET /model-info`, `POST /predict?explain=true`,
`GET /edna/library`, `POST /edna/analyze`.
