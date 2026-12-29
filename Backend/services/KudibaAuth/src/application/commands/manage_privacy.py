import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from src.domain.error import AuthorizationError, ConflictError, EntityNotFoundError
from src.domain.ports.audit_repository import IAuditRepository
from src.domain.ports.refresh_token_repository import IRefreshTokenRepository
from src.domain.ports.tenant_repository import ITenantRepository
from src.domain.ports.unit_of_work import IUnitOfWorkFactory
from src.domain.ports.user_repository import IUserRepository
from src.domain.ports.user_tenant_repository import IUserTenantRepository


class ManagePrivacyUseCase:
    def __init__(
        self,
        uow_factory: IUnitOfWorkFactory,
        user_repo: IUserRepository,
        user_tenant_repo: IUserTenantRepository,
        tenant_repo: ITenantRepository,
        refresh_token_repo: IRefreshTokenRepository,
        audit_repo: IAuditRepository,
    ):
        self.uow_factory = uow_factory
        self.user_repo = user_repo
        self.user_tenant_repo = user_tenant_repo
        self.tenant_repo = tenant_repo
        self.refresh_token_repo = refresh_token_repo
        self.audit_repo = audit_repo

    async def export_my_data(self, user_id: uuid.UUID) -> Dict[str, Any]:
        user = await self.user_repo.find_by_id(user_id)
        if not user:
            raise EntityNotFoundError("Utilizador", str(user_id))

        memberships = await self.user_tenant_repo.find_user_memberships(user_id)
        orgs = []
        for membership in memberships:
            tenant = await self.tenant_repo.find_by_id(membership.tenant_id)
            roles = await self.user_tenant_repo.get_user_roles_in_tenant(user_id, membership.tenant_id)
            orgs.append(
                {
                    "tenant_id": str(membership.tenant_id),
                    "company_name": tenant.company_name if tenant else None,
                    "status": membership.status,
                    "roles": roles,
                }
            )

        return {
            "legal_basis": "Lei n.º 22/11 (Lei da Protecção de Dados Pessoais — Angola)",
            "fiscal_retention_notice": (
                "Registos fiscais e trilhas de auditoria associadas ao UUID do utilizador "
                "são conservados por 5 anos nos termos do Decreto Presidencial n.º 71/25 (AGT)."
            ),
            "exported_at": datetime.now(timezone.utc).isoformat(),
            "subject": {
                "id": str(user.id),
                "email": user.email.value,
                "full_name": user.full_name,
                "phone_number": user.phone_number,
                "is_active": user.is_active,
                "mfa_enabled": user.mfa_enabled,
                "created_at": user.created_at.isoformat() if user.created_at else None,
                "anonymized_at": user.anonymized_at.isoformat() if user.anonymized_at else None,
            },
            "organizations": orgs,
        }

    async def anonymize_user(
        self,
        target_user_id: uuid.UUID,
        actor_user_id: uuid.UUID,
        tenant_id: uuid.UUID,
        reason: str = "Pedido do titular (Lei n.º 22/11 — APD)",
        ip_address: Optional[str] = None,
        user_agent: Optional[str] = None,
    ) -> Dict[str, Any]:
        if target_user_id == actor_user_id:
            raise ConflictError("Não pode anonimizar a sua própria conta activa de administrador.")

        now = datetime.now(timezone.utc)
        async with self.uow_factory.begin() as uow:
            user = await self.user_repo.find_by_id(target_user_id)
            if not user:
                raise EntityNotFoundError("Utilizador", str(target_user_id))
            if user.is_superadmin:
                raise AuthorizationError("Contas SYSADMIN não podem ser anonimizadas por este endpoint.")
            if user.anonymized_at is not None:
                return {
                    "user_id": str(target_user_id),
                    "anonymized": True,
                    "anonymized_at": user.anonymized_at.isoformat(),
                    "fiscal_audit_preserved": True,
                }

            memberships = await self.user_tenant_repo.find_user_memberships(target_user_id)
            belongs_to_tenant = any(m.tenant_id == tenant_id for m in memberships)
            if not belongs_to_tenant:
                raise AuthorizationError("O utilizador alvo não pertence à organização activa.")
            other_active_tenants = [
                m for m in memberships if m.tenant_id != tenant_id and m.is_active
            ]
            if other_active_tenants:
                raise ConflictError(
                    "O utilizador pertence a outras organizações activas e não pode ser anonimizado globalmente por este tenant; remova apenas a associação local."
                )

            short_id = str(target_user_id).split("-")[0]
            anonymized_email = f"anon-{short_id}@anonymized.kudiba.local"
            anonymized_name = f"Titular Anonimizado ({short_id})"

            await self.refresh_token_repo.revoke_user_tokens(target_user_id)
            await self.user_repo.anonymize_user(
                user_id=target_user_id,
                anonymized_email=anonymized_email,
                anonymized_name=anonymized_name,
                actor_user_id=actor_user_id,
                anonymized_at=now,
            )
            await self.audit_repo.record_event(
                action="USER_ANONYMIZED_LEI_22_11",
                user_id=actor_user_id,
                tenant_id=tenant_id,
                ip_address=ip_address,
                user_agent=user_agent,
                details={
                    "target_user_id": str(target_user_id),
                    "reason": reason[:250],
                    "fiscal_audit_preserved": True,
                },
            )
            await uow.commit()

        return {
            "user_id": str(target_user_id),
            "anonymized": True,
            "anonymized_at": now.isoformat(),
            "fiscal_audit_preserved": True,
        }
