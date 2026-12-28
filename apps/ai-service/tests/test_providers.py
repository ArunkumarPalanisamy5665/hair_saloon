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


def test_providers_endpoint_lists_all_engines(monkeypatch) -> None:
    monkeypatch.setattr(settings, "fal_key", None)
    monkeypatch.setattr(settings, "ai_hairstyle_provider", "fal")
    monkeypatch.setattr(settings, "ai_allow_local_compositor", False)
    client = TestClient(app)
    res = client.get("/providers", headers=HEADERS)
    assert res.status_code == 200
    body = res.json()
    by_id = {p["provider_id"]: p for p in body["providers"]}
    assert {"fal", "youcam", "lightx", "sd15_inpainting", "landmark_composite"}.issubset(by_id.keys())
    assert by_id["lightx"]["available"] is False
    assert "verified" in (by_id["lightx"]["reason"] or "").lower()
    assert by_id["youcam"]["available"] is False
    assert "verified" in (by_id["youcam"]["reason"] or "").lower()
    assert by_id["landmark_composite"]["available"] is False
    assert body["active_provider"] is None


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


def test_landmark_compositor_clamps_and_preserves_identity(monkeypatch) -> None:
    monkeypatch.setattr(settings, "ai_hairstyle_provider", "landmark_composite")
    monkeypatch.setattr(settings, "ai_allow_local_compositor", True)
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
    assert out.model_version == "2.2.0"
    assert out.is_generative is False

    inner_mask = HairSegmenter.get_inner_face_mask(img.shape[:2], fa.landmarks_px) > 0.75
    a = img[inner_mask].astype(np.float32).flatten()
    b = out.result_bgr[inner_mask].astype(np.float32).flatten()
    cosine = float(np.dot(a, b) / (np.linalg.norm(a) * np.linalg.norm(b)))
    assert cosine > 0.995


def test_landmark_compositor_fails_on_missing_or_invalid_reference(monkeypatch) -> None:
    monkeypatch.setattr(settings, "ai_hairstyle_provider", "landmark_composite")
    monkeypatch.setattr(settings, "ai_allow_local_compositor", True)
    seg = HairSegmenter()
    analyzer = FaceAnalyzer()
    manager = ProviderManager(segmenter=seg, analyzer=analyzer)
    img = cv2.imread("tests/fixtures/portrait_1.jpg")
    assert img is not None
    fa = analyzer.analyze(img)
    assert fa.landmarks_px is not None

    with pytest.raises(RuntimeError, match="Reference image is required"):
        manager.generate(
            ProviderRequest(
                bgr_image=img,
                landmarks_px=fa.landmarks_px,
                try_on_type="hairstyle",
                hairstyle_slug="buzz-cut",
                reference_bgr=None,
            )
        )

    blank_ref = np.full((256, 256, 3), 200, dtype=np.uint8)
    with pytest.raises(RuntimeError, match="Failed to transfer reference hairstyle"):
        manager.generate(
            ProviderRequest(
                bgr_image=img,
                landmarks_px=fa.landmarks_px,
                try_on_type="hairstyle",
                hairstyle_slug="buzz-cut",
                reference_bgr=blank_ref,
            )
        )


def test_try_on_uses_aligned_image_for_rotated_input(monkeypatch) -> None:
    import base64

    monkeypatch.setattr(settings, "ai_hairstyle_provider", "landmark_composite")
    monkeypatch.setattr(settings, "ai_allow_local_compositor", True)
    client = TestClient(app)
    img = cv2.imread("tests/fixtures/portrait_1.jpg")
    assert img is not None
    rotated = cv2.rotate(img, cv2.ROTATE_90_CLOCKWISE)
    ok_r, buf_r = cv2.imencode(".jpg", rotated)
    ok_u, buf_u = cv2.imencode(".jpg", img)
    assert ok_r and ok_u

    res = client.post(
        "/try-on",
        headers=HEADERS,
        json={
            "image_base64": base64.b64encode(buf_r.tobytes()).decode("ascii"),
            "reference_image_base64": base64.b64encode(buf_u.tobytes()).decode("ascii"),
            "try_on_type": "hairstyle",
            "hairstyle_slug": "textured-quiff",
        },
    )
    assert res.status_code == 200
    out_bytes = base64.b64decode(res.json()["result_image_base64"])
    out_img = cv2.imdecode(np.frombuffer(out_bytes, dtype=np.uint8), cv2.IMREAD_COLOR)
    assert out_img is not None
    # Output must be upright (height > width), matching aligned_bgr instead of unrotated sideways input
    assert out_img.shape[0] > out_img.shape[1]


def test_diffusion_letterbox_preserves_aspect_ratio() -> None:
    from app.providers.diffusion_provider import (
        crop_and_resize_from_square,
        resize_and_pad_square,
    )

    non_square = np.zeros((800, 400, 3), dtype=np.uint8)
    non_square[200:600, 100:300] = (0, 255, 0)
    square, meta = resize_and_pad_square(
        non_square,
        target_size=512,
        interpolation=cv2.INTER_AREA,
        border_mode=cv2.BORDER_CONSTANT,
        pad_value=(0, 0, 0),
    )
    assert square.shape == (512, 512, 3)
    # 800x400 fits into 512x256 with 128px horizontal padding on each side
    assert meta == (400, 800, 128, 0, 256, 512)
    restored = crop_and_resize_from_square(square, meta, interpolation=cv2.INTER_NEAREST)
    assert restored.shape == non_square.shape
    assert np.array_equal(restored[250:550, 150:250], non_square[250:550, 150:250])


def test_local_compositor_blocked_by_default(monkeypatch) -> None:
    monkeypatch.setattr(settings, "ai_hairstyle_provider", "landmark_composite")
    monkeypatch.setattr(settings, "ai_allow_local_compositor", False)
    seg = HairSegmenter()
    analyzer = FaceAnalyzer()
    manager = ProviderManager(segmenter=seg, analyzer=analyzer)
    img = cv2.imread("tests/fixtures/portrait_1.jpg")
    assert img is not None
    fa = analyzer.analyze(img)
    assert fa.landmarks_px is not None

    with pytest.raises(RuntimeError, match="Local compositor is disabled"):
        manager.generate(
            ProviderRequest(
                bgr_image=img,
                landmarks_px=fa.landmarks_px,
                try_on_type="hairstyle",
                hairstyle_slug="textured-quiff",
                reference_bgr=img,
            )
        )


def test_fal_provider_sends_privacy_headers_and_decodes_data_uri(monkeypatch) -> None:
    import base64
    import json
    from unittest.mock import MagicMock

    import httpx

    from app.providers.fal_provider import FalHairstyleProvider

    monkeypatch.setattr(settings, "fal_key", "test-fal-key-123")
    monkeypatch.setattr(settings, "ai_enable_fal", True)
    monkeypatch.setattr(settings, "ai_hairstyle_provider", "fal")
    monkeypatch.setattr(settings, "ai_allow_local_compositor", False)

    img = cv2.imread("tests/fixtures/portrait_1.jpg")
    assert img is not None
    ok, buf = cv2.imencode(".jpg", img)
    assert ok
    out_data_uri = "data:image/jpeg;base64," + base64.b64encode(buf.tobytes()).decode("ascii")

    captured: dict = {}

    def fake_post(self, url, headers=None, json=None):  # type: ignore[no-untyped-def]
        captured["url"] = url
        captured["headers"] = headers
        captured["json"] = json
        resp = MagicMock()
        resp.status_code = 200
        resp.json.return_value = {"images": [{"url": out_data_uri}], "seed": 42}
        return resp

    monkeypatch.setattr(httpx.Client, "post", fake_post)

    provider = FalHairstyleProvider()
    fa = FaceAnalyzer().analyze(img)
    assert fa.landmarks_px is not None
    res = provider.generate(
        ProviderRequest(
            bgr_image=img,
            landmarks_px=fa.landmarks_px,
            try_on_type="hairstyle",
            hairstyle_slug="textured-quiff",
            hairstyle_name="Textured Quiff",
            hairstyle_description="Clean tapered sides with volume on top.",
        )
    )

    assert captured["url"].endswith("/fal-ai/image-editing/hair-change")
    assert captured["headers"]["Authorization"] == "Key test-fal-key-123"
    assert captured["headers"]["X-Fal-Store-IO"] == "0"
    lifecycle = json.loads(captured["headers"]["X-Fal-Object-Lifecycle-Preference"])
    assert lifecycle["expiration_duration_seconds"] == settings.fal_object_ttl_seconds
    assert lifecycle["initial_acl"]["default"] == "hide"
    assert captured["json"]["sync_mode"] is True
    assert captured["json"]["image_url"].startswith("data:image/jpeg;base64,")
    assert "Textured Quiff" in captured["json"]["prompt"]
    assert res.provider_id == "fal"
    assert res.is_generative is True
    assert res.result_bgr.shape == img.shape


def test_fal_failure_raises_without_silent_fallback(monkeypatch) -> None:
    from unittest.mock import MagicMock

    import httpx

    monkeypatch.setattr(settings, "fal_key", "test-fal-key-123")
    monkeypatch.setattr(settings, "ai_enable_fal", True)
    monkeypatch.setattr(settings, "ai_hairstyle_provider", "fal")
    monkeypatch.setattr(settings, "ai_fallback_provider", None)
    monkeypatch.setattr(settings, "ai_allow_local_compositor", False)

    def fake_post(self, url, headers=None, json=None):  # type: ignore[no-untyped-def]
        resp = MagicMock()
        resp.status_code = 500
        resp.text = "Internal server error"
        return resp

    monkeypatch.setattr(httpx.Client, "post", fake_post)

    seg = HairSegmenter()
    analyzer = FaceAnalyzer()
    manager = ProviderManager(segmenter=seg, analyzer=analyzer)
    img = cv2.imread("tests/fixtures/portrait_1.jpg")
    assert img is not None
    fa = analyzer.analyze(img)
    assert fa.landmarks_px is not None

    with pytest.raises(RuntimeError, match="fal.ai request failed"):
        manager.generate(
            ProviderRequest(
                bgr_image=img,
                landmarks_px=fa.landmarks_px,
                try_on_type="hairstyle",
                hairstyle_slug="textured-quiff",
                reference_bgr=img,
            )
        )


def test_fal_disabled_by_config_flag(monkeypatch) -> None:
    monkeypatch.setattr(settings, "fal_key", "test-fal-key-123")
    monkeypatch.setattr(settings, "ai_enable_fal", False)
    monkeypatch.setattr(settings, "ai_hairstyle_provider", "fal")
    monkeypatch.setattr(settings, "ai_allow_local_compositor", False)

    seg = HairSegmenter()
    analyzer = FaceAnalyzer()
    manager = ProviderManager(segmenter=seg, analyzer=analyzer)
    by_id = {p.provider_id: p for p in manager.list_health()}
    assert by_id["fal"].available is False
    assert "AI_ENABLE_FAL=false" in (by_id["fal"].reason or "")

    img = cv2.imread("tests/fixtures/portrait_1.jpg")
    assert img is not None
    fa = analyzer.analyze(img)
    assert fa.landmarks_px is not None
    with pytest.raises(RuntimeError, match="AI_ENABLE_FAL=false"):
        manager.generate(
            ProviderRequest(
                bgr_image=img,
                landmarks_px=fa.landmarks_px,
                try_on_type="hairstyle",
                hairstyle_slug="textured-quiff",
                reference_bgr=img,
            )
        )
