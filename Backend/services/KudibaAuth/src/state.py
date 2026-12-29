"""Container de Injeção de Dependências partilhado pelos adaptadores de entrada (mirror de state.rs do Invoicing)."""
from dataclasses import dataclass
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.application.commands import (
    AuthenticateUserUseCase,
    CreateBranchUseCase,
    CreateRoleUseCase,
    DeleteRoleUseCase,
    InviteUserUseCase,
    ManageMfaUseCase,
    ManagePasswordUseCase,
    ManagePrivacyUseCase,
    LogoutUserUseCase,
    RemoveMemberUseCase,
    ResetRolePermissionsUseCase,
    RotateRefreshTokenUseCase,
    SwitchTenantUseCase,
    UpdateMemberStatusUseCase,
    UpdateRolePermissionsUseCase,
    UpdateRoleUseCase,
    UpdateTenantSettingsUseCase,
    UpdateUserRolesUseCase,
)
from src.application.queries import (
    GetTenantSettingsUseCase,
    GetUserProfileUseCase,
    ListBranchesUseCase,
    ListPermissionsUseCase,
    ListRolesUseCase,
    ListTenantMembersUseCase,
)
from src.config import Settings
from src.domain.services.security_policy import AccountSecurityPolicy
from src.infrastructure.backup import BackupStorage, TenantBackupService, TenantDataExporter
from src.infrastructure.cache.redis_cache import RedisCacheService
from src.infrastructure.persistence.audit_repository import SqlAlchemyAuditRepository
from src.infrastructure.persistence.backup_repository import SqlAlchemyTenantBackupRepository
from src.infrastructure.persistence.refresh_token_repository import SqlAlchemyRefreshTokenRepository
from src.infrastructure.persistence.role_repository import SqlAlchemyRoleRepository
from src.infrastructure.persistence.tenant_repository import SqlAlchemyTenantRepository
from src.infrastructure.persistence.unit_of_work import SqlAlchemyUnitOfWorkFactory
from src.infrastructure.persistence.user_repository import SqlAlchemyUserRepository
from src.infrastructure.persistence.user_tenant_repository import SqlAlchemyUserTenantRepository
from src.infrastructure.security.argon2_hasher import Argon2PasswordHasher
from src.infrastructure.security.jwt_service import JwtTokenService
from src.infrastructure.security.totp_service import TotpService


@dataclass
class AppState:
    config: Settings
    uow_factory: SqlAlchemyUnitOfWorkFactory
    hasher: Argon2PasswordHasher
    token_service: JwtTokenService
    cache: RedisCacheService
    role_repo: SqlAlchemyRoleRepository
    audit_repo: SqlAlchemyAuditRepository
    tenant_repo: SqlAlchemyTenantRepository
    backup_service: TenantBackupService

    # Casos de Uso (Commands)
    authenticate_user: AuthenticateUserUseCase
    rotate_refresh_token: RotateRefreshTokenUseCase
    logout_user: LogoutUserUseCase
    switch_tenant: SwitchTenantUseCase
    invite_user: InviteUserUseCase
    manage_mfa: ManageMfaUseCase
    manage_password: ManagePasswordUseCase
    manage_privacy: ManagePrivacyUseCase
    update_user_roles: UpdateUserRolesUseCase
    update_member_status: UpdateMemberStatusUseCase
    remove_member: RemoveMemberUseCase
    update_tenant_settings: UpdateTenantSettingsUseCase
    create_branch: CreateBranchUseCase
    create_role: CreateRoleUseCase
    update_role: UpdateRoleUseCase
    update_role_permissions: UpdateRolePermissionsUseCase
    reset_role_permissions: ResetRolePermissionsUseCase
    delete_role: DeleteRoleUseCase

    # Casos de Uso (Queries)
    get_user_profile: GetUserProfileUseCase
    get_tenant_settings: GetTenantSettingsUseCase
    list_tenant_members: ListTenantMembersUseCase
    list_branches: ListBranchesUseCase
    list_roles: ListRolesUseCase
    list_permissions: ListPermissionsUseCase


def create_app_state(config: Settings, session_factory: async_sessionmaker[AsyncSession]) -> AppState:
    # 1. Adaptadores de Infraestrutura
    uow_factory = SqlAlchemyUnitOfWorkFactory(session_factory)
    user_repo = SqlAlchemyUserRepository(session_factory)
    tenant_repo = SqlAlchemyTenantRepository(session_factory)
    user_tenant_repo = SqlAlchemyUserTenantRepository(session_factory)
    refresh_token_repo = SqlAlchemyRefreshTokenRepository(session_factory)
    audit_repo = SqlAlchemyAuditRepository(session_factory)
    role_repo = SqlAlchemyRoleRepository(session_factory)
    backup_service = TenantBackupService(
        config=config,
        repository=SqlAlchemyTenantBackupRepository(session_factory),
        exporter=TenantDataExporter(config),
        storage=BackupStorage(config),
        audit_repository=audit_repo,
    )
    hasher = Argon2PasswordHasher()
    token_service = JwtTokenService(
        secret=config.jwt_secret,
        algorithm=config.jwt_algorithm,
        default_access_expiration_minutes=config.jwt_access_expiration_minutes,
    )
    totp_service = TotpService(
        encryption_key=config.mfa_encryption_key or config.backup_encryption_key,
        fallback_secret=config.jwt_secret,
    )
    cache = RedisCacheService(config.redis_url)
    security_policy = AccountSecurityPolicy(
        max_login_attempts=config.max_login_attempts,
        lockout_minutes=config.account_lockout_minutes,
    )

    # 2. Casos de Uso (Commands)
    authenticate_user = AuthenticateUserUseCase(
        uow_factory=uow_factory,
        user_repo=user_repo,
        tenant_repo=tenant_repo,
        user_tenant_repo=user_tenant_repo,
        refresh_token_repo=refresh_token_repo,
        password_hasher=hasher,
        token_service=token_service,
        audit_repo=audit_repo,
        security_policy=security_policy,
        refresh_token_days=config.refresh_token_expiration_days,
        totp_service=totp_service,
    )

    rotate_refresh_token = RotateRefreshTokenUseCase(
        uow_factory=uow_factory,
        user_repo=user_repo,
        tenant_repo=tenant_repo,
        user_tenant_repo=user_tenant_repo,
        refresh_token_repo=refresh_token_repo,
        token_service=token_service,
        audit_repo=audit_repo,
        refresh_token_days=config.refresh_token_expiration_days,
    )

    logout_user = LogoutUserUseCase(
        uow_factory=uow_factory,
        refresh_token_repo=refresh_token_repo,
        token_service=token_service,
        cache_service=cache,
        audit_repo=audit_repo,
    )

    switch_tenant = SwitchTenantUseCase(
        uow_factory=uow_factory,
        user_repo=user_repo,
        tenant_repo=tenant_repo,
        user_tenant_repo=user_tenant_repo,
        refresh_token_repo=refresh_token_repo,
        token_service=token_service,
        audit_repo=audit_repo,
        refresh_token_days=config.refresh_token_expiration_days,
    )

    invite_user = InviteUserUseCase(
        uow_factory=uow_factory,
        user_repo=user_repo,
        user_tenant_repo=user_tenant_repo,
        password_hasher=hasher,
        audit_repo=audit_repo,
        role_repo=role_repo,
    )

    manage_mfa = ManageMfaUseCase(
        uow_factory=uow_factory,
        user_repo=user_repo,
        password_hasher=hasher,
        totp_service=totp_service,
        audit_repo=audit_repo,
    )

    manage_privacy = ManagePrivacyUseCase(
        uow_factory=uow_factory,
        user_repo=user_repo,
        user_tenant_repo=user_tenant_repo,
        tenant_repo=tenant_repo,
        refresh_token_repo=refresh_token_repo,
        audit_repo=audit_repo,
    )

    manage_password = ManagePasswordUseCase(
        user_repo=user_repo,
        password_hasher=hasher,
        refresh_token_repo=refresh_token_repo,
        cache_service=cache,
        audit_repo=audit_repo,
        session_revocation_ttl_seconds=config.jwt_access_expiration_minutes * 60 + 60,
    )

    update_user_roles = UpdateUserRolesUseCase(
        uow_factory=uow_factory,
        user_tenant_repo=user_tenant_repo,
        refresh_token_repo=refresh_token_repo,
        cache_service=cache,
        session_revocation_ttl_seconds=config.jwt_access_expiration_minutes * 60 + 60,
        role_repo=role_repo,
        audit_repo=audit_repo,
    )

    update_member_status = UpdateMemberStatusUseCase(
        uow_factory=uow_factory,
        user_tenant_repo=user_tenant_repo,
        refresh_token_repo=refresh_token_repo,
        cache_service=cache,
        session_revocation_ttl_seconds=config.jwt_access_expiration_minutes * 60 + 60,
        audit_repo=audit_repo,
    )

    remove_member = RemoveMemberUseCase(
        uow_factory=uow_factory,
        user_tenant_repo=user_tenant_repo,
        refresh_token_repo=refresh_token_repo,
        cache_service=cache,
        session_revocation_ttl_seconds=config.jwt_access_expiration_minutes * 60 + 60,
        audit_repo=audit_repo,
    )

    update_tenant_settings = UpdateTenantSettingsUseCase(
        uow_factory=uow_factory,
        tenant_repo=tenant_repo,
        audit_repo=audit_repo,
    )

    create_branch = CreateBranchUseCase(
        uow_factory=uow_factory,
        tenant_repo=tenant_repo,
        audit_repo=audit_repo,
    )

    create_role = CreateRoleUseCase(role_repo=role_repo, audit_repo=audit_repo)
    update_role = UpdateRoleUseCase(role_repo=role_repo, audit_repo=audit_repo)
    update_role_permissions = UpdateRolePermissionsUseCase(role_repo=role_repo, audit_repo=audit_repo)
    reset_role_permissions = ResetRolePermissionsUseCase(role_repo=role_repo, audit_repo=audit_repo)
    delete_role = DeleteRoleUseCase(role_repo=role_repo, audit_repo=audit_repo)

    # 3. Casos de Uso (Queries)
    get_user_profile = GetUserProfileUseCase(
        user_repo=user_repo,
        tenant_repo=tenant_repo,
        user_tenant_repo=user_tenant_repo,
    )

    get_tenant_settings = GetTenantSettingsUseCase(
        tenant_repo=tenant_repo,
    )

    list_tenant_members = ListTenantMembersUseCase(
        user_tenant_repo=user_tenant_repo,
    )

    list_branches = ListBranchesUseCase(
        tenant_repo=tenant_repo,
    )

    list_roles = ListRolesUseCase(
        role_repo=role_repo,
    )

    list_permissions = ListPermissionsUseCase(
        role_repo=role_repo,
    )

    return AppState(
        config=config,
        uow_factory=uow_factory,
        hasher=hasher,
        token_service=token_service,
        cache=cache,
        role_repo=role_repo,
        audit_repo=audit_repo,
        tenant_repo=tenant_repo,
        backup_service=backup_service,
        authenticate_user=authenticate_user,
        rotate_refresh_token=rotate_refresh_token,
        logout_user=logout_user,
        switch_tenant=switch_tenant,
        invite_user=invite_user,
        manage_mfa=manage_mfa,
        manage_password=manage_password,
        manage_privacy=manage_privacy,
        update_user_roles=update_user_roles,
        update_member_status=update_member_status,
        remove_member=remove_member,
        update_tenant_settings=update_tenant_settings,
        create_branch=create_branch,
        create_role=create_role,
        update_role=update_role,
        update_role_permissions=update_role_permissions,
        reset_role_permissions=reset_role_permissions,
        delete_role=delete_role,
        get_user_profile=get_user_profile,
        get_tenant_settings=get_tenant_settings,
        list_tenant_members=list_tenant_members,
        list_branches=list_branches,
        list_roles=list_roles,
        list_permissions=list_permissions,
    )
