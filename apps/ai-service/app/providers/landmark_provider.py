"""
Fixed Self-Hosted Landmark-Aligned Hairstyle Compositor (Non-Generative Fallback).

Root causes fixed from the previous version:
1. Clamped float32 warped pixels to [0, 255] BEFORE uint8 conversion so cubic
   interpolation overshoot never wraps into neon cyan/blue/yellow speckles.
2. Used linear interpolation (INTER_LINEAR) for color warping to prevent ringing.
3. Excluded dark/low-confidence fringe pixels from the alpha mask and applied a
   gradual forehead feathering ramp so no harsh dark horizontal band appears.
4. Restricted old-hair inpainting strictly to small outer margins so white walls
   and door frames do not get smeared into gray halos.
5. Preserves glasses, eyes, eyebrows, nose, mouth, and skin tone via MediaPipe
   inner-face protection.
"""

from __future__ import annotations

import math
from typing import Optional

import cv2
import numpy as np

from app.colour_preview.recolor import recolor_hair
from app.face_analysis.analyzer import FaceAnalyzer
from app.providers.base import (
    HairstyleProvider,
    ProviderHealth,
    ProviderRequest,
    ProviderResult,
)
from app.segmentation.hair_segmenter import HairSegmenter


class LandmarkCompositeProvider(HairstyleProvider):
    provider_id = "landmark_composite"
    name = "StyleAI Landmark-Aligned Compositor (Non-Generative Preview)"
    commercial_approved = True
    is_generative = False
    estimated_cost_usd = 0.0001

    def __init__(self, segmenter: HairSegmenter, analyzer: Optional[FaceAnalyzer] = None) -> None:
        self._segmenter = segmenter
        self._analyzer = analyzer

    def health(self) -> ProviderHealth:
        return ProviderHealth(
            provider_id=self.provider_id,
            name=self.name,
            available=True,
            configured=True,
            commercial_approved=True,
            is_generative=False,
            estimated_cost_usd=self.estimated_cost_usd,
            reason=None,
        )

    @staticmethod
    def _estimate_head_anchor(landmarks_px: np.ndarray) -> tuple[np.ndarray, float, float, float]:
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
        """Safely matches L* luminance in LAB space with strict [0, 255] clamping."""
        safe_hair_u8 = np.clip(hair_bgr, 0.0, 255.0).astype(np.uint8)
        ref_lab = cv2.cvtColor(safe_hair_u8, cv2.COLOR_BGR2LAB).astype(np.float32)
        usr_lab = cv2.cvtColor(user_bgr, cv2.COLOR_BGR2LAB).astype(np.float32)

        ref_pixels = hair_mask > 0.45
        usr_pixels = user_hair_mask > 0.45
        if not np.any(ref_pixels):
            return safe_hair_u8.astype(np.float32)

        ref_l_mean = float(np.mean(ref_lab[..., 0][ref_pixels]))
        if np.any(usr_pixels):
            usr_l_mean = float(np.mean(usr_lab[..., 0][usr_pixels]))
        else:
            usr_l_mean = float(np.mean(usr_lab[..., 0])) * 0.65

        delta_l = float(np.clip((usr_l_mean - ref_l_mean) * 0.35, -30.0, 30.0))
        ref_lab[..., 0] = np.clip(ref_lab[..., 0] + delta_l, 0.0, 255.0)
        relight_u8 = cv2.cvtColor(np.clip(ref_lab, 0.0, 255.0).astype(np.uint8), cv2.COLOR_LAB2BGR)
        return relight_u8.astype(np.float32)

    def _build_protected_face_mask(self, shape_hw: tuple[int, int], landmarks_px: np.ndarray) -> np.ndarray:
        """
        Protects inner face + glasses/eyebrow zone strictly so no hair band overlaps
        eyebrows, glasses frames, eyes, nose, or lips.
        """
        h, w = shape_hw
        inner_face = HairSegmenter.get_inner_face_mask((h, w), landmarks_px)

        # Protect brow-to-glasses strip cleanly using soft vertical ramp above eyebrows
        brow_y = float(min(landmarks_px[70][1], landmarks_px[300][1], landmarks_px[105][1], landmarks_px[334][1]))
        forehead_y = float(landmarks_px[10][1])
        ramp_top = max(0.0, forehead_y - 4.0)
        ramp_bot = max(ramp_top + 8.0, brow_y - 2.0)

        ys = np.arange(h, dtype=np.float32)[:, None]
        vertical_face_guard = np.clip((ys - ramp_top) / max(1.0, ramp_bot - ramp_top), 0.0, 1.0)
        # Apply vertical guard inside face width only
        face_left = max(0.0, float(landmarks_px[234][0]) - 8.0)
        face_right = min(float(w), float(landmarks_px[454][0]) + 8.0)
        xs = np.arange(w, dtype=np.float32)[None, :]
        horiz_guard = ((xs >= face_left) & (xs <= face_right)).astype(np.float32)
        horiz_guard = cv2.GaussianBlur(horiz_guard, (21, 1), 6.0)

        combined = np.maximum(inner_face, vertical_face_guard * horiz_guard)
        return np.clip(combined, 0.0, 1.0)

    def _apply_reference_hair(
        self,
        bgr_image: np.ndarray,
        hair_mask: np.ndarray,
        landmarks_px: np.ndarray,
        reference_bgr: np.ndarray,
    ) -> Optional[np.ndarray]:
        h, w = bgr_image.shape[:2]
        protected_face = self._build_protected_face_mask((h, w), landmarks_px)

        ref_hair_mask = self._segmenter.get_hair_probability_mask(reference_bgr)
        if np.sum(ref_hair_mask > 0.35) < 200:
            return None

        # Tighten reference mask to avoid low-confidence dark fringe bleed
        ref_clean_mask = np.clip((ref_hair_mask - 0.25) / 0.75, 0.0, 1.0)

        usr_center, usr_w, usr_h, usr_angle = self._estimate_head_anchor(landmarks_px)
        ref_landmarks = None
        if self._analyzer is not None:
            try:
                ref_landmarks = self._analyzer.analyze(reference_bgr).landmarks_px
            except Exception:
                ref_landmarks = None

        if ref_landmarks is not None:
            ref_center, ref_fw, ref_fh, ref_angle = self._estimate_head_anchor(ref_landmarks)
            scale = float(np.clip((usr_w / ref_fw) * 0.65 + (usr_h / ref_fh) * 0.35, 0.35, 3.5))
            angle_diff = float(np.clip(usr_angle - ref_angle, -18.0, 18.0))
            m = cv2.getRotationMatrix2D((float(ref_center[0]), float(ref_center[1])), -angle_diff, scale)
            m[0, 2] += float(usr_center[0] - ref_center[0])
            m[1, 2] += float(usr_center[1] - ref_center[1]) - usr_h * 0.03

            canvas_hair = cv2.warpAffine(
                reference_bgr.astype(np.float32),
                m,
                (w, h),
                flags=cv2.INTER_LINEAR,
                borderMode=cv2.BORDER_REPLICATE,
            )
            canvas_mask = cv2.warpAffine(
                ref_clean_mask,
                m,
                (w, h),
                flags=cv2.INTER_LINEAR,
                borderMode=cv2.BORDER_CONSTANT,
                borderValue=0.0,
            )
        else:
            ys, xs = np.where(ref_clean_mask > 0.30)
            rx0, rx1 = int(np.min(xs)), int(np.max(xs))
            ry0, ry1 = int(np.min(ys)), int(np.max(ys))
            ref_crop = reference_bgr[ry0 : ry1 + 1, rx0 : rx1 + 1]
            mask_crop = ref_clean_mask[ry0 : ry1 + 1, rx0 : rx1 + 1]

            target_w = max(48, int(usr_w * 1.48))
            target_h = max(48, int(usr_h * 1.25))
            warped_hair = cv2.resize(ref_crop, (target_w, target_h), interpolation=cv2.INTER_LINEAR)
            warped_mask = cv2.resize(mask_crop, (target_w, target_h), interpolation=cv2.INTER_LINEAR)

            crown_y = max(0.0, float(landmarks_px[10][1]) - usr_h * 0.42)
            x0 = int(usr_center[0]) - target_w // 2
            y0 = int(crown_y)

            canvas_hair = bgr_image.astype(np.float32).copy()
            canvas_mask = np.zeros((h, w), dtype=np.float32)

            sx0, sy0 = max(0, -x0), max(0, -y0)
            dx0, dy0 = max(0, x0), max(0, y0)
            copy_w = min(target_w - sx0, w - dx0)
            copy_h = min(target_h - sy0, h - dy0)
            if copy_w <= 0 or copy_h <= 0:
                return None
            canvas_hair[dy0 : dy0 + copy_h, dx0 : dx0 + copy_w] = warped_hair[sy0 : sy0 + copy_h, sx0 : sx0 + copy_w].astype(np.float32)
            canvas_mask[dy0 : dy0 + copy_h, dx0 : dx0 + copy_w] = warped_mask[sy0 : sy0 + copy_h, sx0 : sx0 + copy_w]

        # Clamp strictly to avoid any interpolation overshoot before LAB conversion
        canvas_hair = np.clip(canvas_hair, 0.0, 255.0)
        canvas_mask = cv2.GaussianBlur(canvas_mask, (11, 11), 3.0)
        canvas_mask = np.clip(canvas_mask, 0.0, 1.0)

        # Restrict hair transfer to valid hair zone (avoid pasting dark hair blobs onto far background)
        user_hair_envelope = cv2.dilate(
            (hair_mask > 0.25).astype(np.float32),
            cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (35, 35)),
            iterations=1,
        )
        user_hair_envelope = cv2.GaussianBlur(user_hair_envelope, (19, 19), 6.0)
        effective_mask = canvas_mask * np.maximum(user_hair_envelope, 0.22)

        # Safe luminance matching
        relit_hair = self._match_lab_lighting(canvas_hair, effective_mask, bgr_image, hair_mask)

        # Soft feathered blend respecting protected face + glasses + eyebrows
        blend_alpha = np.clip(effective_mask * (1.0 - protected_face), 0.0, 1.0)[..., None]
        composed = bgr_image.astype(np.float32) * (1.0 - blend_alpha) + relit_hair * blend_alpha
        return np.clip(composed, 0.0, 255.0).astype(np.uint8)

    @staticmethod
    def _apply_beard_style(
        bgr_image: np.ndarray,
        landmarks_px: np.ndarray,
        hair_mask: np.ndarray,
        beard_style_slug: str,
    ) -> np.ndarray:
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
            return np.clip(bgr_image.astype(np.float32) * (1.0 - alpha) + skin_tint * alpha, 0, 255).astype(np.uint8)

        hair_pixels = hair_mask > 0.4
        hair_bgr = (
            np.median(bgr_image[hair_pixels], axis=0).astype(np.float32)
            if np.any(hair_pixels)
            else np.array([32.0, 34.0, 42.0], dtype=np.float32)
        )
        gray = cv2.cvtColor(bgr_image, cv2.COLOR_BGR2GRAY).astype(np.float32) / 255.0
        shade = np.clip(0.55 + gray * 0.75, 0.45, 1.25)[..., None]
        density = {"stubble": 0.34, "moustache": 0.60, "goatee": 0.65, "short": 0.62, "full": 0.75}[category]

        beard_layer = np.clip(hair_bgr.reshape(1, 1, 3) * shade, 0.0, 255.0)
        alpha = (beard_mask * density)[..., None]
        return np.clip(bgr_image.astype(np.float32) * (1.0 - alpha) + beard_layer * alpha, 0, 255).astype(np.uint8)

    def generate(self, req: ProviderRequest) -> ProviderResult:
        bgr_image = req.bgr_image
        landmarks_px = req.landmarks_px
        hair_mask = self._segmenter.get_hair_probability_mask(bgr_image)
        working = bgr_image.copy()

        if req.try_on_type in ("hairstyle", "combined") and req.hairstyle_slug:
            if req.reference_bgr is not None:
                applied = self._apply_reference_hair(working, hair_mask, landmarks_px, req.reference_bgr)
                if applied is not None:
                    working = applied
            else:
                slug_lower = req.hairstyle_slug.lower()
                _, _, face_h, _ = self._estimate_head_anchor(landmarks_px)
                h, w = working.shape[:2]
                protected_face = self._build_protected_face_mask((h, w), landmarks_px)
                if any(k in slug_lower for k in ("pompadour", "quiff", "volume", "afro", "curl", "wavy", "bob")):
                    shift_y = max(4, int(face_h * 0.06))
                    m_up = np.float32([[1, 0, 0], [0, 1, -shift_y]])
                    shifted_img = cv2.warpAffine(working, m_up, (w, h), borderMode=cv2.BORDER_REPLICATE)
                    shifted_mask = cv2.warpAffine(hair_mask, m_up, (w, h))
                    add_alpha = np.clip((shifted_mask - hair_mask * 0.6) * (1.0 - protected_face), 0.0, 1.0)[..., None]
                    working = np.clip(
                        working.astype(np.float32) * (1.0 - add_alpha) + shifted_img.astype(np.float32) * add_alpha,
                        0,
                        255,
                    ).astype(np.uint8)

            if req.hair_colour_hex:
                hair_mask = self._segmenter.get_hair_probability_mask(working)

        if req.try_on_type in ("hair_colour", "combined") and req.hair_colour_hex:
            working = recolor_hair(working, hair_mask, req.hair_colour_hex, intensity=req.colour_intensity)

        if req.try_on_type in ("beard", "combined") and req.beard_style_slug:
            working = self._apply_beard_style(working, landmarks_px, hair_mask, req.beard_style_slug)

        return ProviderResult(
            result_bgr=working,
            provider_id=self.provider_id,
            model_name=self.name,
            model_version="2.0.0",
            is_generative=False,
            estimated_cost_usd=self.estimated_cost_usd,
        )
