use axum::{
    extract::{Request, State},
    http::{header, HeaderValue},
    middleware::Next,
    response::Response,
};

use crate::server::AppState;

pub async fn security_headers_middleware(
    State(state): State<AppState>,
    req: Request,
    next: Next,
) -> Response {
    let path = req.uri().path().to_string();
    let is_sensitive_api = path.starts_with("/api/") || path.starts_with("/auth/");
    let is_production = state.config.env.eq_ignore_ascii_case("production")
        || state.config.env.eq_ignore_ascii_case("prod");

    let mut response = next.run(req).await;
    apply_security_headers(response.headers_mut(), is_sensitive_api, is_production);
    response
}

pub fn apply_security_headers(
    headers: &mut axum::http::HeaderMap,
    is_sensitive_api: bool,
    is_production: bool,
) {
    headers
        .entry(header::X_CONTENT_TYPE_OPTIONS)
        .or_insert(HeaderValue::from_static("nosniff"));
    headers
        .entry(header::X_FRAME_OPTIONS)
        .or_insert(HeaderValue::from_static("DENY"));
    headers
        .entry(header::REFERRER_POLICY)
        .or_insert(HeaderValue::from_static("strict-origin-when-cross-origin"));
    headers
        .entry("permissions-policy")
        .or_insert(HeaderValue::from_static(
            "camera=(), microphone=(), geolocation=()",
        ));
    headers
        .entry("x-permitted-cross-domain-policies")
        .or_insert(HeaderValue::from_static("none"));

    if is_sensitive_api {
        headers
            .entry(header::CACHE_CONTROL)
            .or_insert(HeaderValue::from_static(
                "no-store, no-cache, must-revalidate",
            ));
        headers
            .entry(header::PRAGMA)
            .or_insert(HeaderValue::from_static("no-cache"));
    }

    if is_production {
        headers
            .entry(header::STRICT_TRANSPORT_SECURITY)
            .or_insert(HeaderValue::from_static(
                "max-age=31536000; includeSubDomains; preload",
            ));
    }
}

#[cfg(test)]
mod tests {
    use super::apply_security_headers;
    use axum::http::{header, HeaderMap};

    #[test]
    fn applies_baseline_and_no_store_headers_on_api_routes() {
        let mut headers = HeaderMap::new();
        apply_security_headers(&mut headers, true, true);

        assert_eq!(
            headers.get(header::X_CONTENT_TYPE_OPTIONS).unwrap(),
            "nosniff"
        );
        assert_eq!(headers.get(header::X_FRAME_OPTIONS).unwrap(), "DENY");
        assert_eq!(
            headers.get(header::CACHE_CONTROL).unwrap(),
            "no-store, no-cache, must-revalidate"
        );
        assert!(headers.get(header::STRICT_TRANSPORT_SECURITY).is_some());
    }

    #[test]
    fn omits_hsts_in_development_and_no_store_on_non_api() {
        let mut headers = HeaderMap::new();
        apply_security_headers(&mut headers, false, false);

        assert_eq!(
            headers.get(header::X_CONTENT_TYPE_OPTIONS).unwrap(),
            "nosniff"
        );
        assert!(headers.get(header::CACHE_CONTROL).is_none());
        assert!(headers.get(header::STRICT_TRANSPORT_SECURITY).is_none());
    }
}
