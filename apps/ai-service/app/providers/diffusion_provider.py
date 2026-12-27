"""
Self-Hosted Stable Diffusion v1.5 Inpainting Provider.
Code Licence: Apache-2.0 (Diffusers)
Weight Licence: CreativeML Open RAIL-M (commercial use permitted with use-based restrictions)
Requires AI_ENABLE_DIFFUSION=true and diffusers/transformers/accelerate installed.
"""

from __future__ import annotations

import importlib.util
import logging

import cv2
import numpy as np

from app.config import settings
from app.providers.base import (
    HairstyleProvider,
    ProviderHealth,
    ProviderRequest,
    ProviderResult,
)
from app.segmentation.hair_segmenter import HairSegmenter

logger = logging.getLogger(__name__)


def resize_and_pad_square(
    image: np.ndarray,
    target_size: int = 512,
    interpolation: int = cv2.INTER_AREA,
    border_mode: int = cv2.BORDER_REPLICATE,
    pad_value: int | tuple[int, int, int] = 0,
) -> tuple[np.ndarray, tuple[int, int, int, int, int, int]]:
    """
    Resizes an image preserving aspect ratio to fit within target_size x target_size,
    then pads to a square. Returns (square_image, (orig_w, orig_h, pad_left, pad_top, new_w, new_h)).
    """
    orig_h, orig_w = image.shape[:2]
    scale = target_size / float(max(orig_h, orig_w))
    new_w = max(1, min(target_size, int(round(orig_w * scale))))
    new_h = max(1, min(target_size, int(round(orig_h * scale))))
    resized = cv2.resize(image, (new_w, new_h), interpolation=interpolation)

    pad_w = target_size - new_w
    pad_h = target_size - new_h
    pad_left = pad_w // 2
    pad_right = pad_w - pad_left
    pad_top = pad_h // 2
    pad_bottom = pad_h - pad_top

    padded = cv2.copyMakeBorder(
        resized,
        pad_top,
        pad_bottom,
        pad_left,
        pad_right,
        borderType=border_mode,
        value=pad_value,
    )
    return padded, (orig_w, orig_h, pad_left, pad_top, new_w, new_h)


def crop_and_resize_from_square(
    square_image: np.ndarray,
    meta: tuple[int, int, int, int, int, int],
    interpolation: int = cv2.INTER_CUBIC,
) -> np.ndarray:
    """Removes letterbox padding added by resize_and_pad_square and resizes back to (orig_w, orig_h)."""
    orig_w, orig_h, pad_left, pad_top, new_w, new_h = meta
    cropped = square_image[pad_top : pad_top + new_h, pad_left : pad_left + new_w]
    return cv2.resize(cropped, (orig_w, orig_h), interpolation=interpolation)


class DiffusionInpaintProvider(HairstyleProvider):
    provider_id = "sd15_inpainting"
    name = "Stable Diffusion v1.5 Inpainting (Self-Hosted)"
    commercial_approved = True
    is_generative = True
    estimated_cost_usd = 0.005  # GPU compute estimate per generation

    def __init__(self, segmenter: HairSegmenter) -> None:
        self._segmenter = segmenter
        self._pipe = None
        self._load_error: str | None = None

    def health(self) -> ProviderHealth:
        has_diffusers = importlib.util.find_spec("diffusers") is not None
        has_transformers = importlib.util.find_spec("transformers") is not None
        enabled = bool(settings.ai_enable_diffusion)

        if not enabled:
            return ProviderHealth(
                provider_id=self.provider_id,
                name=self.name,
                available=False,
                configured=False,
                commercial_approved=self.commercial_approved,
                is_generative=True,
                estimated_cost_usd=self.estimated_cost_usd,
                reason="AI_ENABLE_DIFFUSION is false",
            )
        if not (has_diffusers and has_transformers):
            return ProviderHealth(
                provider_id=self.provider_id,
                name=self.name,
                available=False,
                configured=True,
                commercial_approved=self.commercial_approved,
                is_generative=True,
                estimated_cost_usd=self.estimated_cost_usd,
                reason="diffusers/transformers not installed in .venv",
            )
        if self._load_error:
            return ProviderHealth(
                provider_id=self.provider_id,
                name=self.name,
                available=False,
                configured=True,
                commercial_approved=self.commercial_approved,
                is_generative=True,
                estimated_cost_usd=self.estimated_cost_usd,
                reason=self._load_error,
            )

        return ProviderHealth(
            provider_id=self.provider_id,
            name=self.name,
            available=True,
            configured=True,
            commercial_approved=self.commercial_approved,
            is_generative=True,
            estimated_cost_usd=self.estimated_cost_usd,
        )

    def _get_pipe(self):
        if self._pipe is not None:
            return self._pipe
        import torch
        from diffusers import AutoPipelineForInpainting

        device = (
            "cuda"
            if torch.cuda.is_available()
            else ("mps" if torch.backends.mps.is_available() else "cpu")
        )
        dtype = torch.float16 if device in ("cuda", "mps") else torch.float32
        try:
            pipe = AutoPipelineForInpainting.from_pretrained(
                "stable-diffusion-v1-5/stable-diffusion-inpainting",
                torch_dtype=dtype,
                safety_checker=None,
                requires_safety_checker=False,
            ).to(device)
            if hasattr(pipe, "enable_attention_slicing"):
                pipe.enable_attention_slicing()
            self._pipe = pipe
            return pipe
        except Exception as exc:
            self._load_error = str(exc)
            raise RuntimeError(f"Failed to load SD 1.5 Inpainting weights: {exc}") from exc

    def generate(self, req: ProviderRequest) -> ProviderResult:
        h_status = self.health()
        if not h_status.available:
            raise RuntimeError(f"SD 1.5 Inpainting unavailable: {h_status.reason}")

        from PIL import Image

        pipe = self._get_pipe()
        bgr_image = req.bgr_image
        landmarks_px = req.landmarks_px
        h, w = bgr_image.shape[:2]

        hair_mask = self._segmenter.get_hair_probability_mask(bgr_image)
        inner_face = HairSegmenter.get_inner_face_mask((h, w), landmarks_px)

        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (29, 29))
        expanded = cv2.dilate((hair_mask > 0.25).astype(np.float32), kernel, iterations=1)
        edit_mask = np.clip(expanded * (1.0 - (inner_face > 0.35).astype(np.float32)), 0.0, 1.0)

        forehead_y = int(landmarks_px[10][1])
        half_w = (landmarks_px[454][0] - landmarks_px[234][0]) * 0.65
        cx = int((landmarks_px[234][0] + landmarks_px[454][0]) * 0.5)
        crown_top = int(max(0, forehead_y - (landmarks_px[152][1] - forehead_y) * 0.55))
        cv2.ellipse(
            edit_mask,
            (cx, max(0, forehead_y - 10)),
            (max(24, int(half_w)), max(24, forehead_y - crown_top)),
            0,
            180,
            360,
            1.0,
            -1,
        )
        edit_mask = np.clip(edit_mask * (1.0 - (inner_face > 0.45).astype(np.float32)), 0.0, 1.0)

        target_size = 512
        rgb_512, pad_meta = resize_and_pad_square(
            cv2.cvtColor(bgr_image, cv2.COLOR_BGR2RGB),
            target_size=target_size,
            interpolation=cv2.INTER_AREA,
            border_mode=cv2.BORDER_REPLICATE,
        )
        mask_512, _ = resize_and_pad_square(
            (edit_mask * 255).astype(np.uint8),
            target_size=target_size,
            interpolation=cv2.INTER_NEAREST,
            border_mode=cv2.BORDER_CONSTANT,
            pad_value=0,
        )

        style_label = req.hairstyle_name or (req.hairstyle_slug or "natural hairstyle").replace("-", " ")
        desc_part = f", {req.hairstyle_description}" if req.hairstyle_description else ""
        prompt = (
            f"photorealistic studio portrait with {style_label} hairstyle{desc_part}, "
            "natural hair strands, realistic hairline, matching lighting, high detail"
        )
        negative_prompt = (
            "deformed face, altered eyes, altered glasses, blurry, cartoon, wig, floating hair, artifacts, low quality"
        )

        gen_pil = pipe(
            prompt=prompt,
            negative_prompt=negative_prompt,
            image=Image.fromarray(rgb_512),
            mask_image=Image.fromarray(mask_512),
            num_inference_steps=20,
            guidance_scale=7.5,
            strength=0.88,
        ).images[0]

        gen_bgr = cv2.cvtColor(np.array(gen_pil), cv2.COLOR_RGB2BGR)
        gen_bgr = crop_and_resize_from_square(gen_bgr, pad_meta, interpolation=cv2.INTER_CUBIC)

        blend_alpha = cv2.GaussianBlur(edit_mask, (17, 17), 5.5)
        blend_alpha = np.clip(blend_alpha * (1.0 - inner_face * 0.98), 0.0, 1.0)[..., None]
        composed = bgr_image.astype(np.float32) * (1.0 - blend_alpha) + gen_bgr.astype(np.float32) * blend_alpha
        out_bgr = np.clip(composed, 0, 255).astype(np.uint8)

        return ProviderResult(
            result_bgr=out_bgr,
            provider_id=self.provider_id,
            model_name=self.name,
            model_version="1.5",
            is_generative=True,
            estimated_cost_usd=self.estimated_cost_usd,
        )
