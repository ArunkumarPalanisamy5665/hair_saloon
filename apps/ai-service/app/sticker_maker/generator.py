"""
Local zero-cost Sticker Converter powered by MediaPipe Selfie Segmenter (Apache-2.0).

Removes the background into a clean RGBA cutout, adds an optional die-cut sticker
border (none / thin / thick, any hex color), optionally renders a crisp outlined
caption at the bottom, and encodes as transparent PNG or WebP.
"""

from __future__ import annotations

import base64
from dataclasses import dataclass
from io import BytesIO
from pathlib import Path
from typing import Optional

import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision as mp_vision
from PIL import Image, ImageDraw, ImageFont

from app.config import settings

BORDER_PX_MAP = {
    "none": 0,
    "thin": 10,
    "thick": 22,
}


@dataclass
class StickerOptions:
    border_thickness: str = "thick"  # none | thin | thick
    border_color_hex: str = "#FFFFFF"
    caption: Optional[str] = None
    output_format: str = "png"  # png | webp


def _hex_to_rgb(hex_color: str) -> tuple[int, int, int]:
    cleaned = hex_color.strip().lstrip("#")
    if len(cleaned) != 6:
        return (255, 255, 255)
    try:
        return (int(cleaned[0:2], 16), int(cleaned[2:4], 16), int(cleaned[4:6], 16))
    except ValueError:
        return (255, 255, 255)


def _load_caption_font(size: int) -> ImageFont.ImageFont:
    candidates = [
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
        "/System/Library/Fonts/Helvetica.ttc",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    ]
    for path in candidates:
        if Path(path).exists():
            try:
                return ImageFont.truetype(path, size=size)
            except Exception:
                continue
    return ImageFont.load_default()


class StickerGenerator:
    def __init__(self, models_dir: Optional[Path] = None) -> None:
        self._models_dir = models_dir or settings.models_dir
        self._segmenter: Optional[mp_vision.ImageSegmenter] = None

    def _get_segmenter(self) -> mp_vision.ImageSegmenter:
        if self._segmenter is None:
            model_path = self._models_dir / "selfie_segmenter.tflite"
            if not model_path.exists():
                raise RuntimeError(
                    "selfie_segmenter.tflite is missing in apps/ai-service/models/"
                )
            base_options = mp_python.BaseOptions(model_asset_path=str(model_path))
            options = mp_vision.ImageSegmenterOptions(
                base_options=base_options,
                running_mode=mp_vision.RunningMode.IMAGE,
                output_confidence_masks=True,
                output_category_mask=False,
            )
            self._segmenter = mp_vision.ImageSegmenter.create_from_options(options)
        return self._segmenter

    def _person_alpha_mask(self, bgr_image: np.ndarray) -> np.ndarray:
        rgb = cv2.cvtColor(bgr_image, cv2.COLOR_BGR2RGB)
        mp_img = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
        result = self._get_segmenter().segment(mp_img)
        if not result.confidence_masks:
            raise RuntimeError("Could not segment subject from background")

        # Selfie segmenter outputs a single person confidence mask (or [bg, person]).
        mask = (
            result.confidence_masks[0].numpy_view()
            if len(result.confidence_masks) == 1
            else result.confidence_masks[-1].numpy_view()
        )
        mask = np.squeeze(mask).astype(np.float32)
        if mask.shape[:2] != bgr_image.shape[:2]:
            mask = cv2.resize(
                mask,
                (bgr_image.shape[1], bgr_image.shape[0]),
                interpolation=cv2.INTER_LINEAR,
            )

        # Clean soft alpha edge so hair/shoulders look crisp on any background.
        smooth = cv2.GaussianBlur(mask, (7, 7), 1.6)
        alpha = np.clip((smooth - 0.32) / 0.38, 0.0, 1.0)
        return (alpha * 255.0).astype(np.uint8)

    def create_sticker(
        self,
        bgr_image: np.ndarray,
        options: StickerOptions,
    ) -> tuple[str, str, int, int]:
        alpha = self._person_alpha_mask(bgr_image)
        if int(np.sum(alpha > 120)) < 500:
            raise RuntimeError("No clear person or subject detected in this photo")

        border_px = BORDER_PX_MAP.get(options.border_thickness.lower(), 22)
        r, g, b = _hex_to_rgb(options.border_color_hex)

        rgb = cv2.cvtColor(bgr_image, cv2.COLOR_BGR2RGB)
        h, w = rgb.shape[:2]

        # Build die-cut outline mask around the subject
        if border_px > 0:
            binary = (alpha > 110).astype(np.uint8) * 255
            ksize = border_px * 2 + 1
            kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (ksize, ksize))
            dilated = cv2.dilate(binary, kernel, iterations=1)
            outline_alpha = cv2.GaussianBlur(dilated.astype(np.float32), (5, 5), 1.0)
            outline_alpha = np.clip(outline_alpha, 0.0, 255.0).astype(np.uint8)
        else:
            outline_alpha = np.zeros((h, w), dtype=np.uint8)

        # Composite foreground cutout over outline onto transparent RGBA canvas
        bg = np.zeros((h, w, 4), dtype=np.uint8)
        bg[..., 0] = r
        bg[..., 1] = g
        bg[..., 2] = b
        bg[..., 3] = outline_alpha

        fg_a = (alpha.astype(np.float32) / 255.0)[..., None]
        bg_a = (bg[..., 3].astype(np.float32) / 255.0)[..., None]
        out_a = fg_a + bg_a * (1.0 - fg_a)
        safe_a = np.where(out_a > 1e-4, out_a, 1.0)

        out_rgb = (
            rgb.astype(np.float32) * fg_a + bg[..., :3].astype(np.float32) * bg_a * (1.0 - fg_a)
        ) / safe_a
        rgba = np.zeros((h, w, 4), dtype=np.uint8)
        rgba[..., :3] = np.clip(out_rgb, 0.0, 255.0).astype(np.uint8)
        rgba[..., 3] = np.clip(out_a[..., 0] * 255.0, 0.0, 255.0).astype(np.uint8)

        # Tight crop around visible sticker pixels + small breathing margin
        ys, xs = np.where(rgba[..., 3] > 20)
        pad = 16
        y0, y1 = max(0, int(np.min(ys)) - pad), min(h, int(np.max(ys)) + pad + 1)
        x0, x1 = max(0, int(np.min(xs)) - pad), min(w, int(np.max(xs)) + pad + 1)
        cropped = rgba[y0:y1, x0:x1]

        pil_img = Image.fromarray(cropped, mode="RGBA")

        # Keep stickers crisp and lightweight for clipboard/WhatsApp (max 512px)
        pil_img.thumbnail((512, 512), Image.Resampling.LANCZOS)

        # Optional caption overlay at the bottom of the sticker
        caption = (options.caption or "").strip()
        if caption:
            canvas_w, canvas_h = pil_img.size
            font_size = max(24, min(48, int(canvas_w * 0.10)))
            font = _load_caption_font(font_size)
            draw = ImageDraw.Draw(pil_img)
            bbox = draw.textbbox((0, 0), caption, font=font, stroke_width=4)
            text_w = bbox[2] - bbox[0]
            text_h = bbox[3] - bbox[1]
            # Fit long text gracefully
            while text_w > canvas_w - 24 and font_size > 16:
                font_size -= 2
                font = _load_caption_font(font_size)
                bbox = draw.textbbox((0, 0), caption, font=font, stroke_width=3)
                text_w = bbox[2] - bbox[0]
                text_h = bbox[3] - bbox[1]
            tx = max(8, (canvas_w - text_w) // 2)
            ty = max(8, canvas_h - text_h - 14)
            draw.text(
                (tx, ty),
                caption,
                font=font,
                fill=(255, 255, 255, 255),
                stroke_width=4,
                stroke_fill=(15, 13, 24, 255),
            )

        out_fmt = "webp" if options.output_format.lower() == "webp" else "png"
        buf = BytesIO()
        if out_fmt == "webp":
            pil_img.save(buf, format="WEBP", quality=92, lossless=False)
            mime = "image/webp"
        else:
            pil_img.save(buf, format="PNG", optimize=True)
            mime = "image/png"

        b64 = base64.b64encode(buf.getvalue()).decode("ascii")
        return b64, mime, pil_img.width, pil_img.height
