"""Tests for the provider-based AI hairstyle architecture."""

from __future__ import annotations

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.face_analysis.analyzer import FaceAnalyzer
from app.main import app
from app.providers import ProviderManager, ProviderRequest
from app.segmentation.hair_segmenter import HairSegmenter

HEADERS = {"X-Internal-Key": settings.ai_service_internal_key}


def test_providers_endpoint_lists_all_engines() -> None:
    client = TestClient(app)
    res = client.get("/providers", headers=HEADERS)
    assert res.status_code == 200
    body = res.json()
    ids = {p["provider_id"] for p in body["providers"]}
    assert {"youcam", "lightx", "sd15_inpainting", "landmark_composite"}.issubset(ids)
    assert body["active_provider"] == "landmark_composite"


def test_unconfigured_commercial_provider_raises_not_fake_image() -> None:
    seg = HairSegmenter()
    manager = ProviderManager(segmenter=seg)
    img = cv2.imread("tests/fixtures/portrait_1.jpg")
    assert img is not None
    fa = FaceAnalyzer().analyze(img)
    assert fa.landmarks_px is not None

    with pytest.raises(RuntimeError, match="not configured"):
        manager._providers["youcam"].generate(
            ProviderRequest(
                bgr_image=img,
                landmarks_px=fa.landmarks_px,
                try_on_type="hairstyle",
                hairstyle_slug="textured-quiff",
            )
        )


def test_landmark_compositor_clamps_and_preserves_identity() -> None:
    seg = HairSegmenter()
    analyzer = FaceAnalyzer()
    manager = ProviderManager(segmenter=seg, analyzer=analyzer)
    img = cv2.imread("tests/fixtures/portrait_1.jpg")
    assert img is not None
    fa = analyzer.analyze(img)
    assert fa.landmarks_px is not None

    out = manager.generate(
        ProviderRequest(
            bgr_image=img,
            landmarks_px=fa.landmarks_px,
            try_on_type="hairstyle",
            hairstyle_slug="textured-quiff",
            hairstyle_name="Textured Quiff",
            reference_bgr=img,
        )
    )
    assert out.result_bgr.shape == img.shape
    assert out.result_bgr.dtype == np.uint8
    assert out.provider_id == "landmark_composite"
    assert out.is_generative is False

    inner_mask = HairSegmenter.get_inner_face_mask(img.shape[:2], fa.landmarks_px) > 0.75
    a = img[inner_mask].astype(np.float32).flatten()
    b = out.result_bgr[inner_mask].astype(np.float32).flatten()
    cosine = float(np.dot(a, b) / (np.linalg.norm(a) * np.linalg.norm(b)))
    assert cosine > 0.995
