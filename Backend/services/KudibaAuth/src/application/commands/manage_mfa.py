import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from src.domain.error import (
    ConflictError,
    EntityNotFoundError,
    InvalidCredentialsError,
    InvalidMfaCodeError,
)
from src.domain.ports.audit_repository import IAuditRepository
from src.domain.ports.password_hasher import IPasswordHasher
from src.domain.ports.unit_of_work import IUnitOfWorkFactory
from src.domain.ports.user_repository import IUserRepository
from src.infrastructure.security.totp_service import TotpService


class ManageMfaUseCase:
    def __init__(
        self,
        uow_factory: IUnitOfWorkFactory,
        user_repo: IUserRepository,
        password_hasher: IPasswordHasher,
        totp_service: TotpService,
        audit_repo: IAuditRepository,
    ):
        self.uow_factory = uow_factory
        self.user_repo = user_repo
        self.password_hasher = password_hasher
        self.totp_service = totp_service
        self.audit_repo = audit_repo

    async def get_status(self, user_id: uuid.UUID) -> Dict[str, Any]:
        user = await self.user_repo.find_by_id(user_id)
        if not user:
            raise EntityNotFoundError("Utilizador", str(user_id))
        return {
            "mfa_enabled": user.mfa_enabled,
            "mfa_verified_at": user.mfa_verified_at.isoformat() if user.mfa_verified_at else None,
            "recovery_codes_remaining": len(user.mfa_recovery_codes_hash),
        }

    async def begin_setup(
        self,
        user_id: uuid.UUID,
        tenant_id: Optional[uuid.UUID] = None,
        ip_address: Optional[str] = None,
        user_agent: Optional[str] = None,
    ) -> Dict[str, Any]:
        async with self.uow_factory.begin() as uow:
            user = await self.user_repo.find_by_id(user_id)
            if not user:
                raise EntityNotFoundError("Utilizador", str(user_id))
            if user.mfa_enabled:
                raise ConflictError("A autenticação 2FA já se encontra activa nesta conta.")

            secret = self.totp_service.generate_secret()
            encrypted_secret = self.totp_service.encrypt_secret(user.id, secret)
            recovery_codes = self.totp_service.generate_recovery_codes()
            recovery_hashes = self.totp_service.hash_recovery_codes(user.id, recovery_codes)

            await self.user_repo.update_mfa_state(
                user_id=user.id,
                mfa_enabled=False,
                mfa_secret_encrypted=encrypted_secret,
                mfa_recovery_codes_hash=recovery_hashes,
                mfa_verified_at=None,
            )
            await self.audit_repo.record_event(
                action="MFA_SETUP_INITIATED",
                user_id=user.id,
                tenant_id=tenant_id,
                ip_address=ip_address,
                user_agent=user_agent,
                details={"recovery_codes_issued": len(recovery_codes)},
            )
            await uow.commit()

            return {
                "secret": secret,
                "otpauth_uri": self.totp_service.build_otpauth_uri(user.email.value, secret),
                "recovery_codes": recovery_codes,
            }

    async def confirm_setup(
        self,
        user_id: uuid.UUID,
        totp_code: str,
        tenant_id: Optional[uuid.UUID] = None,
        ip_address: Optional[str] = None,
        user_agent: Optional[str] = None,
    ) -> Dict[str, Any]:
        now = datetime.now(timezone.utc)
        async with self.uow_factory.begin() as uow:
            user = await self.user_repo.find_by_id(user_id)
            if not user:
                raise EntityNotFoundError("Utilizador", str(user_id))
            if not user.mfa_secret_encrypted:
                raise ConflictError("Inicie primeiro a configuração 2FA antes de confirmar.")

            secret = self.totp_service.decrypt_secret(user.id, user.mfa_secret_encrypted)
            if not self.totp_service.verify_code(secret, totp_code):
                raise InvalidMfaCodeError()

            await self.user_repo.update_mfa_state(
                user_id=user.id,
                mfa_enabled=True,
                mfa_secret_encrypted=user.mfa_secret_encrypted,
                mfa_recovery_codes_hash=list(user.mfa_recovery_codes_hash),
                mfa_verified_at=now,
            )
            await self.audit_repo.record_event(
                action="MFA_ENABLED",
                user_id=user.id,
                tenant_id=tenant_id,
                ip_address=ip_address,
                user_agent=user_agent,
                details={"verified_at": now.isoformat()},
            )
            await uow.commit()

            return {
                "mfa_enabled": True,
                "mfa_verified_at": now.isoformat(),
                "recovery_codes_remaining": len(user.mfa_recovery_codes_hash),
            }

    async def disable(
        self,
        user_id: uuid.UUID,
        current_password: str,
        totp_code: Optional[str] = None,
        recovery_code: Optional[str] = None,
        tenant_id: Optional[uuid.UUID] = None,
        ip_address: Optional[str] = None,
        user_agent: Optional[str] = None,
    ) -> Dict[str, Any]:
        async with self.uow_factory.begin() as uow:
            user = await self.user_repo.find_by_id(user_id)
            if not user:
                raise EntityNotFoundError("Utilizador", str(user_id))
            if not self.password_hasher.verify(current_password, user.password_hash):
                raise InvalidCredentialsError("Palavra-passe actual incorrecta.")
            if not user.mfa_enabled or not user.mfa_secret_encrypted:
                return {"mfa_enabled": False}

            secret = self.totp_service.decrypt_secret(user.id, user.mfa_secret_encrypted)
            verified = False
            if totp_code:
                verified = self.totp_service.verify_code(secret, totp_code)
            elif recovery_code:
                verified, _ = self.totp_service.consume_recovery_code(
                    user.id, recovery_code, list(user.mfa_recovery_codes_hash)
                )
            if not verified:
                raise InvalidMfaCodeError()

            await self.user_repo.update_mfa_state(
                user_id=user.id,
                mfa_enabled=False,
                mfa_secret_encrypted=None,
                mfa_recovery_codes_hash=[],
                mfa_verified_at=None,
            )
            await self.audit_repo.record_event(
                action="MFA_DISABLED",
                user_id=user.id,
                tenant_id=tenant_id,
                ip_address=ip_address,
                user_agent=user_agent,
                details={"method": "totp" if totp_code else "recovery_code"},
            )
            await uow.commit()

            return {"mfa_enabled": False}
