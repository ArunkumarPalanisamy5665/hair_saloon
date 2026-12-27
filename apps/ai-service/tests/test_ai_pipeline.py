"""
Pytest suite for StyleAI Inference Service.
Tests model registry licensing, face analysis, quality rejection,
hair segmentation, hair colour preview, hairstyle transfer, and beard preview.
"""

from __future__ import annotations

import base64
import urllib.request
from pathlib import Path

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from app.model_registry import MODEL_REGISTRY

client = TestClient(app)
AUTH_HEADERS = {"X-Internal-Key": settings.ai_service_internal_key}

TEST_PORTRAIT_PATH = Path(__file__).parent / "fixtures" / "test_portrait.jpg"
# Public domain / CC0 portrait from Wikimedia Commons (or fallback to MediaPipe sample)
SAMPLE_FACE_URL = "https://storage.googleapis.com/mediapipe-assets/portrait.jpg"


def get_sample_portrait_bgr() -> np.ndarray:
    TEST_PORTRAIT_PATH.parent.mkdir(parents=True, exist_ok=True)
    if not TEST_PORTRAIT_PATH.exists():
        try:
            urllib.request.urlretrieve(SAMPLE_FACE_URL, TEST_PORTRAIT_PATH)
        except Exception:
            # Fallback to OpenCV Haar/test portrait or synthetic realistic face if offline
            pass
    if TEST_PORTRAIT_PATH.exists():
        img = cv2.imread(str(TEST_PORTRAIT_PATH))
        if img is not None:
            return img
    pytest.skip("Sample portrait could not be downloaded for offline test")
    return np.zeros((512, 512, 3), dtype=np.uint8)


def encode_bgr_b64(img: np.ndarray) -> str:
    ok, buf = cv2.imencode(".jpg", img)
    assert ok
    return base64.b64encode(buf.tobytes()).decode("ascii")


def test_health_endpoint():
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["device"] in ("cpu", "mps", "cuda")


def test_models_requires_internal_key():
    res = client.get("/models")
    assert res.status_code == 401


def test_models_all_commercially_approved():
    res = client.get("/models", headers=AUTH_HEADERS)
    assert res.status_code == 200
    models = res.json()["models"]
    assert len(models) >= 5
    for m in models:
        assert m["commercial_approved"] is True
    for k, entry in MODEL_REGISTRY.items():
        assert entry.commercial_approved is True, f"{k} is not commercially approved"


def test_analyze_blank_image_returns_poor_quality():
    blank = np.zeros((512, 512, 3), dtype=np.uint8)
    res = client.post(
        "/analyze-face",
        headers=AUTH_HEADERS,
        json={"image_base64": encode_bgr_b64(blank)},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["face_shape"] == "undetermined"
    assert data["quality_status"] == "poor"
    assert data["quality_report"]["passed"] is False
    assert data["quality_report"]["face_count"] == 0


def test_try_on_rejects_blank_image():
    blank = np.zeros((512, 512, 3), dtype=np.uint8)
    res = client.post(
        "/try-on",
        headers=AUTH_HEADERS,
        json={
            "image_base64": encode_bgr_b64(blank),
            "try_on_type": "hair_colour",
            "hair_colour_hex": "#8B4513",
        },
    )
    assert res.status_code == 422


def test_full_portrait_analysis_and_try_on_pipeline(monkeypatch):
    monkeypatch.setattr(settings, "ai_hairstyle_provider", "landmark_composite")
    monkeypatch.setattr(settings, "ai_allow_local_compositor", True)
    portrait = get_sample_portrait_bgr()
    b64 = encode_bgr_b64(portrait)

    # 1. Face analysis
    res = client.post("/analyze-face", headers=AUTH_HEADERS, json={"image_base64": b64})
    assert res.status_code == 200
    analysis = res.json()
    assert analysis["quality_report"]["face_count"] == 1
    assert analysis["face_shape"] in ("oval", "round", "square", "heart", "diamond", "oblong")
    assert analysis["proportions"] is not None
    assert analysis["proportions"]["length_to_width_ratio"] > 0.5

    # 2. Hair colour preview
    res_col = client.post(
        "/try-on",
        headers=AUTH_HEADERS,
        json={
            "image_base64": b64,
            "try_on_type": "hair_colour",
            "hair_colour_hex": "#A52A2A",
            "colour_intensity": 0.7,
        },
    )
    assert res_col.status_code == 200
    assert res_col.json()["ai_label"] in ("AI-generated preview", "Approximate composite preview")
    assert "provider_id" in res_col.json()
    assert "is_generative" in res_col.json()
    assert len(res_col.json()["result_image_base64"]) > 1000

    # 3a. Hairstyle try-on without reference image must fail explicitly (no fake unchanged success)
    res_style_missing_ref = client.post(
        "/try-on",
        headers=AUTH_HEADERS,
        json={
            "image_base64": b64,
            "try_on_type": "hairstyle",
            "hairstyle_slug": "textured-quiff",
        },
    )
    assert res_style_missing_ref.status_code == 503
    assert res_style_missing_ref.json()["detail"]["code"] == "PROVIDER_FAILED"

    # 3b. Hairstyle try-on with reference image succeeds
    res_style = client.post(
        "/try-on",
        headers=AUTH_HEADERS,
        json={
            "image_base64": b64,
            "try_on_type": "hairstyle",
            "hairstyle_slug": "textured-quiff",
            "reference_image_base64": b64,
        },
    )
    assert res_style.status_code == 200
    assert len(res_style.json()["result_image_base64"]) > 1000

    # 4. Beard preview
    res_beard = client.post(
        "/try-on",
        headers=AUTH_HEADERS,
        json={
            "image_base64": b64,
            "try_on_type": "beard",
            "beard_style_slug": "short-boxed-beard",
        },
    )
    assert res_beard.status_code == 200
    assert len(res_beard.json()["result_image_base64"]) > 1000
