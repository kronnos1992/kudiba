from functools import lru_cache
import json
from typing import Annotated, List
from pydantic import field_validator, model_validator
from pydantic_settings import NoDecode
from pydantic_settings import BaseSettings, SettingsConfigDict

_DEVELOPMENT_JWT_SECRET = "kudiba_jwt_secret_development_key_change_in_production_2026"
_DEVELOPMENT_INTERNAL_GATEWAY_SECRET = "kudiba_internal_gateway_secret_development_key_change_in_production_2026"
_DEVELOPMENT_CORS_ORIGINS = {"http://localhost:3000", "http://localhost:5173"}
_DEVELOPMENT_DATABASE_URL = "postgresql+asyncpg://kudiba:kudiba_secret_pass@localhost:5432/kudiba_auth"
_DEVELOPMENT_DATABASE_URLS = {
    _DEVELOPMENT_DATABASE_URL,
    "postgresql+asyncpg://kudiba:kudiba_secret_pass@127.0.0.1:5432/kudiba_auth",
}
_DEVELOPMENT_REDIS_URL = "redis://localhost:6379/0"
_DEVELOPMENT_REDIS_URLS = {
    _DEVELOPMENT_REDIS_URL,
    "redis://127.0.0.1:6379/0",
}

class Settings(BaseSettings):
    port: int = 8082
    environment: str = "development"
    database_url: str = _DEVELOPMENT_DATABASE_URL
    redis_url: str = _DEVELOPMENT_REDIS_URL

    backup_storage_dir: str = "./backups"
    backup_encryption_key: str = ""
    mfa_encryption_key: str = ""
    require_mfa_for_admins: bool = False
    cookie_samesite: str = "strict"
    backup_schedule_enabled: bool = True
    backup_schedule_interval_hours: int = 24
    backup_schedule_initial_delay_minutes: int = 10
    backup_retention_days: int = 30
    backup_include_erp_replica: bool = False
    backup_max_file_size_mb: int = 512
    backup_connect_timeout_seconds: int = 5
    
    # Segredo criptográfico compartilhado com o API Gateway (Rust)
    jwt_secret: str = _DEVELOPMENT_JWT_SECRET
    jwt_algorithm: str = "HS256"
    internal_gateway_secret: str = _DEVELOPMENT_INTERNAL_GATEWAY_SECRET
    enforce_gateway_signature: bool = True
    jwt_access_expiration_minutes: int = 15
    refresh_token_expiration_days: int = 7
    
    # Políticas de Segurança e Anti-Bruteforce
    max_login_attempts: int = 5
    account_lockout_minutes: int = 15

    # Bootstrap Inicial de Sysadmin (Superusuário na Implantação de Containers)
    bootstrap_sysadmin_enabled: bool = False
    bootstrap_sysadmin_email: str = ""
    bootstrap_sysadmin_password: str = ""
    bootstrap_sysadmin_name: str = "Administrador do Sistema (SYSADMIN)"
    bootstrap_sysadmin_tenant_slug: str = "demo"

    cors_allowed_origins: Annotated[List[str], NoDecode] = [
        "http://localhost:3000",
        "http://localhost:5173",
    ]
    
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @field_validator("cors_allowed_origins", mode="before")
    @classmethod
    def parse_cors_origins(cls, value):
        if isinstance(value, str):
            value = value.strip()
            if value.startswith("["):
                value = json.loads(value)
            else:
                value = [origin.strip() for origin in value.split(",") if origin.strip()]
        return value

    @model_validator(mode="after")
    def validate_production_security(self) -> "Settings":
        is_production = self.environment.lower() in {"prod", "production"}
        if (self.enforce_gateway_signature or is_production) and (
            self.internal_gateway_secret == _DEVELOPMENT_INTERNAL_GATEWAY_SECRET
            or len(self.internal_gateway_secret.encode("utf-8")) < 32
        ):
            raise ValueError(
                "INTERNAL_GATEWAY_SECRET must be an explicit, non-default secret of at least 32 bytes."
            )
        if self.bootstrap_sysadmin_enabled:
            if self.environment.lower() in {"prod", "production"}:
                raise ValueError("Automatic SYSADMIN bootstrap is disabled in production.")
            if not self.bootstrap_sysadmin_email.strip() or not self.bootstrap_sysadmin_password:
                raise ValueError(
                    "SYSADMIN bootstrap requires explicit BOOTSTRAP_SYSADMIN_EMAIL and BOOTSTRAP_SYSADMIN_PASSWORD."
                )
        if self.environment.lower() in {"prod", "production"}:
            if self.jwt_secret == _DEVELOPMENT_JWT_SECRET or len(self.jwt_secret.encode("utf-8")) < 32:
                raise ValueError("Production requires a JWT_SECRET with at least 32 bytes.")
            if not self.backup_encryption_key.strip() or len(self.backup_encryption_key.strip().encode("utf-8")) < 32:
                raise ValueError("Production requires an explicit BACKUP_ENCRYPTION_KEY with at least 32 bytes.")
            if self.backup_encryption_key.strip() == self.jwt_secret:
                raise ValueError("BACKUP_ENCRYPTION_KEY must be distinct from JWT_SECRET in production.")
            if self.database_url in _DEVELOPMENT_DATABASE_URLS or self.redis_url in _DEVELOPMENT_REDIS_URLS:
                raise ValueError("Production requires explicit DATABASE_URL and REDIS_URL values.")
            if (
                not self.cors_allowed_origins
                or "*" in self.cors_allowed_origins
                or set(self.cors_allowed_origins).intersection(_DEVELOPMENT_CORS_ORIGINS)
            ):
                raise ValueError("Production requires explicit non-local CORS_ALLOWED_ORIGINS without '*'.")
        return self

    @property
    def async_database_url(self) -> str:
        """Garante que a URL do banco use o dialecto asyncpg."""
        url = self.database_url
        if url.startswith("postgres://"):
            url = url.replace("postgres://", "postgresql+asyncpg://", 1)
        elif url.startswith("postgresql://") and not url.startswith("postgresql+asyncpg://"):
            url = url.replace("postgresql://", "postgresql+asyncpg://", 1)
        return url


@lru_cache
def get_settings() -> Settings:
    return Settings()
