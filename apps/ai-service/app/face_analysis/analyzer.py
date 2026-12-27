"""
Face Detection, Landmark Extraction, Image Quality Validation,
Facial Proportion Measurement, and Approximate Face-Shape Classification.

Uses MediaPipe Face Landmarker (Apache-2.0).
Never infers demographics, attractiveness, or medical conditions.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from pathlib import Path
from typing import List, Optional, Tuple

import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision as mp_vision

from app.config import settings
from app.model_registry import MODEL_REGISTRY, ensure_model_file
from app.preprocessing import enhance_low_light_for_detection

# MediaPipe key indices required for proportion ratios
REQUIRED_PROPORTION_INDICES = (10, 152, 21, 251, 234, 454, 172, 397)


@dataclass
class QualityReport:
    passed: bool
    face_count: int
    blur_score: float
    brightness_score: float
    face_area_ratio: float
    yaw_degrees: float
    pitch_degrees: float
    roll_degrees: float
    issues: List[str]
    guidance: Optional[str]


@dataclass
class FaceProportions:
    face_length_px: float
    forehead_width_px: float
    cheekbone_width_px: float
    jaw_width_px: float
    length_to_width_ratio: float
    forehead_to_jaw_ratio: float
    cheekbone_to_jaw_ratio: float


@dataclass
class FaceAnalysisOutput:
    face_shape: str
    quality_status: str  # good | acceptable | poor
    uncertainty_note: str
    explanation: str
    proportions: Optional[FaceProportions]
    quality_report: QualityReport
    landmarks_px: Optional[np.ndarray]  # shape (478, 2)
    model_version: str
    aligned_bgr: Optional[np.ndarray] = None
    rotation_degrees: int = 0


class FaceAnalyzer:
    def __init__(self, models_dir: Optional[Path] = None) -> None:
        self._models_dir = models_dir or settings.models_dir
        self._landmarker: Optional[mp_vision.FaceLandmarker] = None

    def _get_landmarker(self) -> mp_vision.FaceLandmarker:
        if self._landmarker is None:
            model_path = ensure_model_file("mediapipe_face_landmarker", self._models_dir)
            base_options = mp_python.BaseOptions(model_asset_path=str(model_path))
            options = mp_vision.FaceLandmarkerOptions(
                base_options=base_options,
                running_mode=mp_vision.RunningMode.IMAGE,
                num_faces=3,
                min_face_detection_confidence=0.45,
                min_face_presence_confidence=0.45,
                output_face_blendshapes=False,
                output_facial_transformation_matrixes=True,
            )
            self._landmarker = mp_vision.FaceLandmarker.create_from_options(options)
        return self._landmarker

    @staticmethod
    def _compute_blur_and_brightness(bgr_image: np.ndarray) -> Tuple[float, float]:
        gray = cv2.cvtColor(bgr_image, cv2.COLOR_BGR2GRAY)
        blur_score = float(cv2.Laplacian(gray, cv2.CV_64F).var())
        brightness_score = float(np.mean(gray))
        return blur_score, brightness_score

    @staticmethod
    def _extract_euler_angles(matrix: Optional[np.ndarray]) -> Tuple[float, float, float]:
        if matrix is None:
            return 0.0, 0.0, 0.0
        r = matrix[:3, :3]
        sy = math.sqrt(r[0, 0] * r[0, 0] + r[1, 0] * r[1, 0])
        singular = sy < 1e-6
        if not singular:
            pitch = math.atan2(r[2, 1], r[2, 2])
            yaw = math.atan2(-r[2, 0], sy)
            roll = math.atan2(r[1, 0], r[0, 0])
        else:
            pitch = math.atan2(-r[1, 2], r[1, 1])
            yaw = math.atan2(-r[2, 0], sy)
            roll = 0.0
        return (
            round(math.degrees(yaw), 2),
            round(math.degrees(pitch), 2),
            round(math.degrees(roll), 2),
        )

    @staticmethod
    def _classify_face_shape(p: FaceProportions) -> Tuple[str, str]:
        """
        Deterministic, explainable geometric classification.
        Checks distinct structural ratios (oblong, heart, diamond, square)
        BEFORE the softer/generic round and oval buckets so wide-forehead
        tapered (heart) and wide-cheekbone (diamond) faces are not swallowed
        by round when length-to-width is compact.
        Returns (face_shape, explanation).
        """
        ltw = p.length_to_width_ratio
        ftj = p.forehead_to_jaw_ratio
        ctj = p.cheekbone_to_jaw_ratio

        if ltw >= 1.50:
            shape = "oblong"
            explanation = (
                "Your face length is noticeably longer than its cheekbone width, with relatively balanced forehead and jaw widths."
            )
            if ltw < 1.54:
                explanation += " Borderline oblong / oval — ratios sit close to the threshold."
            return shape, explanation
        if ftj >= 1.18 and ctj >= 1.18:
            shape = "heart"
            explanation = (
                "Your forehead and cheekbones are noticeably wider than your jawline, tapering toward the chin."
            )
            if ftj < 1.22 or ctj < 1.22:
                runner = "round" if ltw <= 1.24 else "oval"
                explanation += f" Borderline heart / {runner} — ratios sit close to the threshold; a straight-on eye-level photo gives the most consistent result."
            return shape, explanation
        if ltw > 1.24 and ctj >= 1.18 and p.cheekbone_width_px > p.forehead_width_px * 1.05:
            shape = "diamond"
            explanation = (
                "Your cheekbones are the widest part of your face, with a slightly narrower forehead and jawline."
            )
            if ctj < 1.22 or ltw < 1.28:
                explanation += " Borderline diamond / oval — ratios sit close to the threshold."
            return shape, explanation
        if ltw <= 1.32 and ftj <= 1.12 and ctj <= 1.14:
            shape = "square"
            explanation = (
                "Your forehead, cheekbones, and jawline share similar widths with a relatively compact length-to-width ratio."
            )
            if ftj > 1.09 or ctj > 1.11:
                explanation += " Borderline square / oval — ratios sit close to the threshold."
            return shape, explanation
        if ltw <= 1.24 and ctj > 1.14:
            shape = "round"
            explanation = (
                "Your face length and cheekbone width are close in proportion, with softer, curved jawline transitions."
            )
            if ltw > 1.20:
                explanation += " Borderline round / oval — ratios sit close to the threshold; a straight-on eye-level photo gives the most consistent result."
            return shape, explanation
        return (
            "oval",
            "Your face length is gently longer than your cheekbone width, with balanced proportions between forehead and jaw.",
        )

    def _select_primary_face(
        self,
        result,
        w: int,
        h: int,
    ) -> Tuple[Optional[int], int, float]:
        """
        Selects the largest foreground face by bounding-box area.
        Counts only significant foreground faces (>= 35% of the primary face area)
        so tiny bystanders/posters in the background do not falsely fail solo selfies.
        """
        count = len(result.face_landmarks)
        if count == 0:
            return None, 0, 0.0

        areas: List[float] = []
        for lm_list in result.face_landmarks:
            pts = np.array([[lm.x * w, lm.y * h] for lm in lm_list], dtype=np.float32)
            min_xy = np.min(pts, axis=0)
            max_xy = np.max(pts, axis=0)
            areas.append(max(1.0, float((max_xy[0] - min_xy[0]) * (max_xy[1] - min_xy[1]))))

        primary_idx = int(np.argmax(areas))
        primary_area = areas[primary_idx]
        significant_faces = sum(1 for a in areas if a >= primary_area * 0.35)
        area_ratio = min(1.0, primary_area / float(w * h))
        return primary_idx, significant_faces, area_ratio

    @staticmethod
    def _is_upright_landmarks(pts: np.ndarray) -> bool:
        """
        Strict uprightness check using 3D-consistent MediaPipe FaceMesh ordering:
        - forehead (10) above nose tip (1) above chin (152)
        - left temple (21) to the left of right temple (251) (rejects 180° upside-down)
        - temple line tilt within +/- 30° of horizontal (rejects 90°/270° sideways)
        """
        vertical_ok = float(pts[10][1]) < float(pts[1][1]) < float(pts[152][1])
        horizontal_ok = float(pts[21][0]) < float(pts[251][0])
        dx = float(pts[251][0] - pts[21][0])
        dy = abs(float(pts[251][1] - pts[21][1]))
        tilt_ok = dx > dy * 1.73  # tan(30°) ~= 0.577 => 1/0.577 ~= 1.73
        return vertical_ok and horizontal_ok and tilt_ok

    def _detect_with_orientation_recovery(self, bgr_image: np.ndarray):
        """
        Runs MediaPipe FaceLandmarker on the input image, retrying gentle CLAHE
        for dark portraits and 90°/180°/270° upright recovery ONLY when no upright
        primary face is detected (handles stripped-EXIF camera/gallery images).
        """
        gray = cv2.cvtColor(bgr_image, cv2.COLOR_BGR2GRAY)
        brightness = float(np.mean(gray))
        detect_input = enhance_low_light_for_detection(bgr_image) if brightness < 55.0 else bgr_image

        landmarker = self._get_landmarker()
        best = None  # (score, result, primary_idx, sig_faces, area_ratio, rot_deg, rotated_bgr)

        candidates = [
            (0, detect_input, bgr_image),
            (90, cv2.rotate(detect_input, cv2.ROTATE_90_CLOCKWISE), cv2.rotate(bgr_image, cv2.ROTATE_90_CLOCKWISE)),
            (270, cv2.rotate(detect_input, cv2.ROTATE_90_COUNTERCLOCKWISE), cv2.rotate(bgr_image, cv2.ROTATE_90_COUNTERCLOCKWISE)),
            (180, cv2.rotate(detect_input, cv2.ROTATE_180), cv2.rotate(bgr_image, cv2.ROTATE_180)),
        ]

        for rot_deg, inp_bgr, orig_bgr in candidates:
            rh, rw = inp_bgr.shape[:2]
            rgb = cv2.cvtColor(inp_bgr, cv2.COLOR_BGR2RGB)
            mp_img = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
            res = landmarker.detect(mp_img)
            p_idx, sig_faces, area_ratio = self._select_primary_face(res, rw, rh)
            if p_idx is None:
                continue

            pts = np.array([[lm.x * rw, lm.y * rh] for lm in res.face_landmarks[p_idx]], dtype=np.float32)
            is_upright = self._is_upright_landmarks(pts)
            # Fast return if 0° is already strictly upright and solo
            if rot_deg == 0 and is_upright and sig_faces == 1 and area_ratio >= 0.05:
                return res, p_idx, sig_faces, area_ratio, 0, orig_bgr

            # Score prefers upright > solo > largest face area > minimal rotation
            score = (
                (1000.0 if is_upright else 0.0)
                + (200.0 if sig_faces == 1 else 0.0)
                + area_ratio * 100.0
                + (5.0 if rot_deg == 0 else 0.0)
            )
            if best is None or score > best[0]:
                best = (score, res, p_idx, sig_faces, area_ratio, rot_deg, orig_bgr)

        if best is None:
            return None, None, 0, 0.0, 0, bgr_image
        return best[1], best[2], best[3], best[4], best[5], best[6]

    def analyze(self, bgr_image: np.ndarray) -> FaceAnalysisOutput:
        h, w = bgr_image.shape[:2]
        blur_score, brightness_score = self._compute_blur_and_brightness(bgr_image)

        issues: List[str] = []
        if min(h, w) < settings.min_image_dimension:
            issues.append(f"Image resolution too low ({w}x{h}); minimum {settings.min_image_dimension}px required.")
        if blur_score < 22.0:
            issues.append("Image appears blurry; hold the camera steady or use better focus.")
        if brightness_score < 35.0:
            issues.append("Image is too dark; try facing a soft natural light source.")
        elif brightness_score > 235.0:
            issues.append("Image is overexposed; avoid harsh direct lighting.")

        result, primary_idx, face_count, face_area_ratio, rot_deg, aligned_bgr = (
            self._detect_with_orientation_recovery(bgr_image)
        )
        h, w = aligned_bgr.shape[:2]

        if result is None or primary_idx is None:
            issues.append("No face detected. Ensure your face is clearly visible and centred.")
            return FaceAnalysisOutput(
                face_shape="undetermined",
                quality_status="poor",
                uncertainty_note="Unable to determine face shape because no face was detected.",
                explanation="Please upload or capture a clear, front-facing photo with one visible face.",
                proportions=None,
                quality_report=QualityReport(
                    passed=False,
                    face_count=0,
                    blur_score=round(blur_score, 2),
                    brightness_score=round(brightness_score, 2),
                    face_area_ratio=0.0,
                    yaw_degrees=0.0,
                    pitch_degrees=0.0,
                    roll_degrees=0.0,
                    issues=issues,
                    guidance="Centre one face in good lighting and retake the photo.",
                ),
                landmarks_px=None,
                model_version=MODEL_REGISTRY["mediapipe_face_landmarker"].version,
                aligned_bgr=None,
                rotation_degrees=0,
            )

        if face_count > 1:
            issues.append("Multiple faces detected. Please use a solo portrait for accurate analysis.")

        landmarks = result.face_landmarks[primary_idx]
        pts = np.array([[lm.x * w, lm.y * h] for lm in landmarks], dtype=np.float32)

        # Validate required landmarks stay within image bounds
        oob = any(
            pts[i][0] < 0 or pts[i][0] >= w or pts[i][1] < 0 or pts[i][1] >= h
            for i in REQUIRED_PROPORTION_INDICES
        )
        if oob:
            issues.append("Part of your face is cropped out of frame. Step back slightly so your full face is visible.")

        if face_area_ratio < 0.05:
            issues.append("Face is too far from the camera. Move closer so your face fills more of the frame.")

        matrix = (
            result.facial_transformation_matrixes[primary_idx]
            if result.facial_transformation_matrixes and len(result.facial_transformation_matrixes) > primary_idx
            else None
        )
        yaw, pitch, roll = self._extract_euler_angles(matrix)
        if abs(yaw) > 22.0 or abs(pitch) > 20.0:
            issues.append("Head is turned too far from the camera. Face straight ahead for reliable measurements.")
        elif abs(pitch) > 10.0:
            issues.append("Head is tilted up or down slightly; hold the camera at eye level for the most consistent face-shape reading.")

        # Key MediaPipe FaceMesh indices (478-point topology):
        # 10 = top of forehead/hairline proxy, 152 = chin (menton)
        # 21 / 251 = forehead left/right temples
        # 234 / 454 = cheekbone / zygomatic arch left/right
        # 172 / 397 = jaw angle (gonion) left/right
        face_length_px = float(np.linalg.norm(pts[10] - pts[152]))
        forehead_width_px = float(np.linalg.norm(pts[21] - pts[251]))
        cheekbone_width_px = float(np.linalg.norm(pts[234] - pts[454]))
        jaw_width_px = float(np.linalg.norm(pts[172] - pts[397]))

        safe_cheek = max(cheekbone_width_px, 1e-3)
        safe_jaw = max(jaw_width_px, 1e-3)

        proportions = FaceProportions(
            face_length_px=round(face_length_px, 2),
            forehead_width_px=round(forehead_width_px, 2),
            cheekbone_width_px=round(cheekbone_width_px, 2),
            jaw_width_px=round(jaw_width_px, 2),
            length_to_width_ratio=round(face_length_px / safe_cheek, 3),
            forehead_to_jaw_ratio=round(forehead_width_px / safe_jaw, 3),
            cheekbone_to_jaw_ratio=round(cheekbone_width_px / safe_jaw, 3),
        )

        severe_blur = blur_score < 12.0
        hard_fail = (
            face_count != 1
            or face_area_ratio < 0.04
            or min(h, w) < settings.min_image_dimension
            or severe_blur
            or oob
        )
        if hard_fail or abs(yaw) > 28.0:
            quality_status = "poor"
            face_shape = "undetermined"
            explanation = "Unable to determine face shape reliably from this photo."
            uncertainty_note = "Photo quality or head angle prevented reliable landmark proportions."
        else:
            quality_status = "good" if len(issues) == 0 else "acceptable"
            face_shape, explanation = self._classify_face_shape(proportions)
            uncertainty_note = (
                "Face-shape categories are approximate style descriptors based on 2D facial landmarks, "
                "not medical or identity classifications."
            )

        passed = quality_status in ("good", "acceptable") and face_count == 1
        guidance = issues[0] if issues else None

        return FaceAnalysisOutput(
            face_shape=face_shape,
            quality_status=quality_status,
            uncertainty_note=uncertainty_note,
            explanation=explanation,
            proportions=proportions,
            quality_report=QualityReport(
                passed=passed,
                face_count=face_count,
                blur_score=round(blur_score, 2),
                brightness_score=round(brightness_score, 2),
                face_area_ratio=round(face_area_ratio, 4),
                yaw_degrees=yaw,
                pitch_degrees=pitch,
                roll_degrees=roll,
                issues=issues,
                guidance=guidance,
            ),
            landmarks_px=pts,
            model_version=MODEL_REGISTRY["mediapipe_face_landmarker"].version,
            aligned_bgr=aligned_bgr,
            rotation_degrees=rot_deg,
        )
