from uuid import UUID
from fastapi import Header, HTTPException, Request, status

INTEGRATIONS_READ_ROLES = frozenset(
    {"ADMIN", "ADMINISTRADOR", "SYSADMIN", "SUPER_ADMIN", "GESTOR", "GESTOR_RH", "AUDITOR"}
)
INTEGRATIONS_WRITE_ROLES = frozenset(
    {"ADMIN", "ADMINISTRADOR", "SYSADMIN", "SUPER_ADMIN", "GESTOR"}
)


def _extract_roles(raw_roles: str | None) -> set[str]:
    if not raw_roles:
        return set()
    return {role.strip().upper() for role in raw_roles.split(",") if role.strip()}


def get_current_tenant_id(
    request: Request,
    x_resolved_tenant_id: str | None = Header(None, alias="X-Resolved-Tenant-ID"),
    x_tenant_id: str | None = Header(None, alias="X-Tenant-ID"),
    x_resolved_roles: str | None = Header(None, alias="X-Resolved-Roles"),
) -> UUID:
    raw_id = x_resolved_tenant_id or x_tenant_id
    if not raw_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Header 'X-Resolved-Tenant-ID' ou 'X-Tenant-ID' é obrigatório.",
        )
    try:
        tenant_id = UUID(raw_id)
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Identificador de organização (tenant_id) inválido.",
        )

    roles = _extract_roles(x_resolved_roles)
    required = (
        INTEGRATIONS_READ_ROLES
        if request.method in ("GET", "HEAD", "OPTIONS")
        else INTEGRATIONS_WRITE_ROLES
    )
    if not (roles & required):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Permissões insuficientes para aceder ao módulo de integrações.",
        )
    return tenant_id


def get_app_state(request: Request):
    return request.app.state.app_state
