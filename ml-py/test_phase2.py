"""Phase II tests: Grad-CAM, quality rejection, Top-5, eDNA. Run: python -m pytest -q"""
import io
import json

import numpy as np
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

from app.main import app
from app import edna

client = TestClient(app)


def _png(img):
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _fishlike():
    img = Image.new("RGB", (400, 300), (30, 90, 140))
    d = ImageDraw.Draw(img)
    d.ellipse((80, 100, 320, 200), fill=(200, 180, 60))
    d.polygon([(320, 150), (380, 100), (380, 200)], fill=(200, 180, 60))
    return img


def test_health_and_model_info():
    h = client.get("/health").json()
    assert h["status"] == "ok" and h["model_loaded"]
    info = client.get("/model-info").json()
    assert info["output_classes"] == 215 and info["masked_non_species_labels"] == []


def test_predict_returns_top5_quality_and_real_gradcam():
    r = client.post("/predict", files={"image": ("fish.png", _png(_fishlike()), "image/png")})
    assert r.status_code == 200
    j = r.json()
    assert len(j["top_predictions"]) == 5
    assert [t["rank"] for t in j["top_predictions"]] == [1, 2, 3, 4, 5]
    confs = [t["confidence"] for t in j["top_predictions"]]
    assert confs == sorted(confs, reverse=True)
    assert all("_" in t["name"] or " " in t["name"] for t in j["top_predictions"])
    assert j["quality"]["blocking"] is False
    g = j["gradcam"]
    assert g["overlay"].startswith("data:image/jpeg;base64,")
    assert g["original"].startswith("data:image/jpeg;base64,")


def test_gradcam_depends_on_image_content():
    """A real Grad-CAM must change when the fish moves (the old fake one did not)."""
    from app.predictor import get_predictor
    p = get_predictor()
    a = _fishlike()
    b = a.transpose(Image.FLIP_LEFT_RIGHT)
    ta = p.transform(a).unsqueeze(0)
    tb = p.transform(b).unsqueeze(0)
    ca = p._gradcam(ta, 10)
    cb = p._gradcam(tb, 10)
    assert ca.shape == (224, 224)
    assert not np.allclose(ca, cb)


def test_blank_and_tiny_images_rejected_before_model():
    j = client.post("/predict", files={"image": ("b.png", _png(Image.new("RGB", (300, 300), (5, 5, 5))), "image/png")}).json()
    assert j["identified"] is False and j["rejection_reason"] == "image_quality"
    j = client.post("/predict", files={"image": ("t.png", _png(Image.new("RGB", (30, 30), (50, 120, 200))), "image/png")}).json()
    assert j["rejection_reason"] == "image_quality"


def test_predict_rejects_bad_files():
    assert client.post("/predict", files={"image": ("x.txt", b"hello", "text/plain")}).status_code == 400
    assert client.post("/predict", files={"image": ("x.png", b"", "image/png")}).status_code == 400


def test_edna_examples():
    text = open("data/edna/examples/example_all_cases.fasta").read()
    r = client.post("/edna/analyze", data={"sequence_text": text}).json()
    verdicts = [e["verdict"] for e in r["results"]]
    assert verdicts == ["species_level", "related", "no_reliable_match", "invalid"]
    assert r["results"][0]["best_match"]["synthetic"] is True
    assert r["library"]["synthetic_only"] is True
    assert "not a validated" in r["disclaimer"]


def test_edna_input_validation():
    assert client.post("/edna/analyze", data={"sequence_text": "ACGT"}).status_code == 400
    assert client.post("/edna/analyze", files={"file": ("a.png", b"x", "image/png")}).status_code == 400
    r = client.post("/edna/analyze", data={"sequence_text": ">short\nACGTACGT"}).json()
    assert r["results"][0]["verdict"] == "invalid"


def test_smith_waterman_identity():
    s = "ACGT" * 50
    assert edna.smith_waterman(s, s)["identity_percent"] == 100.0
    t = s[:100] + "T" + s[101:]
    assert 99.0 <= edna.smith_waterman(s, t)["identity_percent"] < 100.0


def test_fetch_script_parsing_offline(monkeypatch, tmp_path):
    """Checks the NCBI download script's parsing without using the network."""
    import importlib.util
    spec = importlib.util.spec_from_file_location("fetch", "training/fetch_coi_references.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    calls = []

    def fake_get(url, params, retries=3):
        calls.append(url)
        if url.endswith("esearch.fcgi"):
            return json.dumps({"esearchresult": {"idlist": ["1", "2"]}})
        return ">AB1.1 Fishus testus COI\n" + "ACGT" * 150 + "\n>AB2.1 short\nACGT\n"

    monkeypatch.setattr(mod, "get", fake_get)
    monkeypatch.setattr(mod.time, "sleep", lambda *_: None)
    recs = mod.fetch_species("Fishus testus", 2)
    assert recs == [("AB1.1", "ACGT" * 150)]


# ---------------------------------------------------------------------------
# Model v2 pipeline: preprocessing, fish check decisions, checkpoint metadata
# ---------------------------------------------------------------------------
def test_squarepad_keeps_whole_image_and_aspect():
    from app.preprocessing import SquarePad, geometry_transform, SQUAREPAD_MODE, LEGACY_MODE
    img = Image.new("RGB", (400, 100), (255, 0, 0))
    sq = SquarePad()(img)
    assert sq.size == (400, 400)
    assert sq.getpixel((200, 200)) == (255, 0, 0)          # fish kept in the centre
    assert geometry_transform(SQUAREPAD_MODE)(img).size == (224, 224)
    # legacy centre-crop cuts the long image: the left edge is lost
    legacy = geometry_transform(LEGACY_MODE)(img)
    assert legacy.size == (224, 224)


def test_predictor_uses_preprocessing_from_metadata():
    from app.predictor import get_predictor
    p = get_predictor()
    assert p.preprocessing == p.meta.get("preprocessing")
    assert p.info()["supported_species"] == p.num_classes - len(p.invalid_class_indices) == 215


def test_fish_gate_classify_rules():
    from app.fish_gate import classify
    assert classify(0.01, 0.02) == "no_fish"
    assert classify(0.5, 0.6) == "fish"
    assert classify(0.1, 0.4) == "uncertain"


class _FakeGate:
    def __init__(self, verdict):
        self.verdict = verdict

    def assess(self, _t):
        return {"available": True, "status": "ready", "verdict": self.verdict, "fish_probability": 0.5,
                "imagenet_top_label": "laptop" if self.verdict == "no_fish" else "rock beauty",
                "closest_imagenet_fish": "rock beauty"}


def test_rejection_reasons_follow_fish_check(monkeypatch):
    import app.predictor as pr
    p = pr.get_predictor()
    img = _fishlike()  # the untrained-looking drawing gets a low-confidence prediction
    monkeypatch.setattr(pr, "get_fish_gate", lambda: _FakeGate("no_fish"))
    assert p.predict(img)["rejection_reason"] == "not_a_fish"
    monkeypatch.setattr(pr, "get_fish_gate", lambda: _FakeGate("fish"))
    r = p.predict(img)
    assert r["rejection_reason"] == "unsupported_species" and "215 species" in r["message"]
    monkeypatch.setattr(pr, "get_fish_gate", lambda: _FakeGate("uncertain"))
    assert p.predict(img)["rejection_reason"] == "low_confidence"


def test_fish_gate_unavailable_is_reported(monkeypatch):
    import app.predictor as pr

    class Off:
        def assess(self, _t):
            return {"available": False, "status": "unavailable", "error": "offline"}

    monkeypatch.setattr(pr, "get_fish_gate", lambda: Off())
    r = pr.get_predictor().predict(_fishlike())
    assert r["fish_check"]["available"] is False and r["rejection_reason"] == "low_confidence"


def test_fish_gate_summary_with_fake_categories():
    import torch
    from app.fish_gate import FishGate
    g = FishGate()
    g.categories = ["tench", "rock beauty", "coral reef", "laptop"]
    g.fish_idx, g.aquatic_idx = [0, 1], [2]
    s = g.summarise(torch.tensor([0.05, 0.6, 0.05, 0.3]))
    assert s["verdict"] == "fish" and s["closest_imagenet_fish"] == "rock beauty"
    s = g.summarise(torch.tensor([0.01, 0.01, 0.02, 0.96]))
    assert s["verdict"] == "no_fish"


def test_model_info_reports_version_and_species():
    j = client.get("/model-info").json()
    assert j["supported_species"] == 215 and j["model_version"] == "v1.1-215sp-30ep"
    assert "fish_check_status" in j
