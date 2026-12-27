"""
Modular Image Decoding, EXIF Orientation Correction & Preprocessing.

Separates image ingestion from MediaPipe detection/landmark inference so
Android/iOS camera and gallery photos always arrive upright, aspect-ratio
preserved, and properly formatted in RGB/BGR.
"""

from __future__ import annotations

import io
from dataclasses import dataclass
from typing import Optional

import cv2
import numpy as np
from PIL import ExifTags, Image, ImageOps


@dataclass
class DecodedImage:
    bgr: np.ndarray
    exif_orientation: int
    exif_transposed: bool
    original_size_wh: tuple[int, int]
    final_size_wh: tuple[int, int]


def get_exif_orientation(pil_image: Image.Image) -> int:
    """Safely extracts EXIF Orientation tag (1..8). Returns 1 if absent."""
    try:
        exif = pil_image.getexif()
        if not exif:
            return 1
        orientation_key = next(
            (k for k, v in ExifTags.TAGS.items() if v == "Orientation"),
            None,
        )
        if orientation_key is None:
            return 1
        val = exif.get(orientation_key, 1)
        return int(val) if isinstance(val, (int, np.integer)) else 1
    except Exception:
        return 1


def decode_image_with_exif(
    raw_bytes: bytes,
    max_dimension: int = 1024,
) -> DecodedImage:
    """
    Decodes raw JPEG/PNG/WebP bytes while applying EXIF Orientation transpose
    (fixing sideways/upside-down/mirrored Android & iOS camera/gallery photos).
    Preserves aspect ratio when resizing down to `max_dimension`.
    """
    with Image.open(io.BytesIO(raw_bytes)) as img:
        orig_wh = img.size
        orientation = get_exif_orientation(img)
        transposed = orientation != 1
        img = ImageOps.exif_transpose(img)
        rgb = img.convert("RGB")
        rgb_np = np.ascontiguousarray(np.array(rgb, dtype=np.uint8))

    bgr = cv2.cvtColor(rgb_np, cv2.COLOR_RGB2BGR)
    h, w = bgr.shape[:2]
    max_dim = max(h, w)
    if max_dim > max_dimension:
        scale = max_dimension / float(max_dim)
        new_w = max(1, int(round(w * scale)))
        new_h = max(1, int(round(h * scale)))
        bgr = cv2.resize(bgr, (new_w, new_h), interpolation=cv2.INTER_AREA)

    return DecodedImage(
        bgr=bgr,
        exif_orientation=orientation,
        exif_transposed=transposed,
        original_size_wh=orig_wh,
        final_size_wh=(bgr.shape[1], bgr.shape[0]),
    )


def enhance_low_light_for_detection(bgr_image: np.ndarray) -> np.ndarray:
    """
    Applies gentle CLAHE luminance normalization in LAB space strictly for
    landmark detection on dark portraits. Never alters the user's display image.
    """
    lab = cv2.cvtColor(bgr_image, cv2.COLOR_BGR2LAB)
    l_ch, a_ch, b_ch = cv2.split(lab)
    clahe = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(8, 8))
    l_eq = clahe.apply(l_ch)
    merged = cv2.merge([l_eq, a_ch, b_ch])
    return cv2.cvtColor(merged, cv2.COLOR_LAB2BGR)
