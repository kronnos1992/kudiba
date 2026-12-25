use std::sync::Arc;
use std::time::{Duration, Instant};

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use chrono::{DateTime, Utc};
use reqwest::header::{HeaderMap, HeaderValue, ACCEPT, AUTHORIZATION, CONTENT_TYPE, USER_AGENT};
use reqwest::Client;
use rust_decimal::prelude::ToPrimitive;
use serde::{Deserialize, Serialize};
use thiserror::Error;
use uuid::Uuid;

use crate::config::Config;
use crate::domain::entities::invoice::Invoice;
use crate::domain::entities::tenant::Tenant;
use crate::domain::ports::crypto_signer::CryptoSigner;

pub const MAX_AGT_BATCH_SIZE: usize = 30;
const HEARTBEAT_CACHE_TTL: Duration = Duration::from_secs(30);
const MAX_ERROR_BODY_LEN: usize = 2000;

#[derive(Debug, Error)]
pub enum AgtClientError {
    #[error("Falha de rede ao construir o cliente fiscal: {0}")]
    Network(String),

    #[error("Resposta inválida dos webservices fiscais: {0}")]
    InvalidResponse(String),

    #[error("Falha criptográfica na assinatura JWS AGT: {0}")]
    Crypto(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtHeartbeatStatus {
    pub is_online: bool,
    pub endpoint: String,
    pub latency_ms: u64,
    pub checked_at: DateTime<Utc>,
    pub contingency_active: bool,
    pub credentials_configured: bool,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtBatchSubmissionSummary {
    pub submission_id: Uuid,
    pub submission_uuid: Uuid,
    pub request_id: Option<String>,
    pub status: String,
    pub total_documents: usize,
    pub accepted_count: usize,
    pub rejected_count: usize,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub errors: Vec<AgtResponseErrorItem>,
    pub details: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtSubmissionResult {
    pub batch_id: String,
    pub protocol_number: String,
    pub status: String,
    pub total_documents: usize,
    pub accepted_count: usize,
    pub rejected_count: usize,
    pub processed_at: DateTime<Utc>,
    pub details: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub batches: Vec<AgtBatchSubmissionSummary>,
}

#[derive(Debug, Clone)]
pub struct AgtChunkDispatchOutcome {
    pub submission_uuid: Uuid,
    pub request_id: Option<String>,
    pub status: String,
    pub total_documents: usize,
    pub accepted_count: usize,
    pub rejected_count: usize,
    pub retryable: bool,
    pub error_list: Vec<AgtResponseErrorItem>,
    pub details: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtDocumentStatusItem {
    pub document_no: String,
    pub document_status: String,
    #[serde(default, deserialize_with = "deserialize_agt_error_list")]
    pub error_list: Vec<AgtResponseErrorItem>,
}

#[derive(Debug, Clone)]
pub struct AgtStatusPollOutcome {
    pub status: String,
    pub result_code: Option<i32>,
    pub accepted_count: usize,
    pub rejected_count: usize,
    pub completed: bool,
    pub retryable: bool,
    pub document_statuses: Vec<AgtDocumentStatusItem>,
    pub error_list: Vec<AgtResponseErrorItem>,
    pub details: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ParsedAgtStatusCallback {
    pub request_id: Option<String>,
    pub submission_uuid: Option<Uuid>,
    pub tax_registration_number: Option<String>,
    pub outcome: AgtStatusPollOutcome,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtRegistarFacturaRequest {
    pub schema_version: String,
    #[serde(rename = "submissionUUID")]
    pub submission_uuid: String,
    pub tax_registration_number: String,
    pub submission_time_stamp: String,
    pub software_info: AgtSoftwareInfo,
    pub number_of_entries: usize,
    pub documents: Vec<AgtDocumentData>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtObterEstadoRequest {
    pub schema_version: String,
    #[serde(rename = "submissionUUID")]
    pub submission_uuid: String,
    pub tax_registration_number: String,
    pub submission_time_stamp: String,
    pub software_info: AgtSoftwareInfo,
    pub jws_signature: String,
    #[serde(rename = "requestID")]
    pub request_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtSoftwareInfo {
    pub software_info_detail: AgtSoftwareInfoDetail,
    pub jws_software_signature: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtSoftwareInfoDetail {
    pub product_id: String,
    pub product_version: String,
    pub software_validation_number: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtDocumentData {
    pub document_no: String,
    pub document_status: String,
    pub jws_document_signature: String,
    pub document_date: String,
    pub document_type: String,
    pub system_entry_date: String,
    #[serde(rename = "customerTaxID")]
    pub customer_tax_id: String,
    pub customer_country: String,
    pub company_name: String,
    #[serde(skip_serializing_if = "Vec::is_empty", default)]
    pub lines: Vec<AgtLineItem>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub payment_receipt: Option<AgtPaymentReceipt>,
    pub document_totals: AgtDocumentTotals,
    #[serde(skip_serializing_if = "Vec::is_empty", default)]
    pub withholding_tax_list: Vec<AgtWithholdingTaxItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtPaymentReceipt {
    pub source_documents: Vec<AgtPaymentReceiptSourceDoc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtPaymentReceiptSourceDoc {
    pub line_no: i32,
    #[serde(rename = "sourceDocumentID")]
    pub source_document_id: AgtPaymentReceiptSourceId,
    pub credit_amount: f64,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub debit_amount: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtPaymentReceiptSourceId {
    #[serde(rename = "OriginatingON")]
    pub originating_on: String,
    pub document_date: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AgtDocumentSignaturePayload<'a> {
    document_no: &'a str,
    tax_registration_number: &'a str,
    document_type: &'a str,
    document_date: &'a str,
    #[serde(rename = "customerTaxID")]
    customer_tax_id: &'a str,
    customer_country: &'a str,
    company_name: &'a str,
    document_totals: &'a AgtDocumentTotals,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AgtObterEstadoSignaturePayload<'a> {
    tax_registration_number: &'a str,
    #[serde(rename = "requestID")]
    request_id: &'a str,
}

#[derive(Debug, Clone)]
pub struct AgtSolicitarSerieParams {
    pub series_code: String,
    pub series_year: i32,
    pub document_type: String,
    pub first_document_number: i64,
    pub establishment_number: String,
    pub series_contingency_indicator: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtSolicitarSerieRequest {
    pub schema_version: String,
    #[serde(rename = "submissionUUID")]
    pub submission_uuid: String,
    pub tax_registration_number: String,
    pub submission_time_stamp: String,
    pub software_info: AgtSoftwareInfo,
    pub jws_signature: String,
    pub series_code: String,
    pub series_year: String,
    pub document_type: String,
    pub first_document_number: i64,
    pub establishment_number: String,
    pub series_contingency_indicator: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AgtSolicitarSerieSignaturePayload<'a> {
    tax_registration_number: &'a str,
    series_code: &'a str,
    series_year: &'a str,
    document_type: &'a str,
    first_document_number: i64,
    establishment_number: &'a str,
    series_contingency_indicator: &'a str,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtSeriesFeResult {
    pub series_code: String,
    #[serde(default)]
    pub authorized_quantity: Option<String>,
    #[serde(default)]
    pub first_document_no: Option<String>,
    #[serde(default)]
    pub last_document_no: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AgtSolicitarSerieResponse {
    #[serde(default)]
    pub result_code: Option<serde_json::Value>,
    #[serde(default, deserialize_with = "deserialize_agt_error_list")]
    pub error_list: Vec<AgtResponseErrorItem>,
    #[serde(default, deserialize_with = "deserialize_agt_error_list")]
    pub request_error_list: Vec<AgtResponseErrorItem>,
    #[serde(
        default,
        rename = "seriesFEResult",
        alias = "seriesFeResult",
        deserialize_with = "deserialize_opt_series_fe_result"
    )]
    pub series_fe_result: Option<AgtSeriesFeResult>,
}

#[derive(Debug, Clone, Default)]
pub struct AgtListarSeriesFilter {
    pub series_code: Option<String>,
    pub series_year: Option<i32>,
    pub document_type: Option<String>,
    pub series_status: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtListarSeriesRequest {
    pub schema_version: String,
    #[serde(rename = "submissionUUID")]
    pub submission_uuid: String,
    pub tax_registration_number: String,
    pub submission_time_stamp: String,
    pub software_info: AgtSoftwareInfo,
    pub jws_signature: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub series_code: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub series_year: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub document_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub series_status: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AgtListarSeriesSignaturePayload<'a> {
    tax_registration_number: &'a str,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtListedSeriesItem {
    #[serde(default)]
    pub id: Option<String>,
    pub series_code: String,
    #[serde(default)]
    pub series_year: Option<String>,
    #[serde(default)]
    pub series_status: Option<String>,
    #[serde(default)]
    pub document_type: Option<String>,
    #[serde(default)]
    pub series_creation_date: Option<String>,
    #[serde(default)]
    pub first_document_created: Option<String>,
    #[serde(default)]
    pub last_document_created: Option<String>,
    #[serde(default)]
    pub first_document_number: Option<String>,
    #[serde(default)]
    pub invoicing_method: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AgtListarSeriesResponse {
    #[serde(default)]
    pub series_result_count: Option<serde_json::Value>,
    #[serde(default, deserialize_with = "deserialize_agt_series_info_list")]
    pub series_info: Vec<AgtListedSeriesItem>,
    #[serde(default, deserialize_with = "deserialize_agt_error_list")]
    pub error_list: Vec<AgtResponseErrorItem>,
    #[serde(default, deserialize_with = "deserialize_agt_error_list")]
    pub request_error_list: Vec<AgtResponseErrorItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtListSeriesOutcome {
    pub total_count: usize,
    pub series: Vec<AgtListedSeriesItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtConsultarFacturaRequest {
    pub schema_version: String,
    #[serde(rename = "submissionUUID")]
    pub submission_uuid: String,
    pub tax_registration_number: String,
    pub submission_time_stamp: String,
    pub software_info: AgtSoftwareInfo,
    pub jws_signature: String,
    pub invoice_no: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AgtConsultarFacturaSignaturePayload<'a> {
    tax_registration_number: &'a str,
    invoice_no: &'a str,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtConsultInvoiceOutcome {
    pub invoice_no: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub validation_status: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub document: Option<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub error_list: Vec<AgtResponseErrorItem>,
    pub raw: serde_json::Value,
}

#[derive(Debug, Clone)]
pub struct AgtListarFacturasFilter {
    pub query_start_date: String,
    pub query_end_date: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtListarFacturasRequest {
    pub schema_version: String,
    #[serde(rename = "submissionUUID")]
    pub submission_uuid: String,
    pub tax_registration_number: String,
    pub submission_time_stamp: String,
    pub software_info: AgtSoftwareInfo,
    pub jws_signature: String,
    pub query_start_date: String,
    pub query_end_date: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AgtListarFacturasSignaturePayload<'a> {
    tax_registration_number: &'a str,
    query_start_date: &'a str,
    query_end_date: &'a str,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtListInvoicesOutcome {
    pub total_count: usize,
    pub documents: Vec<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub error_list: Vec<AgtResponseErrorItem>,
    pub raw: serde_json::Value,
}

#[derive(Debug, Clone)]
pub struct AgtValidarDocumentoParams {
    pub document_no: String,
    pub action: String,
    pub deductible_vat_percentage: Option<String>,
    pub non_deductible_amount: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtValidarDocumentoRequest {
    pub schema_version: String,
    #[serde(rename = "submissionUUID")]
    pub submission_uuid: String,
    pub tax_registration_number: String,
    pub submission_time_stamp: String,
    pub software_info: AgtSoftwareInfo,
    pub jws_signature: String,
    pub document_no: String,
    pub action: String,
    #[serde(
        rename = "deductibleVATPercentage",
        skip_serializing_if = "Option::is_none"
    )]
    pub deductible_vat_percentage: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub non_deductible_amount: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AgtValidarDocumentoSignaturePayload<'a> {
    tax_registration_number: &'a str,
    document_no: &'a str,
    action: &'a str,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtValidateDocumentOutcome {
    pub document_no: String,
    pub action: String,
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub result_code: Option<i32>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub error_list: Vec<AgtResponseErrorItem>,
    pub raw: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtReferenceInfo {
    pub reference: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub reference_item_line_no: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtLineItem {
    pub line_number: i32,
    pub operation_type: String,
    pub product_code: String,
    pub product_description: String,
    pub quantity: f64,
    pub unit_of_measure: String,
    pub unit_price: f64,
    pub unit_price_base: f64,
    pub debit_amount: f64,
    pub credit_amount: f64,
    pub taxes: Vec<AgtTaxItem>,
    pub settlement_amount: f64,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub reference_info: Option<AgtReferenceInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtTaxItem {
    pub tax_type: String,
    pub tax_country_region: String,
    pub tax_code: String,
    pub tax_percentage: f64,
    pub tax_contribution: f64,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub tax_exemption_code: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtDocumentTotals {
    pub tax_payable: f64,
    pub net_total: f64,
    pub gross_total: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtWithholdingTaxItem {
    pub withholding_tax_type: String,
    pub withholding_tax_description: String,
    pub withholding_tax_amount: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtRegistarFacturaResponse {
    #[serde(rename = "requestID", alias = "requestId")]
    pub request_id: Option<String>,
    #[serde(default, deserialize_with = "deserialize_agt_error_list")]
    pub error_list: Vec<AgtResponseErrorItem>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AgtStatusResultBlock {
    #[serde(rename = "requestID", alias = "requestId", alias = "request_id")]
    pub request_id: Option<String>,
    #[serde(alias = "result_code")]
    pub result_code: Option<serde_json::Value>,
    #[serde(
        default,
        alias = "document_status_list",
        deserialize_with = "deserialize_agt_document_status_list"
    )]
    pub document_status_list: Vec<AgtDocumentStatusItem>,
    #[serde(
        default,
        alias = "error_list",
        deserialize_with = "deserialize_agt_error_list"
    )]
    pub error_list: Vec<AgtResponseErrorItem>,
    #[serde(
        default,
        alias = "request_error_list",
        deserialize_with = "deserialize_agt_error_list"
    )]
    pub request_error_list: Vec<AgtResponseErrorItem>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AgtObterEstadoResponse {
    #[serde(alias = "status_result")]
    pub status_result: Option<AgtStatusResultBlock>,
    #[serde(rename = "requestID", alias = "requestId", alias = "request_id")]
    pub request_id: Option<String>,
    #[serde(
        rename = "submissionUUID",
        alias = "submissionUuid",
        alias = "submission_uuid"
    )]
    pub submission_uuid: Option<String>,
    #[serde(alias = "tax_registration_number", alias = "nif", alias = "issuerNif")]
    pub tax_registration_number: Option<String>,
    #[serde(alias = "result_code")]
    pub result_code: Option<serde_json::Value>,
    #[serde(
        default,
        alias = "document_status_list",
        deserialize_with = "deserialize_agt_document_status_list"
    )]
    pub document_status_list: Vec<AgtDocumentStatusItem>,
    #[serde(alias = "document_no")]
    pub document_no: Option<String>,
    #[serde(alias = "document_status")]
    pub document_status: Option<String>,
    #[serde(
        default,
        alias = "error_list",
        deserialize_with = "deserialize_agt_error_list"
    )]
    pub error_list: Vec<AgtResponseErrorItem>,
    #[serde(
        default,
        alias = "request_error_list",
        deserialize_with = "deserialize_agt_error_list"
    )]
    pub request_error_list: Vec<AgtResponseErrorItem>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtResponseErrorItem {
    pub id_error: Option<String>,
    pub description_error: Option<String>,
    pub document_no: Option<String>,
}

#[derive(Clone)]
pub struct AgtClient {
    client: Client,
    base_url: String,
    api_token: Option<String>,
    basic_auth: Option<String>,
    cert_number: String,
    product_id: String,
    product_version: String,
    document_signer: Arc<dyn CryptoSigner>,
    software_signer: Arc<dyn CryptoSigner>,
    heartbeat_cache: Arc<tokio::sync::Mutex<Option<(Instant, AgtHeartbeatStatus)>>>,
}

impl AgtClient {
    #[allow(clippy::too_many_arguments)]
    pub fn with_options(
        base_url: &str,
        timeout: Duration,
        api_token: Option<String>,
        basic_auth: Option<String>,
        cert_number: &str,
        product_id: &str,
        product_version: &str,
        document_signer: Arc<dyn CryptoSigner>,
        software_signer: Option<Arc<dyn CryptoSigner>>,
    ) -> Result<Self, AgtClientError> {
        let mut headers = HeaderMap::new();
        headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
        headers.insert(ACCEPT, HeaderValue::from_static("application/json"));
        headers.insert(
            USER_AGENT,
            HeaderValue::from_static("KudibaERP-FiscalEngine/1.0.0 (Angola; AGT-71/25)"),
        );

        let client = Client::builder()
            .default_headers(headers)
            .timeout(timeout)
            .connect_timeout(Duration::from_secs(10))
            .build()
            .map_err(|e| {
                AgtClientError::Network(format!("Falha ao construir cliente HTTP AGT: {e}"))
            })?;

        let sanitized_url = base_url.trim_end_matches('/').to_string();
        let software_signer = software_signer.unwrap_or_else(|| document_signer.clone());

        Ok(Self {
            client,
            base_url: sanitized_url,
            api_token,
            basic_auth,
            cert_number: cert_number.to_string(),
            product_id: product_id.to_string(),
            product_version: product_version.to_string(),
            document_signer,
            software_signer,
            heartbeat_cache: Arc::new(tokio::sync::Mutex::new(None)),
        })
    }

    pub fn from_config(
        config: &Config,
        document_signer: Arc<dyn CryptoSigner>,
        software_signer: Option<Arc<dyn CryptoSigner>>,
    ) -> Result<Self, AgtClientError> {
        let api_token = std::env::var("AGT_API_TOKEN")
            .ok()
            .filter(|s| !s.trim().is_empty());
        let basic_auth = match (std::env::var("AGT_USERNAME"), std::env::var("AGT_PASSWORD")) {
            (Ok(user), Ok(pass)) if !user.trim().is_empty() && !pass.trim().is_empty() => {
                Some(BASE64.encode(format!("{}:{}", user.trim(), pass.trim())))
            }
            _ => None,
        };
        let timeout_secs = std::env::var("AGT_TIMEOUT_SECS")
            .ok()
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or(30);

        Self::with_options(
            &config.agt_platform_url,
            Duration::from_secs(timeout_secs),
            api_token,
            basic_auth,
            &config.agt_software_cert,
            &config.agt_product_id,
            &config.agt_product_version,
            document_signer,
            software_signer,
        )
    }

    pub fn has_basic_auth(&self) -> bool {
        self.basic_auth.is_some()
    }

    pub fn has_credentials(&self) -> bool {
        self.basic_auth.is_some() || self.api_token.is_some()
    }

    pub async fn check_heartbeat(&self) -> AgtHeartbeatStatus {
        let mut cache = self.heartbeat_cache.lock().await;

        if let Some((checked_at, status)) = cache.as_ref() {
            if checked_at.elapsed() < HEARTBEAT_CACHE_TTL {
                return status.clone();
            }
        }

        let status = self.probe_heartbeat().await;
        *cache = Some((Instant::now(), status.clone()));
        status
    }

    async fn probe_heartbeat(&self) -> AgtHeartbeatStatus {
        AgtHeartbeatStatus {
            is_online: false,
            endpoint: self.base_url.clone(),
            latency_ms: 0,
            checked_at: Utc::now(),
            contingency_active: false,
            credentials_configured: self.has_credentials(),
            message: "A especificação AGT não define um health-check. A conectividade só será confirmada numa chamada autenticada a um serviço documentado.".to_string(),
        }
    }

    fn build_software_info(&self, _tenant: &Tenant) -> Result<AgtSoftwareInfo, AgtClientError> {
        let detail = AgtSoftwareInfoDetail {
            product_id: self.product_id.clone(),
            product_version: self.product_version.clone(),
            software_validation_number: self.cert_number.clone(),
        };

        let detail_value = serde_json::to_value(&detail).map_err(|e| {
            AgtClientError::Crypto(format!("Falha ao preparar softwareInfoDetail: {e}"))
        })?;
        let jws_software_signature = self
            .software_signer
            .sign_jws_rs256(&detail_value)
            .map_err(|e| AgtClientError::Crypto(e.to_string()))?;

        Ok(AgtSoftwareInfo {
            software_info_detail: detail,
            jws_software_signature,
        })
    }

    #[allow(dead_code)]
    pub fn build_registar_factura_request(
        &self,
        tenant: &Tenant,
        invoices: &[Invoice],
        submission_uuid: Uuid,
    ) -> Result<AgtRegistarFacturaRequest, AgtClientError> {
        self.build_registar_factura_request_with_signer(tenant, invoices, submission_uuid, None)
    }

    pub fn build_registar_factura_request_with_signer(
        &self,
        tenant: &Tenant,
        invoices: &[Invoice],
        submission_uuid: Uuid,
        tenant_signer: Option<&dyn CryptoSigner>,
    ) -> Result<AgtRegistarFacturaRequest, AgtClientError> {
        if invoices.len() > MAX_AGT_BATCH_SIZE {
            return Err(AgtClientError::InvalidResponse(format!(
                "Lote excede o limite máximo da AGT de {} documentos (recebidos {}).",
                MAX_AGT_BATCH_SIZE,
                invoices.len()
            )));
        }

        let active_document_signer: &dyn CryptoSigner =
            tenant_signer.unwrap_or(self.document_signer.as_ref());
        let issuer_nif = normalize_tax_id(&tenant.nif);
        let software_info = self.build_software_info(tenant)?;

        let mut documents = Vec::with_capacity(invoices.len());
        for inv in invoices {
            let is_credit = inv.document_type == "NC";
            let is_rectifying = matches!(inv.document_type.as_str(), "NC" | "ND");
            let source_ref = inv
                .source_document_number
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty());
            let lines: Vec<AgtLineItem> = inv
                .lines
                .iter()
                .map(|l| {
                    let qty = l.quantity.to_f64().unwrap_or(0.0);
                    let unit_price_base = l.unit_price.to_f64().unwrap_or(0.0);
                    let line_base_dec = l.line_base();
                    let line_base = line_base_dec.to_f64().unwrap_or(0.0);
                    let line_tax = l.line_tax().to_f64().unwrap_or(0.0);
                    let discount = l.discount_amount.to_f64().unwrap_or(0.0);
                    let unit_price = if discount > 0.0 && l.quantity > rust_decimal::Decimal::ZERO {
                        (line_base_dec / l.quantity)
                            .round_dp(4)
                            .to_f64()
                            .unwrap_or(unit_price_base)
                    } else {
                        unit_price_base
                    };
                    let rate = l.tax_rate.to_f64().unwrap_or(0.0);

                    let (tax_code, tax_exemption_code) = if rate <= 0.0 {
                        (
                            "ISE".to_string(),
                            Some(
                                l.tax_exemption_code
                                    .clone()
                                    .filter(|s| !s.trim().is_empty())
                                    .unwrap_or_else(|| "M02".to_string()),
                            ),
                        )
                    } else if (rate - 7.0).abs() < 0.01 {
                        ("INT".to_string(), None)
                    } else if (rate - 5.0).abs() < 0.01 {
                        ("RED".to_string(), None)
                    } else {
                        ("NOR".to_string(), None)
                    };

                    AgtLineItem {
                        line_number: l.line_number,
                        operation_type: resolve_agt_operation_type(
                            l.is_service,
                            l.service_type.as_deref(),
                        ),
                        product_code: l.product_code.clone(),
                        product_description: l.description.clone(),
                        quantity: qty,
                        unit_of_measure: "UN".to_string(),
                        unit_price,
                        unit_price_base,
                        debit_amount: if is_credit { line_base } else { 0.0 },
                        credit_amount: if is_credit { 0.0 } else { line_base },
                        taxes: vec![AgtTaxItem {
                            tax_type: "IVA".to_string(),
                            tax_country_region: "AO".to_string(),
                            tax_code,
                            tax_percentage: rate,
                            tax_contribution: line_tax,
                            tax_exemption_code,
                        }],
                        settlement_amount: discount,
                        reference_info: if is_rectifying {
                            source_ref.map(|reference| AgtReferenceInfo {
                                reference: reference.to_string(),
                                reference_item_line_no: Some(l.line_number.to_string()),
                                reason: Some("Retificacao de documento fiscal".to_string()),
                            })
                        } else {
                            None
                        },
                    }
                })
                .collect();

            let withholding_tax_list = if inv.withholding_total > rust_decimal::Decimal::ZERO {
                vec![AgtWithholdingTaxItem {
                    withholding_tax_type: "II".to_string(),
                    withholding_tax_description: "Retenção na fonte".to_string(),
                    withholding_tax_amount: inv.withholding_total.to_f64().unwrap_or(0.0),
                }]
            } else {
                vec![]
            };

            let document_date = inv.issued_at.format("%Y-%m-%d").to_string();
            let customer_country = normalize_country_code(inv.customer_country.as_deref());
            let document_totals = AgtDocumentTotals {
                tax_payable: inv.tax_total.to_f64().unwrap_or(0.0),
                net_total: inv.net_total.to_f64().unwrap_or(0.0),
                gross_total: inv.gross_total.to_f64().unwrap_or(0.0),
            };

            let sig_payload = AgtDocumentSignaturePayload {
                document_no: &inv.document_number,
                tax_registration_number: &issuer_nif,
                document_type: &inv.document_type,
                document_date: &document_date,
                customer_tax_id: &inv.customer_nif,
                customer_country: &customer_country,
                company_name: &inv.customer_name,
                document_totals: &document_totals,
            };
            let sig_value = serde_json::to_value(&sig_payload).map_err(|e| {
                AgtClientError::Crypto(format!("Falha ao serializar assinatura do documento: {e}"))
            })?;
            let jws_document_signature = active_document_signer
                .sign_jws_rs256(&sig_value)
                .map_err(|e| AgtClientError::Crypto(e.to_string()))?;

            let payment_receipt = if inv.document_type == "RC" {
                source_ref.map(|reference| AgtPaymentReceipt {
                    source_documents: vec![AgtPaymentReceiptSourceDoc {
                        line_no: 1,
                        source_document_id: AgtPaymentReceiptSourceId {
                            originating_on: reference.to_string(),
                            document_date: document_date.clone(),
                        },
                        credit_amount: inv.gross_total.to_f64().unwrap_or(0.0),
                        debit_amount: None,
                    }],
                })
            } else {
                None
            };

            documents.push(AgtDocumentData {
                document_no: inv.document_number.clone(),
                document_status: "N".to_string(),
                jws_document_signature,
                document_date,
                document_type: inv.document_type.clone(),
                system_entry_date: inv
                    .system_entry_date
                    .to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
                customer_tax_id: inv.customer_nif.clone(),
                customer_country,
                company_name: inv.customer_name.clone(),
                lines: if payment_receipt.is_some() {
                    vec![]
                } else {
                    lines
                },
                payment_receipt,
                document_totals,
                withholding_tax_list,
            });
        }

        Ok(AgtRegistarFacturaRequest {
            schema_version: "2.0".to_string(),
            submission_uuid: submission_uuid.to_string(),
            tax_registration_number: issuer_nif,
            submission_time_stamp: Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
            software_info,
            number_of_entries: documents.len(),
            documents,
        })
    }

    #[allow(dead_code)]
    pub fn build_obter_estado_request(
        &self,
        tenant: &Tenant,
        request_id: &str,
        submission_uuid: Uuid,
    ) -> Result<AgtObterEstadoRequest, AgtClientError> {
        self.build_obter_estado_request_with_signer(tenant, request_id, submission_uuid, None)
    }

    pub fn build_obter_estado_request_with_signer(
        &self,
        tenant: &Tenant,
        request_id: &str,
        submission_uuid: Uuid,
        tenant_signer: Option<&dyn CryptoSigner>,
    ) -> Result<AgtObterEstadoRequest, AgtClientError> {
        let active_document_signer: &dyn CryptoSigner =
            tenant_signer.unwrap_or(self.document_signer.as_ref());
        let issuer_nif = normalize_tax_id(&tenant.nif);
        let software_info = self.build_software_info(tenant)?;
        let sig_payload = AgtObterEstadoSignaturePayload {
            tax_registration_number: &issuer_nif,
            request_id,
        };
        let sig_value = serde_json::to_value(&sig_payload).map_err(|e| {
            AgtClientError::Crypto(format!("Falha ao serializar assinatura obterEstado: {e}"))
        })?;
        let jws_signature = active_document_signer
            .sign_jws_rs256(&sig_value)
            .map_err(|e| AgtClientError::Crypto(e.to_string()))?;

        Ok(AgtObterEstadoRequest {
            schema_version: "2.0".to_string(),
            submission_uuid: submission_uuid.to_string(),
            tax_registration_number: issuer_nif,
            submission_time_stamp: Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
            software_info,
            jws_signature,
            request_id: request_id.to_string(),
        })
    }

    fn attach_auth(&self, req_builder: reqwest::RequestBuilder) -> reqwest::RequestBuilder {
        if let Some(ref basic) = self.basic_auth {
            if let Ok(val) = HeaderValue::from_str(&format!("Basic {}", basic)) {
                return req_builder.header(AUTHORIZATION, val);
            }
        } else if let Some(ref token) = self.api_token {
            if let Ok(val) = HeaderValue::from_str(&format!("Bearer {}", token)) {
                return req_builder.header(AUTHORIZATION, val);
            }
        }
        req_builder
    }

    #[allow(dead_code)]
    pub async fn submit_invoice_chunk(
        &self,
        tenant: &Tenant,
        invoices: &[Invoice],
        submission_uuid: Uuid,
    ) -> Result<AgtChunkDispatchOutcome, AgtClientError> {
        self.submit_invoice_chunk_with_signer(tenant, invoices, submission_uuid, None)
            .await
    }

    pub async fn submit_invoice_chunk_with_signer(
        &self,
        tenant: &Tenant,
        invoices: &[Invoice],
        submission_uuid: Uuid,
        tenant_signer: Option<&dyn CryptoSigner>,
    ) -> Result<AgtChunkDispatchOutcome, AgtClientError> {
        if !self.has_credentials() {
            return Err(AgtClientError::InvalidResponse(
                "Submissão AGT bloqueada: configure AGT_USERNAME e AGT_PASSWORD (ou AGT_API_TOKEN) para comunicar com o serviço oficial da AGT.".to_string(),
            ));
        }

        if invoices.is_empty() {
            return Ok(AgtChunkDispatchOutcome {
                submission_uuid,
                request_id: None,
                status: "ACCEPTED".to_string(),
                total_documents: 0,
                accepted_count: 0,
                rejected_count: 0,
                retryable: false,
                error_list: vec![],
                details: Some("Nenhum documento para submeter no lote.".to_string()),
            });
        }

        let payload = self.build_registar_factura_request_with_signer(
            tenant,
            invoices,
            submission_uuid,
            tenant_signer,
        )?;
        let endpoint = format!("{}/registarFactura", self.base_url);
        let req_builder = self.attach_auth(self.client.post(&endpoint).json(&payload));

        match req_builder.send().await {
            Ok(resp) => {
                let status_code = resp.status();
                let body_text = resp.text().await.unwrap_or_default();

                if status_code.is_success() || status_code.as_u16() == 202 {
                    match serde_json::from_str::<AgtRegistarFacturaResponse>(&body_text) {
                        Ok(data) => {
                            let req_id = data
                                .request_id
                                .map(|s| s.trim().to_string())
                                .filter(|s| !s.is_empty());

                            if let Some(request_id) = req_id {
                                Ok(AgtChunkDispatchOutcome {
                                    submission_uuid,
                                    request_id: Some(request_id),
                                    status: "SUBMITTED".to_string(),
                                    total_documents: invoices.len(),
                                    accepted_count: invoices.len(),
                                    rejected_count: 0,
                                    retryable: false,
                                    error_list: data.error_list,
                                    details: Some(
                                        "Pedido aceite para processamento assíncrono na plataforma AGT.".to_string(),
                                    ),
                                })
                            } else {
                                let err_msg = format_error_list(&data.error_list);
                                Ok(AgtChunkDispatchOutcome {
                                    submission_uuid,
                                    request_id: None,
                                    status: "REJECTED".to_string(),
                                    total_documents: invoices.len(),
                                    accepted_count: 0,
                                    rejected_count: invoices.len(),
                                    retryable: false,
                                    error_list: data.error_list,
                                    details: Some(if err_msg.is_empty() {
                                        "Lote rejeitado pela AGT sem requestID.".to_string()
                                    } else {
                                        err_msg
                                    }),
                                })
                            }
                        }
                        Err(parse_err) => Err(AgtClientError::InvalidResponse(format!(
                            "Falha ao interpretar resposta JSON da AGT: {parse_err} (corpo: {})",
                            truncate_snippet(&body_text)
                        ))),
                    }
                } else if status_code.is_server_error() || status_code.as_u16() == 429 {
                    Ok(AgtChunkDispatchOutcome {
                        submission_uuid,
                        request_id: None,
                        status: "CONTINGENCY_QUEUED".to_string(),
                        total_documents: invoices.len(),
                        accepted_count: 0,
                        rejected_count: 0,
                        retryable: true,
                        error_list: parse_error_list_from_body(&body_text),
                        details: Some(format!(
                            "AGT temporariamente indisponível (HTTP {}). Lote enfileirado em contingência para reenvio automático. {}",
                            status_code,
                            truncate_snippet(&body_text)
                        )),
                    })
                } else {
                    let parsed_errors = parse_error_list_from_body(&body_text);
                    let err_msg = format_error_list(&parsed_errors);
                    let details = if err_msg.is_empty() {
                        format!(
                            "AGT devolveu erro HTTP {}: {}",
                            status_code,
                            truncate_snippet(&body_text)
                        )
                    } else {
                        format!("AGT devolveu erro HTTP {}: {}", status_code, err_msg)
                    };
                    Ok(AgtChunkDispatchOutcome {
                        submission_uuid,
                        request_id: None,
                        status: "REJECTED".to_string(),
                        total_documents: invoices.len(),
                        accepted_count: 0,
                        rejected_count: invoices.len(),
                        retryable: false,
                        error_list: parsed_errors,
                        details: Some(details),
                    })
                }
            }
            Err(err) => Ok(AgtChunkDispatchOutcome {
                submission_uuid,
                request_id: None,
                status: "CONTINGENCY_QUEUED".to_string(),
                total_documents: invoices.len(),
                accepted_count: 0,
                rejected_count: 0,
                retryable: true,
                error_list: vec![],
                details: Some(format!(
                    "Webservices AGT inalcançáveis ({err}). Lote enfileirado em contingência local nos termos do Dec. Presidencial 71/25."
                )),
            }),
        }
    }

    #[allow(dead_code)]
    pub async fn submit_invoice_batch(
        &self,
        tenant: &Tenant,
        invoices: &[Invoice],
    ) -> Result<AgtSubmissionResult, AgtClientError> {
        if !self.has_credentials() {
            return Err(AgtClientError::InvalidResponse(
                "Submissão AGT bloqueada: configure AGT_USERNAME e AGT_PASSWORD (ou AGT_API_TOKEN) para comunicar com o serviço oficial da AGT.".to_string(),
            ));
        }

        if invoices.is_empty() {
            return Ok(AgtSubmissionResult {
                batch_id: Uuid::new_v4().to_string(),
                protocol_number: String::new(),
                status: "ACCEPTED".to_string(),
                total_documents: 0,
                accepted_count: 0,
                rejected_count: 0,
                processed_at: Utc::now(),
                details: Some("Nenhum documento para submeter no lote.".to_string()),
                batches: vec![],
            });
        }

        let mut total_accepted = 0usize;
        let mut total_rejected = 0usize;
        let mut any_contingency = false;
        let mut any_submitted = false;
        let mut protocol_numbers = Vec::new();
        let mut details_list = Vec::new();
        let mut batches = Vec::new();
        let mut first_batch_id = String::new();

        for chunk in invoices.chunks(MAX_AGT_BATCH_SIZE) {
            let submission_uuid = Uuid::new_v4();
            if first_batch_id.is_empty() {
                first_batch_id = submission_uuid.to_string();
            }
            let outcome = self
                .submit_invoice_chunk(tenant, chunk, submission_uuid)
                .await?;
            total_accepted += outcome.accepted_count;
            total_rejected += outcome.rejected_count;
            if outcome.status == "CONTINGENCY_QUEUED" {
                any_contingency = true;
            }
            if let Some(ref req_id) = outcome.request_id {
                any_submitted = true;
                protocol_numbers.push(req_id.clone());
            }
            if let Some(ref d) = outcome.details {
                details_list.push(d.clone());
            }
            batches.push(AgtBatchSubmissionSummary {
                submission_id: submission_uuid,
                submission_uuid,
                request_id: outcome.request_id,
                status: outcome.status,
                total_documents: outcome.total_documents,
                accepted_count: outcome.accepted_count,
                rejected_count: outcome.rejected_count,
                errors: outcome.error_list,
                details: outcome.details,
            });
        }

        let status = aggregate_batch_status(any_submitted, any_contingency, total_rejected);
        Ok(AgtSubmissionResult {
            batch_id: first_batch_id,
            protocol_number: protocol_numbers.join(","),
            status,
            total_documents: invoices.len(),
            accepted_count: total_accepted,
            rejected_count: total_rejected,
            processed_at: Utc::now(),
            details: if details_list.is_empty() {
                None
            } else {
                Some(details_list.join(" | "))
            },
            batches,
        })
    }

    #[allow(dead_code)]
    pub async fn poll_submission_status(
        &self,
        tenant: &Tenant,
        request_id: &str,
    ) -> Result<AgtStatusPollOutcome, AgtClientError> {
        self.poll_submission_status_with_signer(tenant, request_id, None)
            .await
    }

    pub async fn poll_submission_status_with_signer(
        &self,
        tenant: &Tenant,
        request_id: &str,
        tenant_signer: Option<&dyn CryptoSigner>,
    ) -> Result<AgtStatusPollOutcome, AgtClientError> {
        if !self.has_credentials() {
            return Err(AgtClientError::InvalidResponse(
                "Consulta obterEstado bloqueada: credenciais AGT não configuradas.".to_string(),
            ));
        }

        let payload = self.build_obter_estado_request_with_signer(
            tenant,
            request_id,
            Uuid::new_v4(),
            tenant_signer,
        )?;
        let endpoint = format!("{}/obterEstado", self.base_url);
        let req_builder = self.attach_auth(self.client.post(&endpoint).json(&payload));

        match req_builder.send().await {
            Ok(resp) => {
                let status_code = resp.status();
                let body_text = resp.text().await.unwrap_or_default();

                if status_code.is_success() {
                    let parsed = parse_status_callback_body(&body_text)?;
                    Ok(parsed.outcome)
                } else if status_code.is_server_error() || status_code.as_u16() == 429 {
                    Ok(AgtStatusPollOutcome {
                        status: "PROCESSING".to_string(),
                        result_code: None,
                        accepted_count: 0,
                        rejected_count: 0,
                        completed: false,
                        retryable: true,
                        document_statuses: vec![],
                        error_list: parse_error_list_from_body(&body_text),
                        details: Some(format!(
                            "obterEstado temporariamente indisponível (HTTP {}): {}",
                            status_code,
                            truncate_snippet(&body_text)
                        )),
                    })
                } else {
                    let parsed_errors = parse_error_list_from_body(&body_text);
                    let err_msg = format_error_list(&parsed_errors);
                    Ok(AgtStatusPollOutcome {
                        status: "PROCESSING".to_string(),
                        result_code: None,
                        accepted_count: 0,
                        rejected_count: 0,
                        completed: false,
                        retryable: false,
                        document_statuses: vec![],
                        error_list: parsed_errors,
                        details: Some(if err_msg.is_empty() {
                            format!(
                                "obterEstado devolveu HTTP {}: {}",
                                status_code,
                                truncate_snippet(&body_text)
                            )
                        } else {
                            format!("obterEstado devolveu HTTP {}: {}", status_code, err_msg)
                        }),
                    })
                }
            }
            Err(err) => Ok(AgtStatusPollOutcome {
                status: "PROCESSING".to_string(),
                result_code: None,
                accepted_count: 0,
                rejected_count: 0,
                completed: false,
                retryable: true,
                document_statuses: vec![],
                error_list: vec![],
                details: Some(format!("Falha de rede ao consultar obterEstado: {err}")),
            }),
        }
    }

    pub fn build_solicitar_serie_request_with_signer(
        &self,
        tenant: &Tenant,
        params: &AgtSolicitarSerieParams,
        submission_uuid: Uuid,
        tenant_signer: Option<&dyn CryptoSigner>,
    ) -> Result<AgtSolicitarSerieRequest, AgtClientError> {
        let active_document_signer: &dyn CryptoSigner =
            tenant_signer.unwrap_or(self.document_signer.as_ref());
        let issuer_nif = normalize_tax_id(&tenant.nif);
        let software_info = self.build_software_info(tenant)?;
        let series_year = params.series_year.to_string();
        let sig_payload = AgtSolicitarSerieSignaturePayload {
            tax_registration_number: &issuer_nif,
            series_code: &params.series_code,
            series_year: &series_year,
            document_type: &params.document_type,
            first_document_number: params.first_document_number,
            establishment_number: &params.establishment_number,
            series_contingency_indicator: &params.series_contingency_indicator,
        };
        let sig_value = serde_json::to_value(&sig_payload).map_err(|e| {
            AgtClientError::Crypto(format!(
                "Falha ao serializar assinatura solicitarSerie: {e}"
            ))
        })?;
        let jws_signature = active_document_signer
            .sign_jws_rs256(&sig_value)
            .map_err(|e| AgtClientError::Crypto(e.to_string()))?;

        Ok(AgtSolicitarSerieRequest {
            schema_version: "2.0".to_string(),
            submission_uuid: submission_uuid.to_string(),
            tax_registration_number: issuer_nif,
            submission_time_stamp: Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
            software_info,
            jws_signature,
            series_code: params.series_code.clone(),
            series_year,
            document_type: params.document_type.clone(),
            first_document_number: params.first_document_number,
            establishment_number: params.establishment_number.clone(),
            series_contingency_indicator: params.series_contingency_indicator.clone(),
        })
    }

    pub async fn request_series_with_signer(
        &self,
        tenant: &Tenant,
        params: &AgtSolicitarSerieParams,
        tenant_signer: Option<&dyn CryptoSigner>,
    ) -> Result<AgtSeriesFeResult, AgtClientError> {
        if !self.has_credentials() {
            return Err(AgtClientError::InvalidResponse(
                "solicitarSerie bloqueado: configure AGT_USERNAME e AGT_PASSWORD para comunicar com a AGT.".to_string(),
            ));
        }

        let payload = self.build_solicitar_serie_request_with_signer(
            tenant,
            params,
            Uuid::new_v4(),
            tenant_signer,
        )?;
        let endpoint = format!("{}/solicitarSerie", self.base_url);
        let resp = self
            .attach_auth(self.client.post(&endpoint).json(&payload))
            .send()
            .await
            .map_err(|e| AgtClientError::Network(format!("Falha ao chamar solicitarSerie: {e}")))?;

        let status_code = resp.status();
        let body_text = resp.text().await.unwrap_or_default();
        if !status_code.is_success() {
            let errors = parse_error_list_from_body(&body_text);
            let formatted = format_error_list(&errors);
            return Err(AgtClientError::InvalidResponse(if formatted.is_empty() {
                format!(
                    "solicitarSerie devolveu HTTP {}: {}",
                    status_code,
                    truncate_snippet(&body_text)
                )
            } else {
                format!(
                    "solicitarSerie devolveu HTTP {}: {}",
                    status_code, formatted
                )
            }));
        }

        let parsed: AgtSolicitarSerieResponse = serde_json::from_str(&body_text).map_err(|e| {
            AgtClientError::InvalidResponse(format!(
                "Falha ao interpretar resposta de solicitarSerie: {e} (corpo: {})",
                truncate_snippet(&body_text)
            ))
        })?;

        let mut errors = parsed.error_list;
        errors.extend(parsed.request_error_list);
        let result_code = parsed.result_code.as_ref().and_then(parse_result_code);

        if result_code == Some(1) {
            if let Some(series_res) = parsed.series_fe_result {
                if !series_res.series_code.trim().is_empty() {
                    return Ok(series_res);
                }
            }
            return Ok(AgtSeriesFeResult {
                series_code: params.series_code.clone(),
                authorized_quantity: None,
                first_document_no: Some(params.first_document_number.to_string()),
                last_document_no: None,
            });
        }

        let err_msg = format_error_list(&errors);
        Err(AgtClientError::InvalidResponse(if err_msg.is_empty() {
            format!(
                "AGT rejeitou solicitarSerie (resultCode={:?}): {}",
                result_code,
                truncate_snippet(&body_text)
            )
        } else {
            format!("AGT rejeitou solicitarSerie: {err_msg}")
        }))
    }

    pub fn build_listar_series_request_with_signer(
        &self,
        tenant: &Tenant,
        filter: &AgtListarSeriesFilter,
        submission_uuid: Uuid,
        tenant_signer: Option<&dyn CryptoSigner>,
    ) -> Result<AgtListarSeriesRequest, AgtClientError> {
        let active_document_signer: &dyn CryptoSigner =
            tenant_signer.unwrap_or(self.document_signer.as_ref());
        let issuer_nif = normalize_tax_id(&tenant.nif);
        let software_info = self.build_software_info(tenant)?;
        let sig_payload = AgtListarSeriesSignaturePayload {
            tax_registration_number: &issuer_nif,
        };
        let sig_value = serde_json::to_value(&sig_payload).map_err(|e| {
            AgtClientError::Crypto(format!("Falha ao serializar assinatura listarSeries: {e}"))
        })?;
        let jws_signature = active_document_signer
            .sign_jws_rs256(&sig_value)
            .map_err(|e| AgtClientError::Crypto(e.to_string()))?;

        Ok(AgtListarSeriesRequest {
            schema_version: "2.0".to_string(),
            submission_uuid: submission_uuid.to_string(),
            tax_registration_number: issuer_nif,
            submission_time_stamp: Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
            software_info,
            jws_signature,
            series_code: filter
                .series_code
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|s| s.to_uppercase()),
            series_year: filter.series_year.map(|y| y.to_string()),
            document_type: filter
                .document_type
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|s| s.to_uppercase()),
            series_status: filter
                .series_status
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|s| s.to_uppercase()),
        })
    }

    pub async fn list_series_with_signer(
        &self,
        tenant: &Tenant,
        filter: &AgtListarSeriesFilter,
        tenant_signer: Option<&dyn CryptoSigner>,
    ) -> Result<AgtListSeriesOutcome, AgtClientError> {
        if !self.has_credentials() {
            return Err(AgtClientError::InvalidResponse(
                "listarSeries bloqueado: configure AGT_USERNAME e AGT_PASSWORD para comunicar com a AGT.".to_string(),
            ));
        }

        let payload = self.build_listar_series_request_with_signer(
            tenant,
            filter,
            Uuid::new_v4(),
            tenant_signer,
        )?;
        let endpoint = format!("{}/listarSeries", self.base_url);
        let resp = self
            .attach_auth(
                self.client
                    .post(&endpoint)
                    .timeout(Duration::from_secs(60))
                    .json(&payload),
            )
            .send()
            .await
            .map_err(|e| AgtClientError::Network(format!("Falha ao chamar listarSeries: {e}")))?;

        let status_code = resp.status();
        let body_text = resp.text().await.unwrap_or_default();
        if !status_code.is_success() {
            let errors = parse_error_list_from_body(&body_text);
            let formatted = format_error_list(&errors);
            return Err(AgtClientError::InvalidResponse(if formatted.is_empty() {
                format!(
                    "listarSeries devolveu HTTP {}: {}",
                    status_code,
                    truncate_snippet(&body_text)
                )
            } else {
                format!("listarSeries devolveu HTTP {}: {}", status_code, formatted)
            }));
        }

        let parsed: AgtListarSeriesResponse = serde_json::from_str(&body_text).map_err(|e| {
            AgtClientError::InvalidResponse(format!(
                "Falha ao interpretar resposta de listarSeries: {e} (corpo: {})",
                truncate_snippet(&body_text)
            ))
        })?;

        let mut errors = parsed.error_list;
        errors.extend(parsed.request_error_list);
        if !errors.is_empty() && parsed.series_info.is_empty() {
            return Err(AgtClientError::InvalidResponse(format!(
                "AGT rejeitou listarSeries: {}",
                format_error_list(&errors)
            )));
        }

        let total_count = parsed
            .series_result_count
            .as_ref()
            .and_then(parse_result_code)
            .map(|v| v.max(0) as usize)
            .unwrap_or(parsed.series_info.len());

        Ok(AgtListSeriesOutcome {
            total_count,
            series: parsed.series_info,
        })
    }

    pub fn build_consultar_factura_request_with_signer(
        &self,
        tenant: &Tenant,
        invoice_no: &str,
        submission_uuid: Uuid,
        tenant_signer: Option<&dyn CryptoSigner>,
    ) -> Result<AgtConsultarFacturaRequest, AgtClientError> {
        let active_document_signer: &dyn CryptoSigner =
            tenant_signer.unwrap_or(self.document_signer.as_ref());
        let issuer_nif = normalize_tax_id(&tenant.nif);
        let cleaned_invoice_no = invoice_no.trim();
        let software_info = self.build_software_info(tenant)?;
        let sig_payload = AgtConsultarFacturaSignaturePayload {
            tax_registration_number: &issuer_nif,
            invoice_no: cleaned_invoice_no,
        };
        let sig_value = serde_json::to_value(&sig_payload).map_err(|e| {
            AgtClientError::Crypto(format!(
                "Falha ao serializar assinatura consultarFactura: {e}"
            ))
        })?;
        let jws_signature = active_document_signer
            .sign_jws_rs256(&sig_value)
            .map_err(|e| AgtClientError::Crypto(e.to_string()))?;

        Ok(AgtConsultarFacturaRequest {
            schema_version: "2.0".to_string(),
            submission_uuid: submission_uuid.to_string(),
            tax_registration_number: issuer_nif,
            submission_time_stamp: Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
            software_info,
            jws_signature,
            invoice_no: cleaned_invoice_no.to_string(),
        })
    }

    pub async fn consult_invoice_with_signer(
        &self,
        tenant: &Tenant,
        invoice_no: &str,
        tenant_signer: Option<&dyn CryptoSigner>,
    ) -> Result<AgtConsultInvoiceOutcome, AgtClientError> {
        if !self.has_credentials() {
            return Err(AgtClientError::InvalidResponse(
                "consultarFactura bloqueado: configure AGT_USERNAME e AGT_PASSWORD para comunicar com a AGT.".to_string(),
            ));
        }

        let payload = self.build_consultar_factura_request_with_signer(
            tenant,
            invoice_no,
            Uuid::new_v4(),
            tenant_signer,
        )?;
        let endpoint = format!("{}/consultarFactura", self.base_url);
        let resp = self
            .attach_auth(
                self.client
                    .post(&endpoint)
                    .timeout(Duration::from_secs(60))
                    .json(&payload),
            )
            .send()
            .await
            .map_err(|e| {
                AgtClientError::Network(format!("Falha ao chamar consultarFactura: {e}"))
            })?;

        let status_code = resp.status();
        let body_text = resp.text().await.unwrap_or_default();
        if !status_code.is_success() {
            let errors = parse_error_list_from_body(&body_text);
            let formatted = format_error_list(&errors);
            return Err(AgtClientError::InvalidResponse(if formatted.is_empty() {
                format!(
                    "consultarFactura devolveu HTTP {}: {}",
                    status_code,
                    truncate_snippet(&body_text)
                )
            } else {
                format!(
                    "consultarFactura devolveu HTTP {}: {}",
                    status_code, formatted
                )
            }));
        }

        let raw: serde_json::Value = serde_json::from_str(&body_text).map_err(|e| {
            AgtClientError::InvalidResponse(format!(
                "Falha ao interpretar resposta de consultarFactura: {e} (corpo: {})",
                truncate_snippet(&body_text)
            ))
        })?;

        let errors = parse_error_list_from_body(&body_text);
        let document = extract_non_empty_array_items(&raw, &["documents", "documentList"])
            .into_iter()
            .next()
            .or_else(|| {
                raw.get("document")
                    .or_else(|| raw.get("invoice"))
                    .filter(|v| v.is_object())
                    .cloned()
            });

        let validation_status = raw
            .get("validationStatus")
            .or_else(|| raw.get("documentStatus"))
            .or_else(|| raw.get("status"))
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .or_else(|| {
                document.as_ref().and_then(|d| {
                    d.get("validationStatus")
                        .or_else(|| d.get("documentStatus"))
                        .and_then(|v| v.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(str::to_string)
                })
            });

        let returned_doc_no = raw
            .get("documentNo")
            .or_else(|| raw.get("invoiceNo"))
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(invoice_no.trim())
            .to_string();

        if !errors.is_empty() && document.is_none() && validation_status.is_none() {
            return Err(AgtClientError::InvalidResponse(format!(
                "AGT rejeitou consultarFactura: {}",
                format_error_list(&errors)
            )));
        }

        Ok(AgtConsultInvoiceOutcome {
            invoice_no: returned_doc_no,
            validation_status,
            document,
            error_list: errors,
            raw,
        })
    }

    pub fn build_listar_facturas_request_with_signer(
        &self,
        tenant: &Tenant,
        filter: &AgtListarFacturasFilter,
        submission_uuid: Uuid,
        tenant_signer: Option<&dyn CryptoSigner>,
    ) -> Result<AgtListarFacturasRequest, AgtClientError> {
        let active_document_signer: &dyn CryptoSigner =
            tenant_signer.unwrap_or(self.document_signer.as_ref());
        let issuer_nif = normalize_tax_id(&tenant.nif);
        let start = filter.query_start_date.trim();
        let end = filter.query_end_date.trim();
        let software_info = self.build_software_info(tenant)?;
        let sig_payload = AgtListarFacturasSignaturePayload {
            tax_registration_number: &issuer_nif,
            query_start_date: start,
            query_end_date: end,
        };
        let sig_value = serde_json::to_value(&sig_payload).map_err(|e| {
            AgtClientError::Crypto(format!(
                "Falha ao serializar assinatura listarFacturas: {e}"
            ))
        })?;
        let jws_signature = active_document_signer
            .sign_jws_rs256(&sig_value)
            .map_err(|e| AgtClientError::Crypto(e.to_string()))?;

        Ok(AgtListarFacturasRequest {
            schema_version: "2.0".to_string(),
            submission_uuid: submission_uuid.to_string(),
            tax_registration_number: issuer_nif,
            submission_time_stamp: Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
            software_info,
            jws_signature,
            query_start_date: start.to_string(),
            query_end_date: end.to_string(),
        })
    }

    pub async fn list_invoices_with_signer(
        &self,
        tenant: &Tenant,
        filter: &AgtListarFacturasFilter,
        tenant_signer: Option<&dyn CryptoSigner>,
    ) -> Result<AgtListInvoicesOutcome, AgtClientError> {
        if !self.has_credentials() {
            return Err(AgtClientError::InvalidResponse(
                "listarFacturas bloqueado: configure AGT_USERNAME e AGT_PASSWORD para comunicar com a AGT.".to_string(),
            ));
        }

        let payload = self.build_listar_facturas_request_with_signer(
            tenant,
            filter,
            Uuid::new_v4(),
            tenant_signer,
        )?;
        let endpoint = format!("{}/listarFacturas", self.base_url);
        let resp = self
            .attach_auth(
                self.client
                    .post(&endpoint)
                    .timeout(Duration::from_secs(60))
                    .json(&payload),
            )
            .send()
            .await
            .map_err(|e| AgtClientError::Network(format!("Falha ao chamar listarFacturas: {e}")))?;

        let status_code = resp.status();
        let body_text = resp.text().await.unwrap_or_default();
        if !status_code.is_success() {
            let errors = parse_error_list_from_body(&body_text);
            let formatted = format_error_list(&errors);
            return Err(AgtClientError::InvalidResponse(if formatted.is_empty() {
                format!(
                    "listarFacturas devolveu HTTP {}: {}",
                    status_code,
                    truncate_snippet(&body_text)
                )
            } else {
                format!(
                    "listarFacturas devolveu HTTP {}: {}",
                    status_code, formatted
                )
            }));
        }

        let raw: serde_json::Value = serde_json::from_str(&body_text).map_err(|e| {
            AgtClientError::InvalidResponse(format!(
                "Falha ao interpretar resposta de listarFacturas: {e} (corpo: {})",
                truncate_snippet(&body_text)
            ))
        })?;

        let errors = parse_error_list_from_body(&body_text);
        let root_obj = raw.get("statusResult").unwrap_or(&raw);
        let raw_documents = extract_non_empty_array_items(
            root_obj,
            &[
                "resultEntryList",
                "documentResultList",
                "documentList",
                "documents",
                "invoiceList",
            ],
        );
        let documents: Vec<serde_json::Value> = raw_documents
            .into_iter()
            .map(|item| item.get("documentEntryResult").cloned().unwrap_or(item))
            .collect();

        if !errors.is_empty() && documents.is_empty() {
            return Err(AgtClientError::InvalidResponse(format!(
                "AGT rejeitou listarFacturas: {}",
                format_error_list(&errors)
            )));
        }

        let total_count = ["documentResultCount", "invoiceResultCount", "resultCount"]
            .iter()
            .find_map(|k| root_obj.get(*k).or_else(|| raw.get(*k)))
            .and_then(parse_result_code)
            .map(|v| v.max(0) as usize)
            .unwrap_or(documents.len());

        Ok(AgtListInvoicesOutcome {
            total_count,
            documents,
            error_list: errors,
            raw,
        })
    }

    pub fn build_validar_documento_request_with_signer(
        &self,
        tenant: &Tenant,
        params: &AgtValidarDocumentoParams,
        submission_uuid: Uuid,
        tenant_signer: Option<&dyn CryptoSigner>,
    ) -> Result<AgtValidarDocumentoRequest, AgtClientError> {
        let active_document_signer: &dyn CryptoSigner =
            tenant_signer.unwrap_or(self.document_signer.as_ref());
        let issuer_nif = normalize_tax_id(&tenant.nif);
        let document_no = params.document_no.trim();
        let action = params.action.trim().to_uppercase();
        let software_info = self.build_software_info(tenant)?;
        let sig_payload = AgtValidarDocumentoSignaturePayload {
            tax_registration_number: &issuer_nif,
            document_no,
            action: &action,
        };
        let sig_value = serde_json::to_value(&sig_payload).map_err(|e| {
            AgtClientError::Crypto(format!(
                "Falha ao serializar assinatura validarDocumento: {e}"
            ))
        })?;
        let jws_signature = active_document_signer
            .sign_jws_rs256(&sig_value)
            .map_err(|e| AgtClientError::Crypto(e.to_string()))?;

        Ok(AgtValidarDocumentoRequest {
            schema_version: "2.0".to_string(),
            submission_uuid: submission_uuid.to_string(),
            tax_registration_number: issuer_nif,
            submission_time_stamp: Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
            software_info,
            jws_signature,
            document_no: document_no.to_string(),
            action,
            deductible_vat_percentage: params
                .deductible_vat_percentage
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string),
            non_deductible_amount: params
                .non_deductible_amount
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string),
        })
    }

    pub async fn validate_document_with_signer(
        &self,
        tenant: &Tenant,
        params: &AgtValidarDocumentoParams,
        tenant_signer: Option<&dyn CryptoSigner>,
    ) -> Result<AgtValidateDocumentOutcome, AgtClientError> {
        if !self.has_credentials() {
            return Err(AgtClientError::InvalidResponse(
                "validarDocumento bloqueado: configure AGT_USERNAME e AGT_PASSWORD para comunicar com a AGT.".to_string(),
            ));
        }

        let action = params.action.trim().to_uppercase();
        if !matches!(action.as_str(), "C" | "R") {
            return Err(AgtClientError::InvalidResponse(format!(
                "Ação inválida em validarDocumento: '{action}'. Utilize 'C' (Confirmar) ou 'R' (Rejeitar)."
            )));
        }

        let payload = self.build_validar_documento_request_with_signer(
            tenant,
            params,
            Uuid::new_v4(),
            tenant_signer,
        )?;
        let endpoint = format!("{}/validarDocumento", self.base_url);
        let resp = self
            .attach_auth(
                self.client
                    .post(&endpoint)
                    .timeout(Duration::from_secs(60))
                    .json(&payload),
            )
            .send()
            .await
            .map_err(|e| {
                AgtClientError::Network(format!("Falha ao chamar validarDocumento: {e}"))
            })?;

        let status_code = resp.status();
        let body_text = resp.text().await.unwrap_or_default();
        if !status_code.is_success() {
            let errors = parse_error_list_from_body(&body_text);
            let formatted = format_error_list(&errors);
            return Err(AgtClientError::InvalidResponse(if formatted.is_empty() {
                format!(
                    "validarDocumento devolveu HTTP {}: {}",
                    status_code,
                    truncate_snippet(&body_text)
                )
            } else {
                format!(
                    "validarDocumento devolveu HTTP {}: {}",
                    status_code, formatted
                )
            }));
        }

        let raw: serde_json::Value = serde_json::from_str(&body_text).map_err(|e| {
            AgtClientError::InvalidResponse(format!(
                "Falha ao interpretar resposta de validarDocumento: {e} (corpo: {})",
                truncate_snippet(&body_text)
            ))
        })?;

        let errors = parse_error_list_from_body(&body_text);
        let root_obj = raw.get("statusResult").unwrap_or(&raw);
        let result_code = ["resultCode", "actionResultCode", "code"]
            .iter()
            .find_map(|k| root_obj.get(*k).or_else(|| raw.get(*k)))
            .and_then(parse_result_code);

        if !errors.is_empty() && !matches!(result_code, Some(0 | 1)) {
            return Err(AgtClientError::InvalidResponse(format!(
                "AGT rejeitou validarDocumento: {}",
                format_error_list(&errors)
            )));
        }

        let status = if action == "C" {
            "CONFIRMED".to_string()
        } else {
            "REJECTED".to_string()
        };

        Ok(AgtValidateDocumentOutcome {
            document_no: params.document_no.trim().to_string(),
            action,
            status,
            result_code,
            error_list: errors,
            raw,
        })
    }
}

fn extract_non_empty_array_items(raw: &serde_json::Value, keys: &[&str]) -> Vec<serde_json::Value> {
    for key in keys {
        if let Some(arr) = raw.get(*key).and_then(|v| v.as_array()) {
            let items: Vec<serde_json::Value> = arr
                .iter()
                .filter(|item| match item {
                    serde_json::Value::Null => false,
                    serde_json::Value::String(s) => !s.trim().is_empty(),
                    _ => true,
                })
                .cloned()
                .collect();
            if !items.is_empty() {
                return items;
            }
        }
    }
    vec![]
}

pub fn resolve_agt_operation_type(is_service: bool, service_type: Option<&str>) -> String {
    if !is_service {
        return "TB".to_string();
    }
    match service_type
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_uppercase())
        .as_deref()
    {
        Some("SE" | "EDUCATION") => "SE".to_string(),
        Some("SS" | "HEALTH") => "SS".to_string(),
        Some("STP" | "TRANSPORT") => "STP".to_string(),
        Some("SR" | "EQUIPMENT_LEASE") => "SR".to_string(),
        Some("SIF" | "FINANCIAL_INSURANCE") => "SIF".to_string(),
        Some("SHS" | "HOSPITALITY") => "SHS".to_string(),
        Some("ST" | "TELECOM") => "ST".to_string(),
        Some("AS") => "AS".to_string(),
        Some("QT") => "QT".to_string(),
        Some("RD") => "RD".to_string(),
        Some("TB") => "TB".to_string(),
        _ => "SG".to_string(),
    }
}

pub fn build_default_agt_series_code(
    document_type: &str,
    issuer_nif: &str,
    fiscal_year: i32,
    contingency_indicator: &str,
) -> String {
    let doc = document_type.trim().to_uppercase();
    let digits: String = issuer_nif.chars().filter(|c| c.is_ascii_digit()).collect();
    let nif_suffix = if digits.len() >= 2 {
        &digits[digits.len() - 2..]
    } else if !digits.is_empty() {
        digits.as_str()
    } else {
        "00"
    };
    let year_suffix = format!("{:02}", fiscal_year.rem_euclid(100));
    let indicator = if contingency_indicator.trim().eq_ignore_ascii_case("C") {
        "C"
    } else {
        "N"
    };
    let seq = (Uuid::new_v4().as_u128() % 90_000) + 10_000;
    format!("{doc}{nif_suffix}{year_suffix}S{seq}{indicator}")
}

pub fn aggregate_batch_status(
    any_submitted: bool,
    any_contingency: bool,
    total_rejected: usize,
) -> String {
    if any_submitted && !any_contingency && total_rejected == 0 {
        "SUBMITTED".to_string()
    } else if any_contingency && !any_submitted && total_rejected == 0 {
        "CONTINGENCY_QUEUED".to_string()
    } else if !any_submitted && !any_contingency && total_rejected > 0 {
        "REJECTED".to_string()
    } else if any_submitted || any_contingency {
        "PARTIAL".to_string()
    } else {
        "ACCEPTED".to_string()
    }
}

fn normalize_country_code(country: Option<&str>) -> String {
    let raw = country.unwrap_or("AO").trim().to_uppercase();
    if raw.len() >= 2 && raw.is_ascii() {
        raw[..2].to_string()
    } else {
        "AO".to_string()
    }
}

fn normalize_tax_id(nif: &str) -> String {
    let trimmed = nif.trim();
    if trimmed.len() > 15 {
        trimmed.chars().take(15).collect()
    } else {
        trimmed.to_string()
    }
}

pub fn parse_status_callback_body(body: &str) -> Result<ParsedAgtStatusCallback, AgtClientError> {
    let parsed: AgtObterEstadoResponse = serde_json::from_str(body).map_err(|e| {
        AgtClientError::InvalidResponse(format!(
            "Falha ao interpretar resposta/callback de estado da AGT: {e} (corpo: {})",
            truncate_snippet(body)
        ))
    })?;

    let mut error_list = parsed.error_list;
    if !parsed.request_error_list.is_empty() {
        error_list.extend(parsed.request_error_list);
    }
    let (block_request_id, raw_code, mut doc_statuses) = if let Some(block) = parsed.status_result {
        if !block.error_list.is_empty() {
            error_list.extend(block.error_list);
        }
        if !block.request_error_list.is_empty() {
            error_list.extend(block.request_error_list);
        }
        (
            block.request_id,
            block.result_code.or(parsed.result_code),
            if block.document_status_list.is_empty() {
                parsed.document_status_list
            } else {
                block.document_status_list
            },
        )
    } else {
        (None, parsed.result_code, parsed.document_status_list)
    };

    if doc_statuses.is_empty() {
        if let (Some(doc_no), Some(doc_status)) = (parsed.document_no, parsed.document_status) {
            let trimmed_no = doc_no.trim().to_string();
            let trimmed_status = doc_status.trim().to_string();
            if !trimmed_no.is_empty() && !trimmed_status.is_empty() {
                doc_statuses.push(AgtDocumentStatusItem {
                    document_no: trimmed_no,
                    document_status: trimmed_status,
                    error_list: error_list.clone(),
                });
            }
        }
    }

    let request_id = block_request_id
        .or(parsed.request_id)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let submission_uuid = parsed
        .submission_uuid
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .and_then(|s| Uuid::parse_str(s).ok());

    let tax_registration_number = parsed
        .tax_registration_number
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let valid_count = doc_statuses
        .iter()
        .filter(|d| d.document_status.eq_ignore_ascii_case("V"))
        .count();
    let invalid_count = doc_statuses
        .iter()
        .filter(|d| d.document_status.eq_ignore_ascii_case("I"))
        .count();

    let result_code = raw_code.as_ref().and_then(parse_result_code).or({
        if doc_statuses.is_empty() {
            None
        } else if valid_count == doc_statuses.len() {
            Some(0)
        } else if invalid_count == doc_statuses.len() {
            Some(2)
        } else if valid_count > 0 && invalid_count > 0 {
            Some(1)
        } else {
            None
        }
    });

    let (status, completed, retryable, details) = match result_code {
        Some(0) => (
            "VALIDATED".to_string(),
            true,
            false,
            Some("Processamento AGT concluído: todos os documentos válidos.".to_string()),
        ),
        Some(1) => (
            "PARTIALLY_VALIDATED".to_string(),
            true,
            false,
            Some(format!(
                "Processamento AGT concluído parcialmente: {} válido(s), {} inválido(s).",
                valid_count, invalid_count
            )),
        ),
        Some(2) => {
            let err_msg = format_error_list(&error_list);
            (
                "REJECTED".to_string(),
                true,
                false,
                Some(if err_msg.is_empty() {
                    "Processamento AGT concluído: nenhum documento válido.".to_string()
                } else {
                    format!("Processamento AGT concluído: nenhum documento válido. {err_msg}")
                }),
            )
        }
        Some(7) => (
            "PROCESSING".to_string(),
            false,
            true,
            Some(
                "Consulta prematura ou repetitiva (resultCode=7). Nova tentativa agendada."
                    .to_string(),
            ),
        ),
        Some(8) => (
            "PROCESSING".to_string(),
            false,
            true,
            Some("Processamento ainda em curso na AGT (resultCode=8).".to_string()),
        ),
        Some(9) => (
            "CANCELLED".to_string(),
            true,
            false,
            Some("Processamento cancelado pela AGT (resultCode=9).".to_string()),
        ),
        Some(10) => {
            let err_msg = format_error_list(&error_list);
            (
                "REJECTED".to_string(),
                true,
                false,
                Some(if err_msg.is_empty() {
                    "Pedido rejeitado pela AGT (resultCode=10).".to_string()
                } else {
                    format!("Pedido rejeitado pela AGT (resultCode=10): {err_msg}")
                }),
            )
        }
        Some(other) => (
            "PROCESSING".to_string(),
            false,
            true,
            Some(format!(
                "Código de resultado AGT não mapeado (resultCode={other})."
            )),
        ),
        None => {
            let err_msg = format_error_list(&error_list);
            (
                "PROCESSING".to_string(),
                false,
                true,
                Some(if err_msg.is_empty() {
                    "Resposta obterEstado sem resultCode.".to_string()
                } else {
                    err_msg
                }),
            )
        }
    };

    Ok(ParsedAgtStatusCallback {
        request_id,
        submission_uuid,
        tax_registration_number,
        outcome: AgtStatusPollOutcome {
            status,
            result_code,
            accepted_count: valid_count,
            rejected_count: invalid_count,
            completed,
            retryable,
            document_statuses: doc_statuses,
            error_list,
            details,
        },
    })
}

fn parse_result_code(value: &serde_json::Value) -> Option<i32> {
    value
        .as_i64()
        .and_then(|v| i32::try_from(v).ok())
        .or_else(|| value.as_str().and_then(|s| s.trim().parse::<i32>().ok()))
}

fn parse_error_list_value(value: serde_json::Value) -> Vec<AgtResponseErrorItem> {
    let mut out = Vec::new();
    match value {
        serde_json::Value::Array(items) => {
            for item in items {
                match item {
                    serde_json::Value::Null => {}
                    serde_json::Value::String(s) => {
                        let trimmed = s.trim();
                        if !trimmed.is_empty() {
                            out.push(AgtResponseErrorItem {
                                id_error: None,
                                description_error: Some(trimmed.to_string()),
                                document_no: None,
                            });
                        }
                    }
                    other => {
                        if let Ok(parsed) = serde_json::from_value::<AgtResponseErrorItem>(other) {
                            let has_data = parsed
                                .id_error
                                .as_deref()
                                .is_some_and(|s| !s.trim().is_empty())
                                || parsed
                                    .description_error
                                    .as_deref()
                                    .is_some_and(|s| !s.trim().is_empty())
                                || parsed
                                    .document_no
                                    .as_deref()
                                    .is_some_and(|s| !s.trim().is_empty());
                            if has_data {
                                out.push(parsed);
                            }
                        }
                    }
                }
            }
        }
        serde_json::Value::Object(_) => {
            if let Ok(parsed) = serde_json::from_value::<AgtResponseErrorItem>(value) {
                out.push(parsed);
            }
        }
        _ => {}
    }
    out
}

fn deserialize_agt_error_list<'de, D>(
    deserializer: D,
) -> Result<Vec<AgtResponseErrorItem>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let opt = Option::<serde_json::Value>::deserialize(deserializer)?;
    Ok(opt.map(parse_error_list_value).unwrap_or_default())
}

fn deserialize_agt_document_status_list<'de, D>(
    deserializer: D,
) -> Result<Vec<AgtDocumentStatusItem>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let opt = Option::<serde_json::Value>::deserialize(deserializer)?;
    let Some(value) = opt else {
        return Ok(Vec::new());
    };
    let mut out = Vec::new();
    match value {
        serde_json::Value::Array(items) => {
            for item in items {
                match item {
                    serde_json::Value::Null => {}
                    serde_json::Value::String(s) if s.trim().is_empty() => {}
                    other => {
                        if let Ok(parsed) = serde_json::from_value::<AgtDocumentStatusItem>(other) {
                            if !parsed.document_no.trim().is_empty() {
                                out.push(parsed);
                            }
                        }
                    }
                }
            }
        }
        serde_json::Value::Object(_) => {
            if let Ok(parsed) = serde_json::from_value::<AgtDocumentStatusItem>(value) {
                if !parsed.document_no.trim().is_empty() {
                    out.push(parsed);
                }
            }
        }
        _ => {}
    }
    Ok(out)
}

fn deserialize_opt_series_fe_result<'de, D>(
    deserializer: D,
) -> Result<Option<AgtSeriesFeResult>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let opt = Option::<serde_json::Value>::deserialize(deserializer)?;
    let Some(value) = opt else {
        return Ok(None);
    };
    match value {
        serde_json::Value::Object(_) => Ok(serde_json::from_value::<AgtSeriesFeResult>(value).ok()),
        _ => Ok(None),
    }
}

fn deserialize_agt_series_info_list<'de, D>(
    deserializer: D,
) -> Result<Vec<AgtListedSeriesItem>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let opt = Option::<serde_json::Value>::deserialize(deserializer)?;
    let Some(value) = opt else {
        return Ok(Vec::new());
    };
    let mut out = Vec::new();
    match value {
        serde_json::Value::Array(items) => {
            for item in items {
                match item {
                    serde_json::Value::Null => {}
                    serde_json::Value::String(s) if s.trim().is_empty() => {}
                    other => {
                        if let Ok(parsed) = serde_json::from_value::<AgtListedSeriesItem>(other) {
                            if !parsed.series_code.trim().is_empty() {
                                out.push(parsed);
                            }
                        }
                    }
                }
            }
        }
        serde_json::Value::Object(_) => {
            if let Ok(parsed) = serde_json::from_value::<AgtListedSeriesItem>(value) {
                if !parsed.series_code.trim().is_empty() {
                    out.push(parsed);
                }
            }
        }
        _ => {}
    }
    Ok(out)
}

fn parse_error_list_from_body(body: &str) -> Vec<AgtResponseErrorItem> {
    let mut errors = Vec::new();
    if let Ok(value) = serde_json::from_str::<serde_json::Value>(body) {
        if let Some(arr) = value.get("errorList") {
            errors.extend(parse_error_list_value(arr.clone()));
        }
        if let Some(arr) = value.get("requestErrorList") {
            errors.extend(parse_error_list_value(arr.clone()));
        }
    }
    errors
}

fn format_error_list(errors: &[AgtResponseErrorItem]) -> String {
    errors
        .iter()
        .filter_map(|e| {
            let code = e.id_error.as_deref().unwrap_or("");
            let desc = e.description_error.as_deref().unwrap_or("");
            let doc = e.document_no.as_deref().unwrap_or("");
            match (code.is_empty(), desc.is_empty(), doc.is_empty()) {
                (true, true, _) => None,
                (false, false, false) => Some(format!("[{code}] ({doc}): {desc}")),
                (false, false, true) => Some(format!("[{code}]: {desc}")),
                (true, false, false) => Some(format!("({doc}): {desc}")),
                (true, false, true) => Some(desc.to_string()),
                (false, true, _) => Some(format!("[{code}]")),
            }
        })
        .collect::<Vec<_>>()
        .join("; ")
}

fn truncate_snippet(text: &str) -> String {
    let trimmed = text.trim();
    if trimmed.chars().count() <= MAX_ERROR_BODY_LEN {
        trimmed.to_string()
    } else {
        let truncated: String = trimmed.chars().take(MAX_ERROR_BODY_LEN).collect();
        format!("{truncated}...")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{routing::post, Json, Router};
    use rust_decimal::Decimal;
    use tokio::net::TcpListener;
    use tokio::sync::Mutex;

    use crate::domain::entities::invoice_line::InvoiceLine;
    use crate::infrastructure::crypto::rsa_signer::{generate_agt_keypair, RsaCryptoSigner};

    fn test_signer() -> Arc<RsaCryptoSigner> {
        let kp = generate_agt_keypair().expect("keypair");
        Arc::new(RsaCryptoSigner::from_private_key_pem(&kp.private_key_pem, "1").expect("signer"))
    }

    fn test_tenant() -> Tenant {
        Tenant {
            id: Uuid::new_v4(),
            slug: "test".to_string(),
            company_name: "Kudiba Test Lda".to_string(),
            trade_name: None,
            nif: "5001234567".to_string(),
            address_detail: None,
            city: None,
            province: None,
            postal_code: None,
            country: Some("AO".to_string()),
            phone: None,
            email: None,
            website: None,
            logo_data_url: None,
            alvara_number: None,
            commercial_registry: None,
            share_capital: None,
            currency: Some("AOA".to_string()),
            tax_office_code: None,
            agt_cert_number: Some("AGT-HML-001".to_string()),
            invoice_footer_notes: None,
            bank_accounts: vec![],
            status: "ACTIVE".to_string(),
            tax_regime_code: "REGIME_GERAL".to_string(),
            electronic_invoicing_mode: "FE_ENABLED".to_string(),
            fe_adhesion_date: None,
            contingency_started_at: None,
        }
    }

    fn test_invoice(tenant_id: Uuid, doc_no: &str) -> Invoice {
        let invoice_id = Uuid::new_v4();
        let line = InvoiceLine::new(
            Uuid::new_v4(),
            invoice_id,
            1,
            "PROD001".to_string(),
            "Produto de teste".to_string(),
            Decimal::from(2),
            Decimal::from(250),
            Decimal::ZERO,
            Decimal::from(14),
            None,
            Decimal::from(570),
        );

        Invoice::new(
            invoice_id,
            tenant_id,
            "5001234567".to_string(),
            "Luanda".to_string(),
            "Luanda".to_string(),
            "AO".to_string(),
            Uuid::new_v4(),
            doc_no.to_string(),
            1,
            "FT".to_string(),
            "Cliente Exemplo Lda".to_string(),
            Some("5009876543".to_string()),
            None,
            None,
            Some("AO".to_string()),
            None,
            vec!["TRANSFERENCIA".to_string()],
            "AOA".to_string(),
            Decimal::from(500),
            Decimal::from(70),
            Decimal::from(570),
            Decimal::ZERO,
            Decimal::ZERO,
            "a".repeat(64),
            "raw_rsa_sig".to_string(),
            "ABCD".to_string(),
            "1".to_string(),
            false,
            "REGIME_GERAL".to_string(),
            Utc::now(),
            Utc::now(),
            vec![line],
        )
    }

    #[test]
    fn payload_registar_factura_usa_jws_rs256_e_campos_exatos_agt() {
        let doc_signer = test_signer();
        let sw_signer = test_signer();
        let client = AgtClient::with_options(
            "https://sifphml.minfin.gov.ao/sigt/fe/v1",
            Duration::from_secs(5),
            None,
            Some("dGVzdDp0ZXN0".to_string()),
            "AGT-HML-001",
            "Kudiba ERP",
            "1.0.0",
            doc_signer.clone(),
            Some(sw_signer.clone()),
        )
        .expect("cliente AGT");

        let tenant = test_tenant();
        let inv = test_invoice(tenant.id, "FT KUD26/000001");
        let submission_uuid = Uuid::new_v4();

        let req = client
            .build_registar_factura_request(&tenant, &[inv], submission_uuid)
            .expect("pedido construído");

        let json = serde_json::to_value(&req).expect("json");
        assert_eq!(json["submissionUUID"], submission_uuid.to_string());
        assert_eq!(json["numberOfEntries"], 1);
        assert_eq!(json["documents"][0]["customerTaxID"], "5009876543");
        assert_eq!(json["documents"][0]["lines"][0]["operationType"], "TB");
        assert_eq!(json["documents"][0]["lines"][0]["creditAmount"], 500.0);
        assert_eq!(json["documents"][0]["lines"][0]["debitAmount"], 0.0);
        assert_eq!(
            json["documents"][0]["lines"][0]["taxes"][0]["taxContribution"],
            70.0
        );
        assert_eq!(json["documents"][0]["documentTotals"]["netTotal"], 500.0);
        assert_eq!(json["documents"][0]["documentTotals"]["taxPayable"], 70.0);
        assert_eq!(json["documents"][0]["documentTotals"]["grossTotal"], 570.0);

        let sw_jws = json["softwareInfo"]["jwsSoftwareSignature"]
            .as_str()
            .expect("jwsSoftwareSignature");
        let verified_sw = sw_signer
            .verify_jws_rs256(sw_jws)
            .expect("jws software válido");
        assert_eq!(verified_sw["productId"], "Kudiba ERP");
        assert_eq!(verified_sw["softwareValidationNumber"], "AGT-HML-001");

        let doc_jws = json["documents"][0]["jwsDocumentSignature"]
            .as_str()
            .expect("jwsDocumentSignature");
        let verified_doc = doc_signer
            .verify_jws_rs256(doc_jws)
            .expect("jws documento válido");
        assert_eq!(verified_doc["documentNo"], "FT KUD26/000001");
        assert_eq!(verified_doc["taxRegistrationNumber"], "5001234567");
        assert_eq!(verified_doc["customerTaxID"], "5009876543");
        assert_eq!(verified_doc["documentTotals"]["grossTotal"], 570.0);
    }

    #[test]
    fn rejeita_lote_acima_de_30_documentos_num_unico_pedido() {
        let signer = test_signer();
        let client = AgtClient::with_options(
            "https://sifphml.minfin.gov.ao/sigt/fe/v1",
            Duration::from_secs(5),
            None,
            Some("dGVzdDp0ZXN0".to_string()),
            "AGT-HML-001",
            "Kudiba ERP",
            "1.0.0",
            signer,
            None,
        )
        .expect("cliente AGT");

        let tenant = test_tenant();
        let invoices: Vec<Invoice> = (1..=31)
            .map(|i| test_invoice(tenant.id, &format!("FT KUD26/{i:06}")))
            .collect();

        let err = client
            .build_registar_factura_request(&tenant, &invoices, Uuid::new_v4())
            .expect_err("deve rejeitar >30");
        assert!(err.to_string().contains("30"));
    }

    #[tokio::test]
    async fn heartbeat_nao_afirma_conectividade_sem_endpoint_documentado() {
        let signer = test_signer();
        let client = AgtClient::with_options(
            "https://sifphml.minfin.gov.ao/sigt/fe/v1",
            Duration::from_secs(5),
            None,
            None,
            "AGT-HML-001",
            "Kudiba ERP",
            "1.0.0",
            signer,
            None,
        )
        .expect("cliente AGT");

        let status = client.check_heartbeat().await;

        assert!(!status.is_online);
        assert!(!status.contingency_active);
        assert!(!status.credentials_configured);
        assert!(status.message.contains("não define um health-check"));
    }

    #[tokio::test]
    async fn sincronizacao_nao_simula_aceitacao_da_agt() {
        let signer = test_signer();
        let client = AgtClient::with_options(
            "https://sifphml.minfin.gov.ao/sigt/fe/v1",
            Duration::from_secs(5),
            None,
            None,
            "AGT-HML-001",
            "Kudiba ERP",
            "1.0.0",
            signer,
            None,
        )
        .expect("cliente AGT");

        let result = client.submit_invoice_batch(&test_tenant(), &[]).await;
        assert!(matches!(result, Err(AgtClientError::InvalidResponse(_))));
    }

    #[tokio::test]
    async fn divide_em_lotes_de_30_e_consulta_obter_estado_contra_mock_http() {
        let captured_batches = Arc::new(Mutex::new(Vec::<serde_json::Value>::new()));
        let captured_poll = Arc::new(Mutex::new(Vec::<serde_json::Value>::new()));

        let batches_clone = captured_batches.clone();
        let poll_clone = captured_poll.clone();

        let app = Router::new()
            .route(
                "/registarFactura",
                post(move |Json(body): Json<serde_json::Value>| {
                    let batches_clone = batches_clone.clone();
                    async move {
                        let mut guard = batches_clone.lock().await;
                        guard.push(body);
                        let req_id = format!("AGT-REQ-{}", guard.len());
                        Json(serde_json::json!({
                            "requestID": req_id,
                            "errorList": []
                        }))
                    }
                }),
            )
            .route(
                "/obterEstado",
                post(move |Json(body): Json<serde_json::Value>| {
                    let poll_clone = poll_clone.clone();
                    async move {
                        poll_clone.lock().await.push(body.clone());
                        Json(serde_json::json!({
                            "statusResult": {
                                "requestID": body["requestID"],
                                "resultCode": 0,
                                "documentStatusList": [
                                    {
                                        "documentNo": "FT KUD26/000001",
                                        "documentStatus": "V",
                                        "errorList": []
                                    }
                                ]
                            },
                            "errorList": []
                        }))
                    }
                }),
            );

        let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let addr = listener.local_addr().expect("addr");
        let server_handle = tokio::spawn(async move {
            axum::serve(listener, app).await.ok();
        });

        let signer = test_signer();
        let client = AgtClient::with_options(
            &format!("http://{addr}"),
            Duration::from_secs(5),
            None,
            Some("dGVzdDp0ZXN0".to_string()),
            "AGT-HML-001",
            "Kudiba ERP",
            "1.0.0",
            signer.clone(),
            None,
        )
        .expect("cliente");

        let tenant = test_tenant();
        let invoices: Vec<Invoice> = (1..=35)
            .map(|i| test_invoice(tenant.id, &format!("FT KUD26/{i:06}")))
            .collect();

        let result = client
            .submit_invoice_batch(&tenant, &invoices)
            .await
            .expect("submissão");

        assert_eq!(result.status, "SUBMITTED");
        assert_eq!(result.total_documents, 35);
        assert_eq!(result.accepted_count, 35);
        assert_eq!(result.rejected_count, 0);
        assert_eq!(result.batches.len(), 2);
        assert_eq!(result.batches[0].total_documents, 30);
        assert_eq!(result.batches[1].total_documents, 5);
        assert_eq!(result.protocol_number, "AGT-REQ-1,AGT-REQ-2");

        let sent = captured_batches.lock().await;
        assert_eq!(sent.len(), 2);
        assert_eq!(sent[0]["numberOfEntries"], 30);
        assert_eq!(sent[1]["numberOfEntries"], 5);

        let poll_outcome = client
            .poll_submission_status(&tenant, "AGT-REQ-1")
            .await
            .expect("poll");
        assert_eq!(poll_outcome.status, "VALIDATED");
        assert_eq!(poll_outcome.result_code, Some(0));
        assert!(poll_outcome.completed);
        assert_eq!(poll_outcome.accepted_count, 1);
        assert_eq!(poll_outcome.document_statuses.len(), 1);

        let poll_reqs = captured_poll.lock().await;
        assert_eq!(poll_reqs.len(), 1);
        assert_eq!(poll_reqs[0]["requestID"], "AGT-REQ-1");
        let poll_jws = poll_reqs[0]["jwsSignature"].as_str().expect("jwsSignature");
        let verified_poll = signer.verify_jws_rs256(poll_jws).expect("jws poll válido");
        assert_eq!(verified_poll["requestID"], "AGT-REQ-1");
        assert_eq!(verified_poll["taxRegistrationNumber"], "5001234567");

        server_handle.abort();
    }

    #[tokio::test]
    async fn ativa_contingencia_quando_endpoint_agt_esta_inalcancavel() {
        let signer = test_signer();
        let client = AgtClient::with_options(
            "http://127.0.0.1:9",
            Duration::from_millis(200),
            None,
            Some("dGVzdDp0ZXN0".to_string()),
            "AGT-HML-001",
            "Kudiba ERP",
            "1.0.0",
            signer,
            None,
        )
        .expect("cliente AGT");

        let tenant = test_tenant();
        let inv = test_invoice(tenant.id, "FT KUD26/000001");
        let outcome = client
            .submit_invoice_chunk(&tenant, &[inv], Uuid::new_v4())
            .await
            .expect("resultado contingência");

        assert_eq!(outcome.status, "CONTINGENCY_QUEUED");
        assert!(outcome.retryable);
        assert!(outcome.request_id.is_none());
    }

    #[test]
    fn chave_do_contribuinte_por_tenant_isola_assinatura_do_software() {
        let software_signer = test_signer();
        let tenant_a_signer = test_signer();
        let tenant_b_signer = test_signer();
        let client = AgtClient::with_options(
            "https://sifphml.minfin.gov.ao/sigt/fe/v1",
            Duration::from_secs(5),
            None,
            Some("dGVzdDp0ZXN0".to_string()),
            "AGT-HML-001",
            "Kudiba ERP",
            "1.0.0",
            software_signer.clone(),
            Some(software_signer.clone()),
        )
        .expect("cliente AGT");

        let tenant = test_tenant();
        let inv = test_invoice(tenant.id, "FT KUD26/000001");

        let req = client
            .build_registar_factura_request_with_signer(
                &tenant,
                &[inv],
                Uuid::new_v4(),
                Some(tenant_a_signer.as_ref()),
            )
            .expect("pedido construído");

        assert!(software_signer
            .verify_jws_rs256(&req.software_info.jws_software_signature)
            .is_ok());
        assert!(tenant_a_signer
            .verify_jws_rs256(&req.software_info.jws_software_signature)
            .is_err());

        assert!(tenant_a_signer
            .verify_jws_rs256(&req.documents[0].jws_document_signature)
            .is_ok());
        assert!(software_signer
            .verify_jws_rs256(&req.documents[0].jws_document_signature)
            .is_err());
        assert!(tenant_b_signer
            .verify_jws_rs256(&req.documents[0].jws_document_signature)
            .is_err());

        let poll_req = client
            .build_obter_estado_request_with_signer(
                &tenant,
                "AGT-REQ-99",
                Uuid::new_v4(),
                Some(tenant_a_signer.as_ref()),
            )
            .expect("poll construído");
        assert!(tenant_a_signer
            .verify_jws_rs256(&poll_req.jws_signature)
            .is_ok());
        assert!(software_signer
            .verify_jws_rs256(&poll_req.jws_signature)
            .is_err());
    }

    #[test]
    fn parse_status_callback_interpreta_status_result_aninhado_e_plano() {
        let nested = r#"{
            "taxRegistrationNumber": "5001234567",
            "statusResult": {
                "requestID": "AGT-REQ-2026-001",
                "resultCode": 0,
                "documentStatusList": [
                    { "documentNo": "FT 2026/1", "documentStatus": "V", "errorList": [] }
                ]
            }
        }"#;
        let parsed = parse_status_callback_body(nested).expect("nested válido");
        assert_eq!(parsed.request_id.as_deref(), Some("AGT-REQ-2026-001"));
        assert_eq!(
            parsed.tax_registration_number.as_deref(),
            Some("5001234567")
        );
        assert_eq!(parsed.outcome.status, "VALIDATED");
        assert_eq!(parsed.outcome.accepted_count, 1);
        assert!(parsed.outcome.completed);

        let single_doc = r#"{
            "requestID": "AGT-REQ-2026-002",
            "documentNo": "FT 2026/2",
            "documentStatus": "I",
            "errorList": [{ "idError": "E01", "descriptionError": "NIF inválido" }]
        }"#;
        let parsed_single = parse_status_callback_body(single_doc).expect("single doc válido");
        assert_eq!(parsed_single.outcome.status, "REJECTED");
        assert_eq!(parsed_single.outcome.result_code, Some(2));
        assert_eq!(parsed_single.outcome.rejected_count, 1);
        assert_eq!(parsed_single.outcome.document_statuses.len(), 1);
    }

    #[test]
    fn interpreta_respostas_reais_homologacao_agt_com_strings_vazias_e_result_code_10() {
        let reg_body = r#"{
            "requestID": "202600004171282",
            "errorList": [ "" ]
        }"#;
        let reg: AgtRegistarFacturaResponse =
            serde_json::from_str(reg_body).expect("registarFactura com errorList vazia");
        assert_eq!(reg.request_id.as_deref(), Some("202600004171282"));
        assert!(reg.error_list.is_empty());

        let status_body = r#"{
            "requestID": "202600004171282",
            "resultCode": "10",
            "taxRegistrationNumber": "5001234567",
            "documentStatusList": [ "" ],
            "requestErrorList": [
                {
                    "idError": "E11",
                    "descriptionError": "NIF desconhecido."
                },
                {
                    "idError": "E39",
                    "descriptionError": "Assinatura de software divergente."
                }
            ],
            "successRequestID": ""
        }"#;
        let parsed = parse_status_callback_body(status_body).expect("obterEstado real válido");
        assert_eq!(parsed.request_id.as_deref(), Some("202600004171282"));
        assert_eq!(parsed.outcome.status, "REJECTED");
        assert_eq!(parsed.outcome.result_code, Some(10));
        assert!(parsed.outcome.completed);
        assert!(!parsed.outcome.retryable);
        assert!(parsed.outcome.document_statuses.is_empty());
        assert_eq!(parsed.outcome.error_list.len(), 2);
        assert_eq!(
            parsed.outcome.error_list[0].id_error.as_deref(),
            Some("E11")
        );
        assert!(parsed
            .outcome
            .details
            .as_deref()
            .unwrap_or("")
            .contains("E39"));

        let valid_body = r#"{
            "requestID": "202600004172129",
            "resultCode": "0",
            "taxRegistrationNumber": "5000413178",
            "documentStatusList": [ {
                "documentNo": "FT FT7826S14544N/1",
                "documentStatus": "V",
                "errorList": [ "" ]
            } ],
            "requestErrorList": [ "" ],
            "successRequestID": ""
        }"#;
        let parsed_valid = parse_status_callback_body(valid_body).expect("obterEstado válido real");
        assert_eq!(parsed_valid.outcome.status, "VALIDATED");
        assert_eq!(parsed_valid.outcome.result_code, Some(0));
        assert!(parsed_valid.outcome.completed);
        assert_eq!(parsed_valid.outcome.accepted_count, 1);
        assert_eq!(parsed_valid.outcome.rejected_count, 0);
        assert!(parsed_valid.outcome.error_list.is_empty());
        assert_eq!(parsed_valid.outcome.document_statuses.len(), 1);
        assert!(parsed_valid.outcome.document_statuses[0]
            .error_list
            .is_empty());
    }

    #[tokio::test]
    async fn solicita_e_lista_series_contra_mock_http_agt() {
        let app = Router::new()
            .route(
                "/solicitarSerie",
                post(move |Json(body): Json<serde_json::Value>| async move {
                    let code = body["seriesCode"]
                        .as_str()
                        .unwrap_or("FT7826S1N")
                        .to_string();
                    Json(serde_json::json!({
                        "resultCode": 1,
                        "errorList": [""],
                        "seriesFEResult": {
                            "seriesCode": code,
                            "authorizedQuantity": "999999999999",
                            "firstDocumentNo": "1",
                            "lastDocumentNo": "999999999999"
                        }
                    }))
                }),
            )
            .route(
                "/listarSeries",
                post(move |Json(_body): Json<serde_json::Value>| async move {
                    Json(serde_json::json!({
                        "resultCode": "1",
                        "seriesResultCount": "1",
                        "seriesInfo": [
                            "",
                            {
                                "id": "3494",
                                "seriesCode": "FT7826S14544N",
                                "seriesYear": "2026",
                                "seriesStatus": "A",
                                "documentType": "FT",
                                "seriesCreationDate": "2026-12-24T18:22:00",
                                "invoicingMethod": "SOFTWARE"
                            }
                        ]
                    }))
                }),
            );

        let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let addr = listener.local_addr().expect("addr");
        let server_handle = tokio::spawn(async move {
            axum::serve(listener, app).await.ok();
        });

        let signer = test_signer();
        let client = AgtClient::with_options(
            &format!("http://{addr}"),
            Duration::from_secs(5),
            None,
            Some("dGVzdDp0ZXN0".to_string()),
            "FE/528/AGT/2026",
            "Kudiba ERP",
            "v1.0",
            signer.clone(),
            Some(signer.clone()),
        )
        .expect("cliente");

        let tenant = test_tenant();
        let params = AgtSolicitarSerieParams {
            series_code: build_default_agt_series_code("FT", &tenant.nif, 2026, "N"),
            series_year: 2026,
            document_type: "FT".to_string(),
            first_document_number: 1,
            establishment_number: "SEDE".to_string(),
            series_contingency_indicator: "N".to_string(),
        };
        assert!(params.series_code.starts_with("FT6726S"));
        assert!(params.series_code.ends_with('N'));

        let created = client
            .request_series_with_signer(&tenant, &params, Some(signer.as_ref()))
            .await
            .expect("solicitarSerie válido");
        assert_eq!(created.series_code, params.series_code);
        assert_eq!(created.authorized_quantity.as_deref(), Some("999999999999"));

        let listed = client
            .list_series_with_signer(
                &tenant,
                &AgtListarSeriesFilter {
                    series_year: Some(2026),
                    document_type: Some("FT".to_string()),
                    ..Default::default()
                },
                Some(signer.as_ref()),
            )
            .await
            .expect("listarSeries válido");
        assert_eq!(listed.total_count, 1);
        assert_eq!(listed.series.len(), 1);
        assert_eq!(listed.series[0].series_code, "FT7826S14544N");

        server_handle.abort();
    }

    #[test]
    fn linha_com_desconto_envia_unit_price_liquido_e_unit_price_base_bruto() {
        let signer = test_signer();
        let client = AgtClient::with_options(
            "https://sifphml.minfin.gov.ao/sigt/fe/v1",
            Duration::from_secs(5),
            None,
            Some("dGVzdDp0ZXN0".to_string()),
            "FE/528/AGT/2026",
            "Kudiba ERP",
            "v1.0",
            signer,
            None,
        )
        .expect("cliente AGT");

        let tenant = test_tenant();
        let mut inv = test_invoice(tenant.id, "FT FT7826S14547N/000010");
        inv.lines[0].quantity = Decimal::from(2);
        inv.lines[0].unit_price = Decimal::from(50_000);
        inv.lines[0].discount_amount = Decimal::from(10_000);
        inv.lines[0].tax_rate = Decimal::from(14);
        inv.lines[0].line_total = Decimal::from(102_600);
        inv.net_total = Decimal::from(90_000);
        inv.tax_total = Decimal::from(12_600);
        inv.gross_total = Decimal::from(102_600);

        let req = client
            .build_registar_factura_request(&tenant, &[inv], Uuid::new_v4())
            .expect("pedido construído");
        let agt_line = &req.documents[0].lines[0];
        assert_eq!(agt_line.unit_price_base, 50_000.0);
        assert_eq!(agt_line.unit_price, 45_000.0);
        assert_eq!(agt_line.credit_amount, 90_000.0);
        assert_eq!(agt_line.settlement_amount, 10_000.0);
        assert_eq!(agt_line.taxes[0].tax_contribution, 12_600.0);
    }

    #[tokio::test]
    async fn consulta_e_lista_facturas_contra_mock_http_agt() {
        let app = Router::new()
            .route(
                "/consultarFactura",
                post(move |Json(body): Json<serde_json::Value>| async move {
                    Json(serde_json::json!({
                        "documentNo": body["invoiceNo"],
                        "validationStatus": "V",
                        "documents": [
                            "",
                            {
                                "documentNo": body["invoiceNo"],
                                "documentType": "FT",
                                "documentStatus": "N",
                                "documentDate": "2026-12-25",
                                "documentTotals": { "grossTotal": 160000.0 }
                            }
                        ],
                        "errorList": [""]
                    }))
                }),
            )
            .route(
                "/listarFacturas",
                post(move |Json(_body): Json<serde_json::Value>| async move {
                    Json(serde_json::json!({
                        "paginator": {
                            "numeroPaginas": "0",
                            "totalElementos": "2",
                            "totalPaginas": "1"
                        },
                        "statusResult": {
                            "documentResultCount": 2,
                            "requestErrorList": [""],
                            "resultEntryList": [
                                "",
                                {
                                    "documentEntryResult": {
                                        "documentNo": "FT FT7826S14547N/000008",
                                        "documentDate": "2026-12-25",
                                        "grossTotal": "160000"
                                    }
                                },
                                {
                                    "documentEntryResult": {
                                        "documentNo": "NC NC7826S11212N/000003",
                                        "documentDate": "2026-12-25",
                                        "grossTotal": "130000"
                                    }
                                }
                            ]
                        }
                    }))
                }),
            );

        let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let addr = listener.local_addr().expect("addr");
        let server_handle = tokio::spawn(async move {
            axum::serve(listener, app).await.ok();
        });

        let signer = test_signer();
        let client = AgtClient::with_options(
            &format!("http://{addr}"),
            Duration::from_secs(5),
            None,
            Some("dGVzdDp0ZXN0".to_string()),
            "FE/528/AGT/2026",
            "Kudiba ERP",
            "v1.0",
            signer.clone(),
            Some(signer.clone()),
        )
        .expect("cliente");

        let tenant = test_tenant();
        let consulted = client
            .consult_invoice_with_signer(&tenant, "FT FT7826S14547N/000008", Some(signer.as_ref()))
            .await
            .expect("consultarFactura válido");
        assert_eq!(consulted.invoice_no, "FT FT7826S14547N/000008");
        assert_eq!(consulted.validation_status.as_deref(), Some("V"));
        assert!(consulted.document.is_some());

        let listed = client
            .list_invoices_with_signer(
                &tenant,
                &AgtListarFacturasFilter {
                    query_start_date: "2026-12-24".to_string(),
                    query_end_date: "2026-12-25".to_string(),
                },
                Some(signer.as_ref()),
            )
            .await
            .expect("listarFacturas válido");
        assert_eq!(listed.total_count, 2);
        assert_eq!(listed.documents.len(), 2);

        server_handle.abort();
    }

    #[test]
    fn software_validation_number_ignora_override_por_tenant_e_rc_gera_payment_receipt() {
        let signer = test_signer();
        let client = AgtClient::with_options(
            "https://sifphml.minfin.gov.ao/sigt/fe/v1",
            Duration::from_secs(5),
            None,
            Some("dGVzdDp0ZXN0".to_string()),
            "FE/528/AGT/2026",
            "Kudiba ERP",
            "v1.0",
            signer,
            None,
        )
        .expect("cliente AGT");

        let mut tenant = test_tenant();
        tenant.agt_cert_number = Some("OUTRO/999/AGT/2026".to_string());

        let mut rc = test_invoice(tenant.id, "RC RC7826S1N/1");
        rc.document_type = "RC".to_string();
        rc.source_document_number = Some("FT FT7826S14547N/000008".to_string());

        let req = client
            .build_registar_factura_request(&tenant, &[rc], Uuid::new_v4())
            .expect("pedido RC construído");
        assert_eq!(
            req.software_info
                .software_info_detail
                .software_validation_number,
            "FE/528/AGT/2026"
        );
        let doc = &req.documents[0];
        assert!(doc.lines.is_empty());
        let receipt = doc.payment_receipt.as_ref().expect("paymentReceipt");
        assert_eq!(receipt.source_documents.len(), 1);
        assert_eq!(
            receipt.source_documents[0]
                .source_document_id
                .originating_on,
            "FT FT7826S14547N/000008"
        );
    }

    #[tokio::test]
    async fn valida_documento_recebido_contra_mock_http_agt() {
        let app = Router::new().route(
            "/validarDocumento",
            post(move |Json(body): Json<serde_json::Value>| async move {
                assert_eq!(body["action"], "C");
                assert_eq!(body["documentNo"], "FT FT6626S13790N/6");
                Json(serde_json::json!({
                    "resultCode": "1",
                    "errorList": [""]
                }))
            }),
        );

        let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let addr = listener.local_addr().expect("addr");
        let server_handle = tokio::spawn(async move {
            axum::serve(listener, app).await.ok();
        });

        let signer = test_signer();
        let client = AgtClient::with_options(
            &format!("http://{addr}"),
            Duration::from_secs(5),
            None,
            Some("dGVzdDp0ZXN0".to_string()),
            "FE/528/AGT/2026",
            "Kudiba ERP",
            "v1.0",
            signer.clone(),
            Some(signer.clone()),
        )
        .expect("cliente");

        let tenant = test_tenant();
        let outcome = client
            .validate_document_with_signer(
                &tenant,
                &AgtValidarDocumentoParams {
                    document_no: "FT FT6626S13790N/6".to_string(),
                    action: "C".to_string(),
                    deductible_vat_percentage: Some("100".to_string()),
                    non_deductible_amount: None,
                },
                Some(signer.as_ref()),
            )
            .await
            .expect("validarDocumento válido");
        assert_eq!(outcome.status, "CONFIRMED");
        assert_eq!(outcome.result_code, Some(1));

        server_handle.abort();
    }
}
