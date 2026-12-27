"""
Model Registry & Commercial Licence Verification Record.

Every model used by StyleAI is registered here with its exact version,
source URL, code licence, pretrained weight licence, and commercial approval status.
Models with non-commercial weights (e.g. HairFastGAN/StyleGAN2 FFHQ, CelebAMask-HQ BiSeNet)
are explicitly excluded.
"""

from dataclasses import dataclass
from pathlib import Path
import urllib.request
from typing import Dict


@dataclass(frozen=True)
class ModelEntry:
    name: str
    version: str
    purpose: str
    code_license: str
    weight_license: str
    commercial_approved: bool
    source_url: str
    filename: str | None = None


MODEL_REGISTRY: Dict[str, ModelEntry] = {
    "mediapipe_face_landmarker": ModelEntry(
        name="MediaPipe Face Landmarker",
        version="0.10-float16",
        purpose="478-point 3D facial landmark extraction, face detection, and head pose estimation",
        code_license="Apache-2.0",
        weight_license="Apache-2.0",
        commercial_approved=True,
        source_url="https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
        filename="face_landmarker.task",
    ),
    "mediapipe_hair_segmenter": ModelEntry(
        name="MediaPipe Hair Segmenter",
        version="1.0-float32",
        purpose="Semantic hair-region probability mask generation",
        code_license="Apache-2.0",
        weight_license="Apache-2.0",
        commercial_approved=True,
        source_url="https://storage.googleapis.com/mediapipe-models/image_segmenter/hair_segmenter/float32/1/hair_segmenter.tflite",
        filename="hair_segmenter.tflite",
    ),
    "styleai_geometry_classifier": ModelEntry(
        name="StyleAI Facial Proportion & Shape Estimator",
        version="1.0.0",
        purpose="Deterministic facial proportion measurement and approximate face-shape classification",
        code_license="Proprietary / In-House",
        weight_license="N/A (rule-based geometry)",
        commercial_approved=True,
        source_url="internal://face_analysis/analyzer",
    ),
    "styleai_lab_hair_recolor": ModelEntry(
        name="StyleAI LAB Luminance-Preserving Hair Recolor",
        version="1.0.0",
        purpose="Realistic hair-colour preview preserving highlights, shadows, and strand texture",
        code_license="Proprietary / In-House",
        weight_license="N/A (OpenCV/NumPy LAB transform)",
        commercial_approved=True,
        source_url="internal://colour_preview/recolor",
    ),
    "styleai_geometry_hair_transfer": ModelEntry(
        name="StyleAI Landmark-Aligned Compositor (Non-Generative Preview)",
        version="2.1.0",
        purpose="Landmark-warped hairstyle and facial-hair preview with strict inner-face preservation",
        code_license="Proprietary / In-House",
        weight_license="N/A (OpenCV + MediaPipe landmarks)",
        commercial_approved=True,
        source_url="internal://providers/landmark_provider",
    ),
    "sd15_inpainting_ip_adapter": ModelEntry(
        name="Stable Diffusion v1.5 Inpainting + IP-Adapter",
        version="1.5 + ip-adapter_sd15",
        purpose="Optional GPU diffusion-based generative hairstyle transfer",
        code_license="Apache-2.0 (Diffusers + IP-Adapter)",
        weight_license="CreativeML Open RAIL-M (SD 1.5) + Apache-2.0 (IP-Adapter)",
        commercial_approved=True,
        source_url="https://huggingface.co/stable-diffusion-v1-5/stable-diffusion-inpainting",
    ),
}


def ensure_model_file(key: str, models_dir: Path) -> Path:
    entry = MODEL_REGISTRY[key]
    if not entry.commercial_approved:
        raise RuntimeError(f"Model {key} is not approved for commercial use")
    if not entry.filename:
        raise ValueError(f"Model {key} has no downloadable artifact")

    target = models_dir / entry.filename
    if target.exists() and target.stat().st_size > 10_000:
        return target

    models_dir.mkdir(parents=True, exist_ok=True)
    tmp_target = models_dir / f"{entry.filename}.tmp"
    urllib.request.urlretrieve(entry.source_url, tmp_target)
    tmp_target.replace(target)
    return target
