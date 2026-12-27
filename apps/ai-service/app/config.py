from pathlib import Path
from typing import Optional
from pydantic_settings import BaseSettings


class AISettings(BaseSettings):
    ai_service_host: str = "0.0.0.0"
    ai_service_port: int = 8001
    ai_service_internal_key: str = "styleai-local-dev-ai-internal-key-2026-min32"

    # Provider routing: openai | gemini | fal | auto | sd15_inpainting | landmark_composite (dev-only)
    ai_hairstyle_provider: str = "fal"
    ai_fallback_provider: Optional[str] = None
    ai_enable_openai: bool = False
    ai_enable_gemini: bool = False
    ai_enable_fal: bool = False
    ai_allow_local_compositor: bool = False
    ai_enable_diffusion: bool = False

    # Commercial API provider credentials (server-side only; never exposed to mobile)
    openai_api_key: Optional[str] = None
    openai_image_model: str = "gpt-image-1"
    gemini_api_key: Optional[str] = None
    gemini_model: str = "gemini-2.5-flash-image"
    fal_key: Optional[str] = None
    fal_api_base_url: str = "https://fal.run"
    fal_endpoint: str = "fal-ai/image-editing/hair-change"
    fal_object_ttl_seconds: int = 3600
    youcam_api_key: Optional[str] = None
    youcam_api_base_url: str = "https://yce-api-01.perfectcorp.com"
    lightx_api_key: Optional[str] = None
    lightx_api_base_url: str = "https://api.lightxeditor.com"
    provider_timeout_seconds: float = 45.0

    models_dir: Path = Path(__file__).resolve().parent.parent / "models"
    max_image_dimension: int = 1024
    min_image_dimension: int = 256

    model_config = {"env_file": ("../../.env", ".env"), "extra": "ignore"}


settings = AISettings()
settings.models_dir.mkdir(parents=True, exist_ok=True)
