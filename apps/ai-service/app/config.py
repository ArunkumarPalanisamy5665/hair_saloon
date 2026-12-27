from pathlib import Path
from typing import Optional
from pydantic_settings import BaseSettings


class AISettings(BaseSettings):
    ai_service_host: str = "0.0.0.0"
    ai_service_port: int = 8001
    ai_service_internal_key: str = "styleai-local-dev-ai-internal-key-2026-min32"

    # Provider routing: auto | youcam | lightx | sd15_inpainting | landmark_composite
    ai_hairstyle_provider: str = "auto"
    ai_fallback_provider: Optional[str] = "landmark_composite"
    ai_enable_diffusion: bool = False

    # Commercial API provider credentials (server-side only; never exposed to mobile)
    youcam_api_key: Optional[str] = None
    youcam_api_base_url: str = "https://yce-api-01.perfectcorp.com"
    lightx_api_key: Optional[str] = None
    lightx_api_base_url: str = "https://api.lightxeditor.com"
    provider_timeout_seconds: float = 45.0

    models_dir: Path = Path(__file__).resolve().parent.parent / "models"
    max_image_dimension: int = 1024
    min_image_dimension: int = 256

    model_config = {"env_file": ".env", "extra": "ignore"}


settings = AISettings()
settings.models_dir.mkdir(parents=True, exist_ok=True)
