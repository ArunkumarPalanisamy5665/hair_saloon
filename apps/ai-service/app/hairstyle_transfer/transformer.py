"""
Hairstyle Virtual Try-On & Beard Transformation Engine.

Supports:
1. Optional Stable Diffusion v1.5 Inpainting (CreativeML Open RAIL-M, Apache-2.0 Diffusers)
   when AI_ENABLE_DIFFUSION=true on GPU/MPS and diffusers/transformers are installed.
2. Landmark-Aligned Reference Hairstyle Transfer (default fast engine):
   - Uses MediaPipe Face Landmarker on both user and reference portraits to compute
     a head-aligned similarity transform (scale, translation, roll rotation).
   - Uses MediaPipe Hair Segmenter to isolate the target hairstyle cleanly.
   - Removes stray old hair via background-aware inpainting.
   - Adapts lighting in CIE LAB space and strictly preserves inner facial identity.
3. Realistic luminance-preserving facial-hair (beard/stubble/goatee/moustache/clean) preview.
"""

from __future__ import annotations

import logging
import math
from dataclasses import dataclass
from typing import Optional

import cv2
import numpy as np

from app.colour_preview.recolor import recolor_hair
from app.config import settings
from app.face_analysis.analyzer import FaceAnalyzer
from app.model_registry import MODEL_REGISTRY
from app.segmentation.hair_segmenter import HairSegmenter

logger = logging.getLogger(__name__)


@dataclass
class TryOnOutput:
    result_bgr: np.ndarray
    model_name: str
    model_version: str


class HairstyleTransformer:
    def __init__(
        self,
        segmenter: Optional[HairSegmenter] = None,
        analyzer: Optional[FaceAnalyzer] = None,
    ) -> None:
        self._segmenter = segmenter or HairSegmenter()
        self._analyzer = analyzer
        self._sd_pipe = None
        self._sd_load_failed = False

    def _get_diffusion_pipeline(self):
        """
        Lazily loads Stable Diffusion v1.5 Inpainting when AI_ENABLE_DIFFUSION=true.
        Uses attention slicing to run safely on 8GB unified memory / smaller GPUs.
        """
        if self._sd_pipe is not None:
            return self._sd_pipe
        if self._sd_load_failed or not settings.ai_enable_diffusion:
            return None

        try:
            import torch
            from diffusers import AutoPipelineForInpainting

            device = (
                "cuda"
                if torch.cuda.is_available()
                else ("mps" if torch.backends.mps.is_available() else "cpu")
            )
            dtype = torch.float16 if device in ("cuda", "mps") else torch.float32
            logger.info("Loading SD 1.5 Inpainting pipeline on device=%s dtype=%s", device, dtype)

            pipe = AutoPipelineForInpainting.from_pretrained(
                "stable-diffusion-v1-5/stable-diffusion-inpainting",
                torch_dtype=dtype,
                safety_checker=None,
                requires_safety_checker=False,
            )
            pipe = pipe.to(device)
            if hasattr(pipe, "enable_attention_slicing"):
                pipe.enable_attention_slicing()
            self._sd_pipe = pipe
            return self._sd_pipe
        except Exception as exc:
            logger.warning("Diffusion pipeline unavailable; falling back to reference transfer: %s", exc)
            self._sd_load_failed = True
            return None

    def _try_diffusion_inpaint(
        self,
        bgr_image: np.ndarray,
        hair_mask: np.ndarray,
        landmarks_px: np.ndarray,
        hairstyle_slug: str,
        hairstyle_name: Optional[str] = None,
        hairstyle_description: Optional[str] = None,
    ) -> Optional[np.ndarray]:
        pipe = self._get_diffusion_pipeline()
        if pipe is None:
            return None

        try:
            from PIL import Image

            h, w = bgr_image.shape[:2]
            inner_face = HairSegmenter.get_inner_face_mask((h, w), landmarks_px)

            # Build editable region: existing hair + expanded crown/temple halo minus inner face
            kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (29, 29))
            expanded_hair = cv2.dilate((hair_mask > 0.25).astype(np.float32), kernel, iterations=1)
            edit_mask = np.clip(expanded_hair * (1.0 - (inner_face > 0.35).astype(np.float32)), 0.0, 1.0)
            # Keep forehead top editable so new bangs/hairline can blend naturally
            forehead_y = int(landmarks_px[10][1])
            left_x = int(max(0, landmarks_px[234][0] - (landmarks_px[454][0] - landmarks_px[234][0]) * 0.28))
            right_x = int(min(w, landmarks_px[454][0] + (landmarks_px[454][0] - landmarks_px[234][0]) * 0.28))
            crown_top = int(max(0, forehead_y - (landmarks_px[152][1] - forehead_y) * 0.58))
            cv2.ellipse(
                edit_mask,
                ((left_x + right_x) // 2, max(0, forehead_y - 10)),
                (max(20, (right_x - left_x) // 2), max(20, forehead_y - crown_top)),
                0,
                180,
                360,
                1.0,
                -1,
            )
            edit_mask = np.clip(edit_mask * (1.0 - (inner_face > 0.45).astype(np.float32)), 0.0, 1.0)

            target_size = (512, 512)
            rgb_512 = cv2.resize(cv2.cvtColor(bgr_image, cv2.COLOR_BGR2RGB), target_size, interpolation=cv2.INTER_AREA)
            mask_512 = cv2.resize((edit_mask * 255).astype(np.uint8), target_size, interpolation=cv2.INTER_NEAREST)

            style_label = hairstyle_name or hairstyle_slug.replace("-", " ")
            desc_part = f", {hairstyle_description}" if hairstyle_description else ""
            prompt = (
                f"photorealistic studio portrait with {style_label} hairstyle{desc_part}, "
                "natural hair strands, realistic hairline, soft studio lighting, high detail"
            )
            negative_prompt = (
                "deformed face, altered eyes, blurry, cartoon, wig, floating hair, artifacts, extra ears, low quality"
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
            gen_bgr = cv2.resize(gen_bgr, (w, h), interpolation=cv2.INTER_CUBIC)

            # Strictly preserve original inner face pixels via feathered composite
            blend_alpha = cv2.GaussianBlur(edit_mask, (15, 15), 5.0)
            blend_alpha = np.clip(blend_alpha * (1.0 - inner_face * 0.98), 0.0, 1.0)[..., None]
            out = bgr_image.astype(np.float32) * (1.0 - blend_alpha) + gen_bgr.astype(np.float32) * blend_alpha
            return np.clip(out, 0, 255).astype(np.uint8)
        except Exception as exc:
            logger.warning("Diffusion inference failed; falling back to reference transfer: %s", exc)
            return None

    @staticmethod
    def _estimate_head_anchor(landmarks_px: np.ndarray) -> tuple[np.ndarray, float, float, float]:
        """Returns (temple_center_xy, temple_width, face_height, roll_angle_deg)."""
        left_temple = landmarks_px[21]
        right_temple = landmarks_px[251]
        forehead_top = landmarks_px[10]
        chin = landmarks_px[152]

        center = (left_temple + right_temple) * 0.5
        dx = float(right_temple[0] - left_temple[0])
        dy = float(right_temple[1] - left_temple[1])
        width = max(16.0, math.hypot(dx, dy))
        height = max(16.0, float(np.linalg.norm(chin - forehead_top)))
        angle_deg = math.degrees(math.atan2(dy, dx))
        return center, width, height, angle_deg

    @staticmethod
    def _match_lab_lighting(
        hair_bgr: np.ndarray,
        hair_mask: np.ndarray,
        user_bgr: np.ndarray,
        user_hair_mask: np.ndarray,
    ) -> np.ndarray:
        """
        Gently matches luminance (L*) of the warped reference hair to the user's photo lighting
        so the hairstyle blends realistically without washing out its natural colour/texture.
        """
        ref_lab = cv2.cvtColor(hair_bgr.astype(np.uint8), cv2.COLOR_BGR2LAB).astype(np.float32)
        usr_lab = cv2.cvtColor(user_bgr, cv2.COLOR_BGR2LAB).astype(np.float32)

        ref_pixels = hair_mask > 0.35
        usr_pixels = user_hair_mask > 0.35
        if not np.any(ref_pixels):
            return hair_bgr

        ref_l_mean = float(np.mean(ref_lab[..., 0][ref_pixels]))
        if np.any(usr_pixels):
            usr_l_mean = float(np.mean(usr_lab[..., 0][usr_pixels]))
        else:
            usr_l_mean = float(np.mean(usr_lab[..., 0])) * 0.65

        # Subtle bounded luminance shift preserves highlight/shadow structure
        delta_l = float(np.clip((usr_l_mean - ref_l_mean) * 0.4, -38.0, 38.0))
        ref_lab[..., 0] = np.clip(ref_lab[..., 0] + delta_l, 0.0, 255.0)
        return cv2.cvtColor(ref_lab.astype(np.uint8), cv2.COLOR_LAB2BGR).astype(np.float32)

    def _apply_reference_hair(
        self,
        bgr_image: np.ndarray,
        hair_mask: np.ndarray,
        landmarks_px: np.ndarray,
        reference_bgr: np.ndarray,
    ) -> Optional[np.ndarray]:
        h, w = bgr_image.shape[:2]
        inner_face = HairSegmenter.get_inner_face_mask((h, w), landmarks_px)

        ref_h, ref_w = reference_bgr.shape[:2]
        ref_hair_mask = self._segmenter.get_hair_probability_mask(reference_bgr)
        if np.sum(ref_hair_mask > 0.30) < 150:
            return None

        # Detect reference landmarks for true head-to-head similarity alignment
        usr_center, usr_w, usr_h, usr_angle = self._estimate_head_anchor(landmarks_px)
        ref_landmarks = None
        if self._analyzer is not None:
            try:
                ref_analysis = self._analyzer.analyze(reference_bgr)
                ref_landmarks = ref_analysis.landmarks_px
            except Exception:
                ref_landmarks = None

        if ref_landmarks is not None:
            ref_center, ref_fw, ref_fh, ref_angle = self._estimate_head_anchor(ref_landmarks)
            scale = float(np.clip((usr_w / ref_fw) * 0.65 + (usr_h / ref_fh) * 0.35, 0.3, 4.0))
            angle_diff = float(np.clip(usr_angle - ref_angle, -25.0, 25.0))
            m = cv2.getRotationMatrix2D((float(ref_center[0]), float(ref_center[1])), -angle_diff, scale)
            m[0, 2] += float(usr_center[0] - ref_center[0])
            m[1, 2] += float(usr_center[1] - ref_center[1]) - usr_h * 0.04

            canvas_hair = cv2.warpAffine(
                reference_bgr.astype(np.float32),
                m,
                (w, h),
                flags=cv2.INTER_CUBIC,
                borderMode=cv2.BORDER_CONSTANT,
                borderValue=(0, 0, 0),
            )
            canvas_mask = cv2.warpAffine(
                ref_hair_mask,
                m,
                (w, h),
                flags=cv2.INTER_LINEAR,
                borderMode=cv2.BORDER_CONSTANT,
                borderValue=0.0,
            )
        else:
            # Fallback bounding-box alignment when reference face landmarks are unavailable
            ys, xs = np.where(ref_hair_mask > 0.32)
            rx0, rx1 = int(np.min(xs)), int(np.max(xs))
            ry0, ry1 = int(np.min(ys)), int(np.max(ys))
            ref_crop = reference_bgr[ry0 : ry1 + 1, rx0 : rx1 + 1]
            mask_crop = ref_hair_mask[ry0 : ry1 + 1, rx0 : rx1 + 1]

            target_w = max(48, int(usr_w * 1.55))
            target_h = max(48, int(usr_h * 1.32))
            warped_hair = cv2.resize(ref_crop, (target_w, target_h), interpolation=cv2.INTER_CUBIC)
            warped_mask = cv2.resize(mask_crop, (target_w, target_h), interpolation=cv2.INTER_LINEAR)

            crown_y = max(0.0, float(landmarks_px[10][1]) - usr_h * 0.44)
            x0 = int(usr_center[0]) - target_w // 2
            y0 = int(crown_y)

            canvas_hair = np.zeros_like(bgr_image, dtype=np.float32)
            canvas_mask = np.zeros((h, w), dtype=np.float32)

            sx0, sy0 = max(0, -x0), max(0, -y0)
            dx0, dy0 = max(0, x0), max(0, y0)
            copy_w = min(target_w - sx0, w - dx0)
            copy_h = min(target_h - sy0, h - dy0)
            if copy_w <= 0 or copy_h <= 0:
                return None
            canvas_hair[dy0 : dy0 + copy_h, dx0 : dx0 + copy_w] = warped_hair[sy0 : sy0 + copy_h, sx0 : sx0 + copy_w]
            canvas_mask[dy0 : dy0 + copy_h, dx0 : dx0 + copy_w] = warped_mask[sy0 : sy0 + copy_h, sx0 : sx0 + copy_w]

        # Clean up mask edges so the hairline blends seamlessly without haloing
        canvas_mask = cv2.GaussianBlur(canvas_mask, (7, 7), 1.8)
        canvas_mask = np.clip(canvas_mask, 0.0, 1.0)

        # Inpaint old hair outside the new hairstyle silhouette
        old_only = ((hair_mask > 0.35) & (canvas_mask < 0.25) & (inner_face < 0.2)).astype(np.uint8) * 255
        if np.any(old_only):
            old_only = cv2.dilate(old_only, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)), iterations=1)
            base_img = cv2.inpaint(bgr_image, old_only, 7, cv2.INPAINT_TELEA)
        else:
            base_img = bgr_image.copy()

        # Match luminance in LAB space to user's portrait
        canvas_hair = self._match_lab_lighting(canvas_hair, canvas_mask, bgr_image, hair_mask)

        # Strict inner-face identity preservation
        blend_alpha = np.clip(canvas_mask * (1.0 - inner_face * 0.98), 0.0, 1.0)[..., None]
        composed = base_img.astype(np.float32) * (1.0 - blend_alpha) + canvas_hair * blend_alpha
        return np.clip(composed, 0, 255).astype(np.uint8)

    def _build_stylized_hair_overlay(
        self,
        bgr_image: np.ndarray,
        hair_mask: np.ndarray,
        landmarks_px: np.ndarray,
        style_slug: str,
        reference_bgr: Optional[np.ndarray] = None,
    ) -> np.ndarray:
        """
        Geometry-aware hairstyle transfer:
        1. Uses landmark-aligned reference hairstyle transfer when reference_bgr is provided.
        2. Falls back to subtle silhouette shaping (volume/crop) with clean hair-luminance
           preservation (no synthetic noise artifacts) when no reference image is available.
        """
        if reference_bgr is not None:
            ref_out = self._apply_reference_hair(bgr_image, hair_mask, landmarks_px, reference_bgr)
            if ref_out is not None:
                return ref_out

        h, w = bgr_image.shape[:2]
        inner_face = HairSegmenter.get_inner_face_mask((h, w), landmarks_px)
        slug_lower = style_slug.lower()
        out = bgr_image.copy()
        _, _, face_h, _ = self._estimate_head_anchor(landmarks_px)

        if any(k in slug_lower for k in ("pompadour", "quiff", "volume", "afro", "curl", "wavy", "bob")):
            shift_y = max(4, int(face_h * 0.08))
            m_up = np.float32([[1, 0, 0], [0, 1, -shift_y]])
            shifted_img = cv2.warpAffine(bgr_image, m_up, (w, h), borderMode=cv2.BORDER_REPLICATE)
            shifted_mask = cv2.warpAffine(hair_mask, m_up, (w, h))
            add_alpha = np.clip((shifted_mask - hair_mask * 0.5) * (1.0 - inner_face), 0.0, 1.0)[..., None]
            out = np.clip(
                out.astype(np.float32) * (1.0 - add_alpha) + shifted_img.astype(np.float32) * add_alpha,
                0,
                255,
            ).astype(np.uint8)
        elif any(k in slug_lower for k in ("buzz", "fade", "crew", "short", "pixie", "crop")):
            kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (13, 13))
            tight = cv2.erode(hair_mask, kernel, iterations=1)
            removed = ((hair_mask > 0.40) & (tight < 0.25) & (inner_face < 0.2)).astype(np.uint8) * 255
            if np.any(removed):
                out = cv2.inpaint(out, removed, 6, cv2.INPAINT_TELEA)

        return out

    @staticmethod
    def apply_beard_style(
        bgr_image: np.ndarray,
        landmarks_px: np.ndarray,
        hair_mask: np.ndarray,
        beard_style_slug: str,
    ) -> np.ndarray:
        """
        Applies realistic facial-hair preview preserving underlying jaw shadows & lighting.
        """
        h, w = bgr_image.shape[:2]
        slug = beard_style_slug.lower()
        if "clean" in slug:
            category = "clean"
        elif "stubble" in slug:
            category = "stubble"
        elif "goatee" in slug:
            category = "goatee"
        elif "moustache" in slug or "mustache" in slug:
            category = "moustache"
        elif "full" in slug:
            category = "full"
        else:
            category = "short"

        beard_mask = HairSegmenter.get_beard_region_mask((h, w), landmarks_px, category)
        if category == "clean":
            cheek_pts = landmarks_px[[116, 345]].astype(np.int32)
            cheek_color = np.mean(
                [bgr_image[min(h - 1, p[1]), min(w - 1, p[0])] for p in cheek_pts],
                axis=0,
            )
            smoothed = cv2.bilateralFilter(bgr_image, 9, 55, 55).astype(np.float32)
            skin_tint = smoothed * 0.72 + cheek_color.reshape(1, 1, 3) * 0.28
            alpha = (beard_mask * 0.72)[..., None]
            out = bgr_image.astype(np.float32) * (1.0 - alpha) + skin_tint * alpha
            return np.clip(out, 0, 255).astype(np.uint8)

        # Sample natural hair colour in LAB space to preserve facial lighting gradients
        hair_pixels = hair_mask > 0.4
        if np.any(hair_pixels):
            hair_bgr = np.median(bgr_image[hair_pixels], axis=0).astype(np.float32)
        else:
            hair_bgr = np.array([32.0, 34.0, 42.0], dtype=np.float32)

        # Luminance-preserving shading so cheek/jaw contours show through naturally
        gray = cv2.cvtColor(bgr_image, cv2.COLOR_BGR2GRAY).astype(np.float32) / 255.0
        shade = np.clip(0.55 + gray * 0.75, 0.45, 1.25)[..., None]
        density = {"stubble": 0.34, "moustache": 0.62, "goatee": 0.68, "short": 0.64, "full": 0.78}[category]

        rng = np.random.default_rng(42)
        fine_grain = rng.normal(0.0, 8.0, (h, w, 1)).astype(np.float32)
        fine_grain = cv2.GaussianBlur(fine_grain, (3, 5), 0)
        if fine_grain.ndim == 2:
            fine_grain = fine_grain[..., None]

        beard_layer = np.clip(hair_bgr.reshape(1, 1, 3) * shade + fine_grain, 0, 255)
        alpha = (beard_mask * density)[..., None]
        out = bgr_image.astype(np.float32) * (1.0 - alpha) + beard_layer * alpha
        return np.clip(out, 0, 255).astype(np.uint8)

    def transform(
        self,
        bgr_image: np.ndarray,
        landmarks_px: np.ndarray,
        try_on_type: str,
        hairstyle_slug: Optional[str] = None,
        hairstyle_name: Optional[str] = None,
        hairstyle_description: Optional[str] = None,
        reference_bgr: Optional[np.ndarray] = None,
        hair_colour_hex: Optional[str] = None,
        colour_intensity: float = 0.65,
        beard_style_slug: Optional[str] = None,
    ) -> TryOnOutput:
        hair_mask = self._segmenter.get_hair_probability_mask(bgr_image)
        working = bgr_image.copy()
        used_diffusion = False

        if try_on_type in ("hairstyle", "combined") and hairstyle_slug:
            if settings.ai_enable_diffusion:
                diff_out = self._try_diffusion_inpaint(
                    working,
                    hair_mask,
                    landmarks_px,
                    hairstyle_slug,
                    hairstyle_name=hairstyle_name,
                    hairstyle_description=hairstyle_description,
                )
                if diff_out is not None:
                    working = diff_out
                    used_diffusion = True

            if not used_diffusion:
                working = self._build_stylized_hair_overlay(
                    working,
                    hair_mask,
                    landmarks_px,
                    hairstyle_slug,
                    reference_bgr=reference_bgr,
                )

            if hair_colour_hex:
                hair_mask = self._segmenter.get_hair_probability_mask(working)

        if try_on_type in ("hair_colour", "combined") and hair_colour_hex:
            working = recolor_hair(working, hair_mask, hair_colour_hex, intensity=colour_intensity)

        if try_on_type in ("beard", "combined") and beard_style_slug:
            working = self.apply_beard_style(working, landmarks_px, hair_mask, beard_style_slug)

        model_key = "sd15_inpainting_ip_adapter" if used_diffusion else "styleai_geometry_hair_transfer"
        entry = MODEL_REGISTRY[model_key]
        return TryOnOutput(
            result_bgr=working,
            model_name=entry.name,
            model_version=entry.version,
        )
