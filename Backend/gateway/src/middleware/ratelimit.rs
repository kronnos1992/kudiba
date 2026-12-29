use axum::{
    extract::{ConnectInfo, Request, State},
    http::{HeaderValue, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
};
use chrono::Utc;
use std::net::SocketAddr;
use uuid::Uuid;

use crate::config::resolve_client_ip;
use crate::errors::ProblemDetail;
use crate::server::AppState;

const SLIDING_WINDOW_LUA: &str = r#"
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local req_id = ARGV[4]
local clearBefore = now - window

redis.call('ZREMRANGEBYSCORE', key, 0, clearBefore)
local currentRequests = redis.call('ZCARD', key)

if currentRequests < limit then
    redis.call('ZADD', key, now, now .. ':' .. req_id)
    redis.call('EXPIRE', key, window)
    return {1, limit - currentRequests - 1}
else
    return {0, 0}
end
"#;

fn rate_limit_unavailable_response(path: String) -> Response {
    ProblemDetail::new(
        "https://api.kudiba.ao/errors/rate-limit-unavailable",
        "Protecção de Taxa de Requisições Indisponível",
        StatusCode::SERVICE_UNAVAILABLE,
        "O serviço de rate limiting não está disponível e a operação foi bloqueada para preservar a segurança e a estabilidade do gateway.",
        path,
        "RATE_LIMIT_UNAVAILABLE",
    )
    .into_response()
}

pub async fn rate_limit_middleware(
    State(state): State<AppState>,
    req: Request,
    next: Next,
) -> Response {
    let path = req.uri().path().to_string();

    if is_probe(&path) {
        return next.run(req).await;
    }

    let is_authenticated = req
        .headers()
        .get("X-Resolved-User-ID")
        .and_then(|v| v.to_str().ok())
        .map(|v| !v.trim().is_empty())
        .unwrap_or(false);
    let tenant_scope = if is_authenticated {
        req.headers()
            .get("X-Resolved-Tenant-ID")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("anonymous")
    } else {
        "unauthenticated"
    };

    let peer_ip = req
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .map(|ConnectInfo(address)| address.ip());
    let client_ip = resolve_client_ip(req.headers(), peer_ip, &state.config.trusted_proxies)
        .unwrap_or_else(|| "unknown".to_string());

    let (limit, window_sec) = get_rate_limit_policy(&path);
    let key = format!(
        "ratelimit:{}:{}:{}",
        tenant_scope,
        client_ip,
        sanitize_path(&path)
    );
    let now_unix = Utc::now().timestamp();
    let req_id = Uuid::new_v4().to_string();

    // Reutiliza a conexão multiplexada do Redis do AppState
    let mut redis_conn = match state.get_redis_conn().await {
        Some(conn) => conn,
        None => {
            tracing::error!(path = %path, "Rate limiting indisponível: sem conexão ao Redis");
            return rate_limit_unavailable_response(path);
        }
    };

    let script = redis::Script::new(SLIDING_WINDOW_LUA);
    let mut result: Result<(i64, i64), redis::RedisError> = script
        .key(&key)
        .arg(now_unix)
        .arg(window_sec)
        .arg(limit)
        .arg(&req_id)
        .invoke_async(&mut redis_conn)
        .await;

    // O primeiro comando após uma quebra falha enquanto o ConnectionManager
    // reconecta; repetir uma vez aguarda essa reconexão em vez de devolver 503.
    if let Err(err) = &result {
        if is_transient_redis_error(err) {
            tracing::warn!(
                error = %err,
                path = %path,
                "Falha transitória de ligação ao Redis no rate limiting; a repetir uma vez"
            );
            result = script
                .key(&key)
                .arg(now_unix)
                .arg(window_sec)
                .arg(limit)
                .arg(&req_id)
                .invoke_async(&mut redis_conn)
                .await;
        }
    }

    match result {
        Ok((allowed, remaining)) => {
            if allowed == 1 {
                let mut response = next.run(req).await;
                response
                    .headers_mut()
                    .insert("X-RateLimit-Limit", HeaderValue::from(limit));
                response
                    .headers_mut()
                    .insert("X-RateLimit-Remaining", HeaderValue::from(remaining));
                response.headers_mut().insert(
                    "X-RateLimit-Reset",
                    HeaderValue::from(now_unix + window_sec),
                );
                response
            } else {
                let mut problem_resp = ProblemDetail::new(
                    "https://api.kudiba.ao/errors/rate-limit-exceeded",
                    "Cota de Requisições Ultrapassada",
                    StatusCode::TOO_MANY_REQUESTS,
                    format!("O limite de {} requisições por {} segundos para este recurso foi excedido.", limit, window_sec),
                    path,
                    "RATE_LIMIT_EXCEEDED",
                ).into_response();

                problem_resp
                    .headers_mut()
                    .insert("Retry-After", HeaderValue::from(window_sec));
                problem_resp
            }
        }
        Err(err) => {
            tracing::error!(
                error = %err,
                path = %path,
                "Rate limiting indisponível: falha no Redis após nova tentativa"
            );
            rate_limit_unavailable_response(path)
        }
    }
}

fn is_transient_redis_error(err: &redis::RedisError) -> bool {
    err.is_io_error() || err.kind() == redis::ErrorKind::BusyLoadingError
}

fn is_login_or_refresh_path(path: &str) -> bool {
    path.contains("/auth/login") || path.contains("/auth/refresh")
}

fn get_rate_limit_policy(path: &str) -> (i64, i64) {
    if is_login_or_refresh_path(path) {
        (30, 60) // 30 req/min para login e refresh (protecção contra brute-force)
    } else if path.contains("/fiscal") || path.contains("/invoices") {
        (120, 60) // 120 emissões/min por tenant
    } else if path.contains("/sync") {
        (60, 60) // 60 syncs/min
    } else {
        (600, 60) // 600 req/min geral
    }
}

fn sanitize_path(path: &str) -> &'static str {
    if is_login_or_refresh_path(path) {
        "auth_login"
    } else if path.contains("/auth") {
        "auth_api"
    } else if path.contains("/fiscal") || path.contains("/invoices") {
        "fiscal"
    } else if path.contains("/sync") {
        "sync"
    } else {
        "general"
    }
}

#[cfg(test)]
fn is_auth_path(path: &str) -> bool {
    is_login_or_refresh_path(path)
}

fn is_probe(path: &str) -> bool {
    matches!(
        path.trim_end_matches('/'),
        "/health" | "/ready" | "/metrics"
    )
}

#[cfg(test)]
mod tests {
    use super::{is_auth_path, is_probe, is_transient_redis_error};

    #[test]
    fn auth_routes_are_not_exempt_from_rate_limiting() {
        assert!(!is_probe("/auth/login"));
        assert!(!is_probe("/api/v1/auth/refresh"));
    }

    #[test]
    fn health_probes_remain_exempt_from_rate_limiting() {
        assert!(is_probe("/health"));
        assert!(is_probe("/ready/"));
        assert!(is_probe("/metrics"));
    }

    #[test]
    fn auth_paths_use_fail_closed_rate_limit_policy() {
        assert!(is_auth_path("/auth/login"));
        assert!(is_auth_path("/api/v1/auth/refresh"));
        assert!(!is_auth_path("/api/v1/invoices"));
    }

    #[test]
    fn io_errors_are_retryable() {
        let err = redis::RedisError::from(std::io::Error::new(
            std::io::ErrorKind::ConnectionReset,
            "connection reset by peer",
        ));
        assert!(is_transient_redis_error(&err));
    }

    #[test]
    fn server_errors_are_not_retryable() {
        let err = redis::RedisError::from((redis::ErrorKind::TypeError, "wrong type"));
        assert!(!is_transient_redis_error(&err));
    }
}
