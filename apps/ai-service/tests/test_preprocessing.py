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


def test_face_shape_classification_handles_heart_square_diamond_round() -> None:
    from app.face_analysis.analyzer import FaceProportions

    # Heart with compact length-to-width (previously swallowed by round!)
    heart = FaceProportions(
        face_length_px=112.1, forehead_width_px=130.2, cheekbone_width_px=135.0, jaw_width_px=100.0,
        length_to_width_ratio=1.121, forehead_to_jaw_ratio=1.302, cheekbone_to_jaw_ratio=1.35,
    )
    assert FaceAnalyzer._classify_face_shape(heart)[0] == "heart"

    # Square with equal forehead/cheekbone/jaw widths
    square = FaceProportions(
        face_length_px=125.0, forehead_width_px=104.0, cheekbone_width_px=108.0, jaw_width_px=100.0,
        length_to_width_ratio=1.22, forehead_to_jaw_ratio=1.04, cheekbone_to_jaw_ratio=1.08,
    )
    assert FaceAnalyzer._classify_face_shape(square)[0] == "square"

    # Round with compact length and softer cheek-to-jaw ratio
    rnd = FaceProportions(
        face_length_px=120.0, forehead_width_px=106.0, cheekbone_width_px=118.0, jaw_width_px=100.0,
        length_to_width_ratio=1.18, forehead_to_jaw_ratio=1.06, cheekbone_to_jaw_ratio=1.18,
    )
    assert FaceAnalyzer._classify_face_shape(rnd)[0] == "round"

    # Diamond with widest cheekbones
    diamond = FaceProportions(
        face_length_px=138.0, forehead_width_px=108.0, cheekbone_width_px=124.0, jaw_width_px=100.0,
        length_to_width_ratio=1.32, forehead_to_jaw_ratio=1.08, cheekbone_to_jaw_ratio=1.24,
    )
    assert FaceAnalyzer._classify_face_shape(diamond)[0] == "diamond"
