from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path
from cryptography.fernet import Fernet
from pydantic_settings import BaseSettings, SettingsConfigDict

_SERVICE_DIR = Path(__file__).resolve().parent.parent
_ROOT_DIR = _SERVICE_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(_ROOT_DIR / ".env.local", _SERVICE_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    face_service_env: str = "development"
    face_service_host: str = "127.0.0.1"
    face_service_port: int = 8001

    # Shared HMAC-SHA256 secret matching Next.js FACE_SERVICE_SHARED_SECRET
    face_service_shared_secret: str = ""

    # 32-byte URL-safe base64 Fernet key (NEVER stored in PostgreSQL)
    biometric_encryption_key: str = ""

    # Security & payload limits
    max_request_bytes: int = 5 * 1024 * 1024  # 5 MB
    replay_window_seconds: int = 30

    # Calibrated recognition & quality thresholds
    # Note: Validate FAR/FRR on consented institution datasets before enabling auto-mark in production.
    auto_match_threshold: float = 0.78
    review_threshold: float = 0.60
    min_margin: float = 0.04
    min_enroll_consistency: float = 0.65
    min_blur_variance: float = 25.0
    min_brightness: float = 40.0
    max_brightness: float = 225.0
    algorithm_version: str = "aegis-lbphog-v1"

    def resolve_fernet_key(self) -> bytes:
        key_str = self.biometric_encryption_key.strip()
        if not key_str:
            if self.face_service_env == "production":
                raise RuntimeError(
                    "BIOMETRIC_ENCRYPTION_KEY is required in production."
                )
            # Deterministic dev-only fallback derived strictly in memory (never for prod)
            dev_key = os.environ.get("_AEGIS_DEV_EPHEMERAL_FERNET_KEY")
            if not dev_key:
                dev_key = Fernet.generate_key().decode("ascii")
                os.environ["_AEGIS_DEV_EPHEMERAL_FERNET_KEY"] = dev_key
            return dev_key.encode("ascii")

        key_bytes = key_str.encode("ascii")
        # Validate key format immediately
        Fernet(key_bytes)
        return key_bytes

    def resolve_shared_secret(self) -> str:
        secret = self.face_service_shared_secret.strip()
        if len(secret) < 16:
            if self.face_service_env == "production":
                raise RuntimeError(
                    "FACE_SERVICE_SHARED_SECRET (>= 16 chars) is required in production."
                )
            return "dev-only-aegisface-shared-secret-change-me"
        return secret


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
