"""
LightX AI Hairstyle API Provider.
Commercial API — requires a valid server-side LIGHTX_API_KEY.
"""

from __future__ import annotations

import base64
import time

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


class LightXHairstyleProvider(HairstyleProvider):
    provider_id = "lightx"
    name = "LightX AI Hairstyle API"
    commercial_approved = True
    is_generative = True
    estimated_cost_usd = 0.04  # Market estimate per generation

    def health(self) -> ProviderHealth:
        configured = bool(settings.lightx_api_key and settings.lightx_api_key.strip())
        return ProviderHealth(
            provider_id=self.provider_id,
            name=self.name,
            available=configured,
            configured=configured,
            commercial_approved=self.commercial_approved,
            is_generative=self.is_generative,
            estimated_cost_usd=self.estimated_cost_usd,
            reason=None if configured else "LIGHTX_API_KEY not configured",
        )

    def generate(self, req: ProviderRequest) -> ProviderResult:
        if not settings.lightx_api_key:
            raise RuntimeError("LightX provider is not configured (missing LIGHTX_API_KEY)")

        ok, src_buf = cv2.imencode(".jpg", req.bgr_image, [int(cv2.IMWRITE_JPEG_QUALITY), 92])
        if not ok:
            raise RuntimeError("Failed to encode source portrait for LightX API")

        headers = {
            "x-api-key": settings.lightx_api_key,
            "Content-Type": "application/json",
        }
        style_label = req.hairstyle_name or (req.hairstyle_slug or "natural hairstyle").replace("-", " ")
        prompt = f"{style_label} hairstyle, {req.hairstyle_description or 'realistic natural hair, matching lighting'}"

        timeout = httpx.Timeout(settings.provider_timeout_seconds)
        with httpx.Client(timeout=timeout) as client:
            submit = client.post(
                f"{settings.lightx_api_base_url.rstrip('/')}/external/api/v1/hairstyle",
                headers=headers,
                json={
                    "imageBase64": base64.b64encode(src_buf.tobytes()).decode("ascii"),
                    "textPrompt": prompt,
                },
            )
            if submit.status_code >= 400:
                raise RuntimeError(f"LightX submit failed ({submit.status_code}): {submit.text[:240]}")

            body = submit.json().get("body", {})
            order_id = body.get("orderId")
            output_url = body.get("output")

            deadline = time.monotonic() + settings.provider_timeout_seconds
            while not output_url and order_id and time.monotonic() < deadline:
                time.sleep(1.5)
                poll = client.post(
                    f"{settings.lightx_api_base_url.rstrip('/')}/external/api/v1/order-status",
                    headers=headers,
                    json={"orderId": order_id},
                )
                if poll.status_code >= 400:
                    raise RuntimeError(f"LightX poll failed ({poll.status_code}): {poll.text[:240]}")
                pbody = poll.json().get("body", {})
                status = str(pbody.get("status", "")).lower()
                if status in ("failed", "error"):
                    raise RuntimeError(f"LightX task failed: {pbody}")
                output_url = pbody.get("output")

            if not output_url:
                raise RuntimeError("LightX API did not return an output image before timeout")

            img_res = client.get(output_url)
            if img_res.status_code >= 400:
                raise RuntimeError(f"Failed to download LightX output image ({img_res.status_code})")

        arr = np.frombuffer(img_res.content, dtype=np.uint8)
        out_bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if out_bgr is None:
            raise RuntimeError("LightX output image could not be decoded")

        return ProviderResult(
            result_bgr=out_bgr,
            provider_id=self.provider_id,
            model_name=self.name,
            model_version="v1",
            is_generative=True,
            estimated_cost_usd=self.estimated_cost_usd,
        )
