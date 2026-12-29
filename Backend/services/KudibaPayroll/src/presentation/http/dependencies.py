import hashlib
import hmac
import time
from uuid import UUID

from fastapi import Header, HTTPException, Request, status

from src.config import get_settings

MAX_SIGNATURE_AGE_SECS = 300
MAX_SIGNATURE_BODY_BYTES = 10 * 1024 * 1024


IDENTITY_HEADERS = (
    b"x-resolved-tenant-id",
    b"x-resolved-user-id",
    b"x-resolved-roles",
    b"x-resolved-branch-id",
)


def extract_identity_binding(raw_headers) -> tuple[str | None, bool]:
    values = []
    for target in IDENTITY_HEADERS:
        matches = [v.decode("latin-1").strip() for k, v in raw_headers if k.lower() == target]
        if len(matches) > 1:
            return None, True
        values.append(matches[0] if matches else "")
    if not any(values):
        return None, False
    return "|".join(values), False


def canonical_request(
    timestamp: str,
    method: str,
    raw_path: bytes,
    query_string: bytes,
    body: bytes,
    identity: str | None = None,
) -> str:
    path = bytes(raw_path).split(b"?", 1)[0].decode("latin-1")
    query = bytes(query_string).decode("latin-1")
    digest = hashlib.sha256(body).hexdigest()
    base = f"{timestamp}:{method}:{path}:{query}:{digest}"
    return f"{base}:{identity}" if identity else base


async def verify_internal_gateway_signature(
    request: Request,
    x_gateway_signature: str | None = Header(None, alias="X-Gateway-Signature"),
    x_gateway_timestamp: str | None = Header(None, alias="X-Gateway-Timestamp"),
) -> None:
    settings = get_settings()
    if not settings.enforce_gateway_signature and not x_gateway_signature:
        return

    raw_headers = request.scope.get("headers", [])
    for name in (b"x-gateway-signature", b"x-gateway-timestamp"):
        if sum(1 for header_name, _ in raw_headers if header_name.lower() == name) > 1:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Assinatura perimétrica do Gateway duplicada.",
            )

    identity, duplicated = extract_identity_binding(raw_headers)
    if duplicated:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Cabeçalhos de identidade perimétricos duplicados.",
        )

    if not x_gateway_signature or not x_gateway_timestamp:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Assinatura perimétrica do Gateway ausente.",
        )

    try:
        ts = int(x_gateway_timestamp)
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Timestamp perimétrico do Gateway inválido.",
        )

    if abs(int(time.time()) - ts) > MAX_SIGNATURE_AGE_SECS:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Timestamp perimétrico do Gateway expirado ou desincronizado.",
        )

    body = await request.body()
    if len(body) > MAX_SIGNATURE_BODY_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Corpo da requisição excede o limite para validação da assinatura.",
        )

    canonical = canonical_request(
        x_gateway_timestamp,
        request.method,
        request.scope.get("raw_path") or request.url.path.encode("latin-1"),
        request.scope.get("query_string", b""),
        body,
        identity,
    )
    expected = hmac.new(
        settings.internal_gateway_secret.encode("utf-8"),
        canonical.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()

    if not hmac.compare_digest(x_gateway_signature, expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Assinatura perimétrica do Gateway inválida.",
        )


PAYROLL_READ_ROLES = frozenset(
    {
        "ADMIN",
        "ADMINISTRADOR",
        "SYSADMIN",
        "SUPER_ADMIN",
        "GESTOR_RH",
        "GESTOR",
        "CONTABILISTA",
        "AUDITOR",
    }
)
PAYROLL_WRITE_ROLES = frozenset(
    {"ADMIN", "ADMINISTRADOR", "SYSADMIN", "SUPER_ADMIN", "GESTOR_RH", "GESTOR"}
)


def _extract_roles(raw_roles: str | None) -> set[str]:
    if not raw_roles:
        return set()
    return {role.strip().upper() for role in raw_roles.split(",") if role.strip()}


async def get_current_tenant_id(
    request: Request,
    x_resolved_tenant_id: str | None = Header(None, alias="X-Resolved-Tenant-ID"),
    x_tenant_id: str | None = Header(None, alias="X-Tenant-ID"),
    x_resolved_roles: str | None = Header(None, alias="X-Resolved-Roles"),
    x_gateway_signature: str | None = Header(None, alias="X-Gateway-Signature"),
    x_gateway_timestamp: str | None = Header(None, alias="X-Gateway-Timestamp"),
) -> UUID:
    await verify_internal_gateway_signature(
        request, x_gateway_signature, x_gateway_timestamp
    )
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
        PAYROLL_READ_ROLES
        if request.method in ("GET", "HEAD", "OPTIONS")
        else PAYROLL_WRITE_ROLES
    )
    if not (roles & required):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Permissões insuficientes para aceder ao módulo de recursos humanos e folha salarial.",
        )
    return tenant_id


def get_app_state(request: Request):
    return request.app.state.app_state
