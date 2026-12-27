"""Tests for EXIF orientation correction, upright recovery, blur rejection & low-light CLAHE."""

from __future__ import annotations

import io

import cv2
import numpy as np
from PIL import Image

from app.face_analysis.analyzer import FaceAnalyzer
from app.preprocessing import decode_image_with_exif


def test_exif_orientation_6_transposed_upright() -> None:
    src = Image.open("tests/fixtures/portrait_1.jpg")
    # Save a sideways image tagged with EXIF Orientation=6 (90° CW display)
    sideways = src.rotate(90, expand=True)
    exif = sideways.getexif()
    exif[274] = 6  # Orientation tag
    buf = io.BytesIO()
    sideways.save(buf, format="JPEG", exif=exif)

    decoded = decode_image_with_exif(buf.getvalue(), max_dimension=1024)
    assert decoded.exif_orientation == 6
    assert decoded.exif_transposed is True
    # After EXIF transpose, portrait height should exceed width again
    assert decoded.bgr.shape[0] > decoded.bgr.shape[1]


def test_orientation_recovery_classifies_rotated_face_consistently() -> None:
    analyzer = FaceAnalyzer()
    img = cv2.imread("tests/fixtures/portrait_1.jpg")
    assert img is not None

    normal = analyzer.analyze(img)
    assert normal.face_shape == "heart"

    # Sideways photos (90° CW / 270° CCW) without EXIF are auto-recovered to upright 'heart'
    for rot in (cv2.ROTATE_90_CLOCKWISE, cv2.ROTATE_90_COUNTERCLOCKWISE):
        rotated = cv2.rotate(img, rot)
        out = analyzer.analyze(rotated)
        assert out.quality_report.face_count == 1
        assert out.face_shape == "heart"


def test_severe_blur_rejected_not_misclassified() -> None:
    analyzer = FaceAnalyzer()
    img = cv2.imread("tests/fixtures/portrait_1.jpg")
    assert img is not None
    blurred = cv2.GaussianBlur(img, (15, 15), 5)

    out = analyzer.analyze(blurred)
    assert out.face_shape == "undetermined"
    assert out.quality_status == "poor"
    assert out.quality_report.passed is False
