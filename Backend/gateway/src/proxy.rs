use axum::{
    body::Body,
    extract::{ConnectInfo, Request, State},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use reqwest::Client;
use std::net::SocketAddr;
use uuid::Uuid;

use crate::config::{resolve_client_ip, TrustedProxyCidr};
use crate::errors::ProblemDetail;
use crate::server::AppState;
use kudiba_gateway_signature::compute_signature_with_headers;

/// Handler de Reverse Proxy para o Core API Server
///
/// O Core API (módulos comerciais) é opcional: quando não está configurado,
/// devolvemos 404 em vez de contactar um host inexistente.
pub async fn forward_to_core(State(state): State<AppState>, req: Request) -> Response {
    let Some(base_url) = state.config.core_api_url.as_deref() else {
        let instance_path = req
            .uri()
            .path_and_query()
            .map(|pq| pq.as_str().to_string())
            .unwrap_or_else(|| req.uri().path().to_string());
        return ProblemDetail::new(
            "https://api.kudiba.ao/errors/not-found",
            "Recurso Não Encontrado",
            StatusCode::NOT_FOUND,
            "O módulo Core API não está implantado neste ambiente e o recurso solicitado não corresponde a nenhum serviço disponível.",
            instance_path.as_str(),
            "CORE_API_NOT_CONFIGURED",
        )
        .into_response();
    };

    forward_request(
        &state.http_client,
        base_url,
        req,
        state.config.max_body_bytes,
        None,
        &state.config.internal_gateway_secret,
        &state.config.trusted_proxies,
    )
    .await
}

/// Handler de Reverse Proxy para o Serviço de Autenticação (KudibaAuth)
pub async fn forward_to_auth(State(state): State<AppState>, req: Request) -> Response {
    forward_request(
        &state.http_client,
        &state.config.auth_service_url,
        req,
        state.config.max_body_bytes,
        None,
        &state.config.internal_gateway_secret,
        &state.config.trusted_proxies,
    )
    .await
}

/// Handler dedicado ao OpenAPI do KudibaAuth (`/api-docs/openapi.json`),
/// exposto no perímetro para o Swagger UI agregar a documentação.
pub async fn forward_to_auth_openapi(State(state): State<AppState>, req: Request) -> Response {
    forward_request(
        &state.http_client,
        &state.config.auth_service_url,
        req,
        state.config.max_body_bytes,
        Some("/api-docs/openapi.json"),
        &state.config.internal_gateway_secret,
        &state.config.trusted_proxies,
    )
    .await
}

/// Handler de Reverse Proxy para o Fiscal Engine Service (AGT Criptografia & Séries)
pub async fn forward_to_fiscal(State(state): State<AppState>, req: Request) -> Response {
    forward_request(
        &state.http_client,
        &state.config.fiscal_engine_url,
        req,
        state.config.max_body_bytes,
        None,
        &state.config.internal_gateway_secret,
        &state.config.trusted_proxies,
    )
    .await
}

pub async fn forward_to_inventory(State(state): State<AppState>, req: Request) -> Response {
    forward_request(
        &state.http_client,
        &state.config.inventory_service_url,
        req,
        state.config.max_body_bytes,
        None,
        &state.config.internal_gateway_secret,
        &state.config.trusted_proxies,
    )
    .await
}

pub async fn forward_to_treasury(State(state): State<AppState>, req: Request) -> Response {
    forward_request(
        &state.http_client,
        &state.config.treasury_service_url,
        req,
        state.config.max_body_bytes,
        None,
        &state.config.internal_gateway_secret,
        &state.config.trusted_proxies,
    )
    .await
}

pub async fn forward_to_accounting(State(state): State<AppState>, req: Request) -> Response {
    forward_request(
        &state.http_client,
        &state.config.accounting_service_url,
        req,
        state.config.max_body_bytes,
        None,
        &state.config.internal_gateway_secret,
        &state.config.trusted_proxies,
    )
    .await
}

pub async fn forward_to_payroll(State(state): State<AppState>, req: Request) -> Response {
    forward_request(
        &state.http_client,
        &state.config.payroll_service_url,
        req,
        state.config.max_body_bytes,
        None,
        &state.config.internal_gateway_secret,
        &state.config.trusted_proxies,
    )
    .await
}

pub async fn forward_to_integrations(State(state): State<AppState>, req: Request) -> Response {
    forward_request(
        &state.http_client,
        &state.config.integrations_service_url,
        req,
        state.config.max_body_bytes,
        None,
        &state.config.internal_gateway_secret,
        &state.config.trusted_proxies,
    )
    .await
}

/// Handler de Reverse Proxy para o Backoffice B2B (KudibaBackoffice — Clientes & Licenças)
pub async fn forward_to_backoffice(State(state): State<AppState>, req: Request) -> Response {
    forward_request(
        &state.http_client,
        &state.config.backoffice_service_url,
        req,
        state.config.max_body_bytes,
        None,
        &state.config.internal_gateway_secret,
        &state.config.trusted_proxies,
    )
    .await
}

fn ensure_correlation_id(headers: &hyper::HeaderMap) -> String {
    headers
        .get("x-correlation-id")
        .and_then(|value| value.to_str().ok())
        .filter(|value| !value.trim().is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| Uuid::new_v4().to_string())
}

fn build_traceparent(correlation_id: &str) -> String {
    let trace_id = Uuid::parse_str(correlation_id)
        .ok()
        .filter(|id| id.as_u128() != 0)
        .map(|id| id.simple().to_string())
        .unwrap_or_else(|| Uuid::new_v4().simple().to_string());

    let span_id = Uuid::new_v4().simple().to_string();
    format!("00-{trace_id}-{}-01", &span_id[..16])
}

fn is_valid_traceparent(value: &str) -> bool {
    let parts: Vec<_> = value.split('-').collect();
    parts.len() == 4
        && parts[0] == "00"
        && parts[1].len() == 32
        && parts[1].bytes().all(|byte| byte.is_ascii_hexdigit())
        && parts[1].bytes().any(|byte| byte != b'0')
        && parts[2].len() == 16
        && parts[2].bytes().all(|byte| byte.is_ascii_hexdigit())
        && parts[2].bytes().any(|byte| byte != b'0')
        && parts[3].len() == 2
        && parts[3].bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn build_child_traceparent(parent: &str) -> String {
    let parts: Vec<_> = parent.split('-').collect();
    let span_id = Uuid::new_v4().simple().to_string();
    format!("00-{}-{}-{}", parts[1], &span_id[..16], parts[3])
}

async fn forward_request(
    client: &Client,
    base_url: &str,
    req: Request,
    max_body_bytes: usize,
    path_override: Option<&str>,
    internal_secret: &str,
    trusted_proxies: &[TrustedProxyCidr],
) -> Response {
    let peer_ip = req
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .map(|ConnectInfo(address)| address.ip());
    let client_ip = resolve_client_ip(req.headers(), peer_ip, trusted_proxies);
    let (parts, body) = req.into_parts();
    let instance_path = parts
        .uri
        .path_and_query()
        .map(|pq| pq.as_str().to_string())
        .unwrap_or_default();
    let path_and_query = path_override
        .map(|p| p.to_string())
        .unwrap_or_else(|| instance_path.clone());
    let base = base_url.trim_end_matches('/');
    let target_url = format!("{}{}", base, path_and_query);

    // Converte body axum para bytes respeitando o limite perimétrico de segurança
    let body_bytes = match axum::body::to_bytes(body, max_body_bytes).await {
        Ok(b) => b,
        Err(_) => {
            return ProblemDetail::new(
                "https://api.kudiba.ao/errors/bad-request",
                "Payload Inválido ou Excessivo",
                StatusCode::PAYLOAD_TOO_LARGE,
                "O tamanho da requisição excedeu o limite máximo perimétrico permitido.",
                instance_path.as_str(),
                "REQUEST_BODY_LIMIT_EXCEEDED",
            )
            .into_response();
        }
    };

    // Constrói requisição upstream
    let method = parts.method;
    let mut builder = client.request(method.clone(), &target_url);

    // Copia headers, filtrando hop-by-hop e os headers de assinatura (que são
    // sempre gerados de novo abaixo). Os headers X-Resolved-*/X-User-* injectados
    // pelos middlewares do gateway são preservados até ao microsserviço.
    for (k, v) in &parts.headers {
        if k != "x-gateway-signature"
            && k != "x-gateway-timestamp"
            && k != "x-gateway-origin"
            && k != "host"
            && k != "content-length"
            && k != "x-forwarded-for"
            && k != "x-real-ip"
            && k != "traceparent"
            && k != "x-correlation-id"
        {
            builder = builder.header(k.as_str(), v.as_bytes());
        }
    }
    if let Some(client_ip) = client_ip {
        builder = builder.header("X-Forwarded-For", client_ip);
    }
    builder = builder.header("X-Gateway-Origin", "perimeter");

    let correlation_id = ensure_correlation_id(&parts.headers);
    builder = builder.header("X-Correlation-ID", correlation_id.clone());

    // Contexto de rastreabilidade W3C (OpenTelemetry): reutiliza o traceparent
    // recebido ou gera um novo trace/span para a chamada ao microsserviço.
    let traceparent = parts
        .headers
        .get("traceparent")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|value| is_valid_traceparent(value))
        .map(build_child_traceparent)
        .unwrap_or_else(|| build_traceparent(&correlation_id));
    builder = builder.header("traceparent", traceparent);

    let timestamp = chrono::Utc::now().timestamp().to_string();
    let (upstream_path, upstream_query) = match path_override {
        Some(override_path) => override_path.split_once('?').unwrap_or((override_path, "")),
        None => (parts.uri.path(), parts.uri.query().unwrap_or("")),
    };
    let signature = compute_signature_with_headers(
        internal_secret,
        &timestamp,
        method.as_str(),
        upstream_path,
        upstream_query,
        &body_bytes,
        &parts.headers,
    );

    builder = builder
        .header("X-Gateway-Timestamp", timestamp)
        .header("X-Gateway-Signature", signature);

    if !body_bytes.is_empty() {
        builder = builder.body(body_bytes);
    }

    match builder.send().await {
        Ok(upstream_resp) => {
            let status = upstream_resp.status();
            let mut response_builder = Response::builder().status(status.as_u16());

            // Transfere cabeçalhos da resposta upstream, filtrando cabeçalhos hop-by-hop (RFC 9110 / RFC 7230)
            for (k, v) in upstream_resp.headers() {
                let name = k.as_str().to_ascii_lowercase();
                if name != "transfer-encoding"
                    && name != "connection"
                    && name != "keep-alive"
                    && name != "proxy-authenticate"
                    && name != "proxy-authorization"
                    && name != "te"
                    && name != "trailers"
                    && name != "upgrade"
                {
                    response_builder = response_builder.header(k.as_str(), v.as_bytes());
                }
            }

            match upstream_resp.bytes().await {
                Ok(bytes) => response_builder
                    .body(Body::from(bytes))
                    .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response()),
                Err(_) => ProblemDetail::new(
                    "https://api.kudiba.ao/errors/bad-gateway",
                    "Falha ao Receber Resposta do Upstream",
                    StatusCode::BAD_GATEWAY,
                    "O serviço interno retornou erro ao enviar o fluxo de dados.",
                    instance_path.as_str(),
                    "UPSTREAM_STREAM_ERROR",
                )
                .into_response(),
            }
        }
        Err(err) => {
            tracing::error!("Falha de conexão com upstream ({}): {:?}", target_url, err);
            ProblemDetail::new(
                "https://api.kudiba.ao/errors/bad-gateway",
                "Serviço Interno Indisponível",
                StatusCode::BAD_GATEWAY,
                "Não foi possível estabelecer comunicação com o microsserviço no cluster interno.",
                instance_path.as_str(),
                "UPSTREAM_COMMUNICATION_ERROR",
            )
            .into_response()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{
        build_child_traceparent, build_traceparent, ensure_correlation_id, forward_request,
        is_valid_traceparent,
    };
    use crate::middleware::{is_gateway_owned_header, sanitize_gateway_headers};
    use axum::{body::Body, extract::Request, routing::post, Json, Router};
    use hyper::{HeaderMap, StatusCode};
    use kudiba_gateway_signature::verify_signature;
    use reqwest::Client;
    use serde_json::{json, Value};
    use tokio::net::TcpListener;

    #[test]
    fn client_cannot_supply_gateway_owned_headers() {
        for name in [
            "X-Gateway-Signature",
            "x-gateway-timestamp",
            "X-Resolved-Roles",
            "X-User-ID",
            "X-Resolved-User-Email",
        ] {
            assert!(
                is_gateway_owned_header(name),
                "o cabeçalho {name} não pode ser aceite do cliente"
            );
        }
        assert!(!is_gateway_owned_header("authorization"));
        assert!(!is_gateway_owned_header("content-type"));
    }

    #[tokio::test]
    async fn resolved_headers_survive_forwarding_and_forged_copies_are_removed() {
        async fn echo(headers: HeaderMap) -> Json<Value> {
            Json(json!({
                "tenant": headers
                    .get("x-resolved-tenant-id")
                    .and_then(|value| value.to_str().ok())
                    .unwrap_or(""),
                "user": headers
                    .get("x-user-id")
                    .and_then(|value| value.to_str().ok())
                    .unwrap_or(""),
                "signature": headers
                    .get("x-gateway-signature")
                    .and_then(|value| value.to_str().ok())
                    .unwrap_or(""),
                "timestamp": headers
                    .get("x-gateway-timestamp")
                    .and_then(|value| value.to_str().ok())
                    .unwrap_or(""),
            }))
        }

        let upstream = Router::new().route("/forward", post(echo));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, upstream).await.unwrap();
        });

        let secret = "test-gateway-secret";
        let body: &[u8] = br#"{"amount":"1"}"#;
        let mut request = Request::builder()
            .method("POST")
            .uri("/forward")
            .header("x-resolved-tenant-id", "forged-tenant")
            .header("x-user-id", "forged-user")
            .header("x-gateway-signature", "forged-signature")
            .header("x-gateway-timestamp", "1")
            .body(Body::from(body))
            .unwrap();

        sanitize_gateway_headers(request.headers_mut());
        request
            .headers_mut()
            .insert("x-resolved-tenant-id", "generated-tenant".parse().unwrap());
        request
            .headers_mut()
            .insert("x-user-id", "generated-user".parse().unwrap());

        let response = forward_request(
            &Client::new(),
            &format!("http://{address}"),
            request,
            1024,
            None,
            secret,
            &[],
        )
        .await;
        assert_eq!(response.status(), StatusCode::OK);

        let bytes = axum::body::to_bytes(response.into_body(), 1024)
            .await
            .unwrap();
        let echoed: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(echoed["tenant"], "generated-tenant");
        assert_eq!(echoed["user"], "generated-user");
        assert_ne!(echoed["signature"], "forged-signature");

        let mut upstream_headers = HeaderMap::new();
        upstream_headers.insert("x-resolved-tenant-id", "generated-tenant".parse().unwrap());
        upstream_headers.insert(
            "x-gateway-timestamp",
            echoed["timestamp"].as_str().unwrap().parse().unwrap(),
        );
        upstream_headers.insert(
            "x-gateway-signature",
            echoed["signature"].as_str().unwrap().parse().unwrap(),
        );
        assert!(verify_signature(&upstream_headers, secret, "POST", "/forward", "", body).is_ok());

        upstream_headers.insert("x-resolved-tenant-id", "other-tenant".parse().unwrap());
        assert!(verify_signature(&upstream_headers, secret, "POST", "/forward", "", body).is_err());
    }

    #[tokio::test]
    async fn signature_uses_the_upstream_path_when_rewritten() {
        async fn echo(headers: HeaderMap) -> Json<Value> {
            Json(json!({
                "signature": headers
                    .get("x-gateway-signature")
                    .and_then(|value| value.to_str().ok())
                    .unwrap_or(""),
                "timestamp": headers
                    .get("x-gateway-timestamp")
                    .and_then(|value| value.to_str().ok())
                    .unwrap_or(""),
            }))
        }

        let upstream = Router::new().route("/rewritten", axum::routing::get(echo));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, upstream).await.unwrap();
        });

        let secret = "test-gateway-secret";
        let request = Request::builder()
            .method("GET")
            .uri("/perimeter-path")
            .body(Body::empty())
            .unwrap();
        let response = forward_request(
            &Client::new(),
            &format!("http://{address}"),
            request,
            1024,
            Some("/rewritten"),
            secret,
            &[],
        )
        .await;
        assert_eq!(response.status(), StatusCode::OK);

        let bytes = axum::body::to_bytes(response.into_body(), 1024)
            .await
            .unwrap();
        let echoed: Value = serde_json::from_slice(&bytes).unwrap();
        let mut headers = HeaderMap::new();
        headers.insert(
            "x-gateway-timestamp",
            echoed["timestamp"].as_str().unwrap().parse().unwrap(),
        );
        headers.insert(
            "x-gateway-signature",
            echoed["signature"].as_str().unwrap().parse().unwrap(),
        );
        assert!(verify_signature(&headers, secret, "GET", "/rewritten", "", b"").is_ok());
        assert!(verify_signature(&headers, secret, "GET", "/perimeter-path", "", b"").is_err());
    }

    #[test]
    fn regenerated_signature_is_bound_to_body_and_query() {
        let secret = "test-gateway-secret";
        let timestamp = chrono::Utc::now().timestamp().to_string();
        let body = br#"{"amount":"1"}"#;
        let signature = kudiba_gateway_signature::compute_signature(
            secret, &timestamp, "POST", "/forward", "limit=1", body,
        );
        let mut headers = HeaderMap::new();
        headers.insert("x-gateway-timestamp", timestamp.parse().unwrap());
        headers.insert("x-gateway-signature", signature.parse().unwrap());

        assert!(verify_signature(&headers, secret, "POST", "/forward", "limit=1", body).is_ok());
        assert!(verify_signature(
            &headers,
            secret,
            "POST",
            "/forward",
            "limit=1",
            br#"{"amount":"2"}"#
        )
        .is_err());
        assert!(verify_signature(&headers, secret, "POST", "/forward", "limit=2", body).is_err());
    }

    #[test]
    fn ensure_correlation_id_reuses_incoming_value() {
        let mut headers = HeaderMap::new();
        headers.insert("x-correlation-id", "corr-123".parse().unwrap());
        assert_eq!(ensure_correlation_id(&headers), "corr-123");
    }

    #[test]
    fn build_traceparent_uses_32_char_trace_id() {
        let traceparent = build_traceparent("550e8400-e29b-41d4-a716-446655440000");
        let parts: Vec<_> = traceparent.split('-').collect();
        assert_eq!(parts.len(), 4);
        assert_eq!(parts[0], "00");
        assert_eq!(parts[1].len(), 32);
        assert_eq!(parts[3], "01");
        assert!(is_valid_traceparent(&traceparent));
    }

    #[test]
    fn rejects_malformed_w3c_traceparent() {
        assert!(!is_valid_traceparent("corr-123"));
        assert!(!is_valid_traceparent(
            "00-00000000000000000000000000000000-1111111111111111-01"
        ));
    }

    #[test]
    fn child_traceparent_keeps_trace_and_flags_but_changes_span() {
        let parent = "00-550e8400e29b41d4a716446655440000-1111111111111111-03";
        let child = build_child_traceparent(parent);
        let parent_parts: Vec<_> = parent.split('-').collect();
        let child_parts: Vec<_> = child.split('-').collect();

        assert_eq!(child_parts[1], parent_parts[1]);
        assert_ne!(child_parts[2], parent_parts[2]);
        assert_eq!(child_parts[3], parent_parts[3]);
        assert!(is_valid_traceparent(&child));
    }
}
