import logging
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Dict, List, Optional

import pytest

from src.application.commands.authenticate_user import AuthenticateUserUseCase
from src.application.commands.manage_mfa import ManageMfaUseCase
from src.application.commands.manage_privacy import ManagePrivacyUseCase
from src.application.dto import AuthenticateUserCommand
from src.config import Settings
from src.domain.entities.tenant import Tenant
from src.domain.entities.user import User
from src.domain.entities.user_tenant import UserTenant
from src.domain.error import (
    AuthorizationError,
    ConflictError,
    InvalidMfaCodeError,
    MfaRequiredError,
)
from src.domain.services.security_policy import AccountSecurityPolicy
from src.domain.value_objects.email import Email
from src.infrastructure.backup.storage import BackupStorage
from src.infrastructure.security.argon2_hasher import Argon2PasswordHasher
from src.infrastructure.security.jwt_service import JwtTokenService
from src.infrastructure.security.pii_redaction import PiiRedactionFilter, redact_pii
from src.infrastructure.security.totp_service import TotpService


class _FakeUow:
    async def commit(self):
        return None


class _FakeUowFactory:
    @asynccontextmanager
    async def begin(self):
        yield _FakeUow()


class _InMemoryUserRepo:
    def __init__(self, users: List[User]):
        self._users: Dict[uuid.UUID, User] = {u.id: u for u in users}

    async def find_by_id(self, user_id: uuid.UUID) -> Optional[User]:
        return self._users.get(user_id)

    async def find_by_email(self, email: str) -> Optional[User]:
        norm = email.strip().lower()
        return next((u for u in self._users.values() if u.email.value == norm), None)

    async def save(self, user: User) -> None:
        self._users[user.id] = user

    async def update_login_state(self, user: User) -> None:
        self._users[user.id] = user

    async def update_password_hash(self, user_id: uuid.UUID, password_hash: str) -> bool:
        user = self._users.get(user_id)
        if not user:
            return False
        user.password_hash = password_hash
        return True

    async def update_mfa_state(
        self,
        user_id: uuid.UUID,
        mfa_enabled: bool,
        mfa_secret_encrypted: Optional[str],
        mfa_recovery_codes_hash: List[str],
        mfa_verified_at: Optional[datetime],
    ) -> bool:
        user = self._users.get(user_id)
        if not user:
            return False
        user.mfa_enabled = mfa_enabled
        user.mfa_secret_encrypted = mfa_secret_encrypted
        user.mfa_recovery_codes_hash = list(mfa_recovery_codes_hash)
        user.mfa_verified_at = mfa_verified_at
        return True

    async def anonymize_user(
        self,
        user_id: uuid.UUID,
        anonymized_email: str,
        anonymized_name: str,
        actor_user_id: uuid.UUID,
        anonymized_at: datetime,
    ) -> bool:
        user = self._users.get(user_id)
        if not user:
            return False
        user.email = Email(anonymized_email)
        user.full_name = anonymized_name
        user.phone_number = None
        user.is_active = False
        user.mfa_enabled = False
        user.mfa_secret_encrypted = None
        user.mfa_recovery_codes_hash = []
        user.anonymized_at = anonymized_at
        user.anonymized_by = actor_user_id
        return True


class _InMemoryTenantRepo:
    def __init__(self, tenant: Tenant):
        self._tenant = tenant

    async def find_by_id(self, tenant_id: uuid.UUID):
        return self._tenant if self._tenant.id == tenant_id else None

    async def find_branch_by_id(self, branch_id, tenant_id):
        return None

    async def find_branches(self, tenant_id):
        return []


class _InMemoryUserTenantRepo:
    def __init__(self, memberships: List[UserTenant]):
        self._memberships = memberships

    async def find_user_memberships(self, user_id: uuid.UUID):
        return [m for m in self._memberships if m.user_id == user_id]

    async def get_user_roles_in_tenant(self, user_id, tenant_id):
        return ["ADMIN"]

    async def get_roles_permissions(self, roles, tenant_id):
        return ["users:manage", "invoices:create"]


class _InMemoryRefreshRepo:
    def __init__(self):
        self.saved = []
        self.revoked_users = []

    async def save(self, token):
        self.saved.append(token)

    async def revoke_user_tokens(self, user_id: uuid.UUID):
        self.revoked_users.append(user_id)
        return 1

    async def revoke_all_for_user(self, user_id: uuid.UUID):
        return await self.revoke_user_tokens(user_id)


class _InMemoryAuditRepo:
    def __init__(self):
        self.events = []

    async def record_event(self, **kwargs):
        self.events.append(kwargs)


def test_totp_service_encryption_verification_and_recovery_codes():
    svc = TotpService(encryption_key="a" * 64)
    user_id = uuid.uuid4()
    other_user_id = uuid.uuid4()

    secret = svc.generate_secret()
    encrypted = svc.encrypt_secret(user_id, secret)
    assert svc.decrypt_secret(user_id, encrypted) == secret

    with pytest.raises(Exception):
        svc.decrypt_secret(other_user_id, encrypted)

    now = 1766664000
    code = svc.generate_code(secret, for_time=now)
    assert len(code) == 6
    assert svc.verify_code(secret, code, for_time=now) is True
    assert svc.verify_code(secret, code, for_time=now + 30) is True
    assert svc.verify_code(secret, "000000" if code != "000000" else "111111", for_time=now) is False

    recovery_codes = svc.generate_recovery_codes(count=4)
    hashes = svc.hash_recovery_codes(user_id, recovery_codes)
    ok, remaining = svc.consume_recovery_code(user_id, recovery_codes[0], hashes)
    assert ok is True
    assert len(remaining) == 3
    ok_again, _ = svc.consume_recovery_code(user_id, recovery_codes[0], remaining)
    assert ok_again is False


@pytest.mark.asyncio
async def test_mfa_setup_confirm_login_and_disable_flow():
    hasher = Argon2PasswordHasher()
    totp = TotpService(encryption_key="b" * 64)
    tenant = Tenant(
        id=uuid.uuid4(),
        slug="empresa-ao",
        company_name="Empresa AO Lda",
        nif="5000413178",
        status="ACTIVE",
    )
    user = User(
        id=uuid.uuid4(),
        email=Email("admin@empresa.ao"),
        full_name="Admin Teste",
        password_hash=hasher.hash("SenhaForte@2026!"),
        is_active=True,
    )
    user_repo = _InMemoryUserRepo([user])
    tenant_repo = _InMemoryTenantRepo(tenant)
    user_tenant_repo = _InMemoryUserTenantRepo(
        [UserTenant(id=uuid.uuid4(), user_id=user.id, tenant_id=tenant.id, status="ACTIVE")]
    )
    refresh_repo = _InMemoryRefreshRepo()
    audit_repo = _InMemoryAuditRepo()
    uow_factory = _FakeUowFactory()

    mfa_uc = ManageMfaUseCase(uow_factory, user_repo, hasher, totp, audit_repo)
    auth_uc = AuthenticateUserUseCase(
        uow_factory=uow_factory,
        user_repo=user_repo,
        tenant_repo=tenant_repo,
        user_tenant_repo=user_tenant_repo,
        refresh_token_repo=refresh_repo,
        password_hasher=hasher,
        token_service=JwtTokenService(secret="jwt-test-secret-with-more-than-32-bytes"),
        audit_repo=audit_repo,
        security_policy=AccountSecurityPolicy(),
        totp_service=totp,
    )

    setup = await mfa_uc.begin_setup(user.id, tenant.id)
    assert setup["otpauth_uri"].startswith("otpauth://totp/")
    assert len(setup["recovery_codes"]) == 8

    code = totp.generate_code(setup["secret"])
    confirmed = await mfa_uc.confirm_setup(user.id, code, tenant.id)
    assert confirmed["mfa_enabled"] is True

    with pytest.raises(MfaRequiredError):
        await auth_uc.execute(
            AuthenticateUserCommand(email="admin@empresa.ao", password="SenhaForte@2026!")
        )

    with pytest.raises(InvalidMfaCodeError):
        await auth_uc.execute(
            AuthenticateUserCommand(
                email="admin@empresa.ao",
                password="SenhaForte@2026!",
                totp_code="000000" if code != "000000" else "111111",
            )
        )

    res = await auth_uc.execute(
        AuthenticateUserCommand(
            email="admin@empresa.ao",
            password="SenhaForte@2026!",
            totp_code=totp.generate_code(setup["secret"]),
        )
    )
    assert res.user.mfa_enabled is True

    res_recovery = await auth_uc.execute(
        AuthenticateUserCommand(
            email="admin@empresa.ao",
            password="SenhaForte@2026!",
            recovery_code=setup["recovery_codes"][0],
        )
    )
    assert res_recovery.access_token
    status_after = await mfa_uc.get_status(user.id)
    assert status_after["recovery_codes_remaining"] == 7

    disabled = await mfa_uc.disable(
        user_id=user.id,
        current_password="SenhaForte@2026!",
        totp_code=totp.generate_code(setup["secret"]),
        tenant_id=tenant.id,
    )
    assert disabled["mfa_enabled"] is False


@pytest.mark.asyncio
async def test_lei_22_11_privacy_export_and_anonymization_preserves_fiscal_uuid():
    hasher = Argon2PasswordHasher()
    tenant = Tenant(
        id=uuid.uuid4(),
        slug="empresa-ao",
        company_name="Empresa AO Lda",
        nif="5000413178",
        status="ACTIVE",
    )
    admin = User(
        id=uuid.uuid4(),
        email=Email("admin@empresa.ao"),
        full_name="Admin",
        password_hash=hasher.hash("SenhaForte@2026!"),
    )
    target = User(
        id=uuid.uuid4(),
        email=Email("joao.silva@empresa.ao"),
        full_name="João Silva",
        phone_number="+244923000111",
        password_hash=hasher.hash("SenhaForte@2026!"),
    )
    sysadmin = User(
        id=uuid.uuid4(),
        email=Email("sys@kudiba.ao"),
        full_name="Sysadmin",
        password_hash=hasher.hash("SenhaForte@2026!"),
        is_superadmin=True,
    )

    user_repo = _InMemoryUserRepo([admin, target, sysadmin])
    tenant_repo = _InMemoryTenantRepo(tenant)
    user_tenant_repo = _InMemoryUserTenantRepo(
        [
            UserTenant(id=uuid.uuid4(), user_id=admin.id, tenant_id=tenant.id, status="ACTIVE"),
            UserTenant(id=uuid.uuid4(), user_id=target.id, tenant_id=tenant.id, status="ACTIVE"),
        ]
    )
    refresh_repo = _InMemoryRefreshRepo()
    audit_repo = _InMemoryAuditRepo()

    privacy_uc = ManagePrivacyUseCase(
        uow_factory=_FakeUowFactory(),
        user_repo=user_repo,
        user_tenant_repo=user_tenant_repo,
        tenant_repo=tenant_repo,
        refresh_token_repo=refresh_repo,
        audit_repo=audit_repo,
    )

    exported = await privacy_uc.export_my_data(target.id)
    assert exported["subject"]["email"] == "joao.silva@empresa.ao"
    assert "Lei n.º 22/11" in exported["legal_basis"]
    assert "5 anos" in exported["fiscal_retention_notice"]

    with pytest.raises(ConflictError):
        await privacy_uc.anonymize_user(admin.id, admin.id, tenant.id)

    with pytest.raises(AuthorizationError):
        await privacy_uc.anonymize_user(sysadmin.id, admin.id, tenant.id)

    result = await privacy_uc.anonymize_user(target.id, admin.id, tenant.id)
    assert result["anonymized"] is True
    assert result["fiscal_audit_preserved"] is True
    assert target.id in refresh_repo.revoked_users
    updated = await user_repo.find_by_id(target.id)
    assert updated.id == target.id
    assert updated.is_active is False
    assert updated.phone_number is None
    assert updated.email.value.endswith("@anonymized.kudiba.local")


def test_pii_log_redaction_scrubs_angolan_identifiers_and_secrets():
    fake_jwt = ".".join(["eyJ" + "A" * 16, "eyJ" + "B" * 16, "sig" + "C" * 16])
    sample = (
        "Login password=SuperSecret123 email=maria.costa@empresa.ao "
        "BI=005412345LA042 IBAN=AO06000600000123456789012 "
        f"Bearer {fake_jwt}"
    )
    cleaned = redact_pii(sample)
    assert "SuperSecret123" not in cleaned
    assert "maria.costa@empresa.ao" not in cleaned
    assert "005412345LA042" not in cleaned
    assert "AO06000600000123456789012" not in cleaned
    assert "sigCCCCCCCCCCCCCCCC" not in cleaned
    assert "[REDACTED_BI]" in cleaned
    assert "[REDACTED_IBAN]" in cleaned
    assert "[REDACTED_JWT]" in cleaned

    filt = PiiRedactionFilter()
    rec = logging.LogRecord("test", logging.INFO, "", 0, "Cliente %s IBAN %s", ("joao@ao.co", "AO06000600000123456789012"), None)
    assert filt.filter(rec) is True
    assert "AO06000600000123456789012" not in rec.getMessage()


def test_backup_storage_fails_closed_in_production_without_key():
    settings = Settings.model_construct(
        environment="production",
        backup_storage_dir="./backups",
        backup_encryption_key="",
        jwt_secret="some-jwt-secret",
    )
    storage = BackupStorage(settings)
    with pytest.raises(ValueError, match="BACKUP_ENCRYPTION_KEY"):
        storage._key()
