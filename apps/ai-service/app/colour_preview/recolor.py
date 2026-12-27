"""
Luminance-preserving LAB-space hair colour preview.
Preserves natural highlights, shadows, and strand texture.
"""

from __future__ import annotations

import cv2
import numpy as np


def hex_to_bgr(hex_colour: str) -> tuple[int, int, int]:
    cleaned = hex_colour.lstrip("#")
    r = int(cleaned[0:2], 16)
    g = int(cleaned[2:4], 16)
    b = int(cleaned[4:6], 16)
    return (b, g, r)


def recolor_hair(
    bgr_image: np.ndarray,
    hair_mask: np.ndarray,
    target_hex: str,
    intensity: float = 0.65,
) -> np.ndarray:
    """
    Applies a realistic hair colour shift in CIE LAB space using the soft hair mask.
    """
    intensity = float(np.clip(intensity, 0.05, 1.0))
    mask = np.clip(hair_mask, 0.0, 1.0)
    alpha = (mask * intensity)[..., None]

    # Convert source and target swatch to LAB
    src_lab = cv2.cvtColor(bgr_image, cv2.COLOR_BGR2LAB).astype(np.float32)
    target_bgr = np.uint8([[hex_to_bgr(target_hex)]])
    target_lab = cv2.cvtColor(target_bgr, cv2.COLOR_BGR2LAB).astype(np.float32)[0, 0]

    # Preserve original luminance structure while gently shifting lightness toward target
    src_l = src_lab[..., 0]
    hair_pixels = mask > 0.25
    if np.any(hair_pixels):
        mean_src_l = float(np.mean(src_l[hair_pixels]))
    else:
        mean_src_l = float(np.mean(src_l))

    l_shift = (target_lab[0] - mean_src_l) * 0.45
    new_l = np.clip(src_l + l_shift, 0.0, 255.0)

    # Blend chroma (a*, b*) toward target colour
    new_a = src_lab[..., 1] * (1.0 - intensity * 0.85) + target_lab[1] * (intensity * 0.85)
    new_b = src_lab[..., 2] * (1.0 - intensity * 0.85) + target_lab[2] * (intensity * 0.85)

    recoloured_lab = np.stack([new_l, new_a, new_b], axis=-1).astype(np.uint8)
    recoloured_bgr = cv2.cvtColor(recoloured_lab, cv2.COLOR_LAB2BGR).astype(np.float32)

    out = bgr_image.astype(np.float32) * (1.0 - alpha) + recoloured_bgr * alpha
    return np.clip(out, 0, 255).astype(np.uint8)
