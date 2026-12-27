from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Optional

import numpy as np


@dataclass
class ProviderRequest:
    bgr_image: np.ndarray
    landmarks_px: np.ndarray
    try_on_type: str  # hairstyle | hair_colour | beard | combined
    hairstyle_slug: Optional[str] = None
    hairstyle_name: Optional[str] = None
    hairstyle_description: Optional[str] = None
    reference_bgr: Optional[np.ndarray] = None
    hair_colour_hex: Optional[str] = None
    colour_intensity: float = 0.65
    beard_style_slug: Optional[str] = None
    use_ai_provider: Optional[bool] = None


@dataclass
class ProviderResult:
    result_bgr: np.ndarray
    provider_id: str
    model_name: str
    model_version: str
    is_generative: bool
    estimated_cost_usd: float


@dataclass
class ProviderHealth:
    provider_id: str
    name: str
    available: bool
    configured: bool
    commercial_approved: bool
    is_generative: bool
    estimated_cost_usd: float
    reason: Optional[str] = None


class HairstyleProvider(ABC):
    provider_id: str
    name: str
    commercial_approved: bool = True
    is_generative: bool = False
    estimated_cost_usd: float = 0.0

    @abstractmethod
    def health(self) -> ProviderHealth:
        """Reports whether this provider is configured and ready to serve requests."""

    @abstractmethod
    def generate(self, req: ProviderRequest) -> ProviderResult:
        """Executes hairstyle/colour/beard transformation. Raises RuntimeError on failure."""
