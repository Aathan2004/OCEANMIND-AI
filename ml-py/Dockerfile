# AquaIntel ML service — runs on Hugging Face Spaces (free CPU, Docker SDK)
FROM python:3.11-slim

RUN useradd -m -u 1000 user
WORKDIR /home/user/app

COPY --chown=user requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY --chown=user . .

USER user
ENV HOME=/home/user \
    TORCH_HOME=/home/user/.cache/torch \
    PYTHONUNBUFFERED=1

# Pre-download the ImageNet weights used by the fish/non-fish check so the
# first request after a cold start is fast.
RUN python -c "from torchvision.models import efficientnet_b0, EfficientNet_B0_Weights; efficientnet_b0(weights=EfficientNet_B0_Weights.DEFAULT)"

# Optional (approval-gated): download REAL COI barcode references from NCBI GenBank at build time.
# Enable with build arg FETCH_COI=1. If NCBI is unreachable the build continues with the
# synthetic test library only (the API then reports synthetic_only=true) — nothing is invented.
ARG FETCH_COI=0
RUN if [ "$FETCH_COI" = "1" ]; then \
      python training/fetch_coi_references.py --per-species 3 \
      || echo "NCBI fetch failed; continuing with the synthetic test library only"; \
    fi

EXPOSE 7860
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "7860"]
