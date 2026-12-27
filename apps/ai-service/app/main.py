"""
StyleAI Python FastAPI Inference Service.
Provides Face Analysis, Hair Segmentation, Hairstyle Try-On, Hair-Colour Preview,
and Beard Preview behind an internal authenticated API.
"""

from __future__ import annotations

import base64
import time
from typing import Optional

import cv2
import numpy as np
import torch
from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from app.config import settings
from app.face_analysis.analyzer import FaceAnalyzer
from app.model_registry import MODEL_REGISTRY
from app.preprocessing import decode_image_with_exif
from app.providers import ProviderManager, ProviderRequest
from app.segmentation.hair_segmenter import HairSegmenter
from app.sticker_maker import StickerGenerator, StickerOptions

app = FastAPI(title="StyleAI Inference Service", version="2.0.0")

analyzer = FaceAnalyzer()
segmenter = HairSegmenter()
sticker_generator = StickerGenerator()
provider_manager = ProviderManager(segmenter=segmenter, analyzer=analyzer)


def verify_internal_key(x_internal_key: Optional[str] = Header(default=None)) -> None:
    if x_internal_key != settings.ai_service_internal_key:
        raise HTTPException(status_code=401, detail="Invalid internal service key")


def decode_base64_image(b64_str: str) -> np.ndarray:
    if "," in b64_str:
        b64_str = b64_str.split(",", 1)[1]
    raw = base64.b64decode(b64_str)
    try:
        decoded = decode_image_with_exif(raw, max_dimension=settings.max_image_dimension)
        return decoded.bgr
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid or corrupted image data: {exc}") from exc


def encode_jpeg_base64(bgr_image: np.ndarray, quality: int = 92) -> str:
    ok, buf = cv2.imencode(".jpg", bgr_image, [int(cv2.IMWRITE_JPEG_QUALITY), quality])
    if not ok:
        raise HTTPException(status_code=500, detail="Failed to encode output image")
    return base64.b64encode(buf.tobytes()).decode("ascii")


class AnalyzeFaceRequest(BaseModel):
    image_base64: str = Field(..., min_length=32)


class TryOnRequest(BaseModel):
    image_base64: str = Field(..., min_length=32)
    try_on_type: str = Field(..., pattern="^(hairstyle|hair_colour|beard|combined)$")
    hairstyle_slug: Optional[str] = None
    hairstyle_name: Optional[str] = None
    hairstyle_description: Optional[str] = None
    reference_image_base64: Optional[str] = None
    hair_colour_hex: Optional[str] = Field(default=None, pattern="^#[0-9A-Fa-f]{6}$")
    colour_intensity: float = Field(default=0.65, ge=0.1, le=1.0)
    beard_style_slug: Optional[str] = None
    use_ai_provider: Optional[bool] = None


class StickerRequest(BaseModel):
    image_base64: str = Field(..., min_length=32)
    border_thickness: str = Field(default="thick", pattern="^(none|thin|thick)$")
    border_color_hex: str = Field(default="#FFFFFF", pattern="^#[0-9A-Fa-f]{6}$")
    caption: Optional[str] = Field(default=None, max_length=60)
    output_format: str = Field(default="png", pattern="^(png|webp)$")


@app.post("/sticker", dependencies=[Depends(verify_internal_key)])
def create_sticker(req: StickerRequest) -> dict:
    t0 = time.perf_counter()
    img = decode_base64_image(req.image_base64)
    try:
        b64, mime, width, height = sticker_generator.create_sticker(
            img,
            StickerOptions(
                border_thickness=req.border_thickness,
                border_color_hex=req.border_color_hex,
                caption=req.caption,
                output_format=req.output_format,
            ),
        )
    except RuntimeError as exc:
        raise HTTPException(
            status_code=422,
            detail={"code": "STICKER_FAILED", "message": str(exc)},
        ) from exc
    elapsed_ms = int((time.perf_counter() - t0) * 1000)
    return {
        "sticker_image_base64": b64,
        "mime_type": mime,
        "width": width,
        "height": height,
        "processing_ms": elapsed_ms,
    }


@app.get("/health")
def health() -> dict:
    device = (
        "cuda"
        if torch.cuda.is_available()
        else ("mps" if torch.backends.mps.is_available() else "cpu")
    )
    return {
        "status": "ok",
        "device": device,
        "diffusion_enabled": settings.ai_enable_diffusion,
        "active_provider": provider_manager.active_provider_id(),
    }


@app.get("/providers", dependencies=[Depends(verify_internal_key)])
def list_providers() -> dict:
    return {
        "configured_primary": settings.ai_hairstyle_provider,
        "configured_fallback": settings.ai_fallback_provider,
        "active_provider": provider_manager.active_provider_id(),
        "providers": [
            {
                "provider_id": p.provider_id,
                "name": p.name,
                "available": p.available,
                "configured": p.configured,
                "commercial_approved": p.commercial_approved,
                "is_generative": p.is_generative,
                "estimated_cost_usd": p.estimated_cost_usd,
                "reason": p.reason,
            }
            for p in provider_manager.list_health()
        ],
    }


@app.get("/models", dependencies=[Depends(verify_internal_key)])
def list_models() -> dict:
    return {
        "models": [
            {
                "key": k,
                "name": v.name,
                "version": v.version,
                "purpose": v.purpose,
                "code_license": v.code_license,
                "weight_license": v.weight_license,
                "commercial_approved": v.commercial_approved,
                "source_url": v.source_url,
            }
            for k, v in MODEL_REGISTRY.items()
        ]
    }


@app.post("/analyze-face", dependencies=[Depends(verify_internal_key)])
def analyze_face(req: AnalyzeFaceRequest) -> dict:
    t0 = time.perf_counter()
    img = decode_base64_image(req.image_base64)
    out = analyzer.analyze(img)
    elapsed_ms = int((time.perf_counter() - t0) * 1000)

    return {
        "face_shape": out.face_shape,
        "quality_status": out.quality_status,
        "uncertainty_note": out.uncertainty_note,
        "explanation": out.explanation,
        "proportions": (
            {
                "face_length_px": out.proportions.face_length_px,
                "forehead_width_px": out.proportions.forehead_width_px,
                "cheekbone_width_px": out.proportions.cheekbone_width_px,
                "jaw_width_px": out.proportions.jaw_width_px,
                "length_to_width_ratio": out.proportions.length_to_width_ratio,
                "forehead_to_jaw_ratio": out.proportions.forehead_to_jaw_ratio,
                "cheekbone_to_jaw_ratio": out.proportions.cheekbone_to_jaw_ratio,
            }
            if out.proportions
            else None
        ),
        "quality_report": {
            "passed": out.quality_report.passed,
            "face_count": out.quality_report.face_count,
            "blur_score": out.quality_report.blur_score,
            "brightness_score": out.quality_report.brightness_score,
            "face_area_ratio": out.quality_report.face_area_ratio,
            "yaw_degrees": out.quality_report.yaw_degrees,
            "pitch_degrees": out.quality_report.pitch_degrees,
            "roll_degrees": out.quality_report.roll_degrees,
            "issues": out.quality_report.issues,
            "guidance": out.quality_report.guidance,
        },
        "model_version": out.model_version,
        "processing_ms": elapsed_ms,
    }


@app.post("/try-on", dependencies=[Depends(verify_internal_key)])
def try_on(req: TryOnRequest) -> dict:
    t0 = time.perf_counter()
    img = decode_base64_image(req.image_base64)
    analysis = analyzer.analyze(img)
    if not analysis.quality_report.passed or analysis.landmarks_px is None:
        raise HTTPException(
            status_code=422,
            detail={
                "code": "IMAGE_QUALITY_FAILED",
                "message": analysis.quality_report.guidance
                or "Image quality check failed; please upload a clear front-facing portrait.",
                "issues": analysis.quality_report.issues,
            },
        )

    aligned_img = analysis.aligned_bgr if analysis.aligned_bgr is not None else img
    ref_bgr = decode_base64_image(req.reference_image_base64) if req.reference_image_base64 else None
    try:
        result = provider_manager.generate(
            ProviderRequest(
                bgr_image=aligned_img,
                landmarks_px=analysis.landmarks_px,
                try_on_type=req.try_on_type,
                hairstyle_slug=req.hairstyle_slug,
                hairstyle_name=req.hairstyle_name,
                hairstyle_description=req.hairstyle_description,
                reference_bgr=ref_bgr,
                hair_colour_hex=req.hair_colour_hex,
                colour_intensity=req.colour_intensity,
                beard_style_slug=req.beard_style_slug,
                use_ai_provider=req.use_ai_provider,
            )
        )
    except RuntimeError as exc:
        raise HTTPException(
            status_code=503,
            detail={
                "code": "PROVIDER_FAILED",
                "message": str(exc),
            },
        ) from exc
    elapsed_ms = int((time.perf_counter() - t0) * 1000)

    return {
        "result_image_base64": encode_jpeg_base64(result.result_bgr),
        "provider_id": result.provider_id,
        "model_name": result.model_name,
        "model_version": result.model_version,
        "is_generative": result.is_generative,
        "estimated_cost_usd": result.estimated_cost_usd,
        "processing_ms": elapsed_ms,
        "ai_label": "AI-generated preview" if result.is_generative else "Approximate composite preview",
    }
