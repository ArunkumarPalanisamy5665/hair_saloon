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
from app.providers.fal_provider import FalHairstyleProvider
from app.providers.gemini_provider import GeminiHairstyleProvider
from app.providers.landmark_provider import LandmarkCompositeProvider
from app.providers.lightx_provider import LightXHairstyleProvider
from app.providers.openai_provider import OpenAiHairstyleProvider
from app.providers.youcam_provider import YouCamHairstyleProvider
from app.segmentation.hair_segmenter import HairSegmenter

logger = logging.getLogger(__name__)

# Disabled until verified against current official API docs.
DISABLED_PROVIDERS = {"lightx", "youcam"}


class ProviderManager:
    def __init__(
        self,
        segmenter: HairSegmenter,
        analyzer: Optional[FaceAnalyzer] = None,
    ) -> None:
        self._segmenter = segmenter
        self._analyzer = analyzer
        self._providers: Dict[str, HairstyleProvider] = {
            "openai": OpenAiHairstyleProvider(),
            "gemini": GeminiHairstyleProvider(),
            "fal": FalHairstyleProvider(),
            "youcam": YouCamHairstyleProvider(),
            "lightx": LightXHairstyleProvider(),
            "sd15_inpainting": DiffusionInpaintProvider(segmenter=segmenter),
            "landmark_composite": LandmarkCompositeProvider(segmenter=segmenter, analyzer=analyzer),
        }

    def list_health(self) -> List[ProviderHealth]:
        items: List[ProviderHealth] = []
        for pid, p in self._providers.items():
            h = p.health()
            if pid in DISABLED_PROVIDERS:
                items.append(
                    ProviderHealth(
                        provider_id=h.provider_id,
                        name=h.name,
                        available=False,
                        configured=h.configured,
                        commercial_approved=h.commercial_approved,
                        is_generative=h.is_generative,
                        estimated_cost_usd=h.estimated_cost_usd,
                        reason="Disabled until verified against current official API docs",
                    )
                )
            elif pid == "landmark_composite" and not settings.ai_allow_local_compositor:
                items.append(
                    ProviderHealth(
                        provider_id=h.provider_id,
                        name=h.name,
                        available=False,
                        configured=True,
                        commercial_approved=h.commercial_approved,
                        is_generative=False,
                        estimated_cost_usd=h.estimated_cost_usd,
                        reason="Development only (set AI_ALLOW_LOCAL_COMPOSITOR=true to enable)",
                    )
                )
            else:
                items.append(h)
        return items

    def _is_enabled(self, pid: str) -> bool:
        if pid in DISABLED_PROVIDERS:
            return False
        if pid == "openai" and not settings.ai_enable_openai:
            return False
        if pid == "gemini" and not settings.ai_enable_gemini:
            return False
        if pid == "fal" and not settings.ai_enable_fal:
            return False
        if pid == "landmark_composite" and not settings.ai_allow_local_compositor:
            return False
        return True

    def _resolve_order(self) -> List[HairstyleProvider]:
        configured = (settings.ai_hairstyle_provider or "fal").strip().lower()
        ordered: List[HairstyleProvider] = []

        if configured == "auto":
            priority = ["openai", "gemini", "fal", "sd15_inpainting"]
            if settings.ai_allow_local_compositor:
                priority.append("landmark_composite")
            for pid in priority:
                p = self._providers.get(pid)
                if p and self._is_enabled(pid) and p.health().available:
                    ordered.append(p)
        else:
            primary = self._providers.get(configured)
            if primary and self._is_enabled(configured):
                ordered.append(primary)
            fallback_id = (settings.ai_fallback_provider or "").strip().lower()
            if (
                fallback_id
                and fallback_id != configured
                and fallback_id in self._providers
                and self._is_enabled(fallback_id)
            ):
                ordered.append(self._providers[fallback_id])

        return ordered

    def active_provider_id(self) -> Optional[str]:
        order = self._resolve_order()
        for p in order:
            if p.health().available:
                return p.provider_id
        return None

    def generate(self, req: ProviderRequest) -> ProviderResult:
        # Per-request toggle from the app:
        # - use_ai_provider=True  -> force fal.ai (HD photorealistic AI; never silently fall back)
        # - use_ai_provider=False -> force local compositor (previous free preview, zero API cost)
        # - use_ai_provider=None  -> follow server defaults
        if req.use_ai_provider is False:
            if not settings.ai_allow_local_compositor:
                raise RuntimeError(
                    "Free local preview is disabled (set AI_ALLOW_LOCAL_COMPOSITOR=true)"
                )
            return self._providers["landmark_composite"].generate(req)

        if req.use_ai_provider is True:
            openai = self._providers.get("openai")
            if openai and self._is_enabled("openai") and openai.health().available:
                return openai.generate(req)
            gemini = self._providers.get("gemini")
            if gemini and self._is_enabled("gemini") and gemini.health().available:
                return gemini.generate(req)
            fal = self._providers.get("fal")
            if fal and self._is_enabled("fal") and fal.health().available:
                return fal.generate(req)
            raise RuntimeError(
                "HD AI Mode is not configured yet. Add OPENAI_API_KEY, GEMINI_API_KEY, or FAL_KEY in .env."
            )

        # When OpenAI, Gemini, or fal.ai is explicitly enabled and configured, route beard & hair_colour
        # through photorealistic generative editing instead of flat local masks.
        if req.try_on_type in ("hair_colour", "beard"):
            openai = self._providers.get("openai")
            if openai and self._is_enabled("openai") and openai.health().available:
                return openai.generate(req)
            gemini = self._providers.get("gemini")
            if gemini and self._is_enabled("gemini") and gemini.health().available:
                return gemini.generate(req)
            fal = self._providers.get("fal")
            if fal and self._is_enabled("fal") and fal.health().available:
                return fal.generate(req)
            return self._providers["landmark_composite"].generate(req)

        candidates = self._resolve_order()
        if not candidates:
            configured = (settings.ai_hairstyle_provider or "fal").strip().lower()
            if configured in DISABLED_PROVIDERS:
                raise RuntimeError(
                    f"Provider '{configured}' is disabled until verified against current official API docs"
                )
            if configured == "fal" and not settings.ai_enable_fal:
                raise RuntimeError("fal.ai provider is disabled (AI_ENABLE_FAL=false)")
            if configured == "landmark_composite" and not settings.ai_allow_local_compositor:
                raise RuntimeError(
                    "Local compositor is disabled (set AI_ALLOW_LOCAL_COMPOSITOR=true for development only)"
                )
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
