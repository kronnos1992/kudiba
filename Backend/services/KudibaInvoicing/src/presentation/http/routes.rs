use axum::body::{to_bytes, Body};
use axum::extract::{DefaultBodyLimit, Path, Query, Request, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use base64::Engine;
use chrono::{Datelike, NaiveDate, Utc};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};
use sqlx::Row;
use uuid::Uuid;

use crate::application::commands::commercial_contracts::{
    BillContractRequest, CreateCommercialContractRequest, RenewContractRequest,
    RunDueBillingsRequest, UpdateCommercialContractRequest, UpdateContractStatusRequest,
};
use crate::application::commands::coordinate_checkout::PosCheckoutRequest;
use crate::application::commands::crm::{
    is_crm_manager_role, ConvertContactToOpportunityRequest, ConvertOpportunityToInvoiceRequest,
    CreateCrmAccountRequest, CreateCrmActivityRequest, CreateCrmCampaignRequest,
    CreateCrmContactRequest, CreateCrmOpportunityRequest, CreateSalespersonRequest, CrmAccessScope,
    MergeCrmContactsRequest, SyncCrmContactsRequest, UpdateContactConsentRequest,
    UpdateCrmAccountRequest, UpdateCrmCampaignRequest, UpdateCrmContactRequest,
    UpdateCrmOpportunityRequest, UpdateOpportunityStageRequest, UpdateSalespersonRequest,
};
use crate::application::commands::scheduler::{
    CreateScheduledJobRequest, UpdateScheduledJobRequest,
};
use crate::application::commands::sync_agt::SyncAgtCommand;
use crate::application::dto::{
    CancelInvoiceCommand, ConvertProformaCommand, CreateFiscalSeriesCommand, CreateProformaCommand,
    GetInvoiceQuery, GetTaxRegimeQuery, InvoiceLineInput, IssueInvoiceCommand,
    RecordInvoicePaymentCommand, ResolveTaxRegimeCommand, SignDirectCommand,
    ValidateSeriesSequenceQuery, VerifySignatureQuery,
};
use crate::application::queries::export_saft::ExportSaftQuery;
use crate::application::queries::fiscal_maps::FiscalMapFilter;
use crate::application::queries::fiscal_reports::FiscalReportQuery;
use crate::domain::error::DomainError;
use crate::domain::ports::crypto_signer::CryptoSigner;
use crate::infrastructure::crypto::rsa_signer::generate_agt_keypair;
use crate::state::AppState;

async fn tenant_scope_middleware(
    req: axum::extract::Request,
    next: axum::middleware::Next,
) -> axum::response::Response {
    let tenant = req
        .headers()
        .get("X-Resolved-Tenant-ID")
        .or_else(|| req.headers().get("X-Tenant-ID"))
        .and_then(|value| value.to_str().ok())
        .and_then(|value| Uuid::parse_str(value.trim()).ok());

    crate::config::with_tenant_context(tenant, next.run(req)).await
}

const MAX_SIGNATURE_BODY_BYTES: usize = 10 * 1024 * 1024;

const POS_CHECKOUT_ROLES: &[&str] = &[
    "ADMIN",
    "ADMINISTRADOR",
    "GESTOR",
    "OPERADOR_FACTURACAO",
    "BILLING_OPERATOR",
    "OPERADOR_CAIXA",
    "CASHIER",
];

pub async fn gateway_signature_middleware(
    State(state): State<AppState>,
    request: Request,
    next: Next,
) -> Response {
    let path = request.uri().path().to_string();
    let public = matches!(path.as_str(), "/health" | "/ready")
        || ["/api-docs", "/swagger", "/scalar", "/docs"]
            .iter()
            .any(|prefix| path.starts_with(prefix));
    if !state.config.enforce_gateway_signature || public {
        return next.run(request).await;
    }

    let query = request.uri().query().unwrap_or("").to_string();
    let (parts, body) = request.into_parts();
    let body_bytes = match to_bytes(body, MAX_SIGNATURE_BODY_BYTES).await {
        Ok(bytes) => bytes,
        Err(_) => {
            return ApiError::new(
                StatusCode::PAYLOAD_TOO_LARGE,
                "O corpo da requisição excede o limite permitido para validação da assinatura.",
            )
            .into_response();
        }
    };

    if kudiba_gateway_signature::verify_signature(
        &parts.headers,
        &state.config.internal_gateway_secret,
        parts.method.as_str(),
        &path,
        &query,
        &body_bytes,
    )
    .is_err()
    {
        return ApiError::new(
            StatusCode::UNAUTHORIZED,
            "Assinatura perimétrica do Gateway ausente ou inválida.",
        )
        .into_response();
    }

    next.run(Request::from_parts(parts, Body::from(body_bytes)))
        .await
}

/// Constrói o router REST interno do motor fiscal
pub fn router(state: AppState) -> Router {
    Router::new()
        .route("/", get(root_handler))
        .route("/health", get(health_handler))
        // REST: emissão e consulta/listagem de documentos fiscais
        .route(
            "/api/v1/invoices",
            post(issue_invoice_handler).get(list_invoices_handler),
        )
        .route(
            "/api/v1/fiscal/invoices",
            post(issue_invoice_handler).get(list_invoices_handler),
        )
        .route("/api/v1/fiscal/customers", get(search_customers_handler))
        .route("/api/v1/fiscal/pos/checkout", post(pos_checkout_handler))
        .route(
            "/api/v1/fiscal/pos/print-jobs/{id}",
            get(get_pos_print_job_handler),
        )
        // REST: consulta de documento fiscal
        .route("/api/v1/invoices/{id}", get(get_invoice_handler))
        .route("/api/v1/fiscal/invoices/{id}", get(get_invoice_handler))
        .route(
            "/api/v1/fiscal/invoices/{id}/payments",
            post(record_invoice_payment_handler).get(list_invoice_payments_handler),
        )
        .route(
            "/api/v1/fiscal/invoices/{id}/payments/{payment_id}/proof",
            get(download_invoice_payment_proof_handler),
        )
        .route(
            "/api/v1/fiscal/proformas",
            post(create_proforma_handler).get(list_proformas_handler),
        )
        .route(
            "/api/v1/fiscal/proformas/{id}/convert",
            post(convert_proforma_handler),
        )
        // REST: anulação / estorno de documento fiscal via Nota de Crédito
        .route("/api/v1/invoices/{id}/cancel", post(cancel_invoice_handler))
        .route(
            "/api/v1/fiscal/invoices/{id}/cancel",
            post(cancel_invoice_handler),
        )
        // REST: renderização oficial do documento (PDF A4, Talão Térmico 80mm e QR Code AGT)
        .route(
            "/api/v1/invoices/pdf-by-number",
            get(get_invoice_pdf_by_number_handler),
        )
        .route(
            "/api/v1/fiscal/invoices/pdf-by-number",
            get(get_invoice_pdf_by_number_handler),
        )
        .route("/api/v1/invoices/{id}/pdf", get(get_invoice_pdf_handler))
        .route(
            "/api/v1/fiscal/invoices/{id}/pdf",
            get(get_invoice_pdf_handler),
        )
        .route(
            "/api/v1/invoices/{id}/thermal",
            get(get_invoice_thermal_handler),
        )
        .route(
            "/api/v1/fiscal/invoices/{id}/thermal",
            get(get_invoice_thermal_handler),
        )
        .route("/api/v1/invoices/{id}/qr", get(get_invoice_qr_handler))
        .route(
            "/api/v1/fiscal/invoices/{id}/qr",
            get(get_invoice_qr_handler),
        )
        // REST: chave pública RSA para verificação independente das assinaturas
        .route("/api/v1/public-key", get(public_key_handler))
        .route("/api/v1/fiscal/public-key", get(public_key_handler))
        // REST: abertura explícita e listagem de séries fiscais
        .route(
            "/api/v1/fiscal/series",
            post(create_series_handler).get(list_series_handler),
        )
        // REST: assinatura directa (POS em modo contingência fiscal)
        .route("/api/v1/fiscal/sign", post(sign_direct_handler))
        // REST: validação de assinatura e de sequência da série fiscal
        .route(
            "/api/v1/fiscal/verify-signature",
            post(verify_signature_handler),
        )
        .route(
            "/api/v1/fiscal/validate-series",
            post(validate_series_handler),
        )
        // REST: enquadramento fiscal de IVA (resolução por volume, consulta e catálogo)
        .route("/api/v1/fiscal/tax-regimes", get(list_tax_regimes_handler))
        .route(
            "/api/v1/fiscal/tax-regime",
            post(resolve_tax_regime_handler),
        )
        .route(
            "/api/v1/fiscal/tax-regime/{tenant_id}",
            get(get_tax_regime_handler),
        )
        .route(
            "/api/v1/fiscal/tax-regime/{tenant_id}/exemption-codes/{code}",
            get(validate_exemption_code_handler),
        )
        // REST: Exportação mensal e validação XSD do SAF-T (AO) no schema oficial da AGT
        .route("/api/v1/fiscal/saft", get(export_saft_handler))
        .route("/api/v1/fiscal/saft/validate", post(validate_saft_handler))
        .route("/api/v1/fiscal/saft/jobs", post(trigger_saft_job_handler))
        .route("/api/v1/fiscal/saft/jobs/{id}", get(get_saft_job_handler))
        .route(
            "/api/v1/fiscal/saft/jobs/{id}/download",
            get(download_saft_job_handler),
        )
        .route(
            "/api/v1/fiscal/audit-trail",
            get(fiscal_audit_trail_handler),
        )
        .route(
            "/api/v1/fiscal/system-audit-trail",
            get(system_audit_trail_handler),
        )
        .route("/api/v1/fiscal/reports/tax", get(fiscal_report_handler))
        .route(
            "/api/v1/fiscal/reports/tax/excel",
            get(fiscal_report_excel_handler),
        )
        .route(
            "/api/v1/fiscal/reports/tax/pdf",
            get(fiscal_report_pdf_handler),
        )
        // REST: Painel Executivo de Faturação (agregação do exercício)
        .route(
            "/api/v1/fiscal/dashboard/summary",
            get(dashboard_summary_handler),
        )
        // REST: Relatórios de Caixa e Memória Fiscal POS (Leitura X e Fecho Z)
        .route("/api/v1/fiscal/pos/reports/x", get(pos_leitura_x_handler))
        .route(
            "/api/v1/fiscal/pos/reports/x/thermal",
            get(pos_leitura_x_thermal_handler),
        )
        .route(
            "/api/v1/fiscal/pos/reports",
            get(pos_z_reports_history_handler),
        )
        .route("/api/v1/fiscal/pos/reports/z", post(pos_fecho_z_handler))
        .route(
            "/api/v1/fiscal/pos/reports/z/thermal",
            post(pos_fecho_z_thermal_handler),
        )
        // REST: Conector AGT (Heartbeat/Liveness e sincronização de lotes)
        .route("/api/v1/fiscal/agt/status", get(agt_status_handler))
        .route(
            "/api/v1/fiscal/agt/mode",
            get(get_agt_mode_handler).put(update_agt_mode_handler),
        )
        .route("/api/v1/fiscal/agt/sync", post(sync_agt_handler))
        .route(
            "/api/v1/fiscal/agt/submissions",
            get(list_agt_submissions_handler),
        )
        .route(
            "/api/v1/fiscal/agt/submissions/{id}",
            get(get_agt_submission_handler),
        )
        .route(
            "/api/v1/fiscal/agt/submissions/{id}/poll",
            post(poll_agt_submission_handler),
        )
        .route(
            "/api/v1/fiscal/agt/submissions/{id}/retry",
            post(retry_agt_submission_handler),
        )
        .route(
            "/api/v1/agt/callback",
            post(agt_callback_handler).get(agt_callback_probe_handler),
        )
        .route(
            "/api/facturacaoelectronica/callback",
            post(agt_callback_handler).get(agt_callback_probe_handler),
        )
        .route(
            "/api/v1/fiscal/agt/key",
            get(get_agt_tenant_key_handler)
                .put(upsert_agt_tenant_key_handler)
                .delete(delete_agt_tenant_key_handler),
        )
        .route(
            "/api/v1/fiscal/agt/series",
            get(list_agt_series_handler).post(request_agt_series_handler),
        )
        .route(
            "/api/v1/fiscal/agt/invoices/consult",
            get(consult_agt_invoice_handler),
        )
        .route(
            "/api/v1/fiscal/agt/invoices",
            get(list_agt_invoices_handler),
        )
        .route(
            "/api/v1/fiscal/agt/invoices/validate",
            post(validate_agt_document_handler),
        )
        // REST: Gestão de chaves criptográficas para certificação AGT
        .route("/api/v1/fiscal/keys/generate", post(generate_keys_handler))
        // REST: Parametrização cadastral e fiscal da empresa (Tenant)
        .route(
            "/api/v1/fiscal/tenant",
            get(get_fiscal_tenant_handler).put(upsert_fiscal_tenant_handler),
        )
        // REST: Gestão de Contratos Comerciais & Faturação Recorrente
        .route(
            "/api/v1/fiscal/contracts/dashboard",
            get(contracts_dashboard_handler),
        )
        .route(
            "/api/v1/fiscal/contracts",
            get(list_contracts_handler).post(create_contract_handler),
        )
        .route(
            "/api/v1/fiscal/contracts/{id}",
            axum::routing::put(update_contract_handler),
        )
        .route(
            "/api/v1/fiscal/contracts/{id}/status",
            post(update_contract_status_handler),
        )
        .route(
            "/api/v1/fiscal/contracts/{id}/renew",
            post(renew_contract_handler),
        )
        .route(
            "/api/v1/fiscal/contracts/{id}/bill",
            post(bill_contract_handler),
        )
        .route(
            "/api/v1/fiscal/contracts/run-due",
            post(run_due_contracts_handler),
        )
        .route(
            "/api/v1/fiscal/contracts/billings",
            get(list_contract_billings_handler),
        )
        // REST: CRM — Contactos, Oportunidades, Vendedores & Follow-ups
        .route("/api/v1/fiscal/crm/dashboard", get(crm_dashboard_handler))
        .route(
            "/api/v1/fiscal/crm/campaigns",
            get(list_crm_campaigns_handler).post(create_crm_campaign_handler),
        )
        .route(
            "/api/v1/fiscal/crm/campaigns/{id}",
            axum::routing::put(update_crm_campaign_handler),
        )
        .route("/api/v1/fiscal/crm/reports", get(crm_report_handler))
        .route(
            "/api/v1/fiscal/crm/commissions",
            get(list_crm_commissions_handler),
        )
        .route(
            "/api/v1/fiscal/crm/commissions/{opportunity_id}/pay",
            post(pay_crm_commission_handler),
        )
        .route("/api/v1/fiscal/crm/forecast", get(crm_forecast_handler))
        .route("/api/v1/fiscal/crm/alerts", get(list_crm_alerts_handler))
        .route(
            "/api/v1/fiscal/crm/alerts/generate-renewals",
            post(generate_crm_renewals_handler),
        )
        .route(
            "/api/v1/fiscal/crm/audit-logs",
            get(list_crm_audit_logs_handler),
        )
        .route(
            "/api/v1/fiscal/crm/accounts",
            get(list_crm_accounts_handler).post(create_crm_account_handler),
        )
        .route(
            "/api/v1/fiscal/crm/accounts/{id}",
            axum::routing::put(update_crm_account_handler),
        )
        .route(
            "/api/v1/fiscal/crm/accounts/{id}/360",
            get(get_crm_account_360_handler),
        )
        .route(
            "/api/v1/fiscal/crm/salespeople",
            get(list_crm_salespeople_handler).post(create_crm_salesperson_handler),
        )
        .route(
            "/api/v1/fiscal/crm/salespeople/{id}",
            axum::routing::put(update_crm_salesperson_handler),
        )
        .route(
            "/api/v1/fiscal/crm/contacts",
            get(list_crm_contacts_handler).post(create_crm_contact_handler),
        )
        .route(
            "/api/v1/fiscal/crm/contacts/duplicates",
            get(list_crm_contact_duplicates_handler),
        )
        .route(
            "/api/v1/fiscal/crm/contacts/merge",
            post(merge_crm_contacts_handler),
        )
        .route(
            "/api/v1/fiscal/crm/contacts/sync",
            post(sync_crm_contacts_handler),
        )
        .route(
            "/api/v1/fiscal/crm/invoicing-customers",
            get(list_crm_invoicing_customers_handler),
        )
        .route(
            "/api/v1/fiscal/crm/contacts/{id}",
            axum::routing::put(update_crm_contact_handler),
        )
        .route(
            "/api/v1/fiscal/crm/contacts/{id}/profile",
            get(get_crm_contact_profile_handler),
        )
        .route(
            "/api/v1/fiscal/crm/contacts/{id}/consent",
            axum::routing::put(update_crm_contact_consent_handler),
        )
        .route(
            "/api/v1/fiscal/crm/contacts/{id}/anonymize",
            post(anonymize_crm_contact_handler),
        )
        .route(
            "/api/v1/fiscal/crm/contacts/{id}/convert",
            post(convert_crm_contact_handler),
        )
        .route(
            "/api/v1/fiscal/crm/opportunities",
            get(list_crm_opportunities_handler).post(create_crm_opportunity_handler),
        )
        .route(
            "/api/v1/fiscal/crm/opportunities/{id}",
            axum::routing::put(update_crm_opportunity_handler),
        )
        .route(
            "/api/v1/fiscal/crm/opportunities/{id}/timeline",
            get(get_crm_opportunity_timeline_handler),
        )
        .route(
            "/api/v1/fiscal/crm/opportunities/{id}/stage",
            post(update_crm_opportunity_stage_handler),
        )
        .route(
            "/api/v1/fiscal/crm/opportunities/{id}/to-proforma",
            post(convert_crm_opportunity_to_proforma_handler),
        )
        .route(
            "/api/v1/fiscal/crm/opportunities/{id}/to-invoice",
            post(convert_crm_opportunity_to_invoice_handler),
        )
        .route(
            "/api/v1/fiscal/crm/activities",
            get(list_crm_activities_handler).post(create_crm_activity_handler),
        )
        .route(
            "/api/v1/fiscal/crm/activities/{id}/complete",
            post(complete_crm_activity_handler),
        )
        .route(
            "/api/v1/fiscal/crm/activities/{id}/cancel",
            post(cancel_crm_activity_handler),
        )
        // REST: Motor & Painel de Tarefas Agendadas (Scheduler)
        .route(
            "/api/v1/fiscal/scheduler/jobs",
            get(list_scheduler_jobs_handler).post(create_scheduler_job_handler),
        )
        .route(
            "/api/v1/fiscal/scheduler/jobs/{id}",
            axum::routing::put(update_scheduler_job_handler),
        )
        .route(
            "/api/v1/fiscal/scheduler/jobs/{id}/run",
            post(run_scheduler_job_handler),
        )
        .route(
            "/api/v1/fiscal/scheduler/runs",
            get(list_scheduler_runs_handler),
        )
        // REST: Mapas Fiscais Adicionais (AGT Angola)
        .route(
            "/api/v1/fiscal/reports/withholding",
            get(fiscal_withholding_map_handler),
        )
        .route(
            "/api/v1/fiscal/reports/stamp-duty",
            get(fiscal_stamp_duty_map_handler),
        )
        .route(
            "/api/v1/fiscal/reports/vat-customers-annex",
            get(fiscal_vat_customers_annex_handler),
        )
        .merge(crate::presentation::http::swagger::router::<AppState>())
        .layer(axum::middleware::from_fn_with_state(
            state.clone(),
            gateway_signature_middleware,
        ))
        .layer(axum::middleware::from_fn(tenant_scope_middleware))
        .layer(DefaultBodyLimit::max(3 * 1024 * 1024))
        .with_state(state)
}

#[derive(Debug)]
struct ApiError {
    status: StatusCode,
    message: String,
}

impl ApiError {
    fn new(status: StatusCode, message: impl Into<String>) -> Self {
        Self {
            status,
            message: message.into(),
        }
    }

    #[cfg_attr(not(test), allow(dead_code))]
    fn status(&self) -> StatusCode {
        self.status
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.status, Json(json!({ "error": self.message }))).into_response()
    }
}

fn authorize_role(headers: &HeaderMap, allowed_roles: &[&str]) -> Result<(), ApiError> {
    authorized_tenant_id(headers, allowed_roles).map(|_| ())
}

async fn root_handler(State(state): State<AppState>) -> Json<serde_json::Value> {
    Json(json!({
        "service": "KudibaInvoicing Engine & Fiscal Core",
        "version": state.config.service_version,
        "framework": "Rust (Axum + Tokio)",
        "rest": format!("REST on port {}", state.config.http_port),
        "grpc": format!("FiscalEngineService (kudiba.fiscal.v1) on port {}", state.config.grpc_port),
        "docs": "/swagger",
        "regulation": "Decreto Presidencial n.º 71/25 (Angola)",
    }))
}

async fn health_handler(State(state): State<AppState>) -> Json<serde_json::Value> {
    Json(json!({
        "status": "healthy",
        "service": "KudibaInvoicing",
        "version": state.config.service_version,
        "framework": "Rust",
        "regulation": "Decreto Presidencial n.º 71/25 (Angola)",
        "timestamp": Utc::now(),
    }))
}

async fn issue_invoice_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(mut command): Json<IssueInvoiceCommand>,
) -> Response {
    let actor = match authorize_tenant(
        &headers,
        command.tenant_id,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "OPERADOR_FACTURACAO",
            "BILLING_OPERATOR",
            "OPERADOR_CAIXA",
            "CASHIER",
        ],
    ) {
        Ok(actor) => actor,
        Err(response) => return response.into_response(),
    };
    command.actor_user_id = Some(actor);
    if let Err(contingency_err) = reject_unauthorized_contingency(
        command.is_contingency,
        state.config.allow_local_contingency,
    ) {
        return contingency_err.into_response();
    }

    if let Err(security_err) = check_cashier_and_session_security(&headers, &mut command) {
        return security_err.into_response();
    }

    if let Some(session_id) = command.cash_session_id {
        if let Err(session_err) = validate_cash_session(
            &state.pool,
            state.config.treasury_service_url.as_deref(),
            &state.config.internal_gateway_secret,
            command.tenant_id,
            session_id,
            &headers,
        )
        .await
        {
            return session_err.into_response();
        }
    }

    if let Err(stock_err) = validate_stock_and_service_integrity(
        &state.pool,
        state.config.inventory_service_url.as_deref(),
        &state.config.internal_gateway_secret,
        &mut command,
    )
    .await
    {
        return stock_err.into_response();
    }

    let sync_tenant_id = command.tenant_id;
    let sync_actor = command
        .actor_user_id
        .clone()
        .unwrap_or_else(|| "invoicing".to_string());
    let sync_doc_type = command.document_type.clone();
    let sync_customer_name = command.customer_name.clone();
    let sync_customer_nif = command.customer_nif.clone();
    let sync_customer_address = command.customer_address.clone();
    let sync_customer_city = command.customer_city.clone();

    match state.issue_invoice.execute(command).await {
        Ok(result) => {
            if matches!(sync_doc_type.as_str(), "FT" | "FR") {
                state
                    .crm
                    .auto_sync_invoiced_customer(
                        sync_tenant_id,
                        &sync_actor,
                        &sync_customer_name,
                        sync_customer_nif.as_deref(),
                        sync_customer_address.as_deref(),
                        sync_customer_city.as_deref(),
                    )
                    .await;
            }
            tracing::info!(
                document_number = %result.document_number,
                gross_total = %result.gross_total,
                "Documento fiscal emitido com sucesso e registado na trilha de auditoria fiscal"
            );
            (StatusCode::CREATED, Json(result)).into_response()
        }
        Err(err) => domain_error(err),
    }
}

async fn pos_checkout_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: String,
) -> Response {
    let mut request: PosCheckoutRequest = match serde_json::from_str(&body) {
        Ok(request) => request,
        Err(err) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({ "error": format!("payload inválido: {}", err) })),
            )
                .into_response();
        }
    };

    if let Some(header_key) = headers
        .get("Idempotency-Key")
        .and_then(|value| value.to_str().ok())
        .map(str::trim)
    {
        if header_key != request.idempotency_key.trim() {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({ "error": "Idempotency-Key difere de idempotencyKey" })),
            )
                .into_response();
        }
    }

    let actor = match authorize_tenant(&headers, request.invoice.tenant_id, POS_CHECKOUT_ROLES) {
        Ok(actor) => actor,
        Err(response) => return response.into_response(),
    };
    request.invoice.actor_user_id = Some(actor);
    if let Err(contingency_err) = reject_unauthorized_contingency(
        request.invoice.is_contingency,
        state.config.allow_local_contingency,
    ) {
        return contingency_err.into_response();
    }

    if let Err(security_err) = check_cashier_and_session_security(&headers, &mut request.invoice) {
        return security_err.into_response();
    }

    if let Some(session_id) = request.invoice.cash_session_id {
        if let Err(session_err) = validate_cash_session(
            &state.pool,
            state.config.treasury_service_url.as_deref(),
            &state.config.internal_gateway_secret,
            request.invoice.tenant_id,
            session_id,
            &headers,
        )
        .await
        {
            return session_err.into_response();
        }
    }

    if let Err(stock_err) = validate_stock_and_service_integrity(
        &state.pool,
        state.config.inventory_service_url.as_deref(),
        &state.config.internal_gateway_secret,
        &mut request.invoice,
    )
    .await
    {
        return stock_err.into_response();
    }

    match state.coordinate_checkout.execute(request, &body).await {
        Ok(result) => (StatusCode::CREATED, Json(result)).into_response(),
        Err(DomainError::ConcurrencyConflict(message)) => {
            (StatusCode::CONFLICT, Json(json!({ "error": message }))).into_response()
        }
        Err(err) => domain_error(err),
    }
}

async fn get_pos_print_job_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(print_job_id): Path<String>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, POS_CHECKOUT_ROLES) {
        Ok(tenant_id) => tenant_id,
        Err(response) => return response.into_response(),
    };
    let actor = match authorize_tenant(&headers, tenant_id, POS_CHECKOUT_ROLES) {
        Ok(actor) => actor,
        Err(response) => return response.into_response(),
    };

    match state
        .pos_checkout_repository
        .find_print_job(tenant_id, print_job_id.trim())
        .await
    {
        Ok(Some(payload)) => Json(payload).into_response(),
        Ok(None) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Trabalho de impressão não encontrado." })),
        )
            .into_response(),
        Err(err) => {
            tracing::error!(
                actor = %actor,
                tenant_id = %tenant_id,
                print_job_id = %print_job_id,
                error = %err,
                "Falha ao recuperar trabalho de impressão POS"
            );
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": "Não foi possível consultar o trabalho de impressão." })),
            )
                .into_response()
        }
    }
}

async fn create_series_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(command): Json<CreateFiscalSeriesCommand>,
) -> Response {
    if command.document_type.trim().eq_ignore_ascii_case("FP") {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"error": "Facturas proforma não usam séries fiscais."})),
        )
            .into_response();
    }

    if let Err(response) = authorize_tenant(
        &headers,
        command.tenant_id,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "OPERADOR_FACTURACAO",
            "BILLING_OPERATOR",
        ],
    ) {
        return response.into_response();
    }

    match state.create_series.execute(command).await {
        Ok(series_id) => {
            (StatusCode::CREATED, Json(json!({ "seriesId": series_id }))).into_response()
        }
        Err(err) => domain_error(err),
    }
}

async fn list_series_handler(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let tenant_id = match authorized_tenant_id(
        &headers,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
            "OPERADOR_FACTURACAO",
            "BILLING_OPERATOR",
            "OPERADOR_CAIXA",
            "CASHIER",
        ],
    ) {
        Ok(tenant_id) => tenant_id,
        Err(response) => return response.into_response(),
    };

    let rows = match sqlx::query(
        "SELECT id, tenant_id, document_type, series_code, fiscal_year, current_sequence, is_active \
         FROM kudiba_core.series_fiscais WHERE tenant_id = $1 \
         ORDER BY fiscal_year DESC, document_type ASC, series_code ASC"
    )
    .bind(tenant_id)
    .fetch_all(&state.pool)
    .await {
        Ok(rows) => rows,
        Err(err) => return (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({"error": err.to_string()}))).into_response(),
    };

    let list: Vec<serde_json::Value> = rows
        .iter()
        .map(|r| {
            use sqlx::Row;
            json!({
                "id": r.try_get::<Uuid, _>("id").unwrap_or_default(),
                "tenantId": r.try_get::<Uuid, _>("tenant_id").unwrap_or_default(),
                "documentType": r.try_get::<String, _>("document_type").unwrap_or_default(),
                "seriesCode": r.try_get::<String, _>("series_code").unwrap_or_default(),
                "fiscalYear": r.try_get::<i32, _>("fiscal_year").unwrap_or_default(),
                "currentSequence": r.try_get::<i64, _>("current_sequence").unwrap_or_default(),
                "isActive": r.try_get::<bool, _>("is_active").unwrap_or(true),
            })
        })
        .collect();

    Json(list).into_response()
}

#[derive(Debug, Deserialize)]
pub struct ListInvoicesParams {
    #[serde(rename = "tenantId")]
    pub tenant_id: Option<Uuid>,
    #[serde(rename = "fiscalYear")]
    pub fiscal_year: Option<i32>,
    #[serde(rename = "fiscalMonth")]
    pub fiscal_month: Option<u32>,
    pub offset: Option<i64>,
    pub limit: Option<i64>,
}

async fn list_invoices_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(params): Query<ListInvoicesParams>,
) -> Response {
    let tenant_id = match authorized_tenant_id(
        &headers,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
            "OPERADOR_FACTURACAO",
            "BILLING_OPERATOR",
            "OPERADOR_CAIXA",
            "CASHIER",
        ],
    ) {
        Ok(tenant_id) => tenant_id,
        Err(response) => return response.into_response(),
    };
    if params
        .tenant_id
        .is_some_and(|requested| requested != tenant_id)
    {
        return forbidden_tenant().into_response();
    }

    let year = params.fiscal_year.unwrap_or_else(|| Utc::now().year());
    let offset = params.offset.unwrap_or(0);
    let limit = params.limit.unwrap_or(50).min(100);

    match state
        .get_invoice
        .list(tenant_id, year, params.fiscal_month, offset, limit)
        .await
    {
        Ok(invoices) => Json(invoices).into_response(),
        Err(err) => domain_error(err),
    }
}

#[derive(Debug, Deserialize)]
pub struct SearchCustomersParams {
    pub q: Option<String>,
    pub limit: Option<i64>,
}

async fn search_customers_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(params): Query<SearchCustomersParams>,
) -> Response {
    let tenant_id = match authorized_tenant_id(
        &headers,
        &[
            "SYSADMIN",
            "SUPER_ADMIN",
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
            "OPERADOR_FACTURACAO",
            "BILLING_OPERATOR",
            "OPERADOR_CAIXA",
            "CASHIER",
            "VENDEDOR",
            "SALES",
        ],
    ) {
        Ok(tenant_id) => tenant_id,
        Err(response) => return response.into_response(),
    };

    match state
        .search_customers
        .search(tenant_id, params.q.as_deref(), params.limit)
        .await
    {
        Ok(customers) => Json(customers).into_response(),
        Err(err) => domain_error(err),
    }
}

#[derive(Debug, Deserialize)]
pub struct GetInvoiceParams {
    #[serde(rename = "tenantId")]
    pub tenant_id: Option<Uuid>,
}

async fn get_invoice_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Query(params): Query<GetInvoiceParams>,
) -> Response {
    let tenant_id = match authorized_tenant_id(
        &headers,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
            "OPERADOR_FACTURACAO",
            "BILLING_OPERATOR",
            "OPERADOR_CAIXA",
            "CASHIER",
        ],
    ) {
        Ok(tenant_id) => tenant_id,
        Err(response) => return response.into_response(),
    };
    if params
        .tenant_id
        .is_some_and(|requested| requested != tenant_id)
    {
        return forbidden_tenant().into_response();
    }

    let query = GetInvoiceQuery {
        invoice_id: Some(id),
        tenant_id: Some(tenant_id),
        document_number: None,
    };

    match state.get_invoice.execute(query).await {
        Ok(invoice) => Json(invoice).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn create_proforma_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(command): Json<CreateProformaCommand>,
) -> Response {
    let actor = match authorize_tenant(
        &headers,
        command.tenant_id,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "OPERADOR_FACTURACAO",
            "BILLING_OPERATOR",
        ],
    ) {
        Ok(actor) => actor,
        Err(response) => return response.into_response(),
    };

    if command.lines.is_empty() || command.lines.len() > 100 {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"error": "A proforma deve conter entre 1 e 100 linhas."})),
        )
            .into_response();
    }

    let mut net_total = Decimal::ZERO;
    let mut tax_total = Decimal::ZERO;
    for line in &command.lines {
        let gross_line = line.quantity * line.unit_price;
        let discount = line.discount_amount.unwrap_or(Decimal::ZERO);
        if line.description.trim().is_empty()
            || line.quantity <= Decimal::ZERO
            || line.unit_price < Decimal::ZERO
            || discount < Decimal::ZERO
            || discount > gross_line
            || line.tax_rate < Decimal::ZERO
            || line.tax_rate > Decimal::from(100)
        {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({"error": "Uma ou mais linhas da proforma têm valores inválidos."})),
            )
                .into_response();
        }
        let base = (gross_line - discount).round_dp(2);
        net_total += base;
        tax_total += (base * line.tax_rate / Decimal::from(100)).round_dp(2);
    }
    net_total = net_total.round_dp(2);
    tax_total = tax_total.round_dp(2);

    let id = Uuid::new_v4();
    let document_number = format!(
        "FP-{}-{}",
        Utc::now().year(),
        id.simple().to_string()[..8].to_ascii_uppercase()
    );
    let customer_name = if command.customer_name.trim().is_empty() {
        "Consumidor Final".to_string()
    } else {
        command.customer_name.trim().to_string()
    };
    let lines = match serde_json::to_value(&command.lines) {
        Ok(lines) => lines,
        Err(err) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"error": format!("Não foi possível guardar as linhas: {err}")})),
            )
                .into_response()
        }
    };

    let row = sqlx::query(
        "INSERT INTO kudiba_core.proformas \
         (id, tenant_id, document_number, customer_name, customer_nif, customer_address, \
          customer_city, customer_country, currency, lines, net_total, tax_total, gross_total, created_by) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) \
         RETURNING id, document_number, customer_name, customer_nif, customer_address, customer_city, \
          customer_country, currency, lines, net_total, tax_total, gross_total, status, created_at",
    )
    .bind(id)
    .bind(command.tenant_id)
    .bind(&document_number)
    .bind(&customer_name)
    .bind(command.customer_nif.as_deref())
    .bind(command.customer_address.as_deref())
    .bind(command.customer_city.as_deref())
    .bind(command.customer_country.as_deref())
    .bind(&command.currency)
    .bind(lines)
    .bind(net_total)
    .bind(tax_total)
    .bind(net_total + tax_total)
    .bind(actor)
    .fetch_one(&state.pool)
    .await;

    match row {
        Ok(row) => Json(json!({
            "id": row.try_get::<Uuid, _>("id").unwrap_or_default(),
            "documentNumber": row.try_get::<String, _>("document_number").unwrap_or_default(),
            "customerName": row.try_get::<String, _>("customer_name").unwrap_or_default(),
            "customerNif": row.try_get::<Option<String>, _>("customer_nif").unwrap_or_default(),
            "customerAddress": row.try_get::<Option<String>, _>("customer_address").unwrap_or_default(),
            "customerCity": row.try_get::<Option<String>, _>("customer_city").unwrap_or_default(),
            "customerCountry": row.try_get::<Option<String>, _>("customer_country").unwrap_or_default(),
            "currency": row.try_get::<String, _>("currency").unwrap_or_else(|_| "AOA".to_string()),
            "lines": row.try_get::<serde_json::Value, _>("lines").unwrap_or_default(),
            "netTotal": row.try_get::<Decimal, _>("net_total").unwrap_or_default(),
            "taxTotal": row.try_get::<Decimal, _>("tax_total").unwrap_or_default(),
            "grossTotal": row.try_get::<Decimal, _>("gross_total").unwrap_or_default(),
            "status": row.try_get::<String, _>("status").unwrap_or_default(),
            "createdAt": row.try_get::<chrono::DateTime<Utc>, _>("created_at").ok(),
        }))
        .into_response(),
        Err(err) => {
            tracing::error!(error = %err, "Falha ao guardar proforma não fiscal");
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"error": "Não foi possível guardar a proforma."})),
            )
                .into_response()
        }
    }
}

async fn list_proformas_handler(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let tenant_id = match authorized_tenant_id(
        &headers,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
            "OPERADOR_FACTURACAO",
            "BILLING_OPERATOR",
            "OPERADOR_CAIXA",
            "CASHIER",
        ],
    ) {
        Ok(tenant_id) => tenant_id,
        Err(response) => return response.into_response(),
    };

    match sqlx::query(
        "SELECT id, document_number, customer_name, customer_nif, customer_address, customer_city, \
         customer_country, currency, lines, net_total, tax_total, gross_total, status, \
         converted_invoice_id, created_by, created_at \
         FROM kudiba_core.proformas WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 200",
    )
    .bind(tenant_id)
    .fetch_all(&state.pool)
    .await
    {
        Ok(rows) => {
            let items = rows
                .iter()
                .map(|row| {
                    json!({
                        "id": row.try_get::<Uuid, _>("id").unwrap_or_default(),
                        "documentNumber": row.try_get::<String, _>("document_number").unwrap_or_default(),
                        "customerName": row.try_get::<String, _>("customer_name").unwrap_or_default(),
                        "customerNif": row.try_get::<Option<String>, _>("customer_nif").unwrap_or_default(),
                        "customerAddress": row.try_get::<Option<String>, _>("customer_address").unwrap_or_default(),
                        "customerCity": row.try_get::<Option<String>, _>("customer_city").unwrap_or_default(),
                        "customerCountry": row.try_get::<Option<String>, _>("customer_country").unwrap_or_default(),
                        "currency": row.try_get::<String, _>("currency").unwrap_or_else(|_| "AOA".to_string()),
                        "lines": row.try_get::<serde_json::Value, _>("lines").unwrap_or_default(),
                        "netTotal": row.try_get::<Decimal, _>("net_total").unwrap_or_default(),
                        "taxTotal": row.try_get::<Decimal, _>("tax_total").unwrap_or_default(),
                        "grossTotal": row.try_get::<Decimal, _>("gross_total").unwrap_or_default(),
                        "status": row.try_get::<String, _>("status").unwrap_or_default(),
                        "convertedInvoiceId": row.try_get::<Option<Uuid>, _>("converted_invoice_id").unwrap_or_default(),
                        "createdBy": row.try_get::<String, _>("created_by").unwrap_or_default(),
                        "createdAt": row.try_get::<chrono::DateTime<Utc>, _>("created_at").ok(),
                    })
                })
                .collect::<Vec<_>>();
            Json(items).into_response()
        }
        Err(err) => {
            tracing::error!(error = %err, "Falha ao listar proformas");
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"error": "Não foi possível consultar as proformas."})),
            )
                .into_response()
        }
    }
}

async fn convert_proforma_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(payload): Json<ConvertProformaCommand>,
) -> Response {
    let actor = match authorize_tenant(
        &headers,
        payload.tenant_id,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "OPERADOR_FACTURACAO",
            "BILLING_OPERATOR",
            "OPERADOR_CAIXA",
            "CASHIER",
        ],
    ) {
        Ok(actor) => actor,
        Err(response) => return response.into_response(),
    };
    let doc_type = payload.document_type.trim().to_ascii_uppercase();
    if !matches!(doc_type.as_str(), "FT" | "FR") {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"error": "A proforma só pode ser convertida em FT ou FR."})),
        )
            .into_response();
    }

    let proforma_number = match sqlx::query_scalar::<_, String>(
        "SELECT document_number FROM kudiba_core.proformas WHERE id = $1 AND tenant_id = $2",
    )
    .bind(id)
    .bind(payload.tenant_id)
    .fetch_optional(&state.pool)
    .await
    {
        Ok(Some(number)) => number,
        Ok(None) => {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({"error": "Proforma não encontrada."})),
            )
                .into_response()
        }
        Err(err) => {
            tracing::error!(error = %err, "Falha ao consultar proforma antes da conversão");
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"error": "Não foi possível consultar a proforma."})),
            )
                .into_response();
        }
    };

    match sqlx::query(
        "SELECT id, document_number FROM kudiba_core.invoices \
         WHERE tenant_id = $1 AND source_document_number = $2 AND document_type IN ('FT', 'FR') \
         ORDER BY created_at DESC LIMIT 1",
    )
    .bind(payload.tenant_id)
    .bind(&proforma_number)
    .fetch_optional(&state.pool)
    .await
    {
        Ok(Some(invoice)) => {
            let invoice_id: Uuid = invoice.try_get("id").unwrap_or_default();
            let document_number: String = invoice.try_get("document_number").unwrap_or_default();
            if let Err(err) = sqlx::query(
                "UPDATE kudiba_core.proformas SET status = 'CONVERTED', converted_invoice_id = $1, \
                 updated_at = NOW() WHERE id = $2 AND tenant_id = $3 AND status != 'CONVERTED'",
            )
            .bind(invoice_id)
            .bind(id)
            .bind(payload.tenant_id)
            .execute(&state.pool)
            .await
            {
                tracing::error!(proforma_id = %id, invoice_id = %invoice_id, error = %err, "Falha ao recuperar ligação da proforma convertida");
                return (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    Json(json!({"error": "A factura existe, mas não foi possível actualizar a proforma."})),
                )
                    .into_response();
            }
            return (
                StatusCode::OK,
                Json(json!({
                    "invoiceId": invoice_id,
                    "documentNumber": document_number,
                    "recovered": true,
                })),
            )
                .into_response();
        }
        Ok(None) => {}
        Err(err) => {
            tracing::error!(error = %err, "Falha ao verificar factura previamente emitida para a proforma");
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"error": "Não foi possível verificar a conversão anterior da proforma."})),
            )
                .into_response();
        }
    }

    let row = match sqlx::query(
        "UPDATE kudiba_core.proformas SET status = 'CONVERTING', updated_at = NOW() \
         WHERE id = $1 AND tenant_id = $2 AND (status = 'OPEN' OR \
         (status = 'CONVERTING' AND updated_at < NOW() - INTERVAL '30 minutes')) \
         RETURNING document_number, customer_name, customer_nif, customer_address, customer_city, \
         customer_country, currency, lines",
    )
    .bind(id)
    .bind(payload.tenant_id)
    .fetch_optional(&state.pool)
    .await
    {
        Ok(Some(row)) => row,
        Ok(None) => {
            return (
                StatusCode::CONFLICT,
                Json(json!({"error": "A proforma não existe, já foi convertida ou está a ser processada."})),
            )
                .into_response()
        }
        Err(err) => {
            tracing::error!(error = %err, "Falha ao reservar conversão de proforma");
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"error": "Não foi possível iniciar a conversão da proforma."})),
            )
                .into_response();
        }
    };

    let lines_json = match row.try_get::<serde_json::Value, _>("lines") {
        Ok(value) => value,
        Err(err) => {
            return reset_proforma_after_conversion_error(
                &state,
                id,
                payload.tenant_id,
                err.to_string(),
            )
            .await;
        }
    };
    let lines: Vec<InvoiceLineInput> = match serde_json::from_value(lines_json) {
        Ok(lines) => lines,
        Err(err) => {
            return reset_proforma_after_conversion_error(
                &state,
                id,
                payload.tenant_id,
                err.to_string(),
            )
            .await;
        }
    };
    let payment_methods = if !payload.payment_methods.is_empty() {
        payload
            .payment_methods
            .into_iter()
            .map(|m| {
                let trimmed = m.trim();
                if trimmed.eq_ignore_ascii_case("CREDITO") {
                    "A crédito".to_string()
                } else {
                    trimmed.to_string()
                }
            })
            .filter(|m| !m.is_empty())
            .collect::<Vec<_>>()
    } else if doc_type == "FT" {
        vec!["A crédito".to_string()]
    } else {
        vec!["NUMERARIO".to_string()]
    };
    let mut command = IssueInvoiceCommand {
        actor_user_id: Some(actor),
        tenant_id: payload.tenant_id,
        document_type: doc_type,
        series_code: payload.series_code,
        fiscal_year: payload.fiscal_year,
        customer_name: row
            .try_get("customer_name")
            .unwrap_or_else(|_| "Consumidor Final".to_string()),
        customer_address: row.try_get("customer_address").unwrap_or_default(),
        customer_city: row.try_get("customer_city").unwrap_or_default(),
        customer_country: row.try_get("customer_country").unwrap_or_default(),
        customer_nif: row.try_get("customer_nif").unwrap_or_default(),
        source_document_number: Some(proforma_number),
        payment_methods,
        payment_amounts: Vec::new(),
        withholding_total: None,
        apply_withholding: Some(false),
        withholding_rate: None,
        stamp_duty_total: None,
        apply_stamp_duty: Some(payload.apply_stamp_duty),
        stamp_duty_rate: payload.stamp_duty_rate,
        currency: row
            .try_get("currency")
            .unwrap_or_else(|_| "AOA".to_string()),
        lines,
        is_contingency: false,
        key_version: state.config.agt_key_version.clone(),
        transport: None,
        cash_session_id: None,
    };

    if let Err(stock_err) = validate_stock_and_service_integrity(
        &state.pool,
        state.config.inventory_service_url.as_deref(),
        &state.config.internal_gateway_secret,
        &mut command,
    )
    .await
    {
        return reset_proforma_after_conversion_error(
            &state,
            id,
            payload.tenant_id,
            stock_err.message,
        )
        .await;
    }

    match state.issue_invoice.execute(command).await {
        Ok(result) => {
            if let Err(err) = sqlx::query(
                "UPDATE kudiba_core.proformas SET status = 'CONVERTED', converted_invoice_id = $1, \
                 updated_at = NOW() WHERE id = $2 AND tenant_id = $3 AND status = 'CONVERTING'",
            )
            .bind(result.invoice_id)
            .bind(id)
            .bind(payload.tenant_id)
            .execute(&state.pool)
            .await
            {
                tracing::error!(proforma_id = %id, invoice_id = %result.invoice_id, error = %err, "Factura emitida, mas falhou a ligação à proforma");
                return (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    Json(json!({
                        "error": "A factura foi emitida, mas não foi possível actualizar o estado da proforma.",
                        "invoiceId": result.invoice_id,
                        "documentNumber": result.document_number,
                    })),
                )
                    .into_response();
            }
            (StatusCode::CREATED, Json(result)).into_response()
        }
        Err(err) => {
            let response = domain_error(err);
            if let Err(reset_err) = sqlx::query(
                "UPDATE kudiba_core.proformas SET status = 'OPEN', updated_at = NOW() \
                 WHERE id = $1 AND tenant_id = $2 AND status = 'CONVERTING'",
            )
            .bind(id)
            .bind(payload.tenant_id)
            .execute(&state.pool)
            .await
            {
                tracing::error!(
                    proforma_id = %id,
                    error = %reset_err,
                    "Falha ao repor proforma após falha de emissão"
                );
            }
            response
        }
    }
}

async fn reset_proforma_after_conversion_error(
    state: &AppState,
    id: Uuid,
    tenant_id: Uuid,
    message: String,
) -> Response {
    if let Err(reset_err) = sqlx::query(
        "UPDATE kudiba_core.proformas SET status = 'OPEN', updated_at = NOW() \
         WHERE id = $1 AND tenant_id = $2 AND status = 'CONVERTING'",
    )
    .bind(id)
    .bind(tenant_id)
    .execute(&state.pool)
    .await
    {
        tracing::error!(
            proforma_id = %id,
            error = %reset_err,
            "Falha ao repor proforma após erro de preparação da conversão"
        );
    }
    tracing::error!(proforma_id = %id, error = %message, "Falha ao preparar conversão de proforma");
    (
        StatusCode::INTERNAL_SERVER_ERROR,
        Json(json!({"error": "Não foi possível preparar a conversão da proforma."})),
    )
        .into_response()
}

async fn record_invoice_payment_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(payload): Json<RecordInvoicePaymentCommand>,
) -> Response {
    let tenant_id = match authorized_tenant_id(
        &headers,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "OPERADOR_FACTURACAO",
            "BILLING_OPERATOR",
            "OPERADOR_CAIXA",
            "CASHIER",
        ],
    ) {
        Ok(tenant_id) => tenant_id,
        Err(response) => return response.into_response(),
    };
    let actor = headers
        .get("X-Resolved-User-ID")
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default()
        .to_string();
    let method = payload.payment_method.trim().to_ascii_uppercase();
    let allowed_methods = [
        "NUMERARIO",
        "MULTICAIXA",
        "TRANSFERENCIA",
        "MULTICAIXA_EXPRESS",
        "CHEQUE",
        "GPO_REFERENCE",
    ];
    if !allowed_methods.contains(&method.as_str())
        || payload.amount <= Decimal::ZERO
        || payload.amount.scale() > 2
        || payload.payer_name.trim().is_empty()
        || payload.payer_name.trim().len() > 255
    {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"error": "Valor, pagador ou meio de pagamento inválido."})),
        )
            .into_response();
    }

    let (proof_hash, proof_data, proof_name, proof_type) = match (
        payload.proof_base64,
        payload.proof_file_name,
        payload.proof_content_type,
    ) {
        (None, None, None) => (None, None, None, None),
        (Some(encoded), Some(file_name), Some(content_type)) => {
            let content_type = content_type.trim().to_ascii_lowercase();
            if !matches!(
                content_type.as_str(),
                "application/pdf" | "image/jpeg" | "image/png"
            ) {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(json!({"error": "O comprovativo deve ser PDF, JPG ou PNG."})),
                )
                    .into_response();
            }
            let decoded = match base64::engine::general_purpose::STANDARD.decode(encoded) {
                Ok(bytes) if !bytes.is_empty() && bytes.len() <= 2 * 1024 * 1024 => bytes,
                _ => {
                    return (
                        StatusCode::BAD_REQUEST,
                        Json(json!({"error": "O comprovativo está vazio ou excede 2 MB."})),
                    )
                        .into_response()
                }
            };
            let content_matches_type = match content_type.as_str() {
                "application/pdf" => decoded.starts_with(b"%PDF-"),
                "image/jpeg" => decoded.starts_with(&[0xFF, 0xD8, 0xFF]),
                "image/png" => {
                    decoded.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A])
                }
                _ => false,
            };
            if !content_matches_type {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(json!({"error": "O conteúdo do ficheiro não corresponde ao formato declarado."})),
                )
                    .into_response();
            }
            let safe_name = file_name
                .rsplit(['/', '\\'])
                .next()
                .unwrap_or_default()
                .trim();
            if safe_name.is_empty() || safe_name.len() > 255 {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(json!({"error": "Nome do ficheiro de comprovativo inválido."})),
                )
                    .into_response();
            }
            (
                Some(format!("{:x}", Sha256::digest(&decoded))),
                Some(decoded),
                Some(safe_name.to_string()),
                Some(content_type),
            )
        }
        _ => {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({"error": "Os dados do comprovativo estão incompletos."})),
            )
                .into_response()
        }
    };

    let mut tx = match state.pool.begin().await {
        Ok(tx) => tx,
        Err(err) => {
            tracing::error!(error = %err, "Falha ao iniciar registo de pagamento");
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"error": "Não foi possível registar o pagamento."})),
            )
                .into_response();
        }
    };
    if let Err(err) = sqlx::query("SELECT set_config('app.actor_user_id', $1, true)")
        .bind(&actor)
        .execute(&mut *tx)
        .await
    {
        tracing::error!(error = %err, "Falha ao configurar actor para pagamento");
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"error": "Não foi possível registar o pagamento."})),
        )
            .into_response();
    }
    let invoice = match sqlx::query(
        "SELECT document_number, customer_name, document_type, gross_total + stamp_duty_total - withholding_total AS amount_due \
         FROM kudiba_core.invoices WHERE id = $1 AND tenant_id = $2 FOR UPDATE",
    )
    .bind(id)
    .bind(tenant_id)
    .fetch_optional(&mut *tx)
    .await
    {
        Ok(Some(row)) => row,
        Ok(None) => {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({"error": "Factura não encontrada nesta empresa."})),
            )
                .into_response()
        }
        Err(err) => {
            tracing::error!(error = %err, "Falha ao validar factura para pagamento");
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"error": "Não foi possível validar a factura."})),
            )
                .into_response();
        }
    };
    let invoice_total: Decimal = invoice.try_get("amount_due").unwrap_or_default();
    let paid: Decimal = match sqlx::query_scalar(
        "SELECT COALESCE(SUM(amount), 0) FROM kudiba_core.invoice_payments \
         WHERE tenant_id = $1 AND invoice_id = $2",
    )
    .bind(tenant_id)
    .bind(id)
    .fetch_one(&mut *tx)
    .await
    {
        Ok(amount) => amount,
        Err(err) => {
            tracing::error!(error = %err, "Falha ao consultar pagamentos anteriores");
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"error": "Não foi possível calcular o saldo da factura."})),
            )
                .into_response();
        }
    };
    if payload.amount > invoice_total - paid {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"error": "O valor recebido excede o saldo pendente da factura."})),
        )
            .into_response();
    }

    let payment_id = Uuid::new_v4();
    let document_number: String = invoice.try_get("document_number").unwrap_or_default();
    let customer_name: String = invoice.try_get("customer_name").unwrap_or_default();
    let document_type: String = invoice.try_get("document_type").unwrap_or_default();
    let row = match sqlx::query(
        "INSERT INTO kudiba_core.invoice_payments \
         (id, tenant_id, invoice_id, amount, payment_method, payer_name, proof_file_name, \
          proof_content_type, proof_data, proof_sha256, cashier_user_id) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING received_at",
    )
    .bind(payment_id)
    .bind(tenant_id)
    .bind(id)
    .bind(payload.amount)
    .bind(&method)
    .bind(payload.payer_name.trim())
    .bind(proof_name.as_deref())
    .bind(proof_type.as_deref())
    .bind(proof_data.as_deref())
    .bind(proof_hash.as_deref())
    .bind(&actor)
    .fetch_one(&mut *tx)
    .await
    {
        Ok(row) => row,
        Err(err) => {
            tracing::error!(error = %err, invoice_id = %id, "Falha ao guardar pagamento");
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"error": "Não foi possível guardar o pagamento."})),
            )
                .into_response();
        }
    };
    if matches!(document_type.as_str(), "FT" | "RC") {
        let event_type = format!("fiscal.payment.received.{payment_id}");
        let event_payload = json!({
            "paymentId": payment_id,
            "tenantId": tenant_id,
            "invoiceId": id,
            "documentNumber": document_number,
            "documentType": document_type,
            "amount": payload.amount.to_string(),
            "paymentMethod": method,
        });
        if let Err(err) = sqlx::query(
            "INSERT INTO kudiba_core.accounting_outbox (tenant_id, invoice_id, event_type, payload) \
             VALUES ($1, $2, $3, $4)",
        )
        .bind(tenant_id)
        .bind(id)
        .bind(event_type)
        .bind(event_payload)
        .execute(&mut *tx)
        .await
        {
            tracing::error!(error = %err, payment_id = %payment_id, "Falha ao criar evento de reconciliação do pagamento");
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"error": "Não foi possível preparar a reconciliação do pagamento."})),
            )
                .into_response();
        }
    }
    if let Err(err) = tx.commit().await {
        tracing::error!(error = %err, invoice_id = %id, "Falha ao confirmar pagamento");
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"error": "Não foi possível confirmar o pagamento."})),
        )
            .into_response();
    }

    let received_at: chrono::DateTime<Utc> =
        row.try_get("received_at").unwrap_or_else(|_| Utc::now());
    tracing::info!(
        tenant_id = %tenant_id,
        invoice_id = %id,
        payment_id = %payment_id,
        amount = %payload.amount,
        method = %method,
        cashier_user_id = %actor,
        "Pagamento de cliente registado"
    );
    (
        StatusCode::CREATED,
        Json(json!({
            "id": payment_id,
            "invoiceId": id,
            "documentNumber": document_number,
            "customerName": customer_name,
            "amount": payload.amount,
            "paymentMethod": method,
            "cashierUserId": actor,
            "receivedAt": received_at,
            "proofAttached": proof_name.is_some(),
        })),
    )
        .into_response()
}

async fn list_invoice_payments_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Response {
    let tenant_id = match authorized_tenant_id(
        &headers,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
            "OPERADOR_FACTURACAO",
            "BILLING_OPERATOR",
            "OPERADOR_CAIXA",
            "CASHIER",
        ],
    ) {
        Ok(tenant_id) => tenant_id,
        Err(response) => return response.into_response(),
    };
    match sqlx::query(
        "SELECT id, amount, payment_method, payer_name, proof_file_name, proof_sha256, cashier_user_id, received_at \
         FROM kudiba_core.invoice_payments WHERE tenant_id = $1 AND invoice_id = $2 ORDER BY received_at DESC",
    )
    .bind(tenant_id)
    .bind(id)
    .fetch_all(&state.pool)
    .await
    {
        Ok(rows) => Json(rows.iter().map(|row| json!({
            "id": row.try_get::<Uuid, _>("id").unwrap_or_default(),
            "amount": row.try_get::<Decimal, _>("amount").unwrap_or_default(),
            "paymentMethod": row.try_get::<String, _>("payment_method").unwrap_or_default(),
            "payerName": row.try_get::<String, _>("payer_name").unwrap_or_default(),
            "proofFileName": row.try_get::<Option<String>, _>("proof_file_name").unwrap_or_default(),
            "proofSha256": row.try_get::<Option<String>, _>("proof_sha256").unwrap_or_default(),
            "cashierUserId": row.try_get::<String, _>("cashier_user_id").unwrap_or_default(),
            "receivedAt": row.try_get::<chrono::DateTime<Utc>, _>("received_at").ok(),
        })).collect::<Vec<_>>()).into_response(),
        Err(err) => {
            tracing::error!(error = %err, invoice_id = %id, "Falha ao listar pagamentos");
            (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({"error": "Não foi possível consultar pagamentos."}))).into_response()
        }
    }
}

async fn download_invoice_payment_proof_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((invoice_id, payment_id)): Path<(Uuid, Uuid)>,
) -> Response {
    let tenant_id = match authorized_tenant_id(
        &headers,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
            "OPERADOR_FACTURACAO",
            "BILLING_OPERATOR",
            "OPERADOR_CAIXA",
            "CASHIER",
        ],
    ) {
        Ok(tenant_id) => tenant_id,
        Err(response) => return response.into_response(),
    };
    let row = match sqlx::query(
        "SELECT proof_data, proof_content_type, proof_file_name, proof_sha256 FROM kudiba_core.invoice_payments \
         WHERE tenant_id = $1 AND invoice_id = $2 AND id = $3",
    )
    .bind(tenant_id)
    .bind(invoice_id)
    .bind(payment_id)
    .fetch_optional(&state.pool)
    .await
    {
        Ok(Some(row)) => row,
        Ok(None) => {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({"error": "Comprovativo não encontrado."})),
            )
                .into_response()
        }
        Err(err) => {
            tracing::error!(error = %err, "Falha ao obter comprovativo de pagamento");
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"error": "Não foi possível obter o comprovativo."})),
            )
                .into_response();
        }
    };
    let bytes: Option<Vec<u8>> = row.try_get("proof_data").unwrap_or_default();
    let Some(bytes) = bytes else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({"error": "Este pagamento não tem comprovativo anexado."})),
        )
            .into_response();
    };
    let content_type: String = row
        .try_get("proof_content_type")
        .unwrap_or_else(|_| "application/octet-stream".to_string());
    let file_name: String = row
        .try_get("proof_file_name")
        .unwrap_or_else(|_| "comprovativo".to_string());
    let expected_hash: Option<String> = row.try_get("proof_sha256").unwrap_or_default();
    let actual_hash = format!("{:x}", Sha256::digest(&bytes));
    if expected_hash.as_deref() != Some(actual_hash.as_str()) {
        tracing::error!(payment_id = %payment_id, "Integridade do comprovativo de pagamento inválida");
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"error": "A integridade do comprovativo não pôde ser confirmada."})),
        )
            .into_response();
    }
    let safe_name = file_name
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || matches!(ch, '.' | '-' | '_') {
                ch
            } else {
                '_'
            }
        })
        .collect::<String>();
    let mut response = Response::new(axum::body::Body::from(bytes));
    *response.status_mut() = StatusCode::OK;
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_str(&content_type)
            .unwrap_or(HeaderValue::from_static("application/octet-stream")),
    );
    if let Ok(value) = HeaderValue::from_str(&format!("attachment; filename=\"{safe_name}\"")) {
        response
            .headers_mut()
            .insert(header::CONTENT_DISPOSITION, value);
    }
    response
}

#[derive(Debug, Deserialize)]
pub struct CancelInvoicePayload {
    #[serde(rename = "tenantId")]
    pub tenant_id: Uuid,
    pub reason: String,
    #[serde(rename = "seriesCode")]
    pub series_code: Option<String>,
    #[serde(default)]
    pub lines: Option<Vec<InvoiceLineInput>>,
}

async fn cancel_invoice_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(payload): Json<CancelInvoicePayload>,
) -> Response {
    let actor = match authorize_tenant(
        &headers,
        payload.tenant_id,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
            "OPERADOR_FACTURACAO",
            "BILLING_OPERATOR",
        ],
    ) {
        Ok(actor) => actor,
        Err(response) => return response.into_response(),
    };

    let command = CancelInvoiceCommand {
        actor_user_id: Some(actor.clone()),
        tenant_id: payload.tenant_id,
        invoice_id: id,
        reason: payload.reason,
        series_code: payload.series_code,
        lines: payload.lines,
    };

    match state.cancel_invoice.execute(command).await {
        Ok(result) => {
            let details = serde_json::json!({
                "original_invoice_id": result.original_invoice_id,
                "original_document_number": result.original_document_number,
                "credit_note_id": result.credit_note_id,
                "credit_note_document_number": result.credit_note_document_number,
                "amount_refunded": result.amount_refunded,
                "reason": result.reason,
            })
            .to_string();

            let _ = sqlx::query(
                r#"
                INSERT INTO kudiba_audit.system_audit_trail
                    (tenant_id, module, action, entity_type, entity_id, document_reference, actor_user_id, actor_name, details, created_at)
                VALUES ($1, 'FATURACAO', 'CANCELAMENTO_DOCUMENTO', 'DOCUMENTO_FISCAL', $2, $3, $4, $4, $5::jsonb, NOW())
                "#,
            )
            .bind(payload.tenant_id)
            .bind(result.original_invoice_id.to_string())
            .bind(&result.original_document_number)
            .bind(&actor)
            .bind(details)
            .execute(&state.pool)
            .await;

            (StatusCode::CREATED, Json(result)).into_response()
        }
        Err(err) => domain_error(err),
    }
}

async fn get_invoice_pdf_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Query(params): Query<GetInvoiceParams>,
) -> Response {
    let tenant_id = match authorized_tenant_id(
        &headers,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
            "OPERADOR_FACTURACAO",
            "BILLING_OPERATOR",
            "OPERADOR_CAIXA",
            "CASHIER",
        ],
    ) {
        Ok(tenant_id) => tenant_id,
        Err(response) => return response.into_response(),
    };
    if params
        .tenant_id
        .is_some_and(|requested| requested != tenant_id)
    {
        return forbidden_tenant().into_response();
    }

    let query = GetInvoiceQuery {
        invoice_id: Some(id),
        tenant_id: Some(tenant_id),
        document_number: None,
    };

    let invoice = match state.get_invoice.execute(query).await {
        Ok(invoice) => invoice,
        Err(err) => return domain_error(err),
    };

    let tenant = load_tenant_by_id(&state.pool, tenant_id).await;
    let company_name = tenant
        .as_ref()
        .map(|t| t.company_name.as_str())
        .unwrap_or("Kudiba ERP");
    let software_cert = tenant
        .as_ref()
        .and_then(|t| t.agt_cert_number.as_deref())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(&state.config.agt_software_cert);

    match crate::infrastructure::reports::InvoicePdfGenerator::generate_pdf_with_tenant(
        &invoice,
        tenant.as_ref(),
        company_name,
        software_cert,
    ) {
        Ok(bytes) => {
            let mut resp_headers = HeaderMap::new();
            resp_headers.insert(
                axum::http::header::CONTENT_TYPE,
                HeaderValue::from_static("application/pdf"),
            );
            resp_headers.insert(
                axum::http::header::CACHE_CONTROL,
                HeaderValue::from_static("no-store, no-cache, must-revalidate, max-age=0"),
            );
            resp_headers.insert(
                axum::http::header::PRAGMA,
                HeaderValue::from_static("no-cache"),
            );
            resp_headers.insert(axum::http::header::EXPIRES, HeaderValue::from_static("0"));
            let filename = format!("{}.pdf", invoice.document_number.replace(['/', ' '], "_"));
            if let Ok(disp) = HeaderValue::from_str(&format!("inline; filename=\"{filename}\"")) {
                resp_headers.insert(axum::http::header::CONTENT_DISPOSITION, disp);
            }
            (StatusCode::OK, resp_headers, bytes).into_response()
        }
        Err(err) => domain_error(err),
    }
}

#[derive(Debug, Deserialize)]
pub struct GetInvoicePdfByNumberParams {
    #[serde(rename = "documentNumber")]
    pub document_number: String,
    #[serde(rename = "tenantId")]
    pub tenant_id: Option<Uuid>,
}

async fn get_invoice_pdf_by_number_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(params): Query<GetInvoicePdfByNumberParams>,
) -> Response {
    let tenant_id = match authorized_tenant_id(
        &headers,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
            "OPERADOR_FACTURACAO",
            "BILLING_OPERATOR",
            "OPERADOR_CAIXA",
            "CASHIER",
        ],
    ) {
        Ok(tenant_id) => tenant_id,
        Err(response) => return response.into_response(),
    };
    if params
        .tenant_id
        .is_some_and(|requested| requested != tenant_id)
    {
        return forbidden_tenant().into_response();
    }

    let query = GetInvoiceQuery {
        invoice_id: None,
        tenant_id: Some(tenant_id),
        document_number: Some(params.document_number.trim().to_string()),
    };

    let invoice = match state.get_invoice.execute(query).await {
        Ok(invoice) => invoice,
        Err(err) => return domain_error(err),
    };

    let tenant = load_tenant_by_id(&state.pool, tenant_id).await;
    let company_name = tenant
        .as_ref()
        .map(|t| t.company_name.as_str())
        .unwrap_or("Kudiba ERP");
    let software_cert = tenant
        .as_ref()
        .and_then(|t| t.agt_cert_number.as_deref())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(&state.config.agt_software_cert);

    match crate::infrastructure::reports::InvoicePdfGenerator::generate_pdf_with_tenant(
        &invoice,
        tenant.as_ref(),
        company_name,
        software_cert,
    ) {
        Ok(bytes) => {
            let mut resp_headers = HeaderMap::new();
            resp_headers.insert(
                axum::http::header::CONTENT_TYPE,
                HeaderValue::from_static("application/pdf"),
            );
            resp_headers.insert(
                axum::http::header::CACHE_CONTROL,
                HeaderValue::from_static("no-store, no-cache, must-revalidate, max-age=0"),
            );
            resp_headers.insert(
                axum::http::header::PRAGMA,
                HeaderValue::from_static("no-cache"),
            );
            resp_headers.insert(axum::http::header::EXPIRES, HeaderValue::from_static("0"));
            let filename = format!("{}.pdf", invoice.document_number.replace(['/', ' '], "_"));
            if let Ok(disp) = HeaderValue::from_str(&format!("inline; filename=\"{filename}\"")) {
                resp_headers.insert(axum::http::header::CONTENT_DISPOSITION, disp);
            }
            (StatusCode::OK, resp_headers, bytes).into_response()
        }
        Err(err) => domain_error(err),
    }
}

#[derive(Debug, Deserialize)]
pub struct ThermalParams {
    #[serde(rename = "tenantId")]
    pub tenant_id: Option<Uuid>,
    pub format: Option<String>,
}

async fn get_invoice_thermal_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Query(params): Query<ThermalParams>,
) -> Response {
    let tenant_id = match authorized_tenant_id(
        &headers,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
            "OPERADOR_FACTURACAO",
            "BILLING_OPERATOR",
            "OPERADOR_CAIXA",
            "CASHIER",
        ],
    ) {
        Ok(tenant_id) => tenant_id,
        Err(response) => return response.into_response(),
    };
    if params
        .tenant_id
        .is_some_and(|requested| requested != tenant_id)
    {
        return forbidden_tenant().into_response();
    }

    let query = GetInvoiceQuery {
        invoice_id: Some(id),
        tenant_id: Some(tenant_id),
        document_number: None,
    };

    let invoice = match state.get_invoice.execute(query).await {
        Ok(invoice) => invoice,
        Err(err) => return domain_error(err),
    };

    let tenant = load_tenant_by_id(&state.pool, tenant_id).await;
    let company_name = tenant
        .as_ref()
        .and_then(|t| t.trade_name.as_deref())
        .filter(|s| !s.trim().is_empty())
        .or_else(|| tenant.as_ref().map(|t| t.company_name.as_str()))
        .unwrap_or("Kudiba ERP");
    let software_cert = tenant
        .as_ref()
        .and_then(|t| t.agt_cert_number.as_deref())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(&state.config.agt_software_cert);
    let requested_format = params.format.as_deref().unwrap_or("pdf").to_lowercase();

    if requested_format == "text" || requested_format == "txt" {
        match crate::infrastructure::reports::InvoiceThermalGenerator::generate_text(
            &invoice,
            company_name,
            software_cert,
        ) {
            Ok(text) => {
                let mut resp_headers = HeaderMap::new();
                resp_headers.insert(
                    axum::http::header::CONTENT_TYPE,
                    HeaderValue::from_static("text/plain; charset=utf-8"),
                );
                (StatusCode::OK, resp_headers, text).into_response()
            }
            Err(err) => domain_error(err),
        }
    } else {
        match crate::infrastructure::reports::InvoiceThermalGenerator::generate_pdf(
            &invoice,
            company_name,
            software_cert,
        ) {
            Ok(bytes) => {
                let mut resp_headers = HeaderMap::new();
                resp_headers.insert(
                    axum::http::header::CONTENT_TYPE,
                    HeaderValue::from_static("application/pdf"),
                );
                let filename = format!(
                    "TALAO_{}.pdf",
                    invoice.document_number.replace(['/', ' '], "_")
                );
                if let Ok(disp) = HeaderValue::from_str(&format!("inline; filename=\"{filename}\""))
                {
                    resp_headers.insert(axum::http::header::CONTENT_DISPOSITION, disp);
                }
                (StatusCode::OK, resp_headers, bytes).into_response()
            }
            Err(err) => domain_error(err),
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct QrParams {
    #[serde(rename = "tenantId")]
    pub tenant_id: Option<Uuid>,
    pub format: Option<String>,
}

async fn get_invoice_qr_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Query(params): Query<QrParams>,
) -> Response {
    let tenant_id = match authorized_tenant_id(
        &headers,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
            "OPERADOR_FACTURACAO",
            "BILLING_OPERATOR",
        ],
    ) {
        Ok(tenant_id) => tenant_id,
        Err(response) => return response.into_response(),
    };
    if params
        .tenant_id
        .is_some_and(|requested| requested != tenant_id)
    {
        return forbidden_tenant().into_response();
    }

    let query = GetInvoiceQuery {
        invoice_id: Some(id),
        tenant_id: Some(tenant_id),
        document_number: None,
    };

    let invoice = match state.get_invoice.execute(query).await {
        Ok(invoice) => invoice,
        Err(err) => return domain_error(err),
    };

    let payload = crate::domain::services::fiscal_qr::AgtQrCodeService::build_payload(
        &invoice,
        &state.config.agt_software_cert,
    );

    let requested_format = params.format.as_deref().unwrap_or("json").to_lowercase();
    if requested_format == "svg" {
        match crate::domain::services::fiscal_qr::AgtQrCodeService::generate_svg(&payload, 4) {
            Ok(svg) => {
                let mut resp_headers = HeaderMap::new();
                resp_headers.insert(
                    axum::http::header::CONTENT_TYPE,
                    HeaderValue::from_static("image/svg+xml"),
                );
                (StatusCode::OK, resp_headers, svg).into_response()
            }
            Err(err) => domain_error(err),
        }
    } else if requested_format == "ascii" || requested_format == "txt" {
        match crate::domain::services::fiscal_qr::AgtQrCodeService::generate_ascii(&payload) {
            Ok(ascii) => {
                let mut resp_headers = HeaderMap::new();
                resp_headers.insert(
                    axum::http::header::CONTENT_TYPE,
                    HeaderValue::from_static("text/plain; charset=utf-8"),
                );
                (StatusCode::OK, resp_headers, ascii).into_response()
            }
            Err(err) => domain_error(err),
        }
    } else {
        let svg =
            crate::domain::services::fiscal_qr::AgtQrCodeService::generate_svg(&payload, 4).ok();
        (
            StatusCode::OK,
            Json(json!({
                "documentNumber": invoice.document_number,
                "validationChars": invoice.validation_chars,
                "softwareCert": state.config.agt_software_cert,
                "qrPayload": payload,
                "svg": svg,
            })),
        )
            .into_response()
    }
}

async fn public_key_handler(State(state): State<AppState>) -> Json<serde_json::Value> {
    Json(json!({
        "keyVersion": state.signer.key_version(),
        "publicKeyPem": state.signer.public_key_pem(),
        "algorithm": "RSA-2048 / SHA-256 PKCS#1 v1.5",
    }))
}

async fn sign_direct_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(command): Json<SignDirectCommand>,
) -> Response {
    if !state.config.allow_local_contingency {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({
                "type": "https://api.kudiba.ao/errors/forbidden",
                "title": "Assinatura Direta Desativada",
                "status": 403,
                "detail": "A assinatura direta sem registo de fatura exige ALLOW_LOCAL_CONTINGENCY=true.",
                "code": "DIRECT_SIGN_DISABLED",
            })),
        )
            .into_response();
    }
    if let Err(response) = authorize_tenant(
        &headers,
        command.tenant_id,
        &["ADMIN", "ADMINISTRADOR", "GESTOR"],
    ) {
        return response.into_response();
    }

    match state.sign_direct.execute(command).await {
        Ok(result) => Json(result).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn verify_signature_handler(
    State(state): State<AppState>,
    Json(query): Json<VerifySignatureQuery>,
) -> Json<serde_json::Value> {
    let result = state.verify_signature.execute(query).await;
    Json(serde_json::to_value(result).unwrap_or_else(|_| json!({ "isValid": false })))
}

async fn validate_series_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(query): Json<ValidateSeriesSequenceQuery>,
) -> Response {
    let requested_tenant = match Uuid::parse_str(&query.tenant_id) {
        Ok(tenant_id) => tenant_id,
        Err(_) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({ "error": "tenantId inválido." })),
            )
                .into_response()
        }
    };
    if let Err(response) = authorize_tenant(
        &headers,
        requested_tenant,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
            "OPERADOR_FACTURACAO",
            "BILLING_OPERATOR",
        ],
    ) {
        return response.into_response();
    }

    match state.validate_series.execute(query).await {
        Ok(result) => Json(result).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn list_tax_regimes_handler(State(state): State<AppState>) -> Response {
    match state.list_tax_regimes.execute().await {
        Ok(regimes) => Json(json!({ "regimes": regimes })).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn resolve_tax_regime_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(command): Json<ResolveTaxRegimeCommand>,
) -> Response {
    if let Err(response) = authorize_tenant(
        &headers,
        command.tenant_id,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
        ],
    ) {
        return response.into_response();
    }

    match state.resolve_tax_regime.execute(command).await {
        Ok(result) => Json(result).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn get_tax_regime_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(tenant_id): Path<Uuid>,
) -> Response {
    if let Err(response) = authorize_tenant(
        &headers,
        tenant_id,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
        ],
    ) {
        return response.into_response();
    }

    match state
        .get_tax_regime
        .execute(GetTaxRegimeQuery { tenant_id })
        .await
    {
        Ok(result) => Json(result).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn validate_exemption_code_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((_tenant_id, code)): Path<(Uuid, String)>,
) -> Response {
    if let Err(response) = authorize_tenant(
        &headers,
        _tenant_id,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
            "OPERADOR_FACTURACAO",
            "BILLING_OPERATOR",
        ],
    ) {
        return response.into_response();
    }

    match state.validate_exemption_code.execute(&code).await {
        Ok(exists) => Json(json!({
            "code": code.trim().to_uppercase(),
            "exists": exists,
        }))
        .into_response(),
        Err(err) => domain_error(err),
    }
}

#[derive(Debug, Deserialize)]
pub struct SaftQueryParams {
    #[serde(rename = "tenantId")]
    pub tenant_id: Uuid,
    pub year: i32,
    pub month: Option<u32>,
}

async fn export_saft_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(params): Query<SaftQueryParams>,
) -> Response {
    if let Err(response) = authorize_tenant(
        &headers,
        params.tenant_id,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
        ],
    ) {
        return response.into_response();
    }

    let query = ExportSaftQuery {
        tenant_id: params.tenant_id,
        fiscal_year: params.year,
        fiscal_month: params.month,
    };

    match state.export_saft.execute(query).await {
        Ok(result) => {
            let mut headers = axum::http::HeaderMap::new();
            headers.insert(
                axum::http::header::CONTENT_TYPE,
                axum::http::HeaderValue::from_static("application/xml; charset=utf-8"),
            );
            if let Ok(disposition) = axum::http::HeaderValue::from_str(&format!(
                "attachment; filename=\"{}\"",
                result.filename
            )) {
                headers.insert(axum::http::header::CONTENT_DISPOSITION, disposition);
            }
            (StatusCode::OK, headers, result.xml_content).into_response()
        }
        Err(err) => domain_error(err),
    }
}

#[derive(Debug, Deserialize)]
pub struct ValidateSaftPayload {
    pub xml_content: String,
}

async fn validate_saft_handler(
    headers: HeaderMap,
    Json(payload): Json<ValidateSaftPayload>,
) -> Response {
    if let Err(response) = authorize_role(
        &headers,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
        ],
    ) {
        return response.into_response();
    }

    match crate::infrastructure::saft::SaftValidator::validate_xml(&payload.xml_content) {
        Ok(_) => (
            StatusCode::OK,
            Json(json!({
                "valid": true,
                "schema": "AO_1.01_01",
                "message": "Ficheiro SAF-T (AO) estritamente válido segundo o schema oficial XSD."
            })),
        )
            .into_response(),
        Err(err) => (
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(json!({
                "valid": false,
                "schema": "AO_1.01_01",
                "error": err.to_string()
            })),
        )
            .into_response(),
    }
}

#[derive(Debug, Deserialize)]
pub struct TriggerSaftJobPayload {
    #[serde(rename = "tenantId")]
    pub tenant_id: Uuid,
    #[serde(rename = "fiscalYear")]
    pub fiscal_year: i32,
    #[serde(rename = "fiscalMonth")]
    pub fiscal_month: Option<u32>,
}

async fn trigger_saft_job_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<TriggerSaftJobPayload>,
) -> Response {
    if let Err(response) = authorize_tenant(
        &headers,
        payload.tenant_id,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
        ],
    ) {
        return response.into_response();
    }

    let job_id =
        state
            .saft_jobs
            .enqueue(payload.tenant_id, payload.fiscal_year, payload.fiscal_month);

    let query = ExportSaftQuery {
        tenant_id: payload.tenant_id,
        fiscal_year: payload.fiscal_year,
        fiscal_month: payload.fiscal_month,
    };

    let export_saft = state.export_saft.clone();
    let saft_jobs = state.saft_jobs.clone();
    let job_id_cloned = job_id.clone();

    tokio::spawn(async move {
        saft_jobs.mark_processing(&job_id_cloned);
        match export_saft.execute(query).await {
            Ok(res) => {
                saft_jobs.mark_completed(
                    &job_id_cloned,
                    res.filename,
                    res.invoice_count,
                    res.total_gross,
                    res.xml_content,
                );
            }
            Err(err) => {
                saft_jobs.mark_failed(&job_id_cloned, err.to_string());
            }
        }
    });

    (
        StatusCode::ACCEPTED,
        Json(json!({
            "jobId": job_id,
            "status": "QUEUED",
            "estimatedTime": "30s"
        })),
    )
        .into_response()
}

async fn get_saft_job_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(job_id): Path<String>,
) -> Response {
    let job = match state.saft_jobs.get_job(&job_id) {
        Some(job) => job,
        None => {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({ "error": "Trabalho SAF-T não encontrado." })),
            )
                .into_response()
        }
    };

    if let Err(response) = authorize_tenant(
        &headers,
        job.tenant_id,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
        ],
    ) {
        return response.into_response();
    }

    Json(job).into_response()
}

async fn download_saft_job_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(job_id): Path<String>,
) -> Response {
    let job = match state.saft_jobs.get_job(&job_id) {
        Some(job) => job,
        None => {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({ "error": "Trabalho SAF-T não encontrado." })),
            )
                .into_response()
        }
    };

    if let Err(response) = authorize_tenant(
        &headers,
        job.tenant_id,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
        ],
    ) {
        return response.into_response();
    }

    if job.status == "PROCESSING" || job.status == "QUEUED" {
        return (
            StatusCode::ACCEPTED,
            Json(json!({
                "jobId": job.job_id,
                "status": job.status,
                "message": "O ficheiro SAF-T ainda se encontra em processamento."
            })),
        )
            .into_response();
    }

    if job.status == "FAILED" {
        return (
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(json!({
                "jobId": job.job_id,
                "status": "FAILED",
                "error": job.error.unwrap_or_else(|| "Erro desconhecido durante a exportação SAF-T.".to_string())
            })),
        )
            .into_response();
    }

    let xml = match job.xml_content {
        Some(xml) => xml,
        None => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": "Conteúdo XML indisponível." })),
            )
                .into_response()
        }
    };

    let filename = job
        .filename
        .unwrap_or_else(|| format!("SAFT_AO_{}.xml", job.job_id));
    let mut resp_headers = HeaderMap::new();
    resp_headers.insert(
        axum::http::header::CONTENT_TYPE,
        HeaderValue::from_static("application/xml; charset=utf-8"),
    );
    if let Ok(disposition) = HeaderValue::from_str(&format!("attachment; filename=\"{filename}\""))
    {
        resp_headers.insert(axum::http::header::CONTENT_DISPOSITION, disposition);
    }

    (StatusCode::OK, resp_headers, xml).into_response()
}

#[derive(Debug, Deserialize)]
pub struct FiscalReportQueryParams {
    #[serde(rename = "tenantId")]
    pub tenant_id: Uuid,
    pub year: i32,
    pub month: Option<u32>,
    pub from_date: Option<chrono::NaiveDate>,
    pub to_date: Option<chrono::NaiveDate>,
    pub format: Option<String>,
}

async fn fiscal_report_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(params): Query<FiscalReportQueryParams>,
) -> Response {
    if let Err(response) = authorize_tenant(
        &headers,
        params.tenant_id,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
        ],
    ) {
        return response.into_response();
    }

    match state
        .fiscal_reports
        .execute(FiscalReportQuery {
            tenant_id: params.tenant_id,
            fiscal_year: params.year,
            fiscal_month: params.month,
            from_date: params.from_date,
            to_date: params.to_date,
        })
        .await
    {
        Ok(report) => {
            let requested_format = params
                .format
                .as_deref()
                .map(|s| s.to_lowercase())
                .unwrap_or_else(|| {
                    if let Some(accept) = headers
                        .get(axum::http::header::ACCEPT)
                        .and_then(|v| v.to_str().ok())
                    {
                        if accept.contains("application/pdf") {
                            "pdf".to_string()
                        } else if accept.contains("spreadsheet") || accept.contains("excel") {
                            "xlsx".to_string()
                        } else {
                            "json".to_string()
                        }
                    } else {
                        "json".to_string()
                    }
                });

            if requested_format == "xlsx" || requested_format == "excel" {
                build_excel_report_response(&report)
            } else if requested_format == "pdf" {
                build_pdf_report_response(&report)
            } else {
                Json(report).into_response()
            }
        }
        Err(err) => domain_error(err),
    }
}

async fn fiscal_report_excel_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(params): Query<FiscalReportQueryParams>,
) -> Response {
    if let Err(response) = authorize_tenant(
        &headers,
        params.tenant_id,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
        ],
    ) {
        return response.into_response();
    }

    match state
        .fiscal_reports
        .execute(FiscalReportQuery {
            tenant_id: params.tenant_id,
            fiscal_year: params.year,
            fiscal_month: params.month,
            from_date: params.from_date,
            to_date: params.to_date,
        })
        .await
    {
        Ok(report) => build_excel_report_response(&report),
        Err(err) => domain_error(err),
    }
}

async fn fiscal_report_pdf_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(params): Query<FiscalReportQueryParams>,
) -> Response {
    if let Err(response) = authorize_tenant(
        &headers,
        params.tenant_id,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
        ],
    ) {
        return response.into_response();
    }

    match state
        .fiscal_reports
        .execute(FiscalReportQuery {
            tenant_id: params.tenant_id,
            fiscal_year: params.year,
            fiscal_month: params.month,
            from_date: params.from_date,
            to_date: params.to_date,
        })
        .await
    {
        Ok(report) => build_pdf_report_response(&report),
        Err(err) => domain_error(err),
    }
}

fn build_excel_report_response(
    report: &crate::application::queries::fiscal_reports::FiscalReportResult,
) -> Response {
    match crate::infrastructure::reports::TaxExcelReportGenerator::generate_xlsx(report) {
        Ok(bytes) => {
            let mut headers = HeaderMap::new();
            headers.insert(
                axum::http::header::CONTENT_TYPE,
                HeaderValue::from_static(
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                ),
            );
            let filename = match report.fiscal_month {
                Some(m) => format!("MAPA_FISCAL_IVA_{}_{:02}.xlsx", report.fiscal_year, m),
                None => format!("MAPA_FISCAL_IVA_{}_ANUAL.xlsx", report.fiscal_year),
            };
            if let Ok(disp) = HeaderValue::from_str(&format!("attachment; filename=\"{filename}\""))
            {
                headers.insert(axum::http::header::CONTENT_DISPOSITION, disp);
            }
            (StatusCode::OK, headers, bytes).into_response()
        }
        Err(err) => domain_error(err),
    }
}

fn build_pdf_report_response(
    report: &crate::application::queries::fiscal_reports::FiscalReportResult,
) -> Response {
    match crate::infrastructure::reports::TaxPdfReportGenerator::generate_pdf(report) {
        Ok(bytes) => {
            let mut headers = HeaderMap::new();
            headers.insert(
                axum::http::header::CONTENT_TYPE,
                HeaderValue::from_static("application/pdf"),
            );
            let filename = match report.fiscal_month {
                Some(m) => format!("MAPA_FISCAL_IVA_{}_{:02}.pdf", report.fiscal_year, m),
                None => format!("MAPA_FISCAL_IVA_{}_ANUAL.pdf", report.fiscal_year),
            };
            if let Ok(disp) = HeaderValue::from_str(&format!("attachment; filename=\"{filename}\""))
            {
                headers.insert(axum::http::header::CONTENT_DISPOSITION, disp);
            }
            (StatusCode::OK, headers, bytes).into_response()
        }
        Err(err) => domain_error(err),
    }
}

#[derive(Debug, Deserialize)]
pub struct FiscalAuditTrailQueryParams {
    #[serde(rename = "tenantId")]
    pub tenant_id: Option<Uuid>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
    pub action: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct FiscalAuditTrailEntry {
    pub audit_id: Uuid,
    pub tenant_id: Uuid,
    pub table_name: String,
    pub action: String,
    pub document_reference: Option<String>,
    pub payload: serde_json::Value,
    pub actor_user_id: Option<String>,
    pub ip_address: Option<String>,
    pub created_at: chrono::DateTime<chrono::Utc>,
}

async fn fiscal_audit_trail_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(params): Query<FiscalAuditTrailQueryParams>,
) -> Response {
    let allowed_roles = [
        "ADMIN",
        "ADMINISTRADOR",
        "SUPER_ADMIN",
        "AUDITOR",
        "GESTOR",
        "CONTABILISTA",
    ];
    let authorized_tenant = match authorized_tenant_id(&headers, &allowed_roles) {
        Ok(t) => t,
        Err(err) => return err.into_response(),
    };

    let target_tenant = params.tenant_id.unwrap_or(authorized_tenant);
    if target_tenant != authorized_tenant {
        return forbidden_tenant().into_response();
    }

    let limit = params.limit.unwrap_or(100).clamp(1, 500);
    let offset = params.offset.unwrap_or(0).max(0);

    let query_res = match params.action {
        Some(ref act) if !act.trim().is_empty() => {
            sqlx::query(
                r#"
                SELECT 
                    audit_id,
                    tenant_id,
                    table_name,
                    action,
                    document_reference,
                    payload::text AS payload,
                    actor_user_id,
                    ip_address::text AS ip_address,
                    created_at
                FROM kudiba_audit.fiscal_audit_trail
                WHERE tenant_id = $1 AND action = $2
                ORDER BY created_at DESC
                LIMIT $3 OFFSET $4
                "#,
            )
            .bind(target_tenant)
            .bind(act.trim())
            .bind(limit)
            .bind(offset)
            .fetch_all(&state.pool)
            .await
        }
        _ => {
            sqlx::query(
                r#"
                SELECT 
                    audit_id,
                    tenant_id,
                    table_name,
                    action,
                    document_reference,
                    payload::text AS payload,
                    actor_user_id,
                    ip_address::text AS ip_address,
                    created_at
                FROM kudiba_audit.fiscal_audit_trail
                WHERE tenant_id = $1
                ORDER BY created_at DESC
                LIMIT $2 OFFSET $3
                "#,
            )
            .bind(target_tenant)
            .bind(limit)
            .bind(offset)
            .fetch_all(&state.pool)
            .await
        }
    };

    match query_res {
        Ok(rows) => {
            let items: Vec<FiscalAuditTrailEntry> = rows
                .iter()
                .map(|r| {
                    let payload_str: String = r.get("payload");
                    let payload: serde_json::Value =
                        serde_json::from_str(&payload_str).unwrap_or(serde_json::Value::Null);

                    FiscalAuditTrailEntry {
                        audit_id: r.get("audit_id"),
                        tenant_id: r.get("tenant_id"),
                        table_name: r.get("table_name"),
                        action: r.get("action"),
                        document_reference: r.get("document_reference"),
                        payload,
                        actor_user_id: r.get("actor_user_id"),
                        ip_address: r.get("ip_address"),
                        created_at: r.get("created_at"),
                    }
                })
                .collect();

            (
                StatusCode::OK,
                Json(serde_json::json!({
                    "items": items,
                    "total": items.len()
                })),
            )
                .into_response()
        }
        Err(err) => {
            tracing::error!("Erro ao consultar trilha fiscal de auditoria: {:?}", err);
            ApiError::new(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Falha ao consultar registos de auditoria fiscal.",
            )
            .into_response()
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct SystemAuditTrailQueryParams {
    #[serde(rename = "tenantId")]
    pub tenant_id: Option<Uuid>,
    pub module: Option<String>,
    pub action: Option<String>,
    pub search: Option<String>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(Debug, Serialize)]
pub struct SystemAuditTrailEntry {
    pub id: Uuid,
    pub tenant_id: Uuid,
    pub module: String,
    pub action: String,
    pub entity_type: String,
    pub entity_id: Option<String>,
    pub document_reference: Option<String>,
    pub actor_user_id: Option<String>,
    pub actor_name: Option<String>,
    pub ip_address: Option<String>,
    pub details: serde_json::Value,
    pub created_at: chrono::DateTime<chrono::Utc>,
}

async fn system_audit_trail_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(params): Query<SystemAuditTrailQueryParams>,
) -> Response {
    let allowed_roles = [
        "ADMIN",
        "ADMINISTRADOR",
        "SUPER_ADMIN",
        "AUDITOR",
        "GESTOR",
        "CONTABILISTA",
    ];
    let authorized_tenant = match authorized_tenant_id(&headers, &allowed_roles) {
        Ok(t) => t,
        Err(err) => return err.into_response(),
    };

    let target_tenant = params.tenant_id.unwrap_or(authorized_tenant);
    if target_tenant != authorized_tenant {
        return forbidden_tenant().into_response();
    }

    let limit = params.limit.unwrap_or(150).clamp(1, 500);
    let offset = params.offset.unwrap_or(0).max(0);

    let mut builder = sqlx::QueryBuilder::<sqlx::Postgres>::new(
        r#"
        SELECT 
            id,
            tenant_id,
            module,
            action,
            entity_type,
            entity_id,
            document_reference,
            actor_user_id,
            actor_name,
            ip_address::text AS ip_address,
            details::text AS details,
            created_at
        FROM kudiba_audit.system_audit_trail
        WHERE tenant_id = 
        "#,
    );
    builder.push_bind(target_tenant);

    if let Some(ref m) = params.module {
        if !m.trim().is_empty() && m.trim().to_uppercase() != "ALL" {
            builder.push(" AND UPPER(module) = ");
            builder.push_bind(m.trim().to_uppercase());
        }
    }

    if let Some(ref a) = params.action {
        if !a.trim().is_empty() && a.trim().to_uppercase() != "ALL" {
            builder.push(" AND UPPER(action) = ");
            builder.push_bind(a.trim().to_uppercase());
        }
    }

    if let Some(ref q) = params.search {
        let clean_q = q.trim();
        if !clean_q.is_empty() {
            builder.push(" AND (document_reference ILIKE ");
            builder.push_bind(format!("%{}%", clean_q));
            builder.push(" OR action ILIKE ");
            builder.push_bind(format!("%{}%", clean_q));
            builder.push(" OR actor_name ILIKE ");
            builder.push_bind(format!("%{}%", clean_q));
            builder.push(" OR entity_type ILIKE ");
            builder.push_bind(format!("%{}%", clean_q));
            builder.push(")");
        }
    }

    builder.push(" ORDER BY created_at DESC LIMIT ");
    builder.push_bind(limit);
    builder.push(" OFFSET ");
    builder.push_bind(offset);

    let query_res = builder.build().fetch_all(&state.pool).await;

    match query_res {
        Ok(rows) => {
            let items: Vec<SystemAuditTrailEntry> = rows
                .iter()
                .map(|r| {
                    let details_str: String = r.get("details");
                    let details: serde_json::Value =
                        serde_json::from_str(&details_str).unwrap_or(serde_json::Value::Null);

                    SystemAuditTrailEntry {
                        id: r.get("id"),
                        tenant_id: r.get("tenant_id"),
                        module: r.get("module"),
                        action: r.get("action"),
                        entity_type: r.get("entity_type"),
                        entity_id: r.get("entity_id"),
                        document_reference: r.get("document_reference"),
                        actor_user_id: r.get("actor_user_id"),
                        actor_name: r.get("actor_name"),
                        ip_address: r.get("ip_address"),
                        details,
                        created_at: r.get("created_at"),
                    }
                })
                .collect();

            let count_res: Result<(i64,), sqlx::Error> = sqlx::query_as(
                "SELECT COUNT(*) FROM kudiba_audit.system_audit_trail WHERE tenant_id = $1",
            )
            .bind(target_tenant)
            .fetch_one(&state.pool)
            .await;

            let total = count_res.map(|(c,)| c).unwrap_or(items.len() as i64);

            (
                StatusCode::OK,
                Json(serde_json::json!({
                    "items": items,
                    "total": total
                })),
            )
                .into_response()
        }
        Err(err) => {
            tracing::error!("Erro ao consultar trilha geral de auditoria: {:?}", err);
            ApiError::new(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Falha ao consultar registos da trilha geral de auditoria.",
            )
            .into_response()
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct DashboardSummaryQueryParams {
    pub year: Option<i32>,
}

async fn dashboard_summary_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(params): Query<DashboardSummaryQueryParams>,
) -> Response {
    let tenant_id = match authorized_tenant_id(
        &headers,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
            "OPERADOR_FACTURACAO",
            "BILLING_OPERATOR",
        ],
    ) {
        Ok(t) => t,
        Err(resp) => return resp.into_response(),
    };

    let year = params.year.unwrap_or_else(|| Utc::now().year());
    let query =
        crate::application::queries::dashboard_summary::DashboardSummaryQuery { tenant_id, year };

    match state.dashboard_summary.execute(query).await {
        Ok(summary) => Json(summary).into_response(),
        Err(err) => domain_error(err),
    }
}

#[derive(Debug, Deserialize)]
pub struct PosReportQueryParams {
    #[serde(rename = "tenantId")]
    pub tenant_id: Option<Uuid>,
    pub date: Option<chrono::NaiveDate>,
    pub from_date: Option<chrono::NaiveDate>,
    pub to_date: Option<chrono::NaiveDate>,
    #[serde(rename = "posTerminalId", alias = "seriesCode")]
    pub pos_terminal_id: Option<String>,
    pub format: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloseZReportPayload {
    pub tenant_id: Option<Uuid>,
    pub fiscal_year: Option<i32>,
    pub date: Option<chrono::NaiveDate>,
    #[serde(alias = "seriesCode")]
    pub pos_terminal_id: Option<String>,
    pub format: Option<String>,
}

async fn pos_leitura_x_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(params): Query<PosReportQueryParams>,
) -> Response {
    let tenant_id = match authorized_tenant_id(
        &headers,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
            "OPERADOR_CAIXA",
            "OPERADOR_FACTURACAO",
            "BILLING_OPERATOR",
        ],
    ) {
        Ok(t) => t,
        Err(resp) => return resp.into_response(),
    };
    if params
        .tenant_id
        .is_some_and(|requested| requested != tenant_id)
    {
        return forbidden_tenant().into_response();
    }

    let date = params
        .date
        .unwrap_or_else(|| chrono::Utc::now().date_naive());
    let query = crate::application::queries::pos_reports::PosDailyReportQuery {
        tenant_id,
        date,
        pos_terminal_id: params.pos_terminal_id,
    };

    match state.pos_reports.execute_leitura_x(query).await {
        Ok(report) => Json(report).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn pos_leitura_x_thermal_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(params): Query<PosReportQueryParams>,
) -> Response {
    let tenant_id = match authorized_tenant_id(
        &headers,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
            "OPERADOR_CAIXA",
            "OPERADOR_FACTURACAO",
            "BILLING_OPERATOR",
        ],
    ) {
        Ok(t) => t,
        Err(resp) => return resp.into_response(),
    };
    if params
        .tenant_id
        .is_some_and(|requested| requested != tenant_id)
    {
        return forbidden_tenant().into_response();
    }

    let date = params
        .date
        .unwrap_or_else(|| chrono::Utc::now().date_naive());
    let query = crate::application::queries::pos_reports::PosDailyReportQuery {
        tenant_id,
        date,
        pos_terminal_id: params.pos_terminal_id,
    };

    let report = match state.pos_reports.execute_leitura_x(query).await {
        Ok(r) => r,
        Err(err) => return domain_error(err),
    };

    let requested_format = params.format.as_deref().unwrap_or("pdf").to_lowercase();
    if requested_format == "text" || requested_format == "txt" {
        let text = crate::application::queries::pos_reports::PosReportsUseCase::render_thermal_text(
            &report,
        );
        let mut resp_headers = HeaderMap::new();
        resp_headers.insert(
            axum::http::header::CONTENT_TYPE,
            HeaderValue::from_static("text/plain; charset=utf-8"),
        );
        (StatusCode::OK, resp_headers, text).into_response()
    } else {
        match crate::application::queries::pos_reports::PosReportsUseCase::render_thermal_pdf(
            &report,
        ) {
            Ok(pdf) => {
                let mut resp_headers = HeaderMap::new();
                resp_headers.insert(
                    axum::http::header::CONTENT_TYPE,
                    HeaderValue::from_static("application/pdf"),
                );
                (StatusCode::OK, resp_headers, pdf).into_response()
            }
            Err(err) => domain_error(err),
        }
    }
}

async fn pos_z_reports_history_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(params): Query<PosReportQueryParams>,
) -> Response {
    let tenant_id = match authorized_tenant_id(
        &headers,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
            "OPERADOR_CAIXA",
            "OPERADOR_FACTURACAO",
            "BILLING_OPERATOR",
        ],
    ) {
        Ok(t) => t,
        Err(resp) => return resp.into_response(),
    };
    if params
        .tenant_id
        .is_some_and(|requested| requested != tenant_id)
    {
        return forbidden_tenant().into_response();
    }

    let query = crate::application::queries::pos_reports::ZReportListQuery {
        tenant_id,
        from: params.from_date.or(params.date),
        to: params.to_date.or(params.date),
        pos_terminal_id: params.pos_terminal_id,
        limit: None,
    };

    match state.pos_reports.execute_list_z_reports(query).await {
        Ok(reports) => Json(reports).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn pos_fecho_z_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<CloseZReportPayload>,
) -> Response {
    let tenant_id = match authorized_tenant_id(
        &headers,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
            "OPERADOR_FACTURACAO",
            "BILLING_OPERATOR",
            "OPERADOR_CAIXA",
            "CASHIER",
        ],
    ) {
        Ok(t) => t,
        Err(resp) => return resp.into_response(),
    };
    if payload
        .tenant_id
        .is_some_and(|requested| requested != tenant_id)
    {
        return forbidden_tenant().into_response();
    }

    let date = payload
        .date
        .unwrap_or_else(|| chrono::Utc::now().date_naive());
    let fiscal_year = payload
        .fiscal_year
        .unwrap_or_else(|| chrono::Datelike::year(&date));
    let actor_user_id = headers
        .get("x-user-id")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    let command = crate::application::queries::pos_reports::CloseZReportCommand {
        actor_user_id,
        tenant_id,
        fiscal_year,
        date,
        pos_terminal_id: payload.pos_terminal_id,
    };

    match state.pos_reports.execute_fecho_z(command).await {
        Ok(report) => {
            let actor_str = headers
                .get("x-user-id")
                .or_else(|| headers.get("X-Resolved-User-ID"))
                .and_then(|v| v.to_str().ok())
                .unwrap_or("operador_pos");
            let doc_ref = report
                .z_report_number
                .clone()
                .unwrap_or_else(|| format!("Z-{}", report.date));
            let details = serde_json::json!({
                "z_report_number": report.z_report_number,
                "z_report_sequence": report.z_report_sequence,
                "date": report.date,
                "gross_sales_total": report.gross_sales_total,
                "vat_total": report.vat_total,
                "final_total": report.final_total,
                "invoices_count": report.invoices_count,
            })
            .to_string();

            let _ = sqlx::query(
                r#"
                INSERT INTO kudiba_audit.system_audit_trail
                    (tenant_id, module, action, entity_type, entity_id, document_reference, actor_user_id, actor_name, details, created_at)
                VALUES ($1, 'FATURACAO', 'FECHO_FISCAL_Z', 'FECHO_Z', $2, $3, $4, 'Operador POS', $5::jsonb, NOW())
                "#,
            )
            .bind(tenant_id)
            .bind(doc_ref.clone())
            .bind(&doc_ref)
            .bind(actor_str)
            .bind(details)
            .execute(&state.pool)
            .await;

            (StatusCode::CREATED, Json(report)).into_response()
        }
        Err(err) => domain_error(err),
    }
}

async fn pos_fecho_z_thermal_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<CloseZReportPayload>,
) -> Response {
    let tenant_id = match authorized_tenant_id(
        &headers,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
            "OPERADOR_FACTURACAO",
            "BILLING_OPERATOR",
            "OPERADOR_CAIXA",
            "CASHIER",
        ],
    ) {
        Ok(t) => t,
        Err(resp) => return resp.into_response(),
    };
    if payload
        .tenant_id
        .is_some_and(|requested| requested != tenant_id)
    {
        return forbidden_tenant().into_response();
    }

    let date = payload
        .date
        .unwrap_or_else(|| chrono::Utc::now().date_naive());
    let fiscal_year = payload
        .fiscal_year
        .unwrap_or_else(|| chrono::Datelike::year(&date));
    let actor_user_id = headers
        .get("x-user-id")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    let command = crate::application::queries::pos_reports::CloseZReportCommand {
        actor_user_id,
        tenant_id,
        fiscal_year,
        date,
        pos_terminal_id: payload.pos_terminal_id,
    };

    let report = match state.pos_reports.execute_fecho_z(command).await {
        Ok(r) => r,
        Err(err) => return domain_error(err),
    };

    let requested_format = payload.format.as_deref().unwrap_or("pdf").to_lowercase();
    if requested_format == "text" || requested_format == "txt" {
        let text = crate::application::queries::pos_reports::PosReportsUseCase::render_thermal_text(
            &report,
        );
        let mut resp_headers = HeaderMap::new();
        resp_headers.insert(
            axum::http::header::CONTENT_TYPE,
            HeaderValue::from_static("text/plain; charset=utf-8"),
        );
        (StatusCode::CREATED, resp_headers, text).into_response()
    } else {
        match crate::application::queries::pos_reports::PosReportsUseCase::render_thermal_pdf(
            &report,
        ) {
            Ok(pdf) => {
                let mut resp_headers = HeaderMap::new();
                resp_headers.insert(
                    axum::http::header::CONTENT_TYPE,
                    HeaderValue::from_static("application/pdf"),
                );
                (StatusCode::CREATED, resp_headers, pdf).into_response()
            }
            Err(err) => domain_error(err),
        }
    }
}

const AGT_ADMIN_ROLES: &[&str] = &[
    "ADMIN",
    "ADMINISTRADOR",
    "GESTOR",
    "CONTABILISTA",
    "ACCOUNTANT",
];

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ListAgtSubmissionsQuery {
    status: Option<String>,
    limit: Option<i64>,
}

fn attach_fe_mode_header(mut response: Response, mode: &str) -> Response {
    if let Ok(value) = HeaderValue::from_str(mode) {
        response
            .headers_mut()
            .insert(header::HeaderName::from_static("x-kudiba-fe-mode"), value);
    }
    response
}

async fn agt_status_handler(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let mut status = state.agt_client.check_heartbeat().await;
    let (queue_summary, tenant_config) = match authorized_tenant_id(&headers, AGT_ADMIN_ROLES) {
        Ok(tenant_id) => {
            let summary = state.sync_agt.queue_summary(tenant_id).await.ok();
            let config = state
                .sync_agt
                .get_electronic_invoicing_config(tenant_id)
                .await
                .ok();
            (summary, config)
        }
        Err(_) => (None, None),
    };

    let basic_auth_configured = state.agt_client.has_basic_auth();
    let fe_mode = if basic_auth_configured {
        tenant_config
            .as_ref()
            .map(|c| c.electronic_invoicing_mode.as_str())
            .unwrap_or("SAFT_ONLY")
    } else {
        "SAFT_ONLY"
    };
    let fe_enabled = basic_auth_configured && tenant_config.as_ref().is_some_and(|c| c.fe_enabled);

    if fe_enabled {
        if let Some(ref summary) = queue_summary {
            status.contingency_active = summary.contingency_queued_count > 0;
        }
    } else {
        status.contingency_active = false;
        status.message = if !basic_auth_configured {
            "Credenciais de acesso (Basic Auth) da AGT ainda não configuradas. Todos os clientes permanecem no modelo SAF-T (AO)."
                .to_string()
        } else {
            "Organização em regime tradicional (SAF-T AO). Faturação Eletrónica AGT não ativada."
                .to_string()
        };
    }

    let mut payload = serde_json::to_value(status).unwrap_or_else(|_| json!({ "isOnline": false }));
    if let Some(obj) = payload.as_object_mut() {
        obj.insert(
            "agtBasicAuthConfigured".to_string(),
            json!(basic_auth_configured),
        );
        if let Some(summary) = queue_summary {
            obj.insert(
                "queueSummary".to_string(),
                serde_json::to_value(summary).unwrap_or_else(|_| json!({})),
            );
        }
        if let Some(ref config) = tenant_config {
            obj.insert(
                "tenantKeyConfigured".to_string(),
                json!(config.tenant_key_configured),
            );
            obj.insert("electronicInvoicingMode".to_string(), json!(fe_mode));
            obj.insert("feEnabled".to_string(), json!(fe_enabled));
            obj.insert("feAdhesionDate".to_string(), json!(config.fe_adhesion_date));
        }
    }
    let response = (StatusCode::OK, Json(payload)).into_response();
    attach_fe_mode_header(response, fe_mode)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateAgtModePayload {
    #[serde(alias = "electronic_invoicing_mode", alias = "mode")]
    electronic_invoicing_mode: String,
    #[serde(default, alias = "fe_adhesion_date")]
    fe_adhesion_date: Option<String>,
}

async fn get_agt_mode_handler(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, AGT_ADMIN_ROLES) {
        Ok(tenant_id) => tenant_id,
        Err(response) => return response.into_response(),
    };

    match state
        .sync_agt
        .get_electronic_invoicing_config(tenant_id)
        .await
    {
        Ok(config) => {
            let mode = config.electronic_invoicing_mode.clone();
            attach_fe_mode_header((StatusCode::OK, Json(config)).into_response(), &mode)
        }
        Err(err) => domain_error(err),
    }
}

async fn update_agt_mode_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<UpdateAgtModePayload>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, AGT_ADMIN_ROLES) {
        Ok(tenant_id) => tenant_id,
        Err(response) => return response.into_response(),
    };

    let parsed_date = match payload
        .fe_adhesion_date
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        None => None,
        Some(raw) => match chrono::DateTime::parse_from_rfc3339(raw) {
            Ok(dt) => Some(dt.with_timezone(&Utc)),
            Err(_) => match chrono::NaiveDate::parse_from_str(raw, "%Y-%m-%d") {
                Ok(date) => date
                    .and_hms_opt(0, 0, 0)
                    .map(|ndt| chrono::DateTime::<Utc>::from_naive_utc_and_offset(ndt, Utc)),
                Err(_) => {
                    return domain_error(DomainError::invalid(
                        "Data de adesão inválida. Utilize o formato YYYY-MM-DD ou ISO-8601.",
                    ));
                }
            },
        },
    };

    match state
        .sync_agt
        .set_electronic_invoicing_mode(tenant_id, &payload.electronic_invoicing_mode, parsed_date)
        .await
    {
        Ok(config) => {
            let mode = config.electronic_invoicing_mode.clone();
            attach_fe_mode_header((StatusCode::OK, Json(config)).into_response(), &mode)
        }
        Err(err) => domain_error(err),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpsertAgtTenantKeyPayload {
    #[serde(alias = "private_key_pem", alias = "privateKey")]
    private_key_pem: String,
    #[serde(default, alias = "key_version")]
    key_version: Option<String>,
}

async fn get_agt_tenant_key_handler(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, AGT_ADMIN_ROLES) {
        Ok(tenant_id) => tenant_id,
        Err(response) => return response.into_response(),
    };

    match state.sync_agt.get_tenant_key_metadata(tenant_id).await {
        Ok(Some(metadata)) => (StatusCode::OK, Json(metadata)).into_response(),
        Ok(None) => (
            StatusCode::OK,
            Json(json!({
                "tenantId": tenant_id,
                "configured": false
            })),
        )
            .into_response(),
        Err(err) => domain_error(err),
    }
}

async fn upsert_agt_tenant_key_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<UpsertAgtTenantKeyPayload>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, AGT_ADMIN_ROLES) {
        Ok(tenant_id) => tenant_id,
        Err(response) => return response.into_response(),
    };

    let actor = headers
        .get("X-Resolved-User-ID")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    match state
        .sync_agt
        .import_tenant_key(
            tenant_id,
            &payload.private_key_pem,
            payload.key_version.as_deref(),
            actor,
        )
        .await
    {
        Ok(metadata) => (StatusCode::OK, Json(metadata)).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn delete_agt_tenant_key_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, AGT_ADMIN_ROLES) {
        Ok(tenant_id) => tenant_id,
        Err(response) => return response.into_response(),
    };

    match state.sync_agt.delete_tenant_key(tenant_id).await {
        Ok(removed) => (
            StatusCode::OK,
            Json(json!({ "tenantId": tenant_id, "removed": removed })),
        )
            .into_response(),
        Err(err) => domain_error(err),
    }
}

async fn sync_agt_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(command): Json<SyncAgtCommand>,
) -> Response {
    if let Err(response) = authorize_tenant(&headers, command.tenant_id, AGT_ADMIN_ROLES) {
        return response.into_response();
    }

    match state.sync_agt.execute(command).await {
        Ok(result) => (StatusCode::OK, Json(result)).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn list_agt_submissions_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<ListAgtSubmissionsQuery>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, AGT_ADMIN_ROLES) {
        Ok(tenant_id) => tenant_id,
        Err(response) => return response.into_response(),
    };

    let limit = query.limit.unwrap_or(50);
    let status_filter = query
        .status
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    match state
        .sync_agt
        .list_submissions(tenant_id, status_filter, limit)
        .await
    {
        Ok(submissions) => {
            (StatusCode::OK, Json(json!({ "submissions": submissions }))).into_response()
        }
        Err(err) => domain_error(err),
    }
}

async fn get_agt_submission_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, AGT_ADMIN_ROLES) {
        Ok(tenant_id) => tenant_id,
        Err(response) => return response.into_response(),
    };

    match state.sync_agt.get_submission(tenant_id, id).await {
        Ok(Some(submission)) => (StatusCode::OK, Json(submission)).into_response(),
        Ok(None) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": format!("Submissão AGT '{id}' não encontrada.") })),
        )
            .into_response(),
        Err(err) => domain_error(err),
    }
}

async fn poll_agt_submission_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, AGT_ADMIN_ROLES) {
        Ok(tenant_id) => tenant_id,
        Err(response) => return response.into_response(),
    };

    match state.sync_agt.poll_submission(tenant_id, id).await {
        Ok(submission) => (StatusCode::OK, Json(submission)).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn retry_agt_submission_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, AGT_ADMIN_ROLES) {
        Ok(tenant_id) => tenant_id,
        Err(response) => return response.into_response(),
    };

    match state.sync_agt.retry_submission(tenant_id, id).await {
        Ok(submission) => (StatusCode::OK, Json(submission)).into_response(),
        Err(err) => domain_error(err),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ListAgtSeriesQuery {
    series_code: Option<String>,
    series_year: Option<i32>,
    document_type: Option<String>,
    series_status: Option<String>,
}

async fn list_agt_series_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<ListAgtSeriesQuery>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, AGT_ADMIN_ROLES) {
        Ok(tenant_id) => tenant_id,
        Err(response) => return response.into_response(),
    };

    let filter = crate::infrastructure::agt::AgtListarSeriesFilter {
        series_code: query.series_code,
        series_year: query.series_year,
        document_type: query.document_type,
        series_status: query.series_status,
    };

    match state.sync_agt.list_agt_series(tenant_id, filter).await {
        Ok(result) => (StatusCode::OK, Json(result)).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn request_agt_series_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(command): Json<crate::application::commands::sync_agt::RequestAgtSeriesCommand>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, AGT_ADMIN_ROLES) {
        Ok(tenant_id) => tenant_id,
        Err(response) => return response.into_response(),
    };

    match state.sync_agt.request_agt_series(tenant_id, command).await {
        Ok(result) => (StatusCode::CREATED, Json(result)).into_response(),
        Err(err) => domain_error(err),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ConsultAgtInvoiceQuery {
    #[serde(alias = "invoice_no", alias = "documentNo", alias = "document_no")]
    invoice_no: String,
}

async fn consult_agt_invoice_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<ConsultAgtInvoiceQuery>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, AGT_ADMIN_ROLES) {
        Ok(tenant_id) => tenant_id,
        Err(response) => return response.into_response(),
    };

    match state
        .sync_agt
        .consult_agt_invoice(tenant_id, &query.invoice_no)
        .await
    {
        Ok(result) => (StatusCode::OK, Json(result)).into_response(),
        Err(err) => domain_error(err),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ListAgtInvoicesQuery {
    #[serde(
        alias = "queryStartDate",
        alias = "query_start_date",
        alias = "start_date"
    )]
    start_date: String,
    #[serde(alias = "queryEndDate", alias = "query_end_date", alias = "end_date")]
    end_date: String,
}

async fn list_agt_invoices_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<ListAgtInvoicesQuery>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, AGT_ADMIN_ROLES) {
        Ok(tenant_id) => tenant_id,
        Err(response) => return response.into_response(),
    };

    let filter = crate::infrastructure::agt::AgtListarFacturasFilter {
        query_start_date: query.start_date,
        query_end_date: query.end_date,
    };

    match state.sync_agt.list_agt_invoices(tenant_id, filter).await {
        Ok(result) => (StatusCode::OK, Json(result)).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn validate_agt_document_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(command): Json<crate::application::commands::sync_agt::ValidateAgtDocumentCommand>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, AGT_ADMIN_ROLES) {
        Ok(tenant_id) => tenant_id,
        Err(response) => return response.into_response(),
    };

    match state
        .sync_agt
        .validate_agt_document(tenant_id, command)
        .await
    {
        Ok(result) => (StatusCode::OK, Json(result)).into_response(),
        Err(err) => domain_error(err),
    }
}

#[derive(Debug, Deserialize)]
struct AgtCallbackQuery {
    token: Option<String>,
}

fn constant_time_str_eq(a: &str, b: &str) -> bool {
    a.len() == b.len()
        && a.bytes()
            .zip(b.bytes())
            .fold(0u8, |acc, (lhs, rhs)| acc | (lhs ^ rhs))
            == 0
}

async fn agt_callback_probe_handler() -> Json<serde_json::Value> {
    Json(json!({
        "status": "ready",
        "service": "Kudiba ERP — Callback Facturação Electrónica AGT",
        "endpoint": "/api/v1/agt/callback",
        "method": "POST"
    }))
}

fn validate_agt_callback_auth(
    is_production: bool,
    expected_token: Option<&str>,
    headers: &HeaderMap,
    query_token: Option<&str>,
) -> Result<(), (StatusCode, &'static str)> {
    let expected = match expected_token.map(str::trim).filter(|s| !s.is_empty()) {
        Some(token) => token,
        None if is_production => {
            return Err((
                StatusCode::SERVICE_UNAVAILABLE,
                "Callback AGT desactivado em produção: AGT_CALLBACK_TOKEN não configurado.",
            ));
        }
        None => return Ok(()),
    };

    let provided = headers
        .get("X-AGT-Callback-Token")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            headers
                .get(axum::http::header::AUTHORIZATION)
                .and_then(|v| v.to_str().ok())
                .and_then(|v| v.strip_prefix("Bearer "))
                .map(str::trim)
                .filter(|s| !s.is_empty())
        })
        .or_else(|| {
            if is_production {
                None
            } else {
                query_token.map(str::trim).filter(|s| !s.is_empty())
            }
        });

    if provided.is_some_and(|token| constant_time_str_eq(expected, token)) {
        Ok(())
    } else {
        Err((
            StatusCode::UNAUTHORIZED,
            "Token de autenticação do callback AGT ausente ou inválido.",
        ))
    }
}

async fn agt_callback_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<AgtCallbackQuery>,
    body: String,
) -> Response {
    if let Err((status, message)) = validate_agt_callback_auth(
        state.config.is_production(),
        state.config.agt_callback_token.as_deref(),
        &headers,
        query.token.as_deref(),
    ) {
        return ApiError::new(status, message).into_response();
    }

    match state.sync_agt.process_agt_callback(&body).await {
        Ok(result) => (StatusCode::OK, Json(result)).into_response(),
        Err(err) => domain_error(err),
    }
}

#[cfg(test)]
fn verify_internal_gateway_signature(
    headers: &HeaderMap,
    method: &str,
    uri_path: &str,
    query: &str,
    body: &[u8],
    secret: &str,
    enforce: bool,
) -> Result<(), ApiError> {
    if headers.get("X-Gateway-Signature").is_none() || headers.get("X-Gateway-Timestamp").is_none()
    {
        if enforce {
            return Err(ApiError::new(
                StatusCode::UNAUTHORIZED,
                "Assinatura perimétrica do Gateway ausente.",
            ));
        }
        return Ok(());
    }

    kudiba_gateway_signature::verify_signature(headers, secret, method, uri_path, query, body)
        .map_err(|_| {
            ApiError::new(
                StatusCode::UNAUTHORIZED,
                "Assinatura perimétrica do Gateway inválida.",
            )
        })
}

fn authorized_tenant_id(headers: &HeaderMap, allowed_roles: &[&str]) -> Result<Uuid, ApiError> {
    let tenant = headers
        .get("X-Resolved-Tenant-ID")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| Uuid::parse_str(value).ok())
        .ok_or_else(unauthorized_identity)?;
    let actor_present = headers
        .get("X-Resolved-User-ID")
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| !value.trim().is_empty());
    let roles = headers
        .get("X-Resolved-Roles")
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default()
        .split(',')
        .map(str::trim)
        .map(str::to_ascii_uppercase)
        .collect::<Vec<_>>();

    if !actor_present
        || !roles
            .iter()
            .any(|role| allowed_roles.contains(&role.as_str()))
    {
        return Err(ApiError::new(
            StatusCode::FORBIDDEN,
            "O utilizador não tem perfil autorizado para esta operação fiscal.",
        ));
    }
    Ok(tenant)
}

fn authorize_tenant(
    headers: &HeaderMap,
    requested_tenant: Uuid,
    allowed_roles: &[&str],
) -> Result<String, ApiError> {
    let tenant_id = authorized_tenant_id(headers, allowed_roles)?;
    if tenant_id != requested_tenant {
        return Err(forbidden_tenant());
    }
    Ok(headers
        .get("X-Resolved-User-ID")
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default()
        .to_string())
}

fn unauthorized_identity() -> ApiError {
    ApiError::new(
        StatusCode::UNAUTHORIZED,
        "Contexto de utilizador e empresa autenticado é obrigatório.",
    )
}

fn forbidden_tenant() -> ApiError {
    ApiError::new(
        StatusCode::FORBIDDEN,
        "A empresa solicitada não corresponde à empresa autenticada.",
    )
}

fn check_cashier_and_session_security(
    headers: &HeaderMap,
    command: &mut IssueInvoiceCommand,
) -> Result<(), ApiError> {
    if command.cash_session_id.is_none() {
        if let Some(header_val) = headers
            .get("X-Cash-Session-ID")
            .and_then(|v| v.to_str().ok())
        {
            if let Ok(parsed_id) = Uuid::parse_str(header_val.trim()) {
                command.cash_session_id = Some(parsed_id);
            }
        }
    }

    let roles = headers
        .get("X-Resolved-Roles")
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default()
        .split(',')
        .map(str::trim)
        .map(str::to_ascii_uppercase)
        .collect::<Vec<_>>();

    let has_cashier_role = roles
        .iter()
        .any(|r| r == "OPERADOR_CAIXA" || r == "CASHIER");
    let has_elevated_role = roles.iter().any(|r| {
        r == "ADMIN"
            || r == "ADMINISTRADOR"
            || r == "GESTOR"
            || r == "OPERADOR_FACTURACAO"
            || r == "BILLING_OPERATOR"
    });
    let is_cashier_only = has_cashier_role && !has_elevated_role;

    if is_cashier_only {
        let doc_kind = command.document_type.trim().to_ascii_uppercase();
        if doc_kind != "FR" && doc_kind != "VD" {
            return Err(ApiError::new(
                StatusCode::FORBIDDEN,
                "Operadores de caixa só têm permissão para emitir faturas-recibo (FR) ou vendas a dinheiro (VD) no POS.",
            ));
        }

        if command.cash_session_id.is_none() {
            return Err(ApiError::new(
                StatusCode::FORBIDDEN,
                "Operação recusada pela API: O operador de caixa deve ter um turno/sessão de caixa aberta para registar vendas no POS.",
            ));
        }
    }

    Ok(())
}

fn reject_unauthorized_contingency(is_contingency: bool, allowed: bool) -> Result<(), ApiError> {
    if is_contingency && !allowed {
        return Err(ApiError::new(
            StatusCode::FORBIDDEN,
            "Contingência fiscal local desativada: exige parecer jurídico AGT e seed assinado.",
        ));
    }
    Ok(())
}

fn signed_internal_request(
    builder: reqwest::RequestBuilder,
    secret: &str,
    method: &str,
    path: &str,
    query: &str,
    body: &[u8],
) -> reqwest::RequestBuilder {
    let timestamp = Utc::now().timestamp().to_string();
    let signature =
        kudiba_gateway_signature::compute_signature(secret, &timestamp, method, path, query, body);
    builder
        .header("X-Gateway-Timestamp", timestamp)
        .header("X-Gateway-Signature", signature)
}

fn cash_session_status_from_upstream(body: &[u8]) -> Result<String, ApiError> {
    let payload: serde_json::Value = serde_json::from_slice(body).map_err(|error| {
        tracing::warn!(error = %error, "resposta inválida da Tesouraria ao validar sessão de caixa");
        ApiError::new(
            StatusCode::BAD_GATEWAY,
            "A resposta da Tesouraria ao validar a sessão de caixa não é um JSON válido.",
        )
    })?;
    payload
        .get("status")
        .and_then(serde_json::Value::as_str)
        .filter(|status| !status.trim().is_empty())
        .map(str::to_string)
        .ok_or_else(|| {
            ApiError::new(
                StatusCode::BAD_GATEWAY,
                "A resposta da Tesouraria não contém o estado da sessão de caixa.",
            )
        })
}

async fn validate_cash_session(
    pool: &sqlx::PgPool,
    treasury_service_url: Option<&str>,
    internal_gateway_secret: &str,
    tenant_id: Uuid,
    session_id: Uuid,
    headers: &HeaderMap,
) -> Result<(), ApiError> {
    if let Some(url) = treasury_service_url {
        let endpoint = format!(
            "{}/api/v1/treasury/sessions/{}",
            url.trim_end_matches('/'),
            session_id
        );
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(3))
            .build()
            .unwrap_or_default();

        let mut request = signed_internal_request(
            client
                .get(&endpoint)
                .header("X-Resolved-Tenant-ID", tenant_id.to_string()),
            internal_gateway_secret,
            "GET",
            &format!("/api/v1/treasury/sessions/{}", session_id),
            "",
            b"",
        );
        for header_name in [
            "X-Resolved-Branch-ID",
            "X-Resolved-User-ID",
            "X-Resolved-Roles",
        ] {
            if let Some(value) = headers.get(header_name) {
                request = request.header(header_name, value);
            }
        }

        let resp = request.send().await.map_err(|error| {
            tracing::warn!(error = %error, "falha ao contactar a Tesouraria para validar sessão de caixa");
            ApiError::new(
                StatusCode::SERVICE_UNAVAILABLE,
                "Não foi possível validar a sessão de caixa junto da Tesouraria.",
            )
        })?;
        if resp.status() == reqwest::StatusCode::NOT_FOUND {
            return Err(ApiError::new(
                StatusCode::UNPROCESSABLE_ENTITY,
                "A sessão de caixa informada não existe nesta organização.",
            ));
        }
        if !resp.status().is_success() {
            tracing::warn!(
                status = %resp.status(),
                "a Tesouraria não validou a sessão de caixa"
            );
            return Err(ApiError::new(
                StatusCode::SERVICE_UNAVAILABLE,
                "Não foi possível validar a sessão de caixa junto da Tesouraria.",
            ));
        }
        let body = resp.bytes().await.map_err(|error| {
            tracing::warn!(error = %error, "falha ao ler a resposta da Tesouraria sobre a sessão de caixa");
            ApiError::new(
                StatusCode::BAD_GATEWAY,
                "Não foi possível ler a validação da sessão de caixa da Tesouraria.",
            )
        })?;
        let status = cash_session_status_from_upstream(&body)?;
        if status.eq_ignore_ascii_case("CLOSED") {
            return Err(ApiError::new(
                StatusCode::UNPROCESSABLE_ENTITY,
                "A sessão de caixa informada encontra-se encerrada. É necessário abrir uma nova sessão para emitir vendas.",
            ));
        }
        return Ok(());
    }

    let query_res = sqlx::query_scalar::<_, String>(
        "SELECT status::text FROM kudiba_treasury.cash_sessions WHERE tenant_id = $1 AND id = $2",
    )
    .bind(tenant_id)
    .bind(session_id)
    .fetch_optional(pool)
    .await;

    match query_res {
        Ok(Some(status)) => {
            if status.eq_ignore_ascii_case("CLOSED") {
                return Err(ApiError::new(
                    StatusCode::UNPROCESSABLE_ENTITY,
                    "A sessão de caixa informada encontra-se encerrada. É necessário abrir uma nova sessão para emitir vendas.",
                ));
            }
            Ok(())
        }
        Ok(None) => Err(ApiError::new(
            StatusCode::UNPROCESSABLE_ENTITY,
            "A sessão de caixa informada não existe nesta organização.",
        )),
        Err(err) => {
            tracing::warn!(
                error = %err,
                "Não foi possível verificar a sessão de caixa na base local; emissão bloqueada."
            );
            Err(ApiError::new(
                StatusCode::SERVICE_UNAVAILABLE,
                "Não foi possível validar a sessão de caixa na base de dados.",
            ))
        }
    }
}

async fn validate_stock_and_service_integrity(
    pool: &sqlx::PgPool,
    inventory_service_url: Option<&str>,
    internal_gateway_secret: &str,
    command: &mut IssueInvoiceCommand,
) -> Result<(), ApiError> {
    let doc_type = command.document_type.trim().to_uppercase();

    if doc_type == "GT" || doc_type == "GR" {
        for line in &command.lines {
            if line.is_service == Some(true) {
                return Err(ApiError::new(
                    StatusCode::UNPROCESSABLE_ENTITY,
                    format!(
                        "A legislação fiscal não permite a inclusão de serviços em Guias de Transporte ou Remessa. Linha: '{}'.",
                        line.description
                    ),
                ));
            }
        }
    }

    if matches!(doc_type.as_str(), "NC" | "ND" | "FP" | "RC") {
        return Ok(());
    }

    let mut requested_by_code: std::collections::HashMap<String, Decimal> =
        std::collections::HashMap::new();
    for line in &command.lines {
        *requested_by_code
            .entry(line.product_code.trim().to_string())
            .or_default() += line.quantity;
    }

    for (code, requested_qty) in requested_by_code {
        let query_res = sqlx::query(
            r#"
            SELECT 
                p.name,
                p.product_type::text AS product_type,
                p.is_stockable,
                COALESCE(SUM(sb.quantity_on_hand), 0) AS total_stock
            FROM kudiba_inventory.products p
            LEFT JOIN kudiba_inventory.stock_balances sb 
                ON sb.product_id = p.id AND sb.tenant_id = p.tenant_id
            WHERE p.tenant_id = $1 AND p.code = $2
            GROUP BY p.id, p.name, p.product_type, p.is_stockable
            "#,
        )
        .bind(command.tenant_id)
        .bind(&code)
        .fetch_optional(pool)
        .await;

        match query_res {
            Ok(Some(row)) => {
                let prod_name: String = row.get("name");
                let prod_type: String = row.get("product_type");
                let is_stockable: bool = row.get("is_stockable");
                let total_stock: Decimal = row.get("total_stock");

                let is_service = prod_type.eq_ignore_ascii_case("S") || !is_stockable;

                if is_service {
                    if doc_type == "GT" || doc_type == "GR" {
                        return Err(ApiError::new(
                            StatusCode::UNPROCESSABLE_ENTITY,
                            format!(
                                "O artigo '{}' ({}) está registado como serviço e não pode constar em Guias de Transporte ou Remessa.",
                                prod_name, code
                            ),
                        ));
                    }
                    for line in command
                        .lines
                        .iter_mut()
                        .filter(|l| l.product_code.trim() == code)
                    {
                        line.is_service = Some(true);
                    }
                    continue;
                }

                for line in command
                    .lines
                    .iter_mut()
                    .filter(|l| l.product_code.trim() == code)
                {
                    line.is_service = Some(false);
                }

                if total_stock < requested_qty {
                    return Err(ApiError::new(
                        StatusCode::UNPROCESSABLE_ENTITY,
                        format!(
                            "Stock insuficiente para o artigo '{}' (código: {}). Saldo disponível em armazém: {}, Quantidade solicitada: {}.",
                            prod_name, code, total_stock, requested_qty
                        ),
                    ));
                }
            }
            Ok(None) => {
                if let Some(url) = inventory_service_url {
                    let endpoint = format!(
                        "{}/api/v1/inventory/products/by-code/{}",
                        url.trim_end_matches('/'),
                        code
                    );
                    let client = reqwest::Client::builder()
                        .timeout(std::time::Duration::from_secs(3))
                        .build()
                        .unwrap_or_default();

                    let request = signed_internal_request(
                        client
                            .get(&endpoint)
                            .header("X-Resolved-Tenant-ID", command.tenant_id.to_string()),
                        internal_gateway_secret,
                        "GET",
                        &format!("/api/v1/inventory/products/by-code/{}", code),
                        "",
                        b"",
                    );
                    if let Ok(resp) = request.send().await {
                        if resp.status().is_success() {
                            if let Ok(json) = resp.json::<serde_json::Value>().await {
                                let ptype = json
                                    .get("product_type")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("P");
                                let is_stockable = json
                                    .get("is_stockable")
                                    .and_then(|v| v.as_bool())
                                    .unwrap_or(true);
                                let name =
                                    json.get("name").and_then(|v| v.as_str()).unwrap_or(&code);

                                if ptype.eq_ignore_ascii_case("S") || !is_stockable {
                                    if doc_type == "GT" || doc_type == "GR" {
                                        return Err(ApiError::new(
                                            StatusCode::UNPROCESSABLE_ENTITY,
                                            format!(
                                                "O artigo '{}' ({}) é um serviço e não pode constar em documentos de transporte.",
                                                name, code
                                            ),
                                        ));
                                    }
                                    for line in command
                                        .lines
                                        .iter_mut()
                                        .filter(|l| l.product_code.trim() == code)
                                    {
                                        line.is_service = Some(true);
                                    }
                                    continue;
                                }
                            }
                        }
                    }
                }
            }
            Err(err) => {
                tracing::debug!(
                    "Não foi possível verificar stock do artigo {code} no banco local: {err}"
                );
            }
        }
    }

    Ok(())
}

async fn generate_keys_handler(headers: HeaderMap) -> Response {
    if let Err(response) = authorize_role(&headers, &["ADMIN", "ADMINISTRADOR"]) {
        return response.into_response();
    }

    match generate_agt_keypair() {
        Ok(keypair) => (
            StatusCode::CREATED,
            Json(json!({
                "keySizeBits": keypair.key_size_bits,
                "privateKeyPem": keypair.private_key_pem,
                "publicKeyPem": keypair.public_key_pem,
                "instructions": "Guarde a chave privada no servidor em AGT_RSA_PRIVATE_KEY_PATH e submeta a chave pública no portal da Administração Tributária para certificação de software fiscal."
            })),
        )
            .into_response(),
        Err(err) => domain_error(err),
    }
}

async fn load_tenant_by_id(
    pool: &sqlx::PgPool,
    tenant_id: Uuid,
) -> Option<crate::domain::entities::tenant::Tenant> {
    let sql = "SELECT id, slug, company_name, trade_name, nif, address_detail, city, province, postal_code, country, \
               phone, email, website, logo_data_url, alvara_number, commercial_registry, share_capital, currency, tax_office_code, \
               agt_cert_number, invoice_footer_notes, bank_accounts::text AS bank_accounts, status, tax_regime_code, \
               electronic_invoicing_mode, fe_adhesion_date, contingency_started_at \
               FROM kudiba_core.tenants WHERE id = $1";
    let row = sqlx::query(sql)
        .bind(tenant_id)
        .fetch_optional(pool)
        .await
        .ok()??;
    crate::infrastructure::persistence::tenant_repository::PgTenantRepository::map_row(&row).ok()
}

async fn get_fiscal_tenant_handler(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let tenant_id = match authorized_tenant_id(
        &headers,
        &[
            "ADMIN",
            "ADMINISTRADOR",
            "GESTOR",
            "CONTABILISTA",
            "ACCOUNTANT",
            "OPERADOR_FACTURACAO",
            "BILLING_OPERATOR",
            "OPERADOR_CAIXA",
        ],
    ) {
        Ok(tenant_id) => tenant_id,
        Err(response) => return response.into_response(),
    };

    match load_tenant_by_id(&state.pool, tenant_id).await {
        Some(mut tenant) => {
            if !state.agt_client.has_basic_auth() {
                tenant.electronic_invoicing_mode = "SAFT_ONLY".to_string();
            }
            let mode = tenant.electronic_invoicing_mode.clone();
            attach_fe_mode_header((StatusCode::OK, Json(tenant)).into_response(), &mode)
        }
        None => (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Tenant não encontrado na base fiscal." })),
        )
            .into_response(),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpsertFiscalTenantRequest {
    #[serde(alias = "slug")]
    pub slug: Option<String>,
    #[serde(alias = "company_name")]
    pub company_name: String,
    #[serde(alias = "trade_name")]
    pub trade_name: Option<String>,
    pub nif: String,
    #[serde(alias = "address_detail")]
    pub address_detail: Option<String>,
    pub city: Option<String>,
    pub province: Option<String>,
    #[serde(alias = "postal_code")]
    pub postal_code: Option<String>,
    pub country: Option<String>,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub website: Option<String>,
    #[serde(alias = "logo_data_url")]
    pub logo_data_url: Option<String>,
    #[serde(alias = "alvara_number")]
    pub alvara_number: Option<String>,
    #[serde(alias = "commercial_registry")]
    pub commercial_registry: Option<String>,
    #[serde(alias = "share_capital")]
    pub share_capital: Option<String>,
    pub currency: Option<String>,
    #[serde(alias = "tax_regime_code")]
    pub tax_regime_code: Option<String>,
    #[serde(alias = "tax_office_code")]
    pub tax_office_code: Option<String>,
    #[serde(alias = "agt_cert_number")]
    pub agt_cert_number: Option<String>,
    #[serde(alias = "default_withholding_rate")]
    pub default_withholding_rate: Option<f64>,
    #[serde(alias = "invoice_footer_notes")]
    pub invoice_footer_notes: Option<String>,
    #[serde(alias = "bank_accounts")]
    pub bank_accounts: Option<serde_json::Value>,
    #[serde(alias = "onboarding_completed")]
    pub onboarding_completed: Option<bool>,
}

async fn upsert_fiscal_tenant_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<UpsertFiscalTenantRequest>,
) -> Response {
    let tenant_id = match authorized_tenant_id(
        &headers,
        &["ADMIN", "ADMINISTRADOR", "GESTOR", "CONTABILISTA"],
    ) {
        Ok(tenant_id) => tenant_id,
        Err(response) => return response.into_response(),
    };

    let slug = payload
        .slug
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
        .unwrap_or_else(|| format!("tenant-{}", &tenant_id.to_string()[..8]));
    let country = payload
        .country
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("AO")
        .to_string();
    let currency = payload
        .currency
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("AOA")
        .to_string();
    let tax_regime_code = payload
        .tax_regime_code
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("REGIME_GERAL")
        .to_string();
    let withholding_rate = payload.default_withholding_rate.unwrap_or(6.5);
    let bank_accounts = payload
        .bank_accounts
        .unwrap_or_else(|| json!([]))
        .to_string();
    let onboarding_completed = payload.onboarding_completed.unwrap_or(true);

    let sql = r#"
        INSERT INTO kudiba_core.tenants (
            id, slug, company_name, trade_name, nif,
            address_detail, city, province, postal_code, country,
            phone, email, website, logo_data_url,
            alvara_number, commercial_registry, share_capital, currency,
            tax_regime_code, tax_office_code, agt_cert_number,
            default_withholding_rate, invoice_footer_notes, bank_accounts,
            onboarding_completed, status
        ) VALUES (
            $1, $2, $3, $4, $5,
            $6, $7, $8, $9, $10,
            $11, $12, $13, $14,
            $15, $16, $17, $18,
            $19, $20, $21,
            $22, $23, $24::jsonb,
            $25, 'ACTIVE'
        )
        ON CONFLICT (id) DO UPDATE SET
            company_name = EXCLUDED.company_name,
            trade_name = EXCLUDED.trade_name,
            nif = EXCLUDED.nif,
            address_detail = EXCLUDED.address_detail,
            city = EXCLUDED.city,
            province = EXCLUDED.province,
            postal_code = EXCLUDED.postal_code,
            country = EXCLUDED.country,
            phone = EXCLUDED.phone,
            email = EXCLUDED.email,
            website = EXCLUDED.website,
            logo_data_url = COALESCE(EXCLUDED.logo_data_url, kudiba_core.tenants.logo_data_url),
            alvara_number = COALESCE(EXCLUDED.alvara_number, kudiba_core.tenants.alvara_number),
            commercial_registry = EXCLUDED.commercial_registry,
            share_capital = EXCLUDED.share_capital,
            currency = EXCLUDED.currency,
            tax_regime_code = EXCLUDED.tax_regime_code,
            tax_office_code = EXCLUDED.tax_office_code,
            agt_cert_number = EXCLUDED.agt_cert_number,
            default_withholding_rate = EXCLUDED.default_withholding_rate,
            invoice_footer_notes = EXCLUDED.invoice_footer_notes,
            bank_accounts = EXCLUDED.bank_accounts,
            onboarding_completed = EXCLUDED.onboarding_completed,
            updated_at = NOW()
    "#;

    let res = sqlx::query(sql)
        .bind(tenant_id)
        .bind(&slug)
        .bind(payload.company_name.trim())
        .bind(payload.trade_name.as_deref().map(str::trim))
        .bind(payload.nif.trim())
        .bind(payload.address_detail.as_deref().map(str::trim))
        .bind(payload.city.as_deref().map(str::trim))
        .bind(payload.province.as_deref().map(str::trim))
        .bind(payload.postal_code.as_deref().map(str::trim))
        .bind(&country)
        .bind(payload.phone.as_deref().map(str::trim))
        .bind(payload.email.as_deref().map(str::trim))
        .bind(payload.website.as_deref().map(str::trim))
        .bind(payload.logo_data_url.as_deref())
        .bind(payload.alvara_number.as_deref().map(str::trim))
        .bind(payload.commercial_registry.as_deref().map(str::trim))
        .bind(payload.share_capital.as_deref().map(str::trim))
        .bind(&currency)
        .bind(&tax_regime_code)
        .bind(payload.tax_office_code.as_deref().map(str::trim))
        .bind(payload.agt_cert_number.as_deref().map(str::trim))
        .bind(withholding_rate)
        .bind(payload.invoice_footer_notes.as_deref().map(str::trim))
        .bind(&bank_accounts)
        .bind(onboarding_completed)
        .execute(&state.pool)
        .await;

    match res {
        Ok(_) => match load_tenant_by_id(&state.pool, tenant_id).await {
            Some(mut tenant) => {
                if !state.agt_client.has_basic_auth() {
                    tenant.electronic_invoicing_mode = "SAFT_ONLY".to_string();
                }
                let mode = tenant.electronic_invoicing_mode.clone();
                attach_fe_mode_header((StatusCode::OK, Json(tenant)).into_response(), &mode)
            }
            None => (StatusCode::OK, Json(json!({ "status": "updated" }))).into_response(),
        },
        Err(err) => domain_error(DomainError::invalid(format!(
            "Falha ao sincronizar dados fiscais da empresa: {err}"
        ))),
    }
}

/// Tradução de erros de domínio para respostas HTTP (RFC 7807 nos erros internos)
fn domain_error(err: DomainError) -> Response {
    let body = match err {
        DomainError::InvalidArgument(message) => {
            return (StatusCode::BAD_REQUEST, Json(json!({ "error": message }))).into_response();
        }
        DomainError::InvoiceNotFound => {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({ "error": "Invoice not found." })),
            )
                .into_response();
        }
        DomainError::NotFound(message) => {
            return (StatusCode::NOT_FOUND, Json(json!({ "error": message }))).into_response();
        }
        other => {
            tracing::error!(error = %other, "Falha ao processar operação fiscal");
            problem_detail(
                "https://api.kudiba.ao/errors/internal",
                "Falha na Emissão Fiscal",
                StatusCode::INTERNAL_SERVER_ERROR,
                &other.to_string(),
                "FISCAL_ENGINE_ERROR",
            )
        }
    };

    (StatusCode::INTERNAL_SERVER_ERROR, Json(body)).into_response()
}

fn problem_detail(
    problem_type: &str,
    title: &str,
    status: StatusCode,
    detail: &str,
    code: &str,
) -> serde_json::Value {
    json!({
        "type": problem_type,
        "title": title,
        "status": status.as_u16(),
        "detail": detail,
        "code": code,
        "timestamp": Utc::now(),
    })
}

const COMMERCIAL_ROLES: &[&str] = &[
    "SYSADMIN",
    "SUPER_ADMIN",
    "ADMIN",
    "ADMINISTRADOR",
    "GESTOR",
    "CONTABILISTA",
    "ACCOUNTANT",
    "AUDITOR",
    "OPERADOR_FACTURACAO",
    "BILLING_OPERATOR",
    "VENDEDOR",
    "SALES",
];

const COMMERCIAL_WRITE_ROLES: &[&str] = &[
    "SYSADMIN",
    "SUPER_ADMIN",
    "ADMIN",
    "ADMINISTRADOR",
    "GESTOR",
    "CONTABILISTA",
    "ACCOUNTANT",
    "OPERADOR_FACTURACAO",
    "BILLING_OPERATOR",
    "VENDEDOR",
    "SALES",
];

const SCHEDULER_ADMIN_ROLES: &[&str] = &[
    "SYSADMIN",
    "SUPER_ADMIN",
    "ADMIN",
    "ADMINISTRADOR",
    "GESTOR",
];

fn extract_actor_label(headers: &HeaderMap) -> String {
    headers
        .get("X-Resolved-User-ID")
        .or_else(|| headers.get("X-User-ID"))
        .and_then(|v| v.to_str().ok())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("system")
        .to_string()
}

fn extract_crm_scope(headers: &HeaderMap) -> CrmAccessScope {
    let roles = headers
        .get("X-Resolved-Roles")
        .and_then(|v| v.to_str().ok());
    CrmAccessScope {
        actor: extract_actor_label(headers),
        is_manager: is_crm_manager_role(roles),
    }
}

#[derive(Debug, Deserialize, Default)]
struct CrmAccountsFilterQuery {
    relationship_type: Option<String>,
    limit: Option<i64>,
    offset: Option<i64>,
}

#[derive(Debug, Deserialize, Default)]
struct CrmAuditLogsFilterQuery {
    entity_type: Option<String>,
    limit: Option<i64>,
}

#[derive(Debug, Deserialize, Default)]
struct ContractsFilterQuery {
    contract_type: Option<String>,
    status: Option<String>,
}

#[derive(Debug, Deserialize, Default)]
struct BillingsFilterQuery {
    contract_id: Option<Uuid>,
}

#[derive(Debug, Deserialize, Default)]
struct CrmContactsFilterQuery {
    stage: Option<String>,
    relationship_type: Option<String>,
    limit: Option<i64>,
    offset: Option<i64>,
}

#[derive(Debug, Deserialize, Default)]
struct CrmOpportunitiesFilterQuery {
    stage: Option<String>,
    salesperson_id: Option<Uuid>,
    limit: Option<i64>,
    offset: Option<i64>,
}

#[derive(Debug, Deserialize)]
struct CrmPeriodQuery {
    from: NaiveDate,
    to: NaiveDate,
}

#[derive(Debug, Deserialize, Default)]
struct CrmActivitiesFilterQuery {
    opportunity_id: Option<Uuid>,
    status: Option<String>,
    limit: Option<i64>,
    offset: Option<i64>,
}

async fn contracts_dashboard_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    match state.commercial_contracts.get_dashboard(tenant_id).await {
        Ok(dto) => Json(dto).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn list_contracts_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<ContractsFilterQuery>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    match state
        .commercial_contracts
        .list_contracts(tenant_id, q.contract_type.as_deref(), q.status.as_deref())
        .await
    {
        Ok(items) => Json(items).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn create_contract_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<CreateCommercialContractRequest>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_WRITE_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    let actor = extract_actor_label(&headers);
    match state
        .commercial_contracts
        .create_contract(tenant_id, &actor, req)
        .await
    {
        Ok(dto) => (StatusCode::CREATED, Json(dto)).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn update_contract_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(req): Json<UpdateCommercialContractRequest>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_WRITE_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    match state
        .commercial_contracts
        .update_contract(tenant_id, id, req)
        .await
    {
        Ok(dto) => Json(dto).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn update_contract_status_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(req): Json<UpdateContractStatusRequest>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_WRITE_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    match state
        .commercial_contracts
        .update_status(tenant_id, id, &req.status)
        .await
    {
        Ok(()) => Json(json!({ "ok": true })).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn renew_contract_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(req): Json<RenewContractRequest>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_WRITE_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    match state
        .commercial_contracts
        .renew_contract(tenant_id, id, req)
        .await
    {
        Ok(dto) => Json(dto).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn bill_contract_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    body: Option<Json<BillContractRequest>>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_WRITE_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    let actor = extract_actor_label(&headers);
    let req = body.map(|Json(v)| v).unwrap_or_default();
    match state
        .commercial_contracts
        .bill_contract(tenant_id, id, &actor, req)
        .await
    {
        Ok(dto) => (StatusCode::CREATED, Json(dto)).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn run_due_contracts_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Option<Json<RunDueBillingsRequest>>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_WRITE_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    let actor = extract_actor_label(&headers);
    let req = body.map(|Json(v)| v).unwrap_or_default();
    match state
        .commercial_contracts
        .run_due_billings(tenant_id, &actor, req)
        .await
    {
        Ok(dto) => Json(dto).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn list_contract_billings_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<BillingsFilterQuery>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    match state
        .commercial_contracts
        .list_billings(tenant_id, q.contract_id)
        .await
    {
        Ok(items) => Json(items).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn crm_dashboard_handler(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    let scope = extract_crm_scope(&headers);
    match state
        .crm
        .get_dashboard_scoped(tenant_id, Some(&scope))
        .await
    {
        Ok(dto) => Json(dto).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn list_crm_campaigns_handler(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    match state.crm.list_campaigns(tenant_id).await {
        Ok(items) => Json(items).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn create_crm_campaign_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<CreateCrmCampaignRequest>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_WRITE_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    let actor = extract_actor_label(&headers);
    match state.crm.create_campaign(tenant_id, &actor, req).await {
        Ok(dto) => (StatusCode::CREATED, Json(dto)).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn update_crm_campaign_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(req): Json<UpdateCrmCampaignRequest>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_WRITE_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    match state.crm.update_campaign(tenant_id, id, req).await {
        Ok(dto) => Json(dto).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn crm_report_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<CrmPeriodQuery>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    match state.crm.get_report(tenant_id, q.from, q.to).await {
        Ok(dto) => Json(dto).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn list_crm_commissions_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<CrmPeriodQuery>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    match state.crm.list_commissions(tenant_id, q.from, q.to).await {
        Ok(items) => Json(items).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn pay_crm_commission_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(opportunity_id): Path<Uuid>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_WRITE_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    let roles = headers
        .get("X-Resolved-Roles")
        .and_then(|value| value.to_str().ok());
    if !is_crm_manager_role(roles) || roles.is_none() {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "Apenas gestores podem pagar comissões." })),
        )
            .into_response();
    }
    let actor = extract_actor_label(&headers);
    match state
        .crm
        .pay_commission(tenant_id, opportunity_id, &actor)
        .await
    {
        Ok(dto) => Json(dto).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn crm_forecast_handler(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    let scope = extract_crm_scope(&headers);
    match state.crm.get_forecast(tenant_id, Some(&scope)).await {
        Ok(dto) => Json(dto).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn list_crm_alerts_handler(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    let scope = extract_crm_scope(&headers);
    match state.crm.list_alerts(tenant_id, Some(&scope)).await {
        Ok(dto) => Json(dto).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn generate_crm_renewals_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_WRITE_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    let actor = extract_actor_label(&headers);
    match state
        .crm
        .generate_contract_renewal_opportunities(tenant_id, &actor)
        .await
    {
        Ok(res) => Json(res).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn update_crm_contact_consent_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(req): Json<UpdateContactConsentRequest>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_WRITE_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    let actor = extract_actor_label(&headers);
    match state
        .crm
        .update_contact_consent(tenant_id, id, &actor, req)
        .await
    {
        Ok(()) => Json(json!({ "ok": true })).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn anonymize_crm_contact_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_WRITE_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    let actor = extract_actor_label(&headers);
    match state.crm.anonymize_contact(tenant_id, id, &actor).await {
        Ok(()) => Json(json!({ "ok": true })).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn list_crm_audit_logs_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<CrmAuditLogsFilterQuery>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    match state
        .crm
        .list_audit_logs(tenant_id, q.entity_type.as_deref(), q.limit)
        .await
    {
        Ok(items) => Json(items).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn list_crm_accounts_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<CrmAccountsFilterQuery>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    let scope = extract_crm_scope(&headers);
    match state
        .crm
        .list_accounts_page(
            tenant_id,
            q.relationship_type.as_deref(),
            Some(&scope),
            q.limit,
            q.offset,
        )
        .await
    {
        Ok(items) => Json(items).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn create_crm_account_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<CreateCrmAccountRequest>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_WRITE_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    let actor = extract_actor_label(&headers);
    match state.crm.create_account(tenant_id, &actor, req).await {
        Ok(dto) => (StatusCode::CREATED, Json(dto)).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn update_crm_account_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(req): Json<UpdateCrmAccountRequest>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_WRITE_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    let actor = extract_actor_label(&headers);
    match state.crm.update_account(tenant_id, id, &actor, req).await {
        Ok(()) => Json(json!({ "ok": true })).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn get_crm_account_360_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    match state.crm.get_account_360(tenant_id, id).await {
        Ok(dto) => Json(dto).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn list_crm_contact_duplicates_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    match state.crm.find_duplicate_contacts(tenant_id).await {
        Ok(groups) => Json(groups).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn merge_crm_contacts_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<MergeCrmContactsRequest>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_WRITE_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    let actor = extract_actor_label(&headers);
    match state.crm.merge_contacts(tenant_id, &actor, req).await {
        Ok(res) => Json(res).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn list_crm_salespeople_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    match state.crm.list_salespeople(tenant_id).await {
        Ok(items) => Json(items).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn create_crm_salesperson_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<CreateSalespersonRequest>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_WRITE_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    match state.crm.create_salesperson(tenant_id, req).await {
        Ok(dto) => (StatusCode::CREATED, Json(dto)).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn update_crm_salesperson_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(req): Json<UpdateSalespersonRequest>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_WRITE_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    match state.crm.update_salesperson(tenant_id, id, req).await {
        Ok(()) => Json(json!({ "ok": true })).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn list_crm_contacts_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<CrmContactsFilterQuery>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    let scope = extract_crm_scope(&headers);
    match state
        .crm
        .list_contacts_scoped_page(
            tenant_id,
            q.stage.as_deref(),
            q.relationship_type.as_deref(),
            Some(&scope),
            q.limit,
            q.offset,
        )
        .await
    {
        Ok(items) => Json(items).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn list_crm_invoicing_customers_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    match state.crm.list_invoicing_customers(tenant_id).await {
        Ok(items) => Json(items).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn sync_crm_contacts_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<SyncCrmContactsRequest>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_WRITE_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    let actor = extract_actor_label(&headers);
    match state.crm.sync_contacts(tenant_id, &actor, req).await {
        Ok(result) => Json(result).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn create_crm_contact_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<CreateCrmContactRequest>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_WRITE_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    let actor = extract_actor_label(&headers);
    match state.crm.create_contact(tenant_id, &actor, req).await {
        Ok(dto) => (StatusCode::CREATED, Json(dto)).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn get_crm_contact_profile_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    match state.crm.get_contact_profile(tenant_id, id).await {
        Ok(dto) => Json(dto).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn update_crm_contact_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(req): Json<UpdateCrmContactRequest>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_WRITE_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    match state.crm.update_contact(tenant_id, id, req).await {
        Ok(()) => Json(json!({ "ok": true })).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn convert_crm_contact_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    body: Option<Json<ConvertContactToOpportunityRequest>>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_WRITE_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    let actor = extract_actor_label(&headers);
    let req = body
        .map(|Json(v)| v)
        .unwrap_or(ConvertContactToOpportunityRequest {
            title: None,
            expected_value: None,
            expected_close_date: None,
            salesperson_id: None,
            notes: None,
        });
    match state
        .crm
        .convert_contact_to_opportunity(tenant_id, id, &actor, req)
        .await
    {
        Ok(dto) => (StatusCode::CREATED, Json(dto)).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn list_crm_opportunities_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<CrmOpportunitiesFilterQuery>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    let scope = extract_crm_scope(&headers);
    match state
        .crm
        .list_opportunities_scoped_page(
            tenant_id,
            q.stage.as_deref(),
            q.salesperson_id,
            Some(&scope),
            q.limit,
            q.offset,
        )
        .await
    {
        Ok(items) => Json(items).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn create_crm_opportunity_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<CreateCrmOpportunityRequest>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_WRITE_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    let actor = extract_actor_label(&headers);
    match state.crm.create_opportunity(tenant_id, &actor, req).await {
        Ok(dto) => (StatusCode::CREATED, Json(dto)).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn update_crm_opportunity_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(req): Json<UpdateCrmOpportunityRequest>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_WRITE_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    match state.crm.update_opportunity(tenant_id, id, req).await {
        Ok(dto) => Json(dto).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn get_crm_opportunity_timeline_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    match state.crm.get_opportunity_timeline(tenant_id, id).await {
        Ok(dto) => Json(dto).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn update_crm_opportunity_stage_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(req): Json<UpdateOpportunityStageRequest>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_WRITE_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    let actor = extract_actor_label(&headers);
    match state
        .crm
        .update_opportunity_stage(tenant_id, id, &actor, req)
        .await
    {
        Ok(dto) => Json(dto).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn convert_crm_opportunity_to_proforma_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_WRITE_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    let actor = extract_actor_label(&headers);
    match state.crm.convert_to_proforma(tenant_id, id, &actor).await {
        Ok(dto) => (StatusCode::CREATED, Json(dto)).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn convert_crm_opportunity_to_invoice_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    body: Option<Json<ConvertOpportunityToInvoiceRequest>>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_WRITE_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    let actor = extract_actor_label(&headers);
    let req = body.map(|Json(v)| v).unwrap_or_default();
    match state
        .crm
        .convert_to_invoice(tenant_id, id, &actor, req)
        .await
    {
        Ok(dto) => (StatusCode::CREATED, Json(dto)).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn list_crm_activities_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<CrmActivitiesFilterQuery>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    match state
        .crm
        .list_activities_page(
            tenant_id,
            q.opportunity_id,
            q.status.as_deref(),
            q.limit,
            q.offset,
        )
        .await
    {
        Ok(items) => Json(items).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn create_crm_activity_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<CreateCrmActivityRequest>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_WRITE_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    let actor = extract_actor_label(&headers);
    match state.crm.create_activity(tenant_id, &actor, req).await {
        Ok(dto) => (StatusCode::CREATED, Json(dto)).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn complete_crm_activity_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_WRITE_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    match state.crm.complete_activity(tenant_id, id).await {
        Ok(()) => Json(json!({ "ok": true })).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn cancel_crm_activity_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_WRITE_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    match state.crm.cancel_activity(tenant_id, id).await {
        Ok(()) => Json(json!({ "ok": true })).into_response(),
        Err(err) => domain_error(err),
    }
}

#[derive(Debug, Deserialize, Default)]
struct SchedulerRunsFilterQuery {
    job_id: Option<Uuid>,
}

async fn list_scheduler_jobs_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    match state.scheduler.list_jobs(tenant_id).await {
        Ok(items) => Json(items).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn create_scheduler_job_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<CreateScheduledJobRequest>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, SCHEDULER_ADMIN_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    let actor = extract_actor_label(&headers);
    match state.scheduler.create_job(tenant_id, &actor, req).await {
        Ok(dto) => (StatusCode::CREATED, Json(dto)).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn update_scheduler_job_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(req): Json<UpdateScheduledJobRequest>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, SCHEDULER_ADMIN_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    match state.scheduler.update_job(tenant_id, id, req).await {
        Ok(()) => Json(json!({ "ok": true })).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn run_scheduler_job_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, SCHEDULER_ADMIN_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    let actor = extract_actor_label(&headers);
    match state
        .scheduler
        .run_job(tenant_id, id, "MANUAL", &actor)
        .await
    {
        Ok(dto) => Json(dto).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn list_scheduler_runs_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<SchedulerRunsFilterQuery>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    match state.scheduler.list_runs(tenant_id, q.job_id).await {
        Ok(items) => Json(items).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn fiscal_withholding_map_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(filter): Query<FiscalMapFilter>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    match state
        .fiscal_maps
        .get_withholding_map(tenant_id, filter)
        .await
    {
        Ok(dto) => Json(dto).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn fiscal_stamp_duty_map_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(filter): Query<FiscalMapFilter>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    match state
        .fiscal_maps
        .get_stamp_duty_map(tenant_id, filter)
        .await
    {
        Ok(dto) => Json(dto).into_response(),
        Err(err) => domain_error(err),
    }
}

async fn fiscal_vat_customers_annex_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(filter): Query<FiscalMapFilter>,
) -> Response {
    let tenant_id = match authorized_tenant_id(&headers, COMMERCIAL_ROLES) {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    match state
        .fiscal_maps
        .get_vat_customers_annex(tenant_id, filter)
        .await
    {
        Ok(dto) => Json(dto).into_response(),
        Err(err) => domain_error(err),
    }
}

#[cfg(test)]
mod authorization_tests {
    use super::*;

    #[test]
    fn sessao_de_caixa_aberta_e_aceite() {
        let status = cash_session_status_from_upstream(br#"{"status":"OPEN"}"#).unwrap();
        assert_eq!(status, "OPEN");
    }

    #[test]
    fn sessao_de_caixa_encerrada_e_recusada() {
        let status = cash_session_status_from_upstream(br#"{"status":"CLOSED"}"#).unwrap();
        assert_eq!(status, "CLOSED");
    }

    #[test]
    fn resposta_invalida_da_tesouraria_bloqueia_a_emissao() {
        assert!(cash_session_status_from_upstream(b"not json").is_err());
        assert!(cash_session_status_from_upstream(br#"{}"#).is_err());
        assert!(cash_session_status_from_upstream(br#"{"status":""}"#).is_err());
    }

    #[test]
    fn contingencia_local_e_recusada_sem_autorizacao_explicita() {
        assert!(reject_unauthorized_contingency(true, false).is_err());
        assert!(reject_unauthorized_contingency(true, true).is_ok());
        assert!(reject_unauthorized_contingency(false, false).is_ok());
    }

    #[test]
    fn exige_tenant_utilizador_e_perfil_permitido() {
        let mut headers = HeaderMap::new();
        headers.insert(
            "X-Resolved-Tenant-ID",
            "a0000000-0000-0000-0000-000000000001".parse().unwrap(),
        );
        headers.insert("X-Resolved-User-ID", "user-1".parse().unwrap());
        headers.insert("X-Resolved-Roles", "CONTABILISTA".parse().unwrap());

        assert_eq!(
            authorized_tenant_id(&headers, &["CONTABILISTA"]).unwrap(),
            Uuid::parse_str("a0000000-0000-0000-0000-000000000001").unwrap()
        );
        assert!(authorized_tenant_id(&headers, &["OPERADOR_FACTURACAO"]).is_err());
    }

    #[test]
    fn nega_tenant_ausente_ou_malformado() {
        let headers = HeaderMap::new();
        assert!(authorized_tenant_id(&headers, &["ADMIN"]).is_err());

        let mut headers = HeaderMap::new();
        headers.insert("X-Resolved-Tenant-ID", "not-a-uuid".parse().unwrap());
        headers.insert("X-Resolved-User-ID", "user-1".parse().unwrap());
        headers.insert("X-Resolved-Roles", "ADMIN".parse().unwrap());
        assert!(authorized_tenant_id(&headers, &["ADMIN"]).is_err());
    }

    #[test]
    fn impede_consulta_de_outra_empresa() {
        let mut headers = HeaderMap::new();
        headers.insert(
            "X-Resolved-Tenant-ID",
            "a0000000-0000-0000-0000-000000000001".parse().unwrap(),
        );
        headers.insert("X-Resolved-User-ID", "user-1".parse().unwrap());
        headers.insert("X-Resolved-Roles", "CONTABILISTA".parse().unwrap());

        let response = authorize_tenant(
            &headers,
            Uuid::parse_str("a0000000-0000-0000-0000-000000000002").unwrap(),
            &["CONTABILISTA"],
        )
        .unwrap_err();
        assert_eq!(response.status(), StatusCode::FORBIDDEN);
    }

    #[test]
    fn nega_recuperacao_de_print_job_de_outra_empresa() {
        let mut headers = HeaderMap::new();
        headers.insert(
            "X-Resolved-Tenant-ID",
            "a0000000-0000-0000-0000-000000000001".parse().unwrap(),
        );
        headers.insert("X-Resolved-User-ID", "cashier-1".parse().unwrap());
        headers.insert("X-Resolved-Roles", "OPERADOR_CAIXA".parse().unwrap());

        let header_tenant = authorized_tenant_id(&headers, POS_CHECKOUT_ROLES).unwrap();
        let stored_tenant = Uuid::parse_str("a0000000-0000-0000-0000-000000000002").unwrap();

        assert_eq!(
            header_tenant,
            Uuid::parse_str("a0000000-0000-0000-0000-000000000001").unwrap()
        );
        assert_eq!(
            authorize_tenant(&headers, stored_tenant, POS_CHECKOUT_ROLES)
                .unwrap_err()
                .status(),
            StatusCode::FORBIDDEN
        );
        assert!(authorize_tenant(&headers, header_tenant, POS_CHECKOUT_ROLES).is_ok());
    }

    #[test]
    fn exige_contexto_autenticado_para_recuperar_print_job() {
        let headers = HeaderMap::new();
        assert_eq!(
            authorized_tenant_id(&headers, POS_CHECKOUT_ROLES)
                .unwrap_err()
                .status(),
            StatusCode::UNAUTHORIZED
        );

        let mut headers = HeaderMap::new();
        headers.insert(
            "X-Resolved-Tenant-ID",
            "a0000000-0000-0000-0000-000000000001".parse().unwrap(),
        );
        headers.insert("X-Resolved-User-ID", "user-1".parse().unwrap());
        headers.insert("X-Resolved-Roles", "CONTABILISTA".parse().unwrap());
        assert_eq!(
            authorized_tenant_id(&headers, POS_CHECKOUT_ROLES)
                .unwrap_err()
                .status(),
            StatusCode::FORBIDDEN
        );
    }

    #[test]
    fn valida_assinatura_perimetrica_com_sucesso() {
        let secret = "test_internal_gateway_secret_123456";
        let now = chrono::Utc::now().timestamp().to_string();
        let method = "POST";
        let path = "/api/v1/invoices";
        let body = br#"{"total":10}"#;
        let signature = kudiba_gateway_signature::compute_signature(
            secret, &now, method, path, "limit=1", body,
        );

        let mut headers = HeaderMap::new();
        headers.insert("X-Gateway-Timestamp", now.parse().unwrap());
        headers.insert("X-Gateway-Signature", signature.parse().unwrap());

        assert!(verify_internal_gateway_signature(
            &headers, method, path, "limit=1", body, secret, true
        )
        .is_ok());
    }

    #[test]
    fn rejeita_assinatura_perimetrica_invalida_ou_expirada() {
        let secret = "test_internal_gateway_secret_123456";
        let now = chrono::Utc::now().timestamp().to_string();
        let method = "POST";
        let path = "/api/v1/invoices";
        let body = br#"{"total":10}"#;

        let mut headers = HeaderMap::new();
        headers.insert("X-Gateway-Timestamp", now.parse().unwrap());
        headers.insert("X-Gateway-Signature", "invalid_signature".parse().unwrap());

        let err = verify_internal_gateway_signature(&headers, method, path, "", body, secret, true)
            .unwrap_err();
        assert_eq!(err.status(), StatusCode::UNAUTHORIZED);

        let signature =
            kudiba_gateway_signature::compute_signature(secret, &now, method, path, "", body);
        headers.insert("X-Gateway-Signature", signature.parse().unwrap());
        assert!(verify_internal_gateway_signature(
            &headers,
            method,
            path,
            "",
            br#"{"total":11}"#,
            secret,
            true
        )
        .is_err());
        assert!(verify_internal_gateway_signature(
            &headers, method, path, "limit=2", body, secret, true
        )
        .is_err());

        // Expirado (mais de 300 segundos atrás)
        let expired = (chrono::Utc::now().timestamp() - 600).to_string();
        let signature =
            kudiba_gateway_signature::compute_signature(secret, &expired, method, path, "", body);

        let mut exp_headers = HeaderMap::new();
        exp_headers.insert("X-Gateway-Timestamp", expired.parse().unwrap());
        exp_headers.insert("X-Gateway-Signature", signature.parse().unwrap());

        let err_exp =
            verify_internal_gateway_signature(&exp_headers, method, path, "", body, secret, true)
                .unwrap_err();
        assert_eq!(err_exp.status(), StatusCode::UNAUTHORIZED);
    }

    #[test]
    fn rejeita_emissao_por_operador_de_caixa_sem_sessao_de_caixa() {
        let mut headers = HeaderMap::new();
        headers.insert(
            "X-Resolved-Tenant-ID",
            "a0000000-0000-0000-0000-000000000001".parse().unwrap(),
        );
        headers.insert("X-Resolved-User-ID", "cashier-1".parse().unwrap());
        headers.insert("X-Resolved-Roles", "OPERADOR_CAIXA".parse().unwrap());

        let mut cmd = IssueInvoiceCommand {
            actor_user_id: None,
            tenant_id: Uuid::parse_str("a0000000-0000-0000-0000-000000000001").unwrap(),
            document_type: "FR".to_string(),
            series_code: "2026A".to_string(),
            fiscal_year: 2026,
            customer_name: "Consumidor Final".to_string(),
            customer_address: None,
            customer_city: None,
            customer_country: None,
            customer_nif: None,
            source_document_number: None,
            payment_methods: vec!["NUMERARIO".to_string()],
            payment_amounts: Vec::new(),
            withholding_total: None,
            apply_withholding: None,
            withholding_rate: None,
            stamp_duty_total: None,
            apply_stamp_duty: None,
            stamp_duty_rate: None,
            currency: "AOA".to_string(),
            lines: vec![],
            is_contingency: false,
            key_version: "1".to_string(),
            transport: None,
            cash_session_id: None,
        };

        let res = check_cashier_and_session_security(&headers, &mut cmd);
        assert!(res.is_err());
        assert_eq!(res.unwrap_err().status, StatusCode::FORBIDDEN);
    }

    #[test]
    fn permite_emissao_por_operador_de_caixa_com_sessao_em_fr() {
        let session_id = Uuid::new_v4();
        let mut headers = HeaderMap::new();
        headers.insert(
            "X-Resolved-Tenant-ID",
            "a0000000-0000-0000-0000-000000000001".parse().unwrap(),
        );
        headers.insert("X-Resolved-User-ID", "cashier-1".parse().unwrap());
        headers.insert("X-Resolved-Roles", "OPERADOR_CAIXA".parse().unwrap());
        headers.insert("X-Cash-Session-ID", session_id.to_string().parse().unwrap());

        let mut cmd = IssueInvoiceCommand {
            actor_user_id: None,
            tenant_id: Uuid::parse_str("a0000000-0000-0000-0000-000000000001").unwrap(),
            document_type: "FR".to_string(),
            series_code: "2026A".to_string(),
            fiscal_year: 2026,
            customer_name: "Consumidor Final".to_string(),
            customer_address: None,
            customer_city: None,
            customer_country: None,
            customer_nif: None,
            source_document_number: None,
            payment_methods: vec!["NUMERARIO".to_string()],
            payment_amounts: Vec::new(),
            withholding_total: None,
            apply_withholding: None,
            withholding_rate: None,
            stamp_duty_total: None,
            apply_stamp_duty: None,
            stamp_duty_rate: None,
            currency: "AOA".to_string(),
            lines: vec![],
            is_contingency: false,
            key_version: "1".to_string(),
            transport: None,
            cash_session_id: None,
        };

        let res = check_cashier_and_session_security(&headers, &mut cmd);
        assert!(res.is_ok());
        assert_eq!(cmd.cash_session_id, Some(session_id));
    }

    #[test]
    fn rejeita_emissao_de_ft_por_operador_de_caixa_estrito() {
        let session_id = Uuid::new_v4();
        let mut headers = HeaderMap::new();
        headers.insert(
            "X-Resolved-Tenant-ID",
            "a0000000-0000-0000-0000-000000000001".parse().unwrap(),
        );
        headers.insert("X-Resolved-User-ID", "cashier-1".parse().unwrap());
        headers.insert("X-Resolved-Roles", "CASHIER".parse().unwrap());

        let mut cmd = IssueInvoiceCommand {
            actor_user_id: None,
            tenant_id: Uuid::parse_str("a0000000-0000-0000-0000-000000000001").unwrap(),
            document_type: "FT".to_string(),
            series_code: "2026A".to_string(),
            fiscal_year: 2026,
            customer_name: "Cliente Empresa".to_string(),
            customer_address: None,
            customer_city: None,
            customer_country: None,
            customer_nif: None,
            source_document_number: None,
            payment_methods: vec!["A CRÉDITO".to_string()],
            payment_amounts: Vec::new(),
            withholding_total: None,
            apply_withholding: None,
            withholding_rate: None,
            stamp_duty_total: None,
            apply_stamp_duty: None,
            stamp_duty_rate: None,
            currency: "AOA".to_string(),
            lines: vec![],
            is_contingency: false,
            key_version: "1".to_string(),
            transport: None,
            cash_session_id: Some(session_id),
        };

        let res = check_cashier_and_session_security(&headers, &mut cmd);
        assert!(res.is_err());
        assert_eq!(res.unwrap_err().status, StatusCode::FORBIDDEN);
    }

    #[test]
    fn permite_emissao_por_admin_ou_gestor_sem_sessao() {
        let mut headers = HeaderMap::new();
        headers.insert(
            "X-Resolved-Tenant-ID",
            "a0000000-0000-0000-0000-000000000001".parse().unwrap(),
        );
        headers.insert("X-Resolved-User-ID", "admin-1".parse().unwrap());
        headers.insert("X-Resolved-Roles", "ADMIN,GESTOR".parse().unwrap());

        let mut cmd = IssueInvoiceCommand {
            actor_user_id: None,
            tenant_id: Uuid::parse_str("a0000000-0000-0000-0000-000000000001").unwrap(),
            document_type: "FT".to_string(),
            series_code: "2026A".to_string(),
            fiscal_year: 2026,
            customer_name: "Cliente Empresa".to_string(),
            customer_address: None,
            customer_city: None,
            customer_country: None,
            customer_nif: None,
            source_document_number: None,
            payment_methods: vec!["A CRÉDITO".to_string()],
            payment_amounts: Vec::new(),
            withholding_total: None,
            apply_withholding: None,
            withholding_rate: None,
            stamp_duty_total: None,
            apply_stamp_duty: None,
            stamp_duty_rate: None,
            currency: "AOA".to_string(),
            lines: vec![],
            is_contingency: false,
            key_version: "1".to_string(),
            transport: None,
            cash_session_id: None,
        };

        let res = check_cashier_and_session_security(&headers, &mut cmd);
        assert!(res.is_ok());
    }

    #[test]
    fn agt_callback_fails_closed_in_production_without_token() {
        let headers = HeaderMap::new();
        let res = validate_agt_callback_auth(true, None, &headers, None);
        assert_eq!(res.unwrap_err().0, StatusCode::SERVICE_UNAVAILABLE);
    }

    #[test]
    fn agt_callback_rejects_query_token_in_production_and_accepts_header() {
        let headers = HeaderMap::new();
        let res_query = validate_agt_callback_auth(
            true,
            Some("super-secret-callback-token"),
            &headers,
            Some("super-secret-callback-token"),
        );
        assert_eq!(res_query.unwrap_err().0, StatusCode::UNAUTHORIZED);

        let mut header_ok = HeaderMap::new();
        header_ok.insert(
            "X-AGT-Callback-Token",
            "super-secret-callback-token".parse().unwrap(),
        );
        assert!(validate_agt_callback_auth(
            true,
            Some("super-secret-callback-token"),
            &header_ok,
            None,
        )
        .is_ok());
    }
}
