"""
Perfect Corp YouCam AI Hairstyle API Provider.
Commercial API — requires a valid server-side YOUCAM_API_KEY.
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


class YouCamHairstyleProvider(HairstyleProvider):
    provider_id = "youcam"
    name = "Perfect Corp YouCam Hairstyle API"
    commercial_approved = True
    is_generative = True
    estimated_cost_usd = 0.04  # Estimate; confirm exact tier pricing on Perfect Corp contract

    def health(self) -> ProviderHealth:
        configured = bool(settings.youcam_api_key and settings.youcam_api_key.strip())
        return ProviderHealth(
            provider_id=self.provider_id,
            name=self.name,
            available=configured,
            configured=configured,
            commercial_approved=self.commercial_approved,
            is_generative=self.is_generative,
            estimated_cost_usd=self.estimated_cost_usd,
            reason=None if configured else "YOUCAM_API_KEY not configured",
        )

    def generate(self, req: ProviderRequest) -> ProviderResult:
        if not settings.youcam_api_key:
            raise RuntimeError("YouCam provider is not configured (missing YOUCAM_API_KEY)")

        ok, src_buf = cv2.imencode(".jpg", req.bgr_image, [int(cv2.IMWRITE_JPEG_QUALITY), 92])
        if not ok:
            raise RuntimeError("Failed to encode source portrait for YouCam API")

        headers = {
            "Authorization": f"Bearer {settings.youcam_api_key}",
            "Content-Type": "application/json",
        }
        payload = {
            "src_image_base64": base64.b64encode(src_buf.tobytes()).decode("ascii"),
            "style_name": req.hairstyle_name or req.hairstyle_slug or "natural hairstyle",
            "style_prompt": req.hairstyle_description or "",
        }
        if req.reference_bgr is not None:
            ref_ok, ref_buf = cv2.imencode(".jpg", req.reference_bgr, [int(cv2.IMWRITE_JPEG_QUALITY), 90])
            if ref_ok:
                payload["ref_image_base64"] = base64.b64encode(ref_buf.tobytes()).decode("ascii")

        timeout = httpx.Timeout(settings.provider_timeout_seconds)
        with httpx.Client(timeout=timeout) as client:
            submit = client.post(
                f"{settings.youcam_api_base_url.rstrip('/')}/s2s/v1.0/task/hairstyle",
                headers=headers,
                json=payload,
            )
            if submit.status_code >= 400:
                raise RuntimeError(f"YouCam submit failed ({submit.status_code}): {submit.text[:240]}")

            data = submit.json()
            result_url = data.get("data", {}).get("result_url") or data.get("result_url")
            task_id = data.get("data", {}).get("task_id") or data.get("task_id")

            # Poll async task if task_id returned
            deadline = time.monotonic() + settings.provider_timeout_seconds
            while not result_url and task_id and time.monotonic() < deadline:
                time.sleep(1.5)
                poll = client.get(
                    f"{settings.youcam_api_base_url.rstrip('/')}/s2s/v1.0/task/hairstyle/{task_id}",
                    headers=headers,
                )
                if poll.status_code >= 400:
                    raise RuntimeError(f"YouCam poll failed ({poll.status_code}): {poll.text[:240]}")
                pdata = poll.json().get("data", {})
                status = pdata.get("task_status") or pdata.get("status")
                if status == "error" or status == "failed":
                    raise RuntimeError(f"YouCam task failed: {pdata.get('error', 'unknown error')}")
                result_url = pdata.get("results", {}).get("url") or pdata.get("result_url")

            if not result_url:
                raise RuntimeError("YouCam API did not return a generated image URL before timeout")

            img_res = client.get(result_url)
            if img_res.status_code >= 400:
                raise RuntimeError(f"Failed to download YouCam output image ({img_res.status_code})")

        arr = np.frombuffer(img_res.content, dtype=np.uint8)
        out_bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if out_bgr is None:
            raise RuntimeError("YouCam output image could not be decoded")

        return ProviderResult(
            result_bgr=out_bgr,
            provider_id=self.provider_id,
            model_name=self.name,
            model_version="v1.0",
            is_generative=True,
            estimated_cost_usd=self.estimated_cost_usd,
        )
