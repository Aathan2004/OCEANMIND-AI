"""
FastAPI Machine Learning Service for Fish Identification Platform
Steps 15, 16, 25 & 26 Implementation

Exposes RESTful endpoints:
- GET / : API Welcome & status info
- GET /health : Service health check & model status
- POST /predict : Image file upload for fish species identification
"""

import os
import sys
import time
import logging
from pathlib import Path
from typing import Dict, Any
from contextlib import asynccontextmanager

from fastapi import FastAPI, File, UploadFile, HTTPException, status, Query, Form
from typing import Optional

from app import edna
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.predictor import get_predictor

# Logging Configuration (Step 26)
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    handlers=[logging.StreamHandler(sys.stdout)]
)
logger = logging.getLogger("fish_ml_service")

@asynccontextmanager
async def lifespan(app: FastAPI):
    """Load PyTorch model into memory on startup."""
    logger.info("Initializing Fish ML Service...")
    try:
        predictor = get_predictor()
        logger.info(f"Model loaded successfully with {predictor.num_classes} species classes.")
        # Warm-up: the first forward/backward pass is slow (lazy init), do it now
        from PIL import Image as _Image
        _warm = _Image.new("RGB", (256, 256), (40, 110, 160))
        for _x in range(0, 256, 16):
            _warm.putpixel((_x, _x), (220, 200, 80))
        from app.fish_gate import get_fish_gate
        # load the ImageNet fish check in the background (first run downloads ~21 MB)
        get_fish_gate().load_in_background()
        predictor.predict(_warm, explain=True)
        logger.info("Model warm-up (prediction + Grad-CAM) complete.")
    except Exception as e:
        logger.error(f"Failed to load PyTorch model during startup: {str(e)}")
    yield

# Initialize FastAPI App
app = FastAPI(
    title="Fish Identification ML Service",
    description="PyTorch EfficientNet-B0 Fish Species Identification API",
    version="1.0.0",
    lifespan=lifespan
)

# CORS Configuration (Step 25 Security)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Restrict to specific domains in production env if desired
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

MAX_FILE_SIZE = 10 * 1024 * 1024  # 10 MB limit
ALLOWED_MIME_TYPES = {"image/png", "image/jpeg", "image/jpg", "image/webp"}
ALLOWED_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp"}

@app.api_route("/", methods=["GET", "HEAD"])
async def root():
    return {
        "service": "AquaIntel AI ML Backend",
        "status": "online",
        "docs": "/docs"
    }

@app.api_route("/health", methods=["GET", "HEAD"])
async def health():
    try:
        predictor = get_predictor()
        if predictor.model is None:
            predictor.load_model()
        return {
            "status": "ok",
            "service": "mlpyserver",
            "model_loaded": predictor.model is not None,
            "classes_loaded": len(predictor.classes_map) > 0,
            "model_classes": predictor.model.classifier[1].out_features if predictor.model else 0,
            "class_names": len(predictor.classes_map)
        }
    except Exception as e:
        return JSONResponse(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, content={
            "status": "error",
            "model_loaded": False,
            "error": str(e)
        })

@app.get("/model-info")
async def model_info():
    try:
        predictor = get_predictor()
        if predictor.model is None:
            predictor.load_model()
        return {
            "model_loaded": predictor.model is not None,
            "input_shape": [1, 3, 224, 224],
            "output_classes": predictor.model.classifier[1].out_features if predictor.model else 0,
            "class_mapping_loaded": len(predictor.classes_map) > 0,
            "class_mapping_count": len(predictor.classes_map),
            "masked_non_species_labels": [predictor.classes_map[str(i)] for i in predictor.invalid_class_indices],
            "confidence_threshold": float(os.getenv("FISH_CONFIDENCE_THRESHOLD", "0.60")),
            "explainability": "Grad-CAM on features[-1]",
            **predictor.info(),
            "fish_check_status": __import__("app.fish_gate", fromlist=["get_fish_gate"]).get_fish_gate().status
        }
    except Exception as e:
        return JSONResponse(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, content={
            "success": False,
            "error": str(e)
        })

@app.head("/health", tags=["Health"])
def health_check_head():
    """Head request handler for health check."""
    return

@app.post("/predict", tags=["Prediction"])
async def predict_fish_species(image: UploadFile = File(...), explain: bool = Query(True, description="Return a Grad-CAM explanation")):
    """
    Predict fish species from uploaded image file.
    Accepts multipart/form-data with 'image'.
    """
    start_time = time.time()
    logger.info(f"Prediction started for uploaded file: {image.filename}")

    # Step 16: Input Validation - Check file existence
    if not image or not image.filename:
        logger.warning("Rejected prediction request: No file uploaded.")
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={"success": False, "error": "No image file uploaded"}
        )

    # Step 16: Extension Validation
    file_ext = Path(image.filename).suffix.lower()
    if file_ext not in ALLOWED_EXTENSIONS:
        logger.warning(f"Rejected prediction request: Unsupported extension '{file_ext}'")
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={"success": False, "error": f"Unsupported image format '{file_ext}'. Allowed formats: PNG, JPG, JPEG, WEBP"}
        )

    # Read image contents
    image_bytes = await image.read()

    # Step 16: File Size Limit Check
    if len(image_bytes) > MAX_FILE_SIZE:
        logger.warning(f"Rejected prediction request: File size {len(image_bytes)} bytes exceeds 10MB limit.")
        return JSONResponse(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            content={"success": False, "error": "File size exceeds 10MB limit"}
        )

    if len(image_bytes) == 0:
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={"success": False, "error": "Uploaded file is empty"}
        )

    # Step 13 & 14: Run PyTorch Model Inference (+ Phase II Grad-CAM)
    try:
        predictor = get_predictor()
        result = predictor.predict(image_bytes, top_k=5, explain=explain)
    except Exception as e:
        logger.error(f"Inference error during prediction: {str(e)}")
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={"success": False, "error": "Model inference failed"}
        )

    inference_time = round(time.time() - start_time, 3)

    if not result.get("success", False):
        return JSONResponse(status_code=status.HTTP_400_BAD_REQUEST, content=result)

    def pct(item):
        return {"name": item["name"].replace("_", " "), "confidence": round(item["confidence"] * 100.0, 2)}

    response = {
        "success": True,
        "identified": bool(result.get("identified")),
        "prediction": pct(result["prediction"]) if result.get("prediction") else None,
        "alternatives": [pct(a) for a in result.get("alternatives", [])],
        "top_predictions": [dict(pct(t), rank=t["rank"]) for t in result.get("top_predictions", [])],
        "quality": result.get("quality"),
        "uncertainty": result.get("uncertainty"),
        "threshold_percent": round(result.get("threshold", 0.6) * 100, 1),
        "inference_time_seconds": inference_time,
        "model": "EfficientNet-B0 (PyTorch)",
        "model_version": result.get("model_version"),
        "supported_species": result.get("supported_species"),
        "fish_check": result.get("fish_check"),
    }
    if not response["identified"]:
        response["rejection_reason"] = result.get("rejection_reason", "low_confidence")
        response["message"] = result.get("message", "Unable to confidently identify this fish. Please upload a clearer image.")
        response["top_candidate"] = pct(result["top_candidate"]) if result.get("top_candidate") else None
    if "gradcam" in result:
        response["gradcam"] = result["gradcam"]
    if "gradcam_error" in result:
        response["gradcam_error"] = result["gradcam_error"]

    if response["identified"]:
        logger.info(f"Inference {inference_time}s | {response['prediction']['name']} ({response['prediction']['confidence']}%)")
    else:
        logger.info(f"Inference {inference_time}s | rejected ({response['rejection_reason']})")
    return response


# ---------------------------------------------------------------------------
# Phase II: eDNA molecular analysis (prototype)
# ---------------------------------------------------------------------------
EDNA_EXTENSIONS = {".fasta", ".fa", ".fna", ".fas", ".txt"}


@app.get("/edna/library", tags=["eDNA"])
async def edna_library():
    """Summary of the loaded reference barcode library."""
    return edna.library_summary()


@app.post("/edna/reload", tags=["eDNA"])
async def edna_reload():
    edna.load_library(force=True)
    return edna.library_summary()


@app.post("/edna/analyze", tags=["eDNA"])
async def edna_analyze(file: Optional[UploadFile] = File(None), sequence_text: Optional[str] = Form(None)):
    """Analyse a FASTA file (multipart field `file`) or pasted FASTA text (`sequence_text`)."""
    text = None
    if file is not None and file.filename:
        ext = Path(file.filename).suffix.lower()
        if ext not in EDNA_EXTENSIONS:
            return JSONResponse(status_code=400, content={
                "success": False, "error": f"Unsupported file type '{ext}'. Upload a .fasta or .fa file."})
        raw = await file.read()
        if len(raw) > edna.MAX_INPUT_BYTES:
            return JSONResponse(status_code=413, content={"success": False, "error": "File larger than 2 MB."})
        text = raw.decode("utf-8", errors="replace")
    elif sequence_text:
        text = sequence_text
    if not text:
        return JSONResponse(status_code=400, content={"success": False, "error": "Upload a FASTA file or paste a sequence."})
    start = time.time()
    try:
        result = edna.analyze_text(text)
    except edna.FastaError as e:
        return JSONResponse(status_code=400, content={"success": False, "error": str(e)})
    except Exception as e:
        logger.error(f"eDNA analysis failed: {e}")
        return JSONResponse(status_code=500, content={"success": False, "error": "eDNA analysis failed"})
    result["analysis_time_seconds"] = round(time.time() - start, 3)
    logger.info(f"eDNA analysis: {len(result['results'])} sequence(s) in {result['analysis_time_seconds']}s")
    return result
