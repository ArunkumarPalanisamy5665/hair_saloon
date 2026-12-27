"""
OpenAI Generative Image Editing Provider (gpt-image-1 via /v1/images/edits).

Supports photorealistic identity-preserving edits for:
- Hairstyle try-on (sends both user portrait and reference hairstyle image)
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
from app.providers.fal_provider import build_beard_clause


def _encode_png_bytes(bgr_image: np.ndarray) -> bytes:
    ok, buf = cv2.imencode(".png", bgr_image)
    if not ok:
        raise RuntimeError("Failed to encode image as PNG for OpenAI API")
    return buf.tobytes()


def _select_openai_size(width: int, height: int) -> str:
    ratio = width / float(max(1, height))
    if ratio < 0.85:
        return "1024x1536"
    if ratio > 1.18:
        return "1536x1024"
    return "1024x1024"


def build_openai_edit_prompt(req: ProviderRequest) -> str:
    edits: list[str] = []

    if req.try_on_type in ("hairstyle", "combined") and (req.hairstyle_name or req.hairstyle_slug):
        if req.reference_bgr is not None:
            style_label = req.hairstyle_name or (req.hairstyle_slug or "reference hairstyle").replace("-", " ")
            edits.append(
                f"replace ONLY the hair of the person in the FIRST image with the exact hairstyle "
                f"({style_label}) shown on the person in the SECOND image — matching the haircut shape, "
                "length, parting, volume, and natural hair strand texture, WITHOUT copying the second person's face"
            )
        else:
            style_label = req.hairstyle_name or (req.hairstyle_slug or "natural hairstyle").replace("-", " ")
            desc = f" ({req.hairstyle_description.strip()})" if req.hairstyle_description else ""
            edits.append(
                f"replace ONLY the person's hair with a realistic {style_label}{desc} haircut with natural hairline and strands"
            )

    if req.try_on_type in ("hair_colour", "combined") and req.hair_colour_hex:
        edits.append(
            f"dye the person's hair naturally to tone {req.hair_colour_hex} with realistic lighting, roots, and sheen"
        )

    if req.try_on_type in ("beard", "combined") and req.beard_style_slug:
        edits.append(
            f"give the person a realistic {build_beard_clause(req.beard_style_slug)} with natural facial hair strands, "
            "density gradient, and seamless skin blending along the cheeks, jaw, and upper lip"
        )

    action = "; AND ".join(edits) if edits else "perform a subtle natural grooming refresh"
    return (
        f"Photorealistic portrait edit: {action}. "
        "CRITICAL PRESERVATION RULES: Keep the exact same person from the first image. "
        "Do NOT alter their face shape, eyes, eyebrows, nose, lips, skin tone, expression, glasses/spectacles, "
        "ears, neck, hands, clothing, camera angle, lighting direction, or background. "
        "The edited hair/facial hair must match the exact photo lighting, grain, and colour temperature with zero artifacts, "
        "no flat painted edges, no smudged forehead bands, and no overlaid hair over clothing where it does not belong."
    )


class OpenAiHairstyleProvider(HairstyleProvider):
    provider_id = "openai"
    name = "OpenAI Image Edit (gpt-image-1)"
    commercial_approved = True
    is_generative = True
    estimated_cost_usd = 0.04

    def health(self) -> ProviderHealth:
        if not settings.ai_enable_openai:
            return ProviderHealth(
                provider_id=self.provider_id,
                name=self.name,
                available=False,
                configured=bool(settings.openai_api_key and settings.openai_api_key.strip()),
                commercial_approved=self.commercial_approved,
                is_generative=self.is_generative,
                estimated_cost_usd=self.estimated_cost_usd,
                reason="Disabled by AI_ENABLE_OPENAI=false",
            )
        configured = bool(settings.openai_api_key and settings.openai_api_key.strip())
        return ProviderHealth(
            provider_id=self.provider_id,
            name=self.name,
            available=configured,
            configured=configured,
            commercial_approved=self.commercial_approved,
            is_generative=self.is_generative,
            estimated_cost_usd=self.estimated_cost_usd,
            reason=None if configured else "OPENAI_API_KEY not configured",
        )

    def generate(self, req: ProviderRequest) -> ProviderResult:
        if not settings.ai_enable_openai:
            raise RuntimeError("OpenAI provider is disabled (AI_ENABLE_OPENAI=false)")
        api_key: Optional[str] = settings.openai_api_key
        if not api_key or not api_key.strip():
            raise RuntimeError("OpenAI provider is not configured (missing OPENAI_API_KEY)")

        model_name = (settings.openai_image_model or "gpt-image-1").strip()
        h, w = req.bgr_image.shape[:2]
        src_png = _encode_png_bytes(req.bgr_image)

        files: list[tuple[str, tuple[str, bytes, str]]] = [
            ("image[]", ("source.png", src_png, "image/png")),
        ]
        if req.try_on_type in ("hairstyle", "combined") and req.reference_bgr is not None:
            ref_png = _encode_png_bytes(req.reference_bgr)
            files.append(("image[]", ("reference.png", ref_png, "image/png")))

        data = {
            "model": model_name,
            "prompt": build_openai_edit_prompt(req),
            "size": _select_openai_size(w, h),
            "quality": "medium",
        }
        headers = {"Authorization": f"Bearer {api_key.strip()}"}
        timeout = httpx.Timeout(max(60.0, settings.provider_timeout_seconds))

        with httpx.Client(timeout=timeout) as client:
            resp = client.post(
                "https://api.openai.com/v1/images/edits",
                headers=headers,
                data=data,
                files=files,
            )
            if resp.status_code >= 400:
                raise RuntimeError(f"OpenAI API failed ({resp.status_code}): {resp.text[:350]}")

            body = resp.json()

        items = body.get("data") or []
        if not items:
            raise RuntimeError("OpenAI response did not include an output image")

        b64_json = items[0].get("b64_json")
        if b64_json:
            raw = base64.b64decode(b64_json)
        elif items[0].get("url"):
            with httpx.Client(timeout=timeout) as client:
                dl = client.get(items[0]["url"])
                if dl.status_code >= 400:
                    raise RuntimeError(f"Failed to download OpenAI output ({dl.status_code})")
                raw = dl.content
        else:
            raise RuntimeError("OpenAI response missing image data")

        arr = np.frombuffer(raw, dtype=np.uint8)
        out_bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if out_bgr is None:
            raise RuntimeError("OpenAI output image could not be decoded")

        return ProviderResult(
            result_bgr=out_bgr,
            provider_id=self.provider_id,
            model_name=f"OpenAI ({model_name})",
            model_version=model_name,
            is_generative=True,
            estimated_cost_usd=self.estimated_cost_usd,
        )
