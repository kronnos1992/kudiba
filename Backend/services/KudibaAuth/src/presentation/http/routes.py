import asyncio
import base64
import shutil
import time
import uuid
from datetime import date, datetime, timezone
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse
import asyncpg
from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException, Request, Response, status
from fastapi.responses import FileResponse
from pydantic import BaseModel, EmailStr, Field

from src.infrastructure.backup import (
    BackupNotFoundError,
    BackupNotReadyError,
    BackupRestoreValidationError,
    BackupTooLargeError,
)

from src.application.dto import (
    AuthenticateUserCommand,
    CreateBranchCommand,
    CreateRoleCommand,
    InviteUserCommand,
    LogoutUserCommand,
    RemoveMemberCommand,
    RotateRefreshTokenCommand,
    SwitchTenantCommand,
    UpdateMemberStatusCommand,
    UpdateRoleCommand,
    UpdateRolePermissionsCommand,
    UpdateTenantSettingsCommand,
    UpdateUserRolesCommand,
)
from src.presentation.http.deps import (
    extract_client_ip,
    get_app_state,
    get_security_context,
    require_permission,
    ensure_role_grant_is_allowed,
    SecurityContext,
)

# Schemas de Entrada HTTP
class LoginHttpRequest(BaseModel):
    email: EmailStr = Field(..., description="E-mail de autenticação")
    password: str = Field(..., min_length=6, max_length=1024, description="Palavra-passe")
    totp_code: Optional[str] = Field(None, min_length=6, max_length=12, description="Código 2FA TOTP de 6 dígitos")
    recovery_code: Optional[str] = Field(None, min_length=6, max_length=32, description="Código de recuperação 2FA")


class MfaConfirmHttpRequest(BaseModel):
    totp_code: str = Field(..., min_length=6, max_length=12)


class MfaDisableHttpRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=1024)
    totp_code: Optional[str] = Field(None, min_length=6, max_length=12)
    recovery_code: Optional[str] = Field(None, min_length=6, max_length=32)


class AnonymizeUserHttpRequest(BaseModel):
    reason: str = Field(
        default="Pedido do titular (Lei n.º 22/11 — APD)",
        min_length=3,
        max_length=250,
    )


class RefreshHttpRequest(BaseModel):
    refresh_token: Optional[str] = Field(None, description="Refresh token emitido anteriormente (opcional se fornecido via Cookie HttpOnly)")


class SwitchTenantHttpRequest(BaseModel):
    tenant_id: uuid.UUID = Field(..., description="UUID da organização alvo")
    branch_id: Optional[uuid.UUID] = Field(None, description="Filial opcional")


class InviteHttpRequest(BaseModel):
    email: EmailStr = Field(..., description="E-mail do novo membro")
    full_name: str = Field(..., min_length=2, description="Nome completo")
    roles: List[str] = Field(default_factory=lambda: ["OPERADOR_CAIXA"], description="Papéis a atribuir")
    branch_id: Optional[uuid.UUID] = Field(None, description="Filial padrão")
    password: Optional[str] = Field(None, min_length=12, max_length=1024, description="Password inicial, obrigatória para novas contas")


class UpdateRolesHttpRequest(BaseModel):
    roles: List[str] = Field(..., min_length=1, description="Novos papéis")


class UpdateMemberStatusHttpRequest(BaseModel):
    status: str = Field(..., pattern=r"^(ACTIVE|SUSPENDED)$", description="Estado do membro (ACTIVE ou SUSPENDED)")

class ChangePasswordHttpRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=1024)
    new_password: str = Field(..., min_length=12, max_length=1024)


class ResetPasswordHttpRequest(BaseModel):
    new_password: str = Field(..., min_length=12, max_length=1024)


class BankAccountHttpItem(BaseModel):
    bank_name: str = Field(..., description="Nome da instituição bancária")
    iban: str = Field(..., description="IBAN da conta")
    account_number: Optional[str] = Field("", description="Número da conta")
    swift: Optional[str] = Field("", description="Código SWIFT/BIC")
    currency: Optional[str] = Field("AOA", description="Moeda da conta")
    is_primary: Optional[bool] = Field(False, description="Conta principal para documentos")


class BackupSettingsHttpItem(BaseModel):
    storage_location: str = Field(
        ...,
        min_length=1,
        max_length=512,
        description="Local / diretório onde guardar as cópias de segurança dos dados",
    )
    auto_save_local: Optional[bool] = Field(
        True,
        description="Guardar automaticamente cópia na pasta local ao gerar backup",
    )
    preferred_format: Optional[str] = Field(
        "ZIP_DECIFRADO",
        description="Formato predefinido ao guardar (ZIP_DECIFRADO ou AES_256_GCM)",
    )
    schedule_enabled: Optional[bool] = Field(
        True,
        description="Ativar cópia de segurança periódica automática",
    )
    schedule_frequency: Optional[str] = Field(
        "DAILY",
        description="Periodicidade automática (HOURLY_1, HOURLY_6, HOURLY_12, DAILY, WEEKLY, MONTHLY)",
    )
    schedule_interval_hours: Optional[int] = Field(
        24,
        ge=1,
        le=8760,
        description="Intervalo em horas entre cópias automáticas",
    )
    schedule_time: Optional[str] = Field(
        "02:00",
        max_length=8,
        description="Hora preferencial de execução diária/semanal (HH:MM)",
    )
    retention_days: Optional[int] = Field(
        30,
        ge=1,
        le=3650,
        description="Dias de retenção das cópias de segurança",
    )


class UpdateTenantSettingsHttpRequest(BaseModel):
    company_name: Optional[str] = Field(None, min_length=2, max_length=255, description="Denominação Social")
    trade_name: Optional[str] = Field(None, max_length=255, description="Nome Comercial / Marca")
    nif: Optional[str] = Field(None, min_length=5, max_length=20, description="NIF")
    address_detail: Optional[str] = Field(None, description="Endereço completo da sede")
    city: Optional[str] = Field(None, max_length=128, description="Município / Cidade")
    province: Optional[str] = Field(None, max_length=128, description="Província")
    postal_code: Optional[str] = Field(None, max_length=32, description="Código Postal / Caixa Postal")
    country: Optional[str] = Field(None, max_length=2, description="Código ISO do País (ex: AO)")
    phone: Optional[str] = Field(None, max_length=64, description="Telefone oficial")
    email: Optional[str] = Field(None, max_length=255, description="E-mail oficial nos documentos")
    website: Optional[str] = Field(None, max_length=255, description="Website oficial")
    logo_data_url: Optional[str] = Field(None, description="Logótipo da empresa em Base64 Data URL ou URL")
    alvara_number: Optional[str] = Field(None, max_length=64, description="Número do Alvará Comercial")
    alvara_issue_date: Optional[date] = Field(None, description="Data de Emissão do Alvará Comercial")
    alvara_expiry_date: Optional[date] = Field(None, description="Data de Validade do Alvará Comercial")
    commercial_registry: Optional[str] = Field(None, max_length=64, description="Conservatória / Matrícula Comercial")
    share_capital: Optional[str] = Field(None, max_length=64, description="Capital Social")
    currency: Optional[str] = Field(None, max_length=3, description="Moeda operacional (AOA, USD, EUR)")
    tax_regime_code: Optional[str] = Field(None, max_length=32, description="Regime de IVA (REGIME_GERAL, REGIME_SIMPLIFICADO, REGIME_EXCLUSAO)")
    tax_office_code: Optional[str] = Field(None, max_length=128, description="Repartição Fiscal")
    agt_cert_number: Optional[str] = Field(None, max_length=64, description="Número de Certificação de Software")
    default_withholding_rate: Optional[float] = Field(None, ge=0, le=100, description="Taxa de retenção na fonte padrão (%)")
    invoice_footer_notes: Optional[str] = Field(None, description="Menções ou observações no rodapé dos documentos")
    bank_accounts: Optional[List[BankAccountHttpItem]] = Field(None, description="Coordenadas bancárias constantes nos documentos oficiais")
    backup_settings: Optional[BackupSettingsHttpItem] = Field(None, description="Local e política de armazenamento das cópias de segurança")
    onboarding_completed: Optional[bool] = Field(None, description="Indica se a parametrização inicial foi concluída")


class TestDatabaseConnectionHttpRequest(BaseModel):
    host: str = Field(default="localhost", description="Host ou IP do servidor PostgreSQL")
    port: int = Field(default=5432, ge=1, le=65535, description="Porta TCP do PostgreSQL")
    database: str = Field(default="kudiba_erp", min_length=1, max_length=128, description="Nome da Base de Dados")
    username: str = Field(default="kudiba", min_length=1, max_length=128, description="Utilizador")
    password: Optional[str] = Field(None, max_length=256, description="Palavra-passe")
    ssl_mode: str = Field(default="prefer", description="Modo SSL (disable, prefer, require)")
    timeout_seconds: int = Field(default=5, ge=1, le=30, description="Timeout de teste em segundos")


class UpdateDatabaseConnectionHttpRequest(BaseModel):
    host: str = Field(default="localhost", min_length=1, max_length=255)
    port: int = Field(default=5432, ge=1, le=65535)
    database: str = Field(default="kudiba_erp", min_length=1, max_length=128)
    username: str = Field(default="kudiba", min_length=1, max_length=128)
    password: Optional[str] = Field(None, max_length=256)
    schema_name: str = Field(default="kudiba_core", min_length=1, max_length=128)
    ssl_mode: str = Field(default="prefer")
    pool_size: int = Field(default=20, ge=1, le=200)
    timeout_seconds: int = Field(default=5, ge=1, le=60)
    read_replica_enabled: bool = Field(default=False)
    read_replica_host: Optional[str] = Field(None, max_length=255)
    read_replica_port: Optional[int] = Field(None, ge=1, le=65535)
    is_custom_configured: bool = Field(default=True)


class CreateBranchHttpRequest(BaseModel):
    code: str = Field(..., min_length=2, max_length=32, description="Código da filial (ex: LOJA01)")
    name: str = Field(..., min_length=2, max_length=128, description="Nome da filial ou estabelecimento")
    city: Optional[str] = Field(None, max_length=128, description="Município / Cidade")
    address_detail: Optional[str] = Field(None, description="Morada do estabelecimento")


class CreateRoleHttpRequest(BaseModel):
    id: str = Field(
        ...,
        min_length=2,
        max_length=32,
        pattern=r"^[A-Z][A-Z0-9_]*$",
        description="Código único do perfil em maiúsculas (ex: GERENTE_LOJA)",
    )
    name: str = Field(..., min_length=2, max_length=64, description="Nome do perfil")
    description: Optional[str] = Field(None, max_length=500, description="Descrição do perfil")
    permissions: List[str] = Field(default_factory=list, description="Permissões a atribuir ao perfil")


class UpdateRoleHttpRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=64, description="Nome do perfil")
    description: Optional[str] = Field(None, max_length=500, description="Descrição do perfil")


class UpdateRolePermissionsHttpRequest(BaseModel):
    permissions: List[str] = Field(default_factory=list, description="Permissões atribuídas ao perfil")


class RestoreBackupHttpRequest(BaseModel):
    dry_run: bool = Field(
        default=False,
        description="Quando verdadeiro, valida o arquivo, checksums SHA-256 e contagens sem gravar nas bases de dados.",
    )


class RestoreBackupFileHttpRequest(BaseModel):
    file_base64: str = Field(..., min_length=8, description="Conteúdo do arquivo .zip.enc ou .zip em Base64")
    file_name: Optional[str] = Field(None, max_length=255, description="Nome original do ficheiro")
    dry_run: bool = Field(default=False, description="Validação sem escrita (Dry-Run)")


async def _ensure_platform_admin(request: Request, ctx: SecurityContext) -> None:
    if not (ctx.has_role("SYSADMIN") or ctx.has_role("SUPER_ADMIN")):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Apenas administradores da plataforma (SYSADMIN) podem executar esta operação.",
        )
    app_state = get_app_state(request)
    async with app_state.uow_factory.begin():
        user = await app_state.user_repo.find_by_id(ctx.user_id)
    if not user or not user.is_active or not user.is_superadmin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Apenas superadministradores ativos da plataforma podem executar esta operação.",
        )


def _cookie_security_flags(request: Request, app_state) -> tuple[bool, str, int]:
    is_production = (app_state.config.environment or "").lower() in {"prod", "production"}
    is_secure = (
        is_production
        or request.url.scheme == "https"
        or request.headers.get("x-forwarded-proto") == "https"
    )
    samesite = (getattr(app_state.config, "cookie_samesite", "strict") or "strict").lower()
    if samesite not in {"strict", "lax", "none"}:
        samesite = "strict"
    max_age = int(getattr(app_state.config, "refresh_token_expiration_days", 7)) * 24 * 3600
    return is_secure, samesite, max_age


def _set_refresh_cookie(response: Response, request: Request, app_state, refresh_token: str) -> None:
    is_secure, samesite, max_age = _cookie_security_flags(request, app_state)
    response.set_cookie(
        key="refresh_token",
        value=refresh_token,
        max_age=max_age,
        httponly=True,
        secure=is_secure,
        samesite=samesite,
        path="/api/v1/auth",
    )


def _clear_refresh_cookie(response: Response, request: Request, app_state) -> None:
    is_secure, samesite, _ = _cookie_security_flags(request, app_state)
    response.delete_cookie(
        key="refresh_token",
        path="/api/v1/auth",
        httponly=True,
        secure=is_secure,
        samesite=samesite,
    )


def create_auth_router() -> APIRouter:
    router = APIRouter(tags=["Kudiba Auth & Identity"])

    @router.post(
        "/login",
        summary="Autenticar Utilizador",
        description="Executa o caso de uso AuthenticateUserUseCase via Argon2id e emite Access Token + Refresh Token.",
    )
    async def login(req: LoginHttpRequest, request: Request, response: Response):
        app_state = get_app_state(request)
        cmd = AuthenticateUserCommand(
            email=req.email,
            password=req.password,
            ip_address=extract_client_ip(request),
            user_agent=request.headers.get("User-Agent"),
            totp_code=req.totp_code,
            recovery_code=req.recovery_code,
        )
        res = await app_state.authenticate_user.execute(cmd)
        if getattr(res, "refresh_token", None):
            _set_refresh_cookie(response, request, app_state, res.refresh_token)
        return res

    @router.post(
        "/refresh",
        summary="Renovar Sessão",
        description="Executa o caso de uso RotateRefreshTokenUseCase com rotação automática e detecção de roubo de sessão.",
    )
    async def refresh(request: Request, response: Response, req: Optional[RefreshHttpRequest] = None):
        token = (req.refresh_token if req and req.refresh_token else None) or request.cookies.get("refresh_token")
        if not token:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Refresh token não fornecido.",
            )
        app_state = get_app_state(request)
        cmd = RotateRefreshTokenCommand(
            refresh_token=token,
            ip_address=extract_client_ip(request),
            user_agent=request.headers.get("User-Agent"),
        )
        res = await app_state.rotate_refresh_token.execute(cmd)
        if getattr(res, "refresh_token", None):
            _set_refresh_cookie(response, request, app_state, res.refresh_token)
        return res

    @router.post(
        "/logout",
        status_code=status.HTTP_204_NO_CONTENT,
        summary="Encerrar Sessão",
        description="Executa o caso de uso LogoutUserUseCase revogando a sessão no banco e adicionando o JWT à blacklist no Redis.",
    )
    async def logout(
        request: Request,
        response: Response,
        req: Optional[RefreshHttpRequest] = None,
        authorization: Optional[str] = Header(None),
    ):
        app_state = get_app_state(request)
        access_jti = None
        access_exp = None
        user_id = None
        if authorization and authorization.startswith("Bearer "):
            try:
                claims = app_state.token_service.decode_access_token(authorization[7:].strip())
                access_jti = claims.get("jti")
                access_exp = claims.get("exp")
                user_id = uuid.UUID(claims["sub"])
            except Exception:
                pass

        token = (req.refresh_token if req and req.refresh_token else None) or request.cookies.get("refresh_token")
        cmd = LogoutUserCommand(
            user_id=user_id,
            refresh_token=token,
            access_token_jti=access_jti,
            access_token_exp=access_exp,
            ip_address=extract_client_ip(request),
        )
        await app_state.logout_user.execute(cmd)
        _clear_refresh_cookie(response, request, app_state)

    @router.post(
        "/switch-tenant",
        summary="Alternar Organização Activa",
        description="Executa o caso de uso SwitchTenantUseCase emitindo novo JWT com os privilégios da organização selecionada.",
    )
    async def switch_tenant(
        req: SwitchTenantHttpRequest,
        request: Request,
        response: Response,
        ctx: SecurityContext = Depends(get_security_context),
    ):
        app_state = get_app_state(request)
        cmd = SwitchTenantCommand(
            user_id=ctx.user_id,
            target_tenant_id=req.tenant_id,
            target_branch_id=req.branch_id,
            ip_address=extract_client_ip(request),
            user_agent=request.headers.get("User-Agent"),
        )
        res = await app_state.switch_tenant.execute(cmd)
        if getattr(res, "refresh_token", None):
            _set_refresh_cookie(response, request, app_state, res.refresh_token)
        return res

    @router.get("/mfa/status", summary="Estado 2FA (TOTP) do utilizador activo")
    async def mfa_status(
        request: Request,
        ctx: SecurityContext = Depends(get_security_context),
    ):
        app_state = get_app_state(request)
        return await app_state.manage_mfa.get_status(ctx.user_id)

    @router.post("/mfa/setup", summary="Iniciar configuração 2FA (TOTP)")
    async def mfa_setup(
        request: Request,
        ctx: SecurityContext = Depends(get_security_context),
    ):
        app_state = get_app_state(request)
        return await app_state.manage_mfa.begin_setup(
            user_id=ctx.user_id,
            tenant_id=ctx.tenant_id,
            ip_address=extract_client_ip(request),
            user_agent=request.headers.get("User-Agent"),
        )

    @router.post("/mfa/confirm", summary="Confirmar e activar 2FA (TOTP)")
    async def mfa_confirm(
        req: MfaConfirmHttpRequest,
        request: Request,
        ctx: SecurityContext = Depends(get_security_context),
    ):
        app_state = get_app_state(request)
        return await app_state.manage_mfa.confirm_setup(
            user_id=ctx.user_id,
            totp_code=req.totp_code,
            tenant_id=ctx.tenant_id,
            ip_address=extract_client_ip(request),
            user_agent=request.headers.get("User-Agent"),
        )

    @router.post("/mfa/disable", summary="Desactivar 2FA (TOTP)")
    async def mfa_disable(
        req: MfaDisableHttpRequest,
        request: Request,
        ctx: SecurityContext = Depends(get_security_context),
    ):
        app_state = get_app_state(request)
        return await app_state.manage_mfa.disable(
            user_id=ctx.user_id,
            current_password=req.current_password,
            totp_code=req.totp_code,
            recovery_code=req.recovery_code,
            tenant_id=ctx.tenant_id,
            ip_address=extract_client_ip(request),
            user_agent=request.headers.get("User-Agent"),
        )

    @router.get("/privacy/my-data", summary="Exportação de dados pessoais do titular (Lei n.º 22/11 — APD)")
    async def export_my_privacy_data(
        request: Request,
        ctx: SecurityContext = Depends(get_security_context),
    ):
        app_state = get_app_state(request)
        return await app_state.manage_privacy.export_my_data(ctx.user_id)

    @router.post(
        "/privacy/users/{user_id}/anonymize",
        summary="Anonimizar titular de dados preservando retenção fiscal AGT de 5 anos (Lei n.º 22/11)",
    )
    async def anonymize_user_privacy(
        user_id: uuid.UUID,
        req: AnonymizeUserHttpRequest,
        request: Request,
        ctx: SecurityContext = Depends(require_permission("users:manage")),
    ):
        app_state = get_app_state(request)
        return await app_state.manage_privacy.anonymize_user(
            target_user_id=user_id,
            actor_user_id=ctx.user_id,
            tenant_id=ctx.tenant_id,
            reason=req.reason,
            ip_address=extract_client_ip(request),
            user_agent=request.headers.get("User-Agent"),
        )

    @router.get(
        "/me",
        summary="Perfil do Utilizador Activo",
        description="Executa o caso de uso GetUserProfileUseCase retornando dados pessoais e organizações vinculadas.",
    )
    async def get_me(
        request: Request,
        ctx: SecurityContext = Depends(get_security_context),
    ):
        app_state = get_app_state(request)
        return await app_state.get_user_profile.execute(ctx.user_id)

    @router.post(
        "/me/change-password",
        summary="Alterar a própria palavra-passe",
    )
    async def change_own_password(
        req: ChangePasswordHttpRequest,
        request: Request,
        ctx: SecurityContext = Depends(get_security_context),
    ):
        app_state = get_app_state(request)
        await app_state.manage_password.change_own_password(
            user_id=ctx.user_id,
            tenant_id=ctx.tenant_id,
            current_password=req.current_password,
            new_password=req.new_password,
            ip_address=extract_client_ip(request),
            user_agent=request.headers.get("User-Agent"),
        )
        await app_state.audit_repo.record_system_event(
            tenant_id=ctx.tenant_id,
            module="AUTH",
            action="ALTERACAO_PALAVRA_PASSE",
            entity_type="USER",
            entity_id=str(ctx.user_id),
            document_reference=f"USR-{ctx.user_id}",
            actor_user_id=str(ctx.user_id),
            ip_address=extract_client_ip(request),
            details={"type": "self_service"},
        )
        return {"success": True, "message": "Palavra-passe alterada. Inicie sessão novamente."}

    @router.get(
        "/tenant/settings",
        summary="Consultar Parametrização da Empresa Activa",
        description="Retorna os parâmetros globais, fiscais, identidade visual e coordenadas bancárias da empresa activa.",
    )
    async def get_tenant_settings(
        request: Request,
        ctx: SecurityContext = Depends(get_security_context),
    ):
        app_state = get_app_state(request)
        return await app_state.get_tenant_settings.execute(ctx.tenant_id)

    @router.put(
        "/tenant/settings",
        summary="Actualizar Parametrização da Empresa Activa",
        description="Actualiza os dados globais e específicos da empresa constantes nos documentos oficiais, exigindo 'tenant:settings:manage' ou papel ADMIN.",
    )
    async def update_tenant_settings(
        req: UpdateTenantSettingsHttpRequest,
        request: Request,
        ctx: SecurityContext = Depends(require_permission("tenant:settings:manage")),
    ):
        app_state = get_app_state(request)
        cmd = UpdateTenantSettingsCommand(
            tenant_id=ctx.tenant_id,
            actor_user_id=ctx.user_id,
            company_name=req.company_name,
            trade_name=req.trade_name,
            nif=req.nif,
            address_detail=req.address_detail,
            city=req.city,
            province=req.province,
            postal_code=req.postal_code,
            country=req.country,
            phone=req.phone,
            email=req.email,
            website=req.website,
            logo_data_url=req.logo_data_url,
            alvara_number=req.alvara_number,
            alvara_issue_date=req.alvara_issue_date,
            alvara_expiry_date=req.alvara_expiry_date,
            commercial_registry=req.commercial_registry,
            share_capital=req.share_capital,
            currency=req.currency,
            tax_regime_code=req.tax_regime_code,
            tax_office_code=req.tax_office_code,
            agt_cert_number=req.agt_cert_number,
            default_withholding_rate=req.default_withholding_rate,
            invoice_footer_notes=req.invoice_footer_notes,
            bank_accounts=[item.model_dump() for item in req.bank_accounts] if req.bank_accounts is not None else None,
            backup_settings=req.backup_settings.model_dump() if req.backup_settings is not None else None,
            onboarding_completed=req.onboarding_completed,
            ip_address=extract_client_ip(request),
            user_agent=request.headers.get("User-Agent"),
        )
        res = await app_state.update_tenant_settings.execute(cmd)
        await app_state.audit_repo.record_system_event(
            tenant_id=ctx.tenant_id,
            module="AUTH",
            action="CONFIGURACAO_EMPRESA_ATUALIZADA",
            entity_type="TENANT",
            entity_id=str(ctx.tenant_id),
            document_reference=f"TEN-{ctx.tenant_id}",
            actor_user_id=str(ctx.user_id),
            ip_address=extract_client_ip(request),
            details={"company_name": req.company_name, "nif": req.nif},
        )
        return res

    CLUSTER_DATABASES = [
        {
            "service_id": "invoicing",
            "service_name": "Kudiba Invoicing",
            "database_name": "kudiba_invoicing",
            "role": "Facturação Fiscal, Séries & SAF-T (AO)",
            "driver": "PostgreSQL 16 (Async)",
        },
        {
            "service_id": "inventory",
            "service_name": "Kudiba Inventory",
            "database_name": "kudiba_inventory",
            "role": "Gestão de Stocks, Armazéns & Artigos",
            "driver": "PostgreSQL 16 (Async)",
        },
        {
            "service_id": "treasury",
            "service_name": "Kudiba Treasury",
            "database_name": "kudiba_treasury",
            "role": "Tesouraria, Caixas POS & Bancos",
            "driver": "PostgreSQL 16 (Async)",
        },
        {
            "service_id": "accounting",
            "service_name": "Kudiba Accounting",
            "database_name": "kudiba_accounting",
            "role": "Plano Geral de Contabilidade & Balancetes",
            "driver": "PostgreSQL 16 (Async)",
        },
        {
            "service_id": "payroll",
            "service_name": "Kudiba Payroll",
            "database_name": "kudiba_payroll",
            "role": "Recursos Humanos, Folha Salarial, IRT & INSS",
            "driver": "PostgreSQL 16 (Async)",
        },
        {
            "service_id": "auth",
            "service_name": "Kudiba Auth & Core",
            "database_name": "kudiba_auth",
            "role": "Identidade, RBAC & Multi-tenant Core",
            "driver": "PostgreSQL 16 (Async)",
        },
        {
            "service_id": "backoffice",
            "service_name": "Kudiba Backoffice",
            "database_name": "kudiba_backoffice",
            "role": "Licenciamento & Subscrições Empresariais",
            "driver": "PostgreSQL 16 (Async)",
        },
        {
            "service_id": "erp_replica",
            "service_name": "Kudiba ERP (Geral)",
            "database_name": "kudiba_erp",
            "role": "Repositório Central & Réplica de Leitura",
            "driver": "PostgreSQL 16 (Async)",
        },
    ]

    def _get_default_db_creds(st):
        try:
            url_str = st.config.database_url.replace("postgresql+asyncpg://", "postgresql://")
            parsed = urlparse(url_str)
            return (
                parsed.hostname or "localhost",
                parsed.port or 5432,
                parsed.username or "kudiba",
                parsed.password or "kudiba_secret_pass",
            )
        except Exception:
            return ("localhost", 5432, "kudiba", "kudiba_secret_pass")

    @router.get(
        "/tenant/database-connections",
        summary="Consultar Estado do Cluster de Bases de Dados & Conexão do Tenant",
        description="Retorna a monitorização em tempo real das bases de dados dos microsserviços e a parametrização de conexão da empresa activa.",
    )
    async def get_database_connections(
        request: Request,
        ctx: SecurityContext = Depends(get_security_context),
    ):
        await _ensure_platform_admin(request, ctx)
        app_state = get_app_state(request)
        tenant = await app_state.tenant_repo.find_by_id(ctx.tenant_id)
        if not tenant:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Empresa não encontrada")

        def_host, def_port, def_user, def_pass = _get_default_db_creds(app_state)

        async def ping_db(node_info: dict) -> dict:
            t0 = time.perf_counter()
            db_name = node_info["database_name"]
            try:
                conn = await asyncpg.connect(
                    host=def_host,
                    port=def_port,
                    user=def_user,
                    password=def_pass,
                    database=db_name,
                    timeout=2.0,
                )
                latency = (time.perf_counter() - t0) * 1000.0
                ver = await conn.fetchval("SELECT version();")
                conn_count = await conn.fetchval("SELECT count(*) FROM pg_stat_activity WHERE datname = $1;", db_name)
                await conn.close()
                short_ver = ver.split(",")[0] if ver else "PostgreSQL"
                return {
                    **node_info,
                    "host": def_host,
                    "port": def_port,
                    "status": "ONLINE",
                    "latency_ms": round(latency, 1),
                    "version": short_ver,
                    "active_connections": conn_count or 1,
                    "error": None,
                }
            except Exception:
                return {
                    **node_info,
                    "host": def_host,
                    "port": def_port,
                    "status": "OFFLINE",
                    "latency_ms": None,
                    "version": None,
                    "active_connections": 0,
                    "error": "Falha ao contactar a base de dados.",
                }

        nodes = await asyncio.gather(*[ping_db(svc) for svc in CLUSTER_DATABASES])

        raw_custom = tenant.database_connections or {}
        custom_config = {
            "host": raw_custom.get("host") or def_host,
            "port": raw_custom.get("port") or def_port,
            "database": raw_custom.get("database") or "kudiba_erp",
            "username": raw_custom.get("username") or def_user,
            "schema_name": raw_custom.get("schema_name") or "kudiba_core",
            "ssl_mode": raw_custom.get("ssl_mode") or "prefer",
            "pool_size": raw_custom.get("pool_size") or 20,
            "timeout_seconds": raw_custom.get("timeout_seconds") or 5,
            "read_replica_enabled": bool(raw_custom.get("read_replica_enabled", False)),
            "read_replica_host": raw_custom.get("read_replica_host") or "",
            "read_replica_port": raw_custom.get("read_replica_port") or def_port,
            "is_custom_configured": bool(raw_custom.get("is_custom_configured", False)),
            "last_tested_at": raw_custom.get("last_tested_at"),
            "last_test_status": raw_custom.get("last_test_status"),
            "last_test_latency_ms": raw_custom.get("last_test_latency_ms"),
            "has_password": bool(raw_custom.get("password")),
        }

        return {
            "tenant_id": str(ctx.tenant_id),
            "cluster_nodes": nodes,
            "custom_connection": custom_config,
        }

    @router.post(
        "/tenant/database-connections/test",
        summary="Testar Conexão PostgreSQL em Tempo Real",
        description="Efectua uma verificação assíncrona de conectividade, medindo latência e versão do motor de base de dados.",
    )
    async def test_database_connection(
        req: TestDatabaseConnectionHttpRequest,
        request: Request,
        ctx: SecurityContext = Depends(require_permission("tenant:settings:manage")),
    ):
        await _ensure_platform_admin(request, ctx)
        app_state = get_app_state(request)
        tenant = await app_state.tenant_repo.find_by_id(ctx.tenant_id)

        target_pass = req.password
        if not target_pass or target_pass == "••••••••":
            if tenant and tenant.database_connections and tenant.database_connections.get("password"):
                target_pass = tenant.database_connections["password"]
            else:
                target_pass = ""

        now_iso = datetime.now(timezone.utc).isoformat()
        t0 = time.perf_counter()
        try:
            conn = await asyncpg.connect(
                host=req.host,
                port=req.port,
                user=req.username,
                password=target_pass,
                database=req.database,
                timeout=float(req.timeout_seconds),
            )
            lat_ms = (time.perf_counter() - t0) * 1000.0
            ver = await conn.fetchval("SELECT version();")
            info = await conn.fetchrow("SELECT current_database() as db, current_user as usr, current_schema() as sch;")
            await conn.close()
            return {
                "success": True,
                "latency_ms": round(lat_ms, 2),
                "version": ver.split(",")[0] if ver else "PostgreSQL",
                "database": info["db"] if info else req.database,
                "user": info["usr"] if info else req.username,
                "schema": info["sch"] if info else "public",
                "error": None,
                "tested_at": now_iso,
            }
        except Exception as e:
            return {
                "success": False,
                "latency_ms": 0.0,
                "version": None,
                "database": req.database,
                "user": req.username,
                "schema": None,
                "error": str(e),
                "tested_at": now_iso,
            }

    @router.put(
        "/tenant/database-connections",
        summary="Actualizar Parametrização de Bases de Dados da Empresa",
        description="Guarda a configuração de base de dados e réplica para a empresa activa e gera registo de auditoria.",
    )
    async def update_database_connection(
        req: UpdateDatabaseConnectionHttpRequest,
        request: Request,
        ctx: SecurityContext = Depends(require_permission("tenant:settings:manage")),
    ):
        app_state = get_app_state(request)
        tenant = await app_state.tenant_repo.find_by_id(ctx.tenant_id)
        if not tenant:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Empresa não encontrada")

        existing_connections = dict(tenant.database_connections or {})
        
        final_password = req.password
        if not final_password or final_password == "••••••••":
            final_password = existing_connections.get("password", "")

        new_config = {
            "host": req.host.strip(),
            "port": int(req.port),
            "database": req.database.strip(),
            "username": req.username.strip(),
            "password": final_password,
            "schema_name": req.schema_name.strip() or "kudiba_core",
            "ssl_mode": req.ssl_mode,
            "pool_size": int(req.pool_size),
            "timeout_seconds": int(req.timeout_seconds),
            "read_replica_enabled": bool(req.read_replica_enabled),
            "read_replica_host": req.read_replica_host.strip() if req.read_replica_host else "",
            "read_replica_port": int(req.read_replica_port) if req.read_replica_port else None,
            "is_custom_configured": bool(req.is_custom_configured),
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }

        tenant.database_connections = new_config
        await app_state.tenant_repo.update_tenant(tenant)

        await app_state.audit_repo.record_event(
            action="TENANT_DATABASE_CONFIG_UPDATED",
            user_id=ctx.user_id,
            tenant_id=ctx.tenant_id,
            ip_address=extract_client_ip(request),
            user_agent=request.headers.get("User-Agent"),
            details={
                "host": req.host,
                "port": req.port,
                "database": req.database,
                "username": req.username,
                "schema_name": req.schema_name,
                "read_replica_enabled": req.read_replica_enabled,
                "is_custom_configured": req.is_custom_configured,
            },
        )

        await app_state.audit_repo.record_system_event(
            tenant_id=ctx.tenant_id,
            module="AUTH",
            action="CONEXAO_BD_ATUALIZADA",
            entity_type="TENANT",
            entity_id=str(ctx.tenant_id),
            document_reference=f"TEN-{ctx.tenant_id}",
            actor_user_id=str(ctx.user_id),
            ip_address=extract_client_ip(request),
            details={"database": req.database, "is_custom_configured": req.is_custom_configured},
        )

        return {
            "success": True,
            "message": "Parâmetros de base de dados atualizados com sucesso.",
            "custom_connection": {
                **new_config,
                "password": "••••••••" if final_password else "",
                "has_password": bool(final_password),
            },
        }

    @router.get(
        "/users",
        summary="Listar Membros da Organização",
        description="Executa o caso de uso ListTenantMembersUseCase exigindo a permissão 'users:read'.",
    )
    async def list_members(
        request: Request,
        ctx: SecurityContext = Depends(require_permission("users:read")),
    ):
        app_state = get_app_state(request)
        return await app_state.list_tenant_members.execute(ctx.tenant_id)

    @router.put(
        "/users/{target_user_id}/password",
        summary="Redefinir palavra-passe como SYSADMIN",
    )
    async def reset_user_password(
        target_user_id: uuid.UUID,
        req: ResetPasswordHttpRequest,
        request: Request,
        ctx: SecurityContext = Depends(get_security_context),
    ):
        await _ensure_platform_admin(request, ctx)
        app_state = get_app_state(request)
        await app_state.manage_password.reset_user_password(
            target_user_id=target_user_id,
            actor_user_id=ctx.user_id,
            tenant_id=ctx.tenant_id,
            new_password=req.new_password,
            ip_address=extract_client_ip(request),
            user_agent=request.headers.get("User-Agent"),
        )
        await app_state.audit_repo.record_system_event(
            tenant_id=ctx.tenant_id,
            module="AUTH",
            action="RESET_PALAVRA_PASSE_ADMIN",
            entity_type="USER",
            entity_id=str(target_user_id),
            document_reference=f"USR-{target_user_id}",
            actor_user_id=str(ctx.user_id),
            ip_address=extract_client_ip(request),
            details={"target_user_id": str(target_user_id)},
        )
        return {"success": True, "message": "Palavra-passe redefinida; todas as sessões foram encerradas."}

    @router.get(
        "/system-audit-trail",
        summary="Consultar Trilha de Auditoria Universal",
        description="Devolve o histórico de eventos universais de auditoria do Kudiba ERP.",
    )
    async def get_system_audit_trail(
        request: Request,
        module: Optional[str] = None,
        action: Optional[str] = None,
        limit: int = 50,
        offset: int = 0,
        ctx: SecurityContext = Depends(require_permission("users:read")),
    ):
        if not (ctx.has_role("ADMIN") or ctx.has_role("SUPER_ADMIN") or ctx.has_role("AUDITOR")):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Apenas administradores têm permissão para consultar os registos de auditoria.",
            )
        app_state = get_app_state(request)
        items = await app_state.audit_repo.list_system_events(
            tenant_id=ctx.tenant_id,
            module=module,
            action=action,
            limit=limit,
            offset=offset,
        )
        total = await app_state.audit_repo.count_system_events(
            tenant_id=ctx.tenant_id,
            module=module,
            action=action,
        )
        return {"items": items, "total": total, "limit": limit, "offset": offset}

    @router.get(
        "/audit-logs",
        summary="Consultar Registos de Auditoria e Acessos",
        description="Devolve o histórico de eventos de autenticação e segurança da empresa.",
    )
    async def get_audit_logs(
        request: Request,
        limit: int = 100,
        offset: int = 0,
        ctx: SecurityContext = Depends(require_permission("users:read")),
    ):
        if not (ctx.has_role("ADMIN") or ctx.has_role("SUPER_ADMIN") or ctx.has_role("AUDITOR")):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Apenas administradores têm permissão para consultar os registos de auditoria.",
            )
        app_state = get_app_state(request)
        items = await app_state.audit_repo.list_events(tenant_id=ctx.tenant_id, limit=limit, offset=offset)
        total = await app_state.audit_repo.count_events(tenant_id=ctx.tenant_id)
        return {"items": items, "total": total}

    @router.post(
        "/users/invite",
        status_code=status.HTTP_201_CREATED,
        summary="Convidar Membro",
        description="Executa o caso de uso InviteUserUseCase exigindo a permissão 'users:invite'.",
    )
    async def invite_member(
        req: InviteHttpRequest,
        request: Request,
        ctx: SecurityContext = Depends(require_permission("users:invite")),
    ):
        app_state = get_app_state(request)
        ensure_role_grant_is_allowed(ctx, req.roles, await app_state.role_repo.list_role_ids(ctx.tenant_id))
        cmd = InviteUserCommand(
            target_tenant_id=ctx.tenant_id,
            email=req.email,
            full_name=req.full_name,
            roles=req.roles,
            branch_id=req.branch_id,
            actor_user_id=ctx.user_id,
            password=req.password,
            ip_address=extract_client_ip(request),
            user_agent=request.headers.get("User-Agent"),
        )
        res = await app_state.invite_user.execute(cmd)
        await app_state.audit_repo.record_system_event(
            tenant_id=ctx.tenant_id,
            module="AUTH",
            action="CONVITE_UTILIZADOR",
            entity_type="USER",
            entity_id=str(getattr(res, "user_id", getattr(res, "id", req.email))),
            document_reference=f"INV-{req.email}",
            actor_user_id=str(ctx.user_id),
            ip_address=extract_client_ip(request),
            details={"email": req.email, "roles": req.roles},
        )
        return res

    @router.put(
        "/users/{target_user_id}/roles",
        status_code=status.HTTP_204_NO_CONTENT,
        summary="Modificar Papéis de um Membro",
        description="Executa o caso de uso UpdateUserRolesUseCase exigindo a permissão 'users:manage_roles'.",
    )
    async def update_member_roles(
        target_user_id: uuid.UUID,
        req: UpdateRolesHttpRequest,
        request: Request,
        ctx: SecurityContext = Depends(require_permission("users:manage_roles")),
    ):
        app_state = get_app_state(request)
        ensure_role_grant_is_allowed(ctx, req.roles, await app_state.role_repo.list_role_ids(ctx.tenant_id))
        cmd = UpdateUserRolesCommand(
            tenant_id=ctx.tenant_id,
            target_user_id=target_user_id,
            roles=req.roles,
            actor_user_id=ctx.user_id,
            ip_address=extract_client_ip(request),
            user_agent=request.headers.get("User-Agent"),
        )
        await app_state.update_user_roles.execute(cmd)
        await app_state.audit_repo.record_system_event(
            tenant_id=ctx.tenant_id,
            module="AUTH",
            action="ATRIBUICAO_PERFIS_UTILIZADOR",
            entity_type="USER",
            entity_id=str(target_user_id),
            document_reference=f"USR-{target_user_id}",
            actor_user_id=str(ctx.user_id),
            ip_address=extract_client_ip(request),
            details={"roles": req.roles},
        )

    @router.patch(
        "/users/{target_user_id}/status",
        status_code=status.HTTP_204_NO_CONTENT,
        summary="Alterar Estado de um Membro",
        description="Ativa ou suspende o acesso de um membro à organização.",
    )
    async def update_member_status(
        target_user_id: uuid.UUID,
        req: UpdateMemberStatusHttpRequest,
        request: Request,
        ctx: SecurityContext = Depends(require_permission("users:manage_roles")),
    ):
        app_state = get_app_state(request)
        cmd = UpdateMemberStatusCommand(
            tenant_id=ctx.tenant_id,
            target_user_id=target_user_id,
            status=req.status,
            actor_user_id=ctx.user_id,
            ip_address=extract_client_ip(request),
            user_agent=request.headers.get("User-Agent"),
        )
        await app_state.update_member_status.execute(cmd)
        await app_state.audit_repo.record_system_event(
            tenant_id=ctx.tenant_id,
            module="AUTH",
            action="ALTERACAO_ESTADO_UTILIZADOR",
            entity_type="USER",
            entity_id=str(target_user_id),
            document_reference=f"USR-{target_user_id}",
            actor_user_id=str(ctx.user_id),
            ip_address=extract_client_ip(request),
            details={"status": req.status},
        )

    @router.delete(
        "/users/{target_user_id}",
        status_code=status.HTTP_204_NO_CONTENT,
        summary="Remover Membro da Organização",
        description="Desvincula um membro da organização activa.",
    )
    async def remove_member(
        target_user_id: uuid.UUID,
        request: Request,
        ctx: SecurityContext = Depends(require_permission("users:manage_roles")),
    ):
        app_state = get_app_state(request)
        cmd = RemoveMemberCommand(
            tenant_id=ctx.tenant_id,
            target_user_id=target_user_id,
            actor_user_id=ctx.user_id,
            ip_address=extract_client_ip(request),
            user_agent=request.headers.get("User-Agent"),
        )
        await app_state.remove_member.execute(cmd)
        await app_state.audit_repo.record_system_event(
            tenant_id=ctx.tenant_id,
            module="AUTH",
            action="REMOCAO_MEMBRO_EMPRESA",
            entity_type="USER",
            entity_id=str(target_user_id),
            document_reference=f"USR-{target_user_id}",
            actor_user_id=str(ctx.user_id),
            ip_address=extract_client_ip(request),
            details={"target_user_id": str(target_user_id)},
        )

    @router.get(
        "/branches",
        summary="Listar Filiais da Organização",
        description="Executa o caso de uso ListBranchesUseCase.",
    )
    async def list_branches(
        request: Request,
        ctx: SecurityContext = Depends(get_security_context),
    ):
        app_state = get_app_state(request)
        return await app_state.list_branches.execute(ctx.tenant_id)

    @router.post(
        "/branches",
        status_code=status.HTTP_201_CREATED,
        summary="Registar Nova Filial / Estabelecimento Comercial",
        description="Cria uma nova filial ou loja associada à empresa activa.",
    )
    async def create_branch(
        req: CreateBranchHttpRequest,
        request: Request,
        ctx: SecurityContext = Depends(require_permission("tenant:settings:manage")),
    ):
        app_state = get_app_state(request)
        cmd = CreateBranchCommand(
            tenant_id=ctx.tenant_id,
            actor_user_id=ctx.user_id,
            code=req.code,
            name=req.name,
            city=req.city,
            address_detail=req.address_detail,
        )
        res = await app_state.create_branch.execute(cmd)
        await app_state.audit_repo.record_system_event(
            tenant_id=ctx.tenant_id,
            module="AUTH",
            action="CRIACAO_FILIAL",
            entity_type="BRANCH",
            entity_id=str(getattr(res, "id", req.code)),
            document_reference=req.code,
            actor_user_id=str(ctx.user_id),
            ip_address=extract_client_ip(request),
            details={"name": req.name, "code": req.code},
        )
        return res

    @router.get(
        "/roles",
        summary="Catálogo de Papéis e Permissões",
        description="Perfis de sistema globais + perfis personalizados da empresa activa.",
    )
    async def list_roles(request: Request, ctx: SecurityContext = Depends(get_security_context)):
        app_state = get_app_state(request)
        return await app_state.list_roles.execute(ctx.tenant_id, ctx.roles)

    @router.get(
        "/permissions",
        summary="Catálogo de Permissões Disponíveis",
        description="Lista todas as permissões do sistema agrupadas por módulo.",
    )
    async def list_permissions(
        request: Request,
        ctx: SecurityContext = Depends(require_permission("users:read")),
    ):
        app_state = get_app_state(request)
        return await app_state.list_permissions.execute()

    @router.post(
        "/roles",
        status_code=status.HTTP_201_CREATED,
        summary="Criar Perfil de Acesso Personalizado",
        description="Cria um novo perfil RBAC no âmbito da empresa activa com o conjunto de permissões indicado.",
    )
    async def create_role(
        req: CreateRoleHttpRequest,
        request: Request,
        ctx: SecurityContext = Depends(require_permission("users:manage_roles")),
    ):
        if not (ctx.has_role("ADMIN") or ctx.has_role("SYSADMIN") or ctx.has_role("SUPER_ADMIN")):
            unauthorized = set(req.permissions) - set(ctx.permissions)
            if unauthorized:
                raise AuthorizationError(
                    "Não pode atribuir permissões que não possui ao criar um perfil."
                )
        app_state = get_app_state(request)
        cmd = CreateRoleCommand(
            tenant_id=ctx.tenant_id,
            role_id=req.id,
            name=req.name,
            description=req.description,
            permissions=req.permissions,
        )
        res = await app_state.create_role.execute(cmd)
        await app_state.audit_repo.record_system_event(
            tenant_id=ctx.tenant_id,
            module="AUTH",
            action="CRIACAO_PERFIL",
            entity_type="ROLE",
            entity_id=req.id,
            document_reference=req.id,
            actor_user_id=str(ctx.user_id),
            ip_address=extract_client_ip(request),
            details={"name": req.name, "permissions": req.permissions},
        )
        return res

    @router.put(
        "/roles/{role_id}",
        summary="Editar Dados de um Perfil de Acesso",
        description="Actualiza o nome e a descrição de um perfil personalizado da empresa activa.",
    )
    async def update_role(
        role_id: str,
        req: UpdateRoleHttpRequest,
        request: Request,
        ctx: SecurityContext = Depends(require_permission("users:manage_roles")),
    ):
        app_state = get_app_state(request)
        cmd = UpdateRoleCommand(tenant_id=ctx.tenant_id, role_id=role_id, name=req.name, description=req.description)
        res = await app_state.update_role.execute(cmd)
        await app_state.audit_repo.record_system_event(
            tenant_id=ctx.tenant_id,
            module="AUTH",
            action="ATUALIZACAO_PERFIL",
            entity_type="ROLE",
            entity_id=role_id,
            document_reference=role_id,
            actor_user_id=str(ctx.user_id),
            ip_address=extract_client_ip(request),
            details={"name": req.name},
        )
        return res

    @router.put(
        "/roles/{role_id}/permissions",
        summary="Definir Permissões de um Perfil de Acesso",
        description="Substitui o conjunto de permissões de um perfil personalizado da empresa activa.",
    )
    async def update_role_permissions(
        role_id: str,
        req: UpdateRolePermissionsHttpRequest,
        request: Request,
        ctx: SecurityContext = Depends(require_permission("users:manage_roles")),
    ):
        if not (ctx.has_role("ADMIN") or ctx.has_role("SYSADMIN") or ctx.has_role("SUPER_ADMIN")):
            unauthorized = set(req.permissions) - set(ctx.permissions)
            if unauthorized:
                raise AuthorizationError(
                    "Não pode atribuir permissões que não possui a um perfil."
                )
        app_state = get_app_state(request)
        cmd = UpdateRolePermissionsCommand(
            tenant_id=ctx.tenant_id,
            role_id=role_id,
            permissions=req.permissions,
            actor_roles=ctx.roles,
        )
        res = await app_state.update_role_permissions.execute(cmd)
        await app_state.audit_repo.record_system_event(
            tenant_id=ctx.tenant_id,
            module="AUTH",
            action="ATUALIZACAO_PERMISSOES_PERFIL",
            entity_type="ROLE",
            entity_id=role_id,
            document_reference=role_id,
            actor_user_id=str(ctx.user_id),
            ip_address=extract_client_ip(request),
            details={"permissions": req.permissions},
        )
        return res

    @router.delete(
        "/roles/{role_id}/permissions/override",
        summary="Repor Permissões Predefinidas de um Perfil de Sistema",
        description="Remove a personalização das permissões de um perfil de Sistema nesta empresa, "
        "restaurando o conjunto predefinido do Kudiba ERP.",
    )
    async def reset_role_permissions(
        role_id: str,
        request: Request,
        ctx: SecurityContext = Depends(require_permission("users:manage_roles")),
    ):
        app_state = get_app_state(request)
        res = await app_state.reset_role_permissions.execute(role_id, ctx.tenant_id, ctx.roles)
        await app_state.audit_repo.record_system_event(
            tenant_id=ctx.tenant_id,
            module="AUTH",
            action="REPOSICAO_PERMISSOES_PERFIL",
            entity_type="ROLE",
            entity_id=role_id,
            document_reference=role_id,
            actor_user_id=str(ctx.user_id),
            ip_address=extract_client_ip(request),
            details={"role_id": role_id},
        )
        return res

    @router.delete(
        "/roles/{role_id}",
        status_code=status.HTTP_204_NO_CONTENT,
        summary="Eliminar Perfil de Acesso",
        description="Remove um perfil personalizado da empresa activa sem utilizadores atribuídos.",
    )
    async def delete_role(
        role_id: str,
        request: Request,
        ctx: SecurityContext = Depends(require_permission("users:manage_roles")),
    ):
        app_state = get_app_state(request)
        await app_state.delete_role.execute(role_id, ctx.tenant_id)
        await app_state.audit_repo.record_system_event(
            tenant_id=ctx.tenant_id,
            module="AUTH",
            action="REMOCAO_PERFIL",
            entity_type="ROLE",
            entity_id=role_id,
            document_reference=role_id,
            actor_user_id=str(ctx.user_id),
            ip_address=extract_client_ip(request),
            details={"role_id": role_id},
        )

    @router.post(
        "/tenant/backups",
        status_code=status.HTTP_201_CREATED,
        summary="Gerar Cópia de Segurança do Tenant",
        description="Exporta os dados do tenant ativo para um arquivo ZIP JSON cifrado (AES-256-GCM).",
    )
    async def create_tenant_backup(
        request: Request,
        ctx: SecurityContext = Depends(require_permission("tenant:settings:manage")),
    ):
        app_state = get_app_state(request)
        try:
            return await app_state.backup_service.create_backup(
                tenant_id=ctx.tenant_id,
                requested_by=ctx.user_id,
                trigger="MANUAL",
            )
        except BackupNotFoundError as exc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
        except BackupTooLargeError as exc:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail=str(exc)
            )
        except Exception:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Falha ao gerar a cópia de segurança.",
            )

    @router.get(
        "/tenant/backups",
        summary="Listar Cópias de Segurança do Tenant",
        description="Devolve o histórico de backups do tenant ativo, do mais recente para o mais antigo.",
    )
    async def list_tenant_backups(
        request: Request,
        limit: int = 50,
        offset: int = 0,
        ctx: SecurityContext = Depends(require_permission("tenant:settings:manage")),
    ):
        app_state = get_app_state(request)
        return await app_state.backup_service.list_backups(ctx.tenant_id, limit, offset)

    @router.post(
        "/tenant/backups/check-due",
        summary="Verificar e Executar Backup Periódico se Devido",
        description="Verifica a periodicidade configurada da empresa e gera automaticamente o backup se estiver na hora programada.",
    )
    async def check_due_tenant_backup(
        request: Request,
        ctx: SecurityContext = Depends(require_permission("tenant:settings:manage")),
    ):
        app_state = get_app_state(request)
        await app_state.backup_service._backup_tenant_if_due(ctx.tenant_id)
        return await app_state.backup_service.get_schedule_status(ctx.tenant_id)

    @router.get(
        "/tenant/backups/{backup_id}/manifest",
        summary="Inspecionar Manifesto da Cópia de Segurança",
        description="Decifra e devolve o manifest.json (módulos, tabelas, contagens de registos e checksums SHA-256) da cópia de segurança.",
    )
    async def get_tenant_backup_manifest(
        backup_id: uuid.UUID,
        request: Request,
        ctx: SecurityContext = Depends(require_permission("tenant:settings:manage")),
    ):
        app_state = get_app_state(request)
        try:
            return await app_state.backup_service.get_backup_manifest(
                ctx.tenant_id, backup_id
            )
        except BackupNotFoundError as exc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
        except BackupNotReadyError as exc:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc))
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    @router.get(
        "/tenant/backups/{backup_id}/download",
        summary="Descarregar Cópia de Segurança",
        description="Descarrega o arquivo cifrado (.zip.enc) ou decifrado (.zip) de uma cópia de segurança concluída.",
    )
    async def download_tenant_backup(
        backup_id: uuid.UUID,
        request: Request,
        background_tasks: BackgroundTasks,
        decrypted: bool = False,
        ctx: SecurityContext = Depends(require_permission("tenant:settings:manage")),
    ):
        app_state = get_app_state(request)
        try:
            if decrypted:
                zip_path, temp_dir, _ = await app_state.backup_service.download_decrypted_zip(
                    ctx.tenant_id, backup_id
                )
                background_tasks.add_task(shutil.rmtree, temp_dir, True)
                return FileResponse(
                    path=zip_path,
                    media_type="application/zip",
                    filename=f"kudiba-backup-{backup_id}.zip",
                )
            file_path, record = await app_state.backup_service.download_path(
                ctx.tenant_id, backup_id
            )
        except BackupNotFoundError as exc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
        except BackupNotReadyError as exc:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc))
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
        return FileResponse(
            path=file_path,
            media_type="application/octet-stream",
            filename=record.get("file_name") or f"{backup_id}.zip.enc",
        )

    @router.post(
        "/tenant/backups/{backup_id}/restore",
        summary="Validar ou Restaurar Cópia de Segurança",
        description="Valida checksums SHA-256 e restaura os dados do backup para as bases de dados dos módulos do tenant.",
    )
    async def restore_tenant_backup(
        backup_id: uuid.UUID,
        request: Request,
        req: Optional[RestoreBackupHttpRequest] = None,
        ctx: SecurityContext = Depends(require_permission("tenant:settings:manage")),
    ):
        app_state = get_app_state(request)
        dry_run = bool(req.dry_run) if req else False
        try:
            return await app_state.backup_service.restore_backup(
                tenant_id=ctx.tenant_id,
                backup_id=backup_id,
                requested_by=ctx.user_id,
                dry_run=dry_run,
            )
        except BackupNotFoundError as exc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
        except BackupNotReadyError as exc:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc))
        except BackupRestoreValidationError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
        except Exception:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Falha ao restaurar cópia de segurança.",
            )

    @router.post(
        "/tenant/backups/restore-file",
        summary="Validar ou Restaurar Cópia de Segurança a partir de Ficheiro",
        description="Aceita um pacote .zip.enc ou .zip em Base64, valida a integridade SHA-256 e restaura os dados do tenant ativo.",
    )
    async def restore_tenant_backup_from_file(
        req: RestoreBackupFileHttpRequest,
        request: Request,
        ctx: SecurityContext = Depends(require_permission("tenant:settings:manage")),
    ):
        app_state = get_app_state(request)
        try:
            payload_b64 = req.file_base64.split(",", 1)[-1].strip()
            raw_bytes = base64.b64decode(payload_b64, validate=False)
        except Exception:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Ficheiro Base64 inválido.",
            )
        try:
            return await app_state.backup_service.restore_from_archive_bytes(
                tenant_id=ctx.tenant_id,
                raw_bytes=raw_bytes,
                requested_by=ctx.user_id,
                dry_run=req.dry_run,
                allow_cross_tenant=False,
            )
        except BackupTooLargeError as exc:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail=str(exc)
            )
        except BackupRestoreValidationError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
        except Exception:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Falha ao restaurar ficheiro de cópia de segurança.",
            )

    @router.delete(
        "/tenant/backups/{backup_id}",
        status_code=status.HTTP_204_NO_CONTENT,
        summary="Eliminar Cópia de Segurança",
        description="Remove o registo e o arquivo cifrado de uma cópia de segurança do tenant.",
    )
    async def delete_tenant_backup(
        backup_id: uuid.UUID,
        request: Request,
        ctx: SecurityContext = Depends(require_permission("tenant:settings:manage")),
    ):
        app_state = get_app_state(request)
        try:
            await app_state.backup_service.delete_backup(ctx.tenant_id, backup_id)
        except BackupNotFoundError as exc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))

    # =========================================================================
    # ADMINISTRAÇÃO DE BACKUPS MULTI-EMPRESA (SYSADMIN / BACKOFFICE)
    # =========================================================================

    @router.get(
        "/admin/backups",
        summary="Listar Cópias de Segurança de Todas as Empresas (Backoffice)",
        description="Lista o histórico global de backups lógicos ou filtrado por empresa para administradores da plataforma.",
    )
    async def admin_list_all_backups(
        request: Request,
        tenant_id: Optional[uuid.UUID] = None,
        limit: int = 50,
        offset: int = 0,
        ctx: SecurityContext = Depends(get_security_context),
    ):
        await _ensure_platform_admin(request, ctx)
        app_state = get_app_state(request)
        return await app_state.backup_service.list_all_backups(tenant_id, limit, offset)

    @router.post(
        "/admin/backups/run-scheduled",
        summary="Executar Ciclo de Backups Agendados Agora (Backoffice)",
        description="Dispara imediatamente a verificação de retenção e geração de backups diários para todos os tenants ativos.",
    )
    async def admin_run_scheduled_backups(
        request: Request,
        ctx: SecurityContext = Depends(get_security_context),
    ):
        await _ensure_platform_admin(request, ctx)
        app_state = get_app_state(request)
        await app_state.backup_service.run_scheduled_backups()
        return {"success": True, "message": "Ciclo de backups agendados concluído com sucesso."}

    @router.get(
        "/admin/tenants/{target_tenant_id}/backups",
        summary="Listar Cópias de Segurança de uma Empresa (Backoffice)",
    )
    async def admin_list_tenant_backups(
        target_tenant_id: uuid.UUID,
        request: Request,
        limit: int = 50,
        offset: int = 0,
        ctx: SecurityContext = Depends(get_security_context),
    ):
        await _ensure_platform_admin(request, ctx)
        app_state = get_app_state(request)
        return await app_state.backup_service.list_backups(target_tenant_id, limit, offset)

    @router.post(
        "/admin/tenants/{target_tenant_id}/backups",
        status_code=status.HTTP_201_CREATED,
        summary="Gerar Cópia de Segurança para uma Empresa (Backoffice)",
    )
    async def admin_create_tenant_backup(
        target_tenant_id: uuid.UUID,
        request: Request,
        ctx: SecurityContext = Depends(get_security_context),
    ):
        await _ensure_platform_admin(request, ctx)
        app_state = get_app_state(request)
        try:
            return await app_state.backup_service.create_backup(
                tenant_id=target_tenant_id,
                requested_by=ctx.user_id,
                trigger="MANUAL",
            )
        except BackupNotFoundError as exc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
        except BackupTooLargeError as exc:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail=str(exc)
            )
        except Exception:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Falha ao gerar a cópia de segurança.",
            )

    @router.get(
        "/admin/tenants/{target_tenant_id}/backups/{backup_id}/manifest",
        summary="Inspecionar Manifesto de Backup de uma Empresa (Backoffice)",
    )
    async def admin_get_tenant_backup_manifest(
        target_tenant_id: uuid.UUID,
        backup_id: uuid.UUID,
        request: Request,
        ctx: SecurityContext = Depends(get_security_context),
    ):
        await _ensure_platform_admin(request, ctx)
        app_state = get_app_state(request)
        try:
            return await app_state.backup_service.get_backup_manifest(
                target_tenant_id, backup_id
            )
        except BackupNotFoundError as exc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
        except BackupNotReadyError as exc:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc))
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    @router.get(
        "/admin/tenants/{target_tenant_id}/backups/{backup_id}/download",
        summary="Descarregar Backup de uma Empresa (Backoffice)",
    )
    async def admin_download_tenant_backup(
        target_tenant_id: uuid.UUID,
        backup_id: uuid.UUID,
        request: Request,
        background_tasks: BackgroundTasks,
        decrypted: bool = False,
        ctx: SecurityContext = Depends(get_security_context),
    ):
        await _ensure_platform_admin(request, ctx)
        app_state = get_app_state(request)
        try:
            if decrypted:
                zip_path, temp_dir, _ = await app_state.backup_service.download_decrypted_zip(
                    target_tenant_id, backup_id
                )
                background_tasks.add_task(shutil.rmtree, temp_dir, True)
                return FileResponse(
                    path=zip_path,
                    media_type="application/zip",
                    filename=f"kudiba-backup-{backup_id}.zip",
                )
            file_path, record = await app_state.backup_service.download_path(
                target_tenant_id, backup_id
            )
        except BackupNotFoundError as exc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
        except BackupNotReadyError as exc:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc))
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
        return FileResponse(
            path=file_path,
            media_type="application/octet-stream",
            filename=record.get("file_name") or f"{backup_id}.zip.enc",
        )

    @router.post(
        "/admin/tenants/{target_tenant_id}/backups/{backup_id}/restore",
        summary="Validar ou Restaurar Backup de uma Empresa (Backoffice)",
    )
    async def admin_restore_tenant_backup(
        target_tenant_id: uuid.UUID,
        backup_id: uuid.UUID,
        request: Request,
        req: Optional[RestoreBackupHttpRequest] = None,
        ctx: SecurityContext = Depends(get_security_context),
    ):
        await _ensure_platform_admin(request, ctx)
        app_state = get_app_state(request)
        dry_run = bool(req.dry_run) if req else False
        try:
            return await app_state.backup_service.restore_backup(
                tenant_id=target_tenant_id,
                backup_id=backup_id,
                requested_by=ctx.user_id,
                dry_run=dry_run,
                allow_cross_tenant=True,
            )
        except BackupNotFoundError as exc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
        except BackupNotReadyError as exc:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc))
        except BackupRestoreValidationError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
        except Exception:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Falha ao restaurar cópia de segurança.",
            )

    @router.delete(
        "/admin/tenants/{target_tenant_id}/backups/{backup_id}",
        status_code=status.HTTP_204_NO_CONTENT,
        summary="Eliminar Backup de uma Empresa (Backoffice)",
    )
    async def admin_delete_tenant_backup(
        target_tenant_id: uuid.UUID,
        backup_id: uuid.UUID,
        request: Request,
        ctx: SecurityContext = Depends(get_security_context),
    ):
        await _ensure_platform_admin(request, ctx)
        app_state = get_app_state(request)
        try:
            await app_state.backup_service.delete_backup(target_tenant_id, backup_id)
        except BackupNotFoundError as exc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))

    return router
