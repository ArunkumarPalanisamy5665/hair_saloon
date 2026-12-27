"""
Google Gemini Generative Image Editing Provider (gemini-2.5-flash-image).

Supports photorealistic identity-preserving edits for:
- Hairstyle try-on (optionally conditioned on a reference hairstyle image)
- Custom reference hairstyle transfer
- Beard & moustache (meesai) styles (including combined +moustache)
- Hair colour changes
"""

from __future__ import annotations

import base64
from typing import Optional

import cv2
import httpx
import numpy as np

from app.config import settings
from app.providers.base import (
    HairstyleProvider,
    ProviderHealth,
    ProviderRequest,
    ProviderResult,
)
from app.providers.fal_provider import build_hairstyle_prompt


def _encode_jpeg_b64(bgr_image: np.ndarray, quality: int = 90) -> str:
    ok, buf = cv2.imencode(".jpg", bgr_image, [int(cv2.IMWRITE_JPEG_QUALITY), quality])
    if not ok:
        raise RuntimeError("Failed to encode image for Gemini API")
    return base64.b64encode(buf.tobytes()).decode("ascii")


class GeminiHairstyleProvider(HairstyleProvider):
    provider_id = "gemini"
    name = "Google Gemini Image Edit"
    commercial_approved = True
    is_generative = True
    estimated_cost_usd = 0.03

    def health(self) -> ProviderHealth:
        if not settings.ai_enable_gemini:
            return ProviderHealth(
                provider_id=self.provider_id,
                name=self.name,
                available=False,
                configured=bool(settings.gemini_api_key and settings.gemini_api_key.strip()),
                commercial_approved=self.commercial_approved,
                is_generative=self.is_generative,
                estimated_cost_usd=self.estimated_cost_usd,
                reason="Disabled by AI_ENABLE_GEMINI=false",
            )
        configured = bool(settings.gemini_api_key and settings.gemini_api_key.strip())
        return ProviderHealth(
            provider_id=self.provider_id,
            name=self.name,
            available=configured,
            configured=configured,
            commercial_approved=self.commercial_approved,
            is_generative=self.is_generative,
            estimated_cost_usd=self.estimated_cost_usd,
            reason=None if configured else "GEMINI_API_KEY not configured",
        )

    def _build_parts(self, req: ProviderRequest) -> list[dict]:
        prompt = build_hairstyle_prompt(req)
        parts: list[dict] = []

        if req.try_on_type in ("hairstyle", "combined") and req.reference_bgr is not None:
            parts.append(
                {
                    "text": (
                        "Edit ONLY the person in the FIRST image. Use the SECOND image strictly as a hairstyle reference "
                        "(copy the haircut shape, length, parting, and texture onto the person in the FIRST image, "
                        "NOT the second person's face). "
                        f"{prompt}"
                    )
                }
            )
            parts.append(
                {
                    "inlineData": {
                        "mimeType": "image/jpeg",
                        "data": _encode_jpeg_b64(req.bgr_image),
                    }
                }
            )
            parts.append(
                {
                    "inlineData": {
                        "mimeType": "image/jpeg",
                        "data": _encode_jpeg_b64(req.reference_bgr),
                    }
                }
            )
        else:
            parts.append(
                {
                    "text": (
                        "Edit ONLY the person in this portrait photo. "
                        f"{prompt}"
                    )
                }
            )
            parts.append(
                {
                    "inlineData": {
                        "mimeType": "image/jpeg",
                        "data": _encode_jpeg_b64(req.bgr_image),
                    }
                }
            )

        return parts

    def generate(self, req: ProviderRequest) -> ProviderResult:
        if not settings.ai_enable_gemini:
            raise RuntimeError("Gemini provider is disabled (AI_ENABLE_GEMINI=false)")
        api_key: Optional[str] = settings.gemini_api_key
        if not api_key or not api_key.strip():
            raise RuntimeError("Gemini provider is not configured (missing GEMINI_API_KEY)")

        model_name = (settings.gemini_model or "gemini-2.5-flash-image").strip()
        endpoint_url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent"
            f"?key={api_key.strip()}"
        )
        payload = {
            "contents": [{"parts": self._build_parts(req)}],
            "generationConfig": {
                "responseModalities": ["IMAGE", "TEXT"],
            },
        }

        timeout = httpx.Timeout(max(45.0, settings.provider_timeout_seconds))
        with httpx.Client(timeout=timeout) as client:
            resp = client.post(endpoint_url, json=payload)
            if resp.status_code >= 400:
                err_preview = resp.text[:300]
                raise RuntimeError(f"Gemini API failed ({resp.status_code}): {err_preview}")

            data = resp.json()

        candidates = data.get("candidates") or []
        for cand in candidates:
            content_parts = (cand.get("content") or {}).get("parts") or []
            for part in content_parts:
                inline = part.get("inlineData") or part.get("inline_data")
                if inline and inline.get("data"):
                    raw = base64.b64decode(inline["data"])
                    arr = np.frombuffer(raw, dtype=np.uint8)
                    out_bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
                    if out_bgr is not None:
                        return ProviderResult(
                            result_bgr=out_bgr,
                            provider_id=self.provider_id,
                            model_name=f"Gemini ({model_name})",
                            model_version=model_name,
                            is_generative=True,
                            estimated_cost_usd=self.estimated_cost_usd,
                        )

        raise RuntimeError(
            "Gemini response did not include an edited image (try another photo or check model quota)."
        )
