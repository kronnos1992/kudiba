#!/usr/bin/env python3
import argparse
import base64
import concurrent.futures
import hashlib
import hmac
import json
import os
import statistics
import sys
import time
import urllib.error
import urllib.request
import uuid
from typing import Any, Dict, List, Optional, Tuple


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def mint_dev_jwt(secret: str, user_id: str, tenant_id: str) -> str:
    now = int(time.time())
    header = _b64url(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode())
    payload = _b64url(
        json.dumps(
            {
                "sub": user_id,
                "user_id": user_id,
                "tenant_id": tenant_id,
                "roles": ["ADMIN", "SYSADMIN"],
                "permissions": ["users:manage", "invoices:read", "invoices:create"],
                "jti": str(uuid.uuid4()),
                "iat": now,
                "exp": now + 600,
            },
            separators=(",", ":"),
        ).encode()
    )
    signing_input = f"{header}.{payload}".encode("ascii")
    sig = _b64url(hmac.new(secret.encode("utf-8"), signing_input, hashlib.sha256).digest())
    return f"{header}.{payload}.{sig}"


def http_request(
    url: str,
    method: str = "GET",
    headers: Optional[Dict[str, str]] = None,
    payload: Optional[Dict[str, Any]] = None,
    timeout: float = 15.0,
) -> Tuple[int, Dict[str, str], bytes, float]:
    req_headers = dict(headers or {})
    data = None
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        req_headers.setdefault("Content-Type", "application/json")
    req = urllib.request.Request(url, data=data, headers=req_headers, method=method)
    started = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = resp.read()
            resp_headers = {k.lower(): v for k, v in resp.headers.items()}
            set_cookies = resp.headers.get_all("Set-Cookie") or []
            if set_cookies:
                resp_headers["set-cookie"] = " ; ".join(set_cookies)
            return resp.status, resp_headers, body, (time.perf_counter() - started) * 1000.0
    except urllib.error.HTTPError as exc:
        body = exc.read()
        resp_headers = {k.lower(): v for k, v in exc.headers.items()}
        return exc.code, resp_headers, body, (time.perf_counter() - started) * 1000.0


def percentile(values: List[float], p: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    idx = min(len(ordered) - 1, max(0, int(round((p / 100.0) * (len(ordered) - 1)))))
    return ordered[idx]


def run_load_burst(
    url: str,
    headers: Dict[str, str],
    total_requests: int,
    concurrency: int,
) -> Dict[str, Any]:
    latencies: List[float] = []
    statuses: Dict[int, int] = {}
    errors: List[str] = []

    def worker(_: int) -> None:
        try:
            code, _, _, ms = http_request(url, headers=headers, timeout=15.0)
            latencies.append(ms)
            statuses[code] = statuses.get(code, 0) + 1
        except Exception as exc:
            errors.append(str(exc))

    started = time.perf_counter()
    with concurrent.futures.ThreadPoolExecutor(max_workers=concurrency) as pool:
        list(pool.map(worker, range(total_requests)))
    elapsed = max(0.001, time.perf_counter() - started)

    server_errors = sum(cnt for code, cnt in statuses.items() if code >= 500) + len(errors)
    return {
        "total": total_requests,
        "concurrency": concurrency,
        "elapsed_s": round(elapsed, 3),
        "rps": round(total_requests / elapsed, 1),
        "statuses": statuses,
        "server_errors": server_errors,
        "p50_ms": round(percentile(latencies, 50), 1),
        "p95_ms": round(percentile(latencies, 95), 1),
        "p99_ms": round(percentile(latencies, 99), 1),
        "mean_ms": round(statistics.mean(latencies), 1) if latencies else 0.0,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Kudiba ERP — Pre-Production Security, Smoke & Load Suite")
    parser.add_argument("--gateway-url", default=os.environ.get("GATEWAY_URL", "http://127.0.0.1:8080"))
    parser.add_argument("--email", default=os.environ.get("KUDIBA_TEST_EMAIL", ""))
    parser.add_argument("--password", default=os.environ.get("KUDIBA_TEST_PASSWORD", ""))
    parser.add_argument("--token", default=os.environ.get("KUDIBA_TEST_TOKEN", ""))
    parser.add_argument("--tenant-id", default=os.environ.get("TENANT_ID", "a0000000-0000-0000-0000-000000000001"))
    parser.add_argument("--dev-user-id", default=os.environ.get("KUDIBA_DEV_USER_ID", ""))
    parser.add_argument("--requests", type=int, default=40)
    parser.add_argument("--concurrency", type=int, default=8)
    parser.add_argument("--max-p95-ms", type=float, default=1500.0)
    args = parser.parse_args()

    base = args.gateway_url.rstrip("/")
    failures: List[str] = []

    def check(name: str, condition: bool, detail: str = "") -> None:
        tag = "PASS" if condition else "FAIL"
        print(f"[{tag}] {name}" + (f" — {detail}" if detail else ""))
        if not condition:
            failures.append(f"{name}: {detail}")

    print(f"=== Kudiba ERP Pre-Production Smoke & Load ({base}) ===")

    code, headers, _, ms = http_request(f"{base}/health")
    check("Gateway /health", code == 200, f"HTTP {code} ({ms:.1f}ms)")
    check(
        "Gateway security headers",
        headers.get("x-content-type-options") == "nosniff"
        and headers.get("x-frame-options") == "DENY"
        and "strict-origin-when-cross-origin" in headers.get("referrer-policy", ""),
        f"xcto={headers.get('x-content-type-options')} xfo={headers.get('x-frame-options')}",
    )

    code_unauth, headers_unauth, _, _ = http_request(
        f"{base}/api/v1/auth/me",
        headers={
            "X-Resolved-User-ID": "00000000-0000-0000-0000-000000000001",
            "X-Resolved-Roles": "SYSADMIN",
        },
    )
    check(
        "Ingress sanitization blocks forged X-Resolved-* headers",
        code_unauth == 401,
        f"HTTP {code_unauth}",
    )
    check(
        "Sensitive /api/* emits Cache-Control: no-store",
        "no-store" in headers_unauth.get("cache-control", ""),
        f"cache-control={headers_unauth.get('cache-control')}",
    )

    code_svc_unauth, _, _, _ = http_request(f"{base}/health/services")
    check("Unauthenticated /health/services rejected", code_svc_unauth == 401, f"HTTP {code_svc_unauth}")

    token: Optional[str] = args.token.strip() or None
    tenant_id: Optional[str] = args.tenant_id.strip() or None

    if args.email and args.password:
        code_login, login_headers, login_body, login_ms = http_request(
            f"{base}/api/v1/auth/login",
            method="POST",
            payload={"email": args.email, "password": args.password},
        )
        if code_login == 200:
            data = json.loads(login_body.decode("utf-8"))
            token = data.get("access_token")
            tenant_id = (data.get("active_tenant") or {}).get("id") or tenant_id
        check("Authenticated login via Gateway", code_login == 200 and bool(token), f"HTTP {code_login} ({login_ms:.1f}ms)")

        set_cookie = login_headers.get("set-cookie", "")
        check(
            "Login sets HttpOnly SameSite=Strict refresh cookie",
            "refresh_token=" in set_cookie and "httponly" in set_cookie.lower() and "samesite=strict" in set_cookie.lower(),
            set_cookie[:120] if set_cookie else "missing Set-Cookie",
        )
    elif not token and args.dev_user_id:
        jwt_secret = os.environ.get("JWT_SECRET", "kudiba_jwt_secret_development_key_change_in_production_2026")
        token = mint_dev_jwt(jwt_secret, args.dev_user_id, tenant_id or "a0000000-0000-0000-0000-000000000001")
        print(f"[INFO] Usando JWT de desenvolvimento para user_id={args.dev_user_id}")

    if token:
        auth_headers = {"Authorization": f"Bearer {token}"}
        if tenant_id:
            auth_headers["X-Tenant-ID"] = tenant_id

        code_mfa, _, body_mfa, _ = http_request(f"{base}/api/v1/auth/mfa/status", headers=auth_headers)
        check("MFA status endpoint (/mfa/status)", code_mfa == 200, f"HTTP {code_mfa}")

        code_priv, _, body_priv, _ = http_request(f"{base}/api/v1/auth/privacy/my-data", headers=auth_headers)
        priv_ok = code_priv == 200 and "22/11" in body_priv.decode("utf-8", errors="ignore")
        check("Lei 22/11 portability endpoint (/privacy/my-data)", priv_ok, f"HTTP {code_priv}")

        code_svc, _, _, _ = http_request(f"{base}/health/services", headers=auth_headers)
        check("Authenticated /health/services", code_svc in (200, 503), f"HTTP {code_svc}")

        print(f"\n--- Load Burst: {args.requests} reqs @ {args.concurrency} workers (/api/v1/fiscal/series) ---")
        burst = run_load_burst(
            f"{base}/api/v1/fiscal/series",
            headers=auth_headers,
            total_requests=args.requests,
            concurrency=args.concurrency,
        )
        print(json.dumps(burst, indent=2))
        check(
            "Load burst zero 5xx errors",
            burst["server_errors"] == 0,
            f"server_errors={burst['server_errors']} statuses={burst['statuses']}",
        )
        check(
            f"Load burst p95 latency <= {args.max_p95_ms}ms",
            burst["p95_ms"] <= args.max_p95_ms,
            f"p50={burst['p50_ms']}ms p95={burst['p95_ms']}ms p99={burst['p99_ms']}ms ({burst['rps']} req/s)",
        )

    print("\n=== Summary ===")
    if failures:
        print(f"FAILED ({len(failures)} checks):")
        for item in failures:
            print(f"  - {item}")
        return 1
    print("ALL PRE-PRODUCTION SECURITY, SMOKE & LOAD CHECKS PASSED.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
