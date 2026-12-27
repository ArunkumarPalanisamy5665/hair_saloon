"""
Hair Segmentation & Facial Region Masking using MediaPipe Hair Segmenter (Apache-2.0)
and MediaPipe Face Landmarker 478-point geometry.
"""

from __future__ import annotations

from pathlib import Path
from typing import Optional

import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision as mp_vision

from app.config import settings
from app.model_registry import ensure_model_file

# MediaPipe FaceMesh outer face oval indices (clockwise)
FACE_OVAL_INDICES = [
    10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288,
    397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136,
    172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
]

# Lower jaw + chin contour for beard region
JAW_LOWER_INDICES = [
    234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 152,
    377, 400, 378, 379, 365, 397, 288, 361, 323, 454,
]

# Upper lip / mouth outer boundary to keep lips uncovered
OUTER_LIPS_INDICES = [
    61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291,
    375, 321, 405, 314, 17, 84, 181, 91, 146,
]


class HairSegmenter:
    def __init__(self, models_dir: Optional[Path] = None) -> None:
        self._models_dir = models_dir or settings.models_dir
        self._segmenter: Optional[mp_vision.ImageSegmenter] = None

    def _get_segmenter(self) -> mp_vision.ImageSegmenter:
        if self._segmenter is None:
            model_path = ensure_model_file("mediapipe_hair_segmenter", self._models_dir)
            base_options = mp_python.BaseOptions(model_asset_path=str(model_path))
            options = mp_vision.ImageSegmenterOptions(
                base_options=base_options,
                running_mode=mp_vision.RunningMode.IMAGE,
                output_confidence_masks=True,
                output_category_mask=False,
            )
            self._segmenter = mp_vision.ImageSegmenter.create_from_options(options)
        return self._segmenter

    def get_hair_probability_mask(self, bgr_image: np.ndarray) -> np.ndarray:
        """
        Returns a float32 mask in [0.0, 1.0] of shape (H, W) representing hair probability.
        """
        rgb_image = cv2.cvtColor(bgr_image, cv2.COLOR_BGR2RGB)
        mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb_image)
        result = self._get_segmenter().segment(mp_image)
        if not result.confidence_masks or len(result.confidence_masks) < 2:
            return np.zeros(bgr_image.shape[:2], dtype=np.float32)

        # Index 1 is hair confidence mask in MediaPipe hair_segmenter.tflite
        hair_conf = result.confidence_masks[1].numpy_view()
        mask = np.clip(np.asarray(hair_conf, dtype=np.float32).squeeze(), 0.0, 1.0)
        if mask.shape[:2] != bgr_image.shape[:2]:
            mask = cv2.resize(mask, (bgr_image.shape[1], bgr_image.shape[0]), interpolation=cv2.INTER_LINEAR)
        # Light bilateral/gaussian feathering for natural strand edges
        mask = cv2.GaussianBlur(mask, (5, 5), 1.0)
        return np.clip(mask, 0.0, 1.0)

    @staticmethod
    def get_inner_face_mask(shape_hw: tuple[int, int], landmarks_px: np.ndarray) -> np.ndarray:
        """
        Builds a soft [0, 1] mask covering the eyes, nose, mouth, and inner face oval
        so generative edits never alter facial identity.
        """
        h, w = shape_hw
        mask = np.zeros((h, w), dtype=np.float32)
        oval_pts = landmarks_px[FACE_OVAL_INDICES].astype(np.int32)
        cv2.fillPoly(mask, [oval_pts], 1.0)
        # Slightly erode top forehead edge so bangs/hairline can blend naturally
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))
        mask = cv2.erode(mask, kernel, iterations=1)
        mask = cv2.GaussianBlur(mask, (15, 15), 5.0)
        return np.clip(mask, 0.0, 1.0)

    @staticmethod
    def get_beard_region_mask(
        shape_hw: tuple[int, int],
        landmarks_px: np.ndarray,
        style: str,
    ) -> np.ndarray:
        """
        Builds a soft [0, 1] mask for facial-hair styles based on MediaPipe landmarks.
        """
        h, w = shape_hw
        mask = np.zeros((h, w), dtype=np.float32)
        if style == "clean":
            jaw_pts = landmarks_px[JAW_LOWER_INDICES].astype(np.int32)
            cv2.fillPoly(mask, [jaw_pts], 1.0)
            # Exclude lips
            lip_pts = landmarks_px[OUTER_LIPS_INDICES].astype(np.int32)
            cv2.fillPoly(mask, [lip_pts], 0.0)
            return cv2.GaussianBlur(mask, (11, 11), 3.0)

        # Anchor points
        nose_base = landmarks_px[2]
        upper_lip_top = landmarks_px[0]
        chin = landmarks_px[152]
        mouth_left = landmarks_px[61]
        mouth_right = landmarks_px[291]
        jaw_left = landmarks_px[172]
        jaw_right = landmarks_px[397]

        if style in ("moustache", "goatee", "short", "full", "stubble"):
            if style in ("moustache", "goatee", "short", "full", "stubble"):
                # Moustache strip between nose base and upper lip
                stache_poly = np.array([
                    [mouth_left[0] - 4, upper_lip_top[1] + 2],
                    [nose_base[0] - (mouth_right[0] - mouth_left[0]) * 0.35, (nose_base[1] + upper_lip_top[1]) * 0.52],
                    [nose_base[0] + (mouth_right[0] - mouth_left[0]) * 0.35, (nose_base[1] + upper_lip_top[1]) * 0.52],
                    [mouth_right[0] + 4, upper_lip_top[1] + 2],
                    [mouth_right[0] + 2, mouth_right[1]],
                    [upper_lip_top[0], upper_lip_top[1] - 1],
                    [mouth_left[0] - 2, mouth_left[1]],
                ], dtype=np.int32)
                cv2.fillPoly(mask, [stache_poly], 1.0)

            if style == "goatee":
                chin_poly = np.array([
                    [mouth_left[0], mouth_left[1] + 4],
                    [mouth_right[0], mouth_right[1] + 4],
                    [jaw_right[0] * 0.35 + chin[0] * 0.65, chin[1] + 8],
                    [chin[0], chin[1] + 12],
                    [jaw_left[0] * 0.35 + chin[0] * 0.65, chin[1] + 8],
                ], dtype=np.int32)
                cv2.fillPoly(mask, [chin_poly], 1.0)
            elif style in ("stubble", "short", "full"):
                jaw_poly = landmarks_px[JAW_LOWER_INDICES].copy()
                if style == "full":
                    # Extend slightly below chin for fuller beard volume
                    jaw_poly[10][1] += max(8.0, (chin[1] - nose_base[1]) * 0.22)
                    jaw_poly[9][1] += max(6.0, (chin[1] - nose_base[1]) * 0.16)
                    jaw_poly[11][1] += max(6.0, (chin[1] - nose_base[1]) * 0.16)
                cv2.fillPoly(mask, [jaw_poly.astype(np.int32)], 1.0)
                # Carve out upper cheek region above nose-to-ear line
                cheek_cut = np.array([
                    [0, 0],
                    [w, 0],
                    [w, int(nose_base[1])],
                    [int(mouth_right[0] + (jaw_right[0] - mouth_right[0]) * 0.3), int(nose_base[1] + 4)],
                    [int(nose_base[0]), int(nose_base[1] + 2)],
                    [int(mouth_left[0] - (mouth_left[0] - jaw_left[0]) * 0.3), int(nose_base[1] + 4)],
                    [0, int(nose_base[1])],
                ], dtype=np.int32)
                cv2.fillPoly(mask, [cheek_cut], 0.0)

        # Always keep lips uncovered
        lip_pts = landmarks_px[OUTER_LIPS_INDICES].astype(np.int32)
        cv2.fillPoly(mask, [lip_pts], 0.0)
        mask = cv2.GaussianBlur(mask, (13, 13), 4.0)
        return np.clip(mask, 0.0, 1.0)
