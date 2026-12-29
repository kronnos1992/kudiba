import ipaddress
import re
import socket
from urllib.parse import urlparse

from src.domain.error import ValidationError

ALLOWED_HTTP_METHODS = frozenset({"GET", "POST"})
BLOCKED_HOSTNAMES = frozenset({"localhost", "metadata.google.internal"})
BLOCKED_SUFFIXES = (".localhost", ".local", ".internal", ".home.arpa")
CGNAT_NET = ipaddress.ip_network("100.64.0.0/10")

ALLOWED_ROUTING_KEYS = frozenset(
    {
        "payroll.event.attendance.recorded",
        "kudiba.inventory.catalog_sync",
        "kudiba.invoicing.order_imported",
        "kudiba.core.customer_sync",
    }
)
EXTERNAL_ROUTING_KEY_PATTERN = re.compile(r"^integrations\.external\.[a-z0-9_.-]{1,80}$")


def _assert_public_ip(ip_obj: ipaddress.IPv4Address | ipaddress.IPv6Address) -> None:
    if isinstance(ip_obj, ipaddress.IPv6Address) and ip_obj.ipv4_mapped is not None:
        ip_obj = ip_obj.ipv4_mapped
    if not ip_obj.is_global or (
        isinstance(ip_obj, ipaddress.IPv4Address) and ip_obj in CGNAT_NET
    ):
        raise ValidationError(
            "O endereço de destino pertence a uma rede interna, privada ou reservada e foi bloqueado."
        )


def validate_external_url(url: str, resolve_dns: bool = False) -> str:
    parsed = urlparse((url or "").strip())
    if parsed.scheme.lower() != "https":
        raise ValidationError(
            "Apenas URLs externas HTTPS são permitidas no conector REST pull."
        )
    hostname = (parsed.hostname or "").strip().lower().rstrip(".")
    if not hostname:
        raise ValidationError("O 'source_url' deve conter um hostname válido.")
    if hostname in BLOCKED_HOSTNAMES or hostname.endswith(BLOCKED_SUFFIXES):
        raise ValidationError(
            "O hostname configurado não é permitido para integrações externas."
        )

    try:
        ip_literal = ipaddress.ip_address(hostname)
    except ValueError:
        ip_literal = None

    if ip_literal is not None:
        _assert_public_ip(ip_literal)
    elif resolve_dns:
        port = parsed.port or 443
        try:
            infos = socket.getaddrinfo(hostname, port, type=socket.SOCK_STREAM)
        except socket.gaierror as exc:
            raise ValidationError(
                f"Não foi possível resolver o hostname '{hostname}'."
            ) from exc
        if not infos:
            raise ValidationError(f"Hostname '{hostname}' sem endereços IP válidos.")
        for info in infos:
            sockaddr = info[4]
            ip_str = sockaddr[0]
            _assert_public_ip(ipaddress.ip_address(ip_str))

    return url.strip()


def validate_http_method(method: str | None) -> str:
    normalized = (method or "GET").strip().upper()
    if normalized not in ALLOWED_HTTP_METHODS:
        raise ValidationError(
            f"Método HTTP '{normalized}' não permitido. Utilize apenas GET ou POST."
        )
    return normalized


def validate_routing_key(routing_key: str) -> str:
    cleaned = (routing_key or "").strip()
    if cleaned in ALLOWED_ROUTING_KEYS or EXTERNAL_ROUTING_KEY_PATTERN.match(cleaned):
        return cleaned
    raise ValidationError(
        f"Routing key '{cleaned}' não autorizada. Utilize um evento canónico permitido ou o prefixo 'integrations.external.'."
    )
