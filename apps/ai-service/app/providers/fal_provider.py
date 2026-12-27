"""
fal.ai Generative Hairstyle Provider (fal-ai/image-editing/hair-change).

Privacy controls (per fal.ai docs):
- Sends source portrait as a base64 data URI (no CDN upload for input photo).
- Sends `sync_mode: true` so the generated output is returned inline as a data URI
  and is not retained in request history.
- Sends `X-Fal-Store-IO: 0` to disable request/response payload storage.
- Sends `X-Fal-Object-Lifecycle-Preference` with a short TTL and `initial_acl.default = "hide"`
  in case any object touches fal CDN v3.
"""

from __future__ import annotations

import base64
import json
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

SUPPORTED_ASPECT_RATIOS: list[tuple[str, float]] = [
    ("21:9", 21.0 / 9.0),
    ("16:9", 16.0 / 9.0),
    ("3:2", 3.0 / 2.0),
    ("4:3", 4.0 / 3.0),
    ("1:1", 1.0),
    ("3:4", 3.0 / 4.0),
    ("2:3", 2.0 / 3.0),
    ("9:16", 9.0 / 16.0),
    ("9:21", 9.0 / 21.0),
]


def select_closest_aspect_ratio(width: int, height: int) -> str:
    ratio = width / float(max(1, height))
    return min(SUPPORTED_ASPECT_RATIOS, key=lambda item: abs(item[1] - ratio))[0]


def _decode_image_from_url_or_data_uri(url: str, client: httpx.Client) -> np.ndarray:
    if url.startswith("data:"):
        _, b64_part = url.split(",", 1)
        raw = base64.b64decode(b64_part)
    else:
        resp = client.get(url)
        if resp.status_code >= 400:
            raise RuntimeError(f"Failed to download fal.ai output image ({resp.status_code})")
        raw = resp.content

    arr = np.frombuffer(raw, dtype=np.uint8)
    out_bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if out_bgr is None:
        raise RuntimeError("fal.ai output image could not be decoded")
    return out_bgr


BEARD_PROMPT_MAP: dict[str, str] = {
    "clean-shaven": "clean-shaven smooth jawline with no beard and no moustache",
    "designer-stubble": "even natural 2-3mm designer stubble beard framing the jawline with realistic fine hair texture",
    "short-boxed-beard": "neat short boxed beard with crisp cheek lines and tapered jaw definition with realistic hair strands",
    "full-groomed-beard": "full groomed natural beard with balanced volume and realistic dense facial hair strands",
    "classic-goatee": "classic trimmed goatee framing the chin with realistic hair texture",
    "tailored-moustache": "clean tailored natural moustache above the upper lip with realistic hair strands",
}


def build_beard_clause(beard_style_slug: str) -> str:
    slug = beard_style_slug.lower()
    add_moustache = "+moustache" in slug or "+mustache" in slug
    base_slug = slug.replace("+moustache", "").replace("+mustache", "").strip()
    base_desc = BEARD_PROMPT_MAP.get(base_slug, base_slug.replace("-", " "))
    if add_moustache and base_slug not in ("clean-shaven", "tailored-moustache"):
        return f"{base_desc}, paired with a neatly trimmed natural moustache"
    return base_desc


def build_hairstyle_prompt(req: ProviderRequest) -> str:
    parts: list[str] = []

    if req.try_on_type in ("hairstyle", "combined") and (req.hairstyle_name or req.hairstyle_slug):
        style_label = req.hairstyle_name or (req.hairstyle_slug or "natural hairstyle").replace("-", " ")
        desc = f", {req.hairstyle_description.strip()}" if req.hairstyle_description else ""
        parts.append(f"{style_label} hairstyle{desc}")

    if req.try_on_type in ("hair_colour", "combined") and req.hair_colour_hex:
        parts.append(f"hair dyed naturally in {req.hair_colour_hex} tone with realistic highlights and shine")

    if req.try_on_type in ("beard", "combined") and req.beard_style_slug:
        parts.append(build_beard_clause(req.beard_style_slug))

    edit_instruction = "; ".join(parts) if parts else "subtle natural grooming refresh"
    return (
        f"Apply: {edit_instruction}. "
        "Keep the person's face shape, identity, skin tone, eyes, eyebrows, expression, glasses, ears, clothing, lighting, and background completely unchanged. "
        "Produce a photorealistic portrait with natural hair strands and seamless skin blending."
    )


class FalHairstyleProvider(HairstyleProvider):
    provider_id = "fal"
    name = "fal.ai Hair Change (fal-ai/image-editing/hair-change)"
    commercial_approved = True
    is_generative = True
    estimated_cost_usd = 0.04

    def health(self) -> ProviderHealth:
        if not settings.ai_enable_fal:
            return ProviderHealth(
                provider_id=self.provider_id,
                name=self.name,
                available=False,
                configured=bool(settings.fal_key and settings.fal_key.strip()),
                commercial_approved=self.commercial_approved,
                is_generative=self.is_generative,
                estimated_cost_usd=self.estimated_cost_usd,
                reason="Disabled by AI_ENABLE_FAL=false",
            )
        configured = bool(settings.fal_key and settings.fal_key.strip())
        return ProviderHealth(
            provider_id=self.provider_id,
            name=self.name,
            available=configured,
            configured=configured,
            commercial_approved=self.commercial_approved,
            is_generative=self.is_generative,
            estimated_cost_usd=self.estimated_cost_usd,
            reason=None if configured else "FAL_KEY not configured",
        )

    def _build_headers(self, api_key: str) -> dict[str, str]:
        lifecycle_pref = {
            "expiration_duration_seconds": settings.fal_object_ttl_seconds,
            "initial_acl": {
                "default": "hide",
                "rules": [],
            },
        }
        return {
            "Authorization": f"Key {api_key}",
            "Content-Type": "application/json",
            "X-Fal-Store-IO": "0",
            "X-Fal-Object-Lifecycle-Preference": json.dumps(lifecycle_pref),
        }

    def generate(self, req: ProviderRequest) -> ProviderResult:
        if not settings.ai_enable_fal:
            raise RuntimeError("fal.ai provider is disabled (AI_ENABLE_FAL=false)")
        api_key: Optional[str] = settings.fal_key
        if not api_key or not api_key.strip():
            raise RuntimeError("fal.ai provider is not configured (missing FAL_KEY)")

        ok, src_buf = cv2.imencode(".jpg", req.bgr_image, [int(cv2.IMWRITE_JPEG_QUALITY), 92])
        if not ok:
            raise RuntimeError("Failed to encode source portrait for fal.ai")

        h, w = req.bgr_image.shape[:2]
        image_data_uri = "data:image/jpeg;base64," + base64.b64encode(src_buf.tobytes()).decode("ascii")
        payload = {
            "image_url": image_data_uri,
            "prompt": build_hairstyle_prompt(req),
            "aspect_ratio": select_closest_aspect_ratio(w, h),
            "output_format": "jpeg",
            "guidance_scale": 3.5,
            "safety_tolerance": "2",
            "sync_mode": True,
        }

        endpoint_url = f"{settings.fal_api_base_url.rstrip('/')}/{settings.fal_endpoint.lstrip('/')}"
        headers = self._build_headers(api_key.strip())
        timeout = httpx.Timeout(settings.provider_timeout_seconds)

        with httpx.Client(timeout=timeout) as client:
            resp = client.post(endpoint_url, headers=headers, json=payload)
            if resp.status_code >= 400:
                raise RuntimeError(f"fal.ai request failed ({resp.status_code}): {resp.text[:300]}")

            data = resp.json()
            images = data.get("images") or []
            if not images or not images[0].get("url"):
                raise RuntimeError("fal.ai response did not include an output image")

            out_bgr = _decode_image_from_url_or_data_uri(images[0]["url"], client)

        return ProviderResult(
            result_bgr=out_bgr,
            provider_id=self.provider_id,
            model_name=self.name,
            model_version="image-editing/hair-change",
            is_generative=True,
            estimated_cost_usd=self.estimated_cost_usd,
        )
