"""
Provider Manager: routes hairstyle generation requests to the best available
commercial-approved provider, tracks health, and never returns fake images on failure.
"""

from __future__ import annotations

import logging
from typing import Dict, List, Optional

from app.config import settings
from app.face_analysis.analyzer import FaceAnalyzer
from app.providers.base import (
    HairstyleProvider,
    ProviderHealth,
    ProviderRequest,
    ProviderResult,
)
from app.providers.diffusion_provider import DiffusionInpaintProvider
from app.providers.landmark_provider import LandmarkCompositeProvider
from app.providers.lightx_provider import LightXHairstyleProvider
from app.providers.youcam_provider import YouCamHairstyleProvider
from app.segmentation.hair_segmenter import HairSegmenter

logger = logging.getLogger(__name__)


class ProviderManager:
    def __init__(
        self,
        segmenter: HairSegmenter,
        analyzer: Optional[FaceAnalyzer] = None,
    ) -> None:
        self._segmenter = segmenter
        self._analyzer = analyzer
        self._providers: Dict[str, HairstyleProvider] = {
            "youcam": YouCamHairstyleProvider(),
            "lightx": LightXHairstyleProvider(),
            "sd15_inpainting": DiffusionInpaintProvider(segmenter=segmenter),
            "landmark_composite": LandmarkCompositeProvider(segmenter=segmenter, analyzer=analyzer),
        }

    def list_health(self) -> List[ProviderHealth]:
        return [p.health() for p in self._providers.values()]

    def _resolve_order(self) -> List[HairstyleProvider]:
        configured = (settings.ai_hairstyle_provider or "auto").strip().lower()
        ordered: List[HairstyleProvider] = []

        if configured == "auto":
            # Prefer highest-realism generative commercial APIs, then self-hosted diffusion, then local preview
            priority = ["youcam", "lightx", "sd15_inpainting", "landmark_composite"]
            for pid in priority:
                p = self._providers.get(pid)
                if p and p.health().available:
                    ordered.append(p)
        else:
            primary = self._providers.get(configured)
            if primary:
                ordered.append(primary)
            fallback_id = (settings.ai_fallback_provider or "").strip().lower()
            if fallback_id and fallback_id != configured and fallback_id in self._providers:
                ordered.append(self._providers[fallback_id])

        return ordered

    def active_provider_id(self) -> Optional[str]:
        order = self._resolve_order()
        for p in order:
            if p.health().available:
                return p.provider_id
        return None

    def generate(self, req: ProviderRequest) -> ProviderResult:
        # Hair-colour-only and beard-only use fast local masks cleanly
        if req.try_on_type in ("hair_colour", "beard"):
            return self._providers["landmark_composite"].generate(req)

        candidates = self._resolve_order()
        if not candidates:
            raise RuntimeError("No hairstyle generation providers are configured or available")

        errors: List[str] = []
        for provider in candidates:
            health = provider.health()
            if not health.available:
                errors.append(f"{provider.provider_id}: unavailable ({health.reason})")
                continue
            try:
                return provider.generate(req)
            except Exception as exc:
                logger.warning("Provider %s failed: %s", provider.provider_id, exc)
                errors.append(f"{provider.provider_id}: {exc}")

        raise RuntimeError("All configured hairstyle providers failed — " + "; ".join(errors))
