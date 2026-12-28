"""
Enhanced Self-Hosted Landmark-Aligned Hairstyle & Beard Compositor (Zero-Cost Local Engine).

Key CV improvements over the flat-patch version:
1. Removes the fake flat brown "bald oval" forehead patch and hard Telea black smear.
2. Uses skin-aware reference hair mask cleanup (rejects background/wall/skin leakage)
   with feathered edge blending so new hair sits naturally around the real forehead.
3. Preserves glasses, eyes, eyebrows, nose, lips, and forehead skin via MediaPipe
   inner-face protection with a soft brow-to-hairline transition ramp.
4. Replaces the flat solid-color beard/moustache polygon with procedural directional
   facial-hair strand texture (Gaussian noise + angled motion kernels + tapered cheek/lip
   alpha falloff) so beards, stubble, and moustaches (meesai) look textured and natural.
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


def _directional_kernel(length: int, angle_deg: float) -> np.ndarray:
    """Creates a normalized linear motion-blur kernel for directional hair strands."""
    k = max(3, length | 1)
    kernel = np.zeros((k, k), dtype=np.float32)
    center = k // 2
    rad = math.radians(angle_deg)
    dx = math.cos(rad)
    dy = math.sin(rad)
    for t in np.linspace(-center, center, k * 2):
        x = int(round(center + t * dx))
        y = int(round(center + t * dy))
        if 0 <= x < k and 0 <= y < k:
            kernel[y, x] = 1.0
    s = float(np.sum(kernel))
    return kernel / s if s > 0 else kernel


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
        """Matches L* luminance and subtly adapts a*/b* warmth with strict [0, 255] clamping."""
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
            usr_a_mean = float(np.mean(usr_lab[..., 1][usr_pixels]))
            usr_b_mean = float(np.mean(usr_lab[..., 2][usr_pixels]))
            ref_a_mean = float(np.mean(ref_lab[..., 1][ref_pixels]))
            ref_b_mean = float(np.mean(ref_lab[..., 2][ref_pixels]))
            ref_lab[..., 1] = np.clip(ref_lab[..., 1] + np.clip((usr_a_mean - ref_a_mean) * 0.18, -10.0, 10.0), 0.0, 255.0)
            ref_lab[..., 2] = np.clip(ref_lab[..., 2] + np.clip((usr_b_mean - ref_b_mean) * 0.18, -10.0, 10.0), 0.0, 255.0)
        else:
            usr_l_mean = float(np.mean(usr_lab[..., 0])) * 0.65

        delta_l = float(np.clip((usr_l_mean - ref_l_mean) * 0.45, -38.0, 38.0))
        ref_lab[..., 0] = np.clip(ref_lab[..., 0] + delta_l, 0.0, 255.0)
        relight_u8 = cv2.cvtColor(np.clip(ref_lab, 0.0, 255.0).astype(np.uint8), cv2.COLOR_LAB2BGR)
        return relight_u8.astype(np.float32)

    @staticmethod
    def _clean_reference_hair_mask(reference_bgr: np.ndarray, raw_mask: np.ndarray) -> np.ndarray:
        """
        Refines the reference hair mask by removing isolated noise specks and
        skin-colored bleed pixels so the transferred hairstyle stays crisp.
        """
        mask = np.clip((raw_mask - 0.30) / 0.70, 0.0, 1.0)
        binary = (mask > 0.25).astype(np.uint8) * 255
        # Keep only meaningful connected components (drop tiny wall/ear specks)
        num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(binary, connectivity=8)
        if num_labels > 1:
            areas = stats[1:, cv2.CC_STAT_AREA]
            max_area = int(np.max(areas)) if areas.size > 0 else 0
            keep = np.zeros_like(binary)
            for idx in range(1, num_labels):
                if stats[idx, cv2.CC_STAT_AREA] >= max(150, int(max_area * 0.08)):
                    keep[labels == idx] = 255
            keep = cv2.erode(keep, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3)), iterations=1)
            mask = mask * (keep.astype(np.float32) / 255.0)

        # Suppress obvious bright skin-colored bleed near mask boundary (YCrCb skin range)
        ycrcb = cv2.cvtColor(reference_bgr, cv2.COLOR_BGR2YCrCb)
        skin_like = (
            (ycrcb[..., 0] > 95)
            & (ycrcb[..., 1] >= 133) & (ycrcb[..., 1] <= 173)
            & (ycrcb[..., 2] >= 77) & (ycrcb[..., 2] <= 127)
        ).astype(np.float32)
        mask = mask * (1.0 - 0.75 * skin_like)
        return np.clip(cv2.GaussianBlur(mask, (7, 7), 1.8), 0.0, 1.0)

    def _build_protected_face_mask(self, shape_hw: tuple[int, int], landmarks_px: np.ndarray) -> np.ndarray:
        """
        Protects inner face, eyebrows, eyes, glasses frames, nose, and lips cleanly
        with a soft forehead-to-brow transition ramp.
        """
        h, w = shape_hw
        inner_face = HairSegmenter.get_inner_face_mask((h, w), landmarks_px)

        brow_y = float(min(landmarks_px[70][1], landmarks_px[300][1], landmarks_px[105][1], landmarks_px[334][1]))
        forehead_y = float(landmarks_px[10][1])
        ramp_top = max(0.0, forehead_y - 2.0)
        ramp_bot = max(ramp_top + 10.0, brow_y - 3.0)

        ys = np.arange(h, dtype=np.float32)[:, None]
        vertical_face_guard = np.clip((ys - ramp_top) / max(1.0, ramp_bot - ramp_top), 0.0, 1.0)
        face_left = max(0.0, float(landmarks_px[234][0]) - 6.0)
        face_right = min(float(w), float(landmarks_px[454][0]) + 6.0)
        xs = np.arange(w, dtype=np.float32)[None, :]
        horiz_guard = ((xs >= face_left) & (xs <= face_right)).astype(np.float32)
        horiz_guard = cv2.GaussianBlur(horiz_guard, (23, 1), 7.0)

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

        ref_landmarks = None
        if self._analyzer is not None:
            try:
                ref_analysis = self._analyzer.analyze(reference_bgr)
                ref_landmarks = ref_analysis.landmarks_px
                if ref_analysis.aligned_bgr is not None and ref_analysis.rotation_degrees != 0:
                    reference_bgr = ref_analysis.aligned_bgr
                    ref_hair_mask = self._segmenter.get_hair_probability_mask(reference_bgr)
                    if np.sum(ref_hair_mask > 0.35) < 200:
                        return None
            except Exception:
                ref_landmarks = None

        ref_clean_mask = self._clean_reference_hair_mask(reference_bgr, ref_hair_mask)
        usr_center, usr_w, usr_h, usr_angle = self._estimate_head_anchor(landmarks_px)

        if ref_landmarks is not None:
            ref_center, ref_fw, ref_fh, ref_angle = self._estimate_head_anchor(ref_landmarks)
            scale = float(np.clip((usr_w / ref_fw) * 0.65 + (usr_h / ref_fh) * 0.35, 0.35, 3.5))
            angle_diff = float(np.clip(usr_angle - ref_angle, -18.0, 18.0))
            m = cv2.getRotationMatrix2D((float(ref_center[0]), float(ref_center[1])), -angle_diff, scale)
            m[0, 2] += float(usr_center[0] - ref_center[0])
            m[1, 2] += float(usr_center[1] - ref_center[1]) - usr_h * 0.04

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
            if ys.size == 0:
                return None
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
        canvas_mask = np.clip(cv2.GaussianBlur(canvas_mask, (13, 13), 3.6), 0.0, 1.0)

        # Keep the original portrait cleanly — no flat brown forehead patch and no black Telea smear.
        base_img = bgr_image.copy()

        # Softly suppress only long stray hair overlapping far below the shoulders onto clothing
        chin_y = float(landmarks_px[152][1])
        below_chin_fade = np.clip(1.0 - (np.arange(h, dtype=np.float32)[:, None] - (chin_y + usr_h * 0.45)) / max(18.0, usr_h * 0.45), 0.0, 1.0)
        effective_mask = canvas_mask * np.where(canvas_mask > 0.2, 1.0, below_chin_fade)

        # Match luminance & subtle tone warmth to the user's lighting
        relit_hair = self._match_lab_lighting(canvas_hair, effective_mask, bgr_image, hair_mask)

        # Feathered blend preserving forehead skin, eyebrows, glasses, eyes, nose, and mouth
        blend_alpha = np.clip(effective_mask * (1.0 - protected_face), 0.0, 1.0)[..., None]
        composed = base_img.astype(np.float32) * (1.0 - blend_alpha) + relit_hair * blend_alpha
        return np.clip(composed, 0.0, 255.0).astype(np.uint8)

    @staticmethod
    def _build_strand_texture(h: int, w: int, seed: int = 42) -> np.ndarray:
        """
        Generates realistic fine directional facial-hair strand texture using
        deterministic noise filtered with left/right angled motion kernels.
        """
        rng = np.random.default_rng(seed)
        raw_noise = rng.normal(loc=0.5, scale=0.28, size=(h, w)).astype(np.float32)
        raw_noise = np.clip(raw_noise, 0.0, 1.0)

        k_left = _directional_kernel(9, 108.0)
        k_right = _directional_kernel(9, 72.0)
        strands_l = cv2.filter2D(raw_noise, -1, k_left)
        strands_r = cv2.filter2D(raw_noise, -1, k_right)

        xs = np.linspace(0.0, 1.0, w, dtype=np.float32)[None, :]
        strand_field = strands_l * (1.0 - xs) + strands_r * xs
        # Contrast-stretch so individual hairs read crisply against skin
        strand_field = np.clip((strand_field - 0.36) / 0.34, 0.0, 1.0)
        # Sparse fine coverage mixed with soft base shadow
        return np.clip(0.28 + strand_field * 0.72, 0.0, 1.0)

    @staticmethod
    def _apply_beard_style(
        bgr_image: np.ndarray,
        landmarks_px: np.ndarray,
        hair_mask: np.ndarray,
        beard_style_slug: str,
    ) -> np.ndarray:
        h, w = bgr_image.shape[:2]
        slug = beard_style_slug.lower()
        add_moustache = "+moustache" in slug or "+mustache" in slug
        base_slug = slug.replace("+moustache", "").replace("+mustache", "").strip()
        if "clean" in base_slug:
            category = "clean"
        elif "stubble" in base_slug:
            category = "stubble"
        elif "goatee" in base_slug:
            category = "goatee"
        elif "moustache" in base_slug or "mustache" in base_slug:
            category = "moustache"
        elif "full" in base_slug:
            category = "full"
        else:
            category = "short"

        beard_mask = HairSegmenter.get_beard_region_mask((h, w), landmarks_px, category)
        if add_moustache and category not in ("moustache", "clean"):
            moustache_mask = HairSegmenter.get_beard_region_mask((h, w), landmarks_px, "moustache")
            beard_mask = np.maximum(beard_mask, moustache_mask)

        # Feather edges widely so there is NEVER a hard horizontal line across the cheeks
        beard_mask = cv2.GaussianBlur(beard_mask, (19, 19), 6.0)
        beard_mask = np.clip(beard_mask, 0.0, 1.0)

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

        # Match hair color naturally from the user's real hair (darkened slightly like natural beard hair)
        hair_pixels = hair_mask > 0.4
        hair_bgr = (
            np.median(bgr_image[hair_pixels], axis=0).astype(np.float32)
            if np.any(hair_pixels)
            else np.array([28.0, 28.0, 32.0], dtype=np.float32)
        )
        hair_bgr = np.clip(hair_bgr * 0.85, 14.0, 180.0)

        # Multiply hair tone by local face shading AND directional hair-strand texture
        gray = cv2.cvtColor(bgr_image, cv2.COLOR_BGR2GRAY).astype(np.float32) / 255.0
        shade = np.clip(0.50 + gray * 0.78, 0.42, 1.22)[..., None]
        strands = LandmarkCompositeProvider._build_strand_texture(h, w)
        density_map = {"stubble": 0.36, "moustache": 0.62, "goatee": 0.64, "short": 0.60, "full": 0.74}
        density = density_map[category]

        beard_layer = np.clip(hair_bgr.reshape(1, 1, 3) * shade, 0.0, 255.0)
        # Strand-modulated alpha lets real skin peek between hairs for natural blending
        alpha = np.clip(beard_mask * strands * density, 0.0, 0.82)[..., None]
        return np.clip(bgr_image.astype(np.float32) * (1.0 - alpha) + beard_layer * alpha, 0, 255).astype(np.uint8)

    def generate(self, req: ProviderRequest) -> ProviderResult:
        bgr_image = req.bgr_image
        landmarks_px = req.landmarks_px
        hair_mask = self._segmenter.get_hair_probability_mask(bgr_image)
        working = bgr_image.copy()

        if req.try_on_type in ("hairstyle", "combined") and req.hairstyle_slug:
            if req.reference_bgr is None:
                raise RuntimeError(
                    f"Reference image is required to apply hairstyle '{req.hairstyle_slug}'"
                )
            applied = self._apply_reference_hair(working, hair_mask, landmarks_px, req.reference_bgr)
            if applied is None:
                raise RuntimeError(
                    f"Failed to transfer reference hairstyle '{req.hairstyle_slug}'"
                )
            working = applied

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
            model_version="2.2.0",
            is_generative=False,
            estimated_cost_usd=self.estimated_cost_usd,
        )
