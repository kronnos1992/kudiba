use std::collections::HashMap;
use std::sync::Arc;

use chrono::{DateTime, Datelike, NaiveDate, Utc};
use rust_decimal::{Decimal, RoundingStrategy};
use serde::{Deserialize, Serialize};
use sqlx::{PgPool, Row};
use uuid::Uuid;

use crate::application::commands::issue_invoice::IssueInvoiceUseCase;
use crate::application::dto::{InvoiceLineInput, IssueInvoiceCommand};
use crate::domain::error::DomainError;

#[derive(Debug, Clone)]
pub struct CrmAccessScope {
    pub actor: String,
    pub is_manager: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrmSalespersonDto {
    pub id: Uuid,
    pub name: String,
    pub user_id: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub commission_rate_pct: Decimal,
    pub monthly_target: Decimal,
    pub is_active: bool,
    pub won_deals_count: i64,
    pub won_value_total: Decimal,
    pub commission_earned_total: Decimal,
    pub open_pipeline_value: Decimal,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateSalespersonRequest {
    pub name: String,
    pub user_id: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub commission_rate_pct: Option<Decimal>,
    pub monthly_target: Option<Decimal>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateSalespersonRequest {
    pub name: Option<String>,
    pub user_id: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub commission_rate_pct: Option<Decimal>,
    pub monthly_target: Option<Decimal>,
    pub is_active: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrmContactDto {
    pub id: Uuid,
    pub contact_code: String,
    pub full_name: String,
    pub company_name: Option<String>,
    pub job_title: Option<String>,
    pub nif: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub address: Option<String>,
    pub city: Option<String>,
    pub source: String,
    pub stage: String,
    pub relationship_type: String,
    pub external_entity_id: Option<Uuid>,
    pub account_id: Option<Uuid>,
    pub account_name: Option<String>,
    pub role_in_account: Option<String>,
    pub is_primary: bool,
    pub salesperson_id: Option<Uuid>,
    pub salesperson_name: Option<String>,
    pub campaign_id: Option<Uuid>,
    pub tags: Vec<String>,
    pub lead_score: i32,
    pub consent_email: bool,
    pub consent_whatsapp: bool,
    pub consent_phone: bool,
    pub consent_legal_basis: Option<String>,
    pub consent_source: Option<String>,
    pub consent_updated_at: Option<DateTime<Utc>>,
    pub anonymized_at: Option<DateTime<Utc>>,
    pub notes: Option<String>,
    pub created_by: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateCrmContactRequest {
    pub full_name: String,
    pub company_name: Option<String>,
    pub job_title: Option<String>,
    pub nif: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub address: Option<String>,
    pub city: Option<String>,
    pub source: Option<String>,
    pub stage: Option<String>,
    pub relationship_type: Option<String>,
    pub external_entity_id: Option<Uuid>,
    pub account_id: Option<Uuid>,
    pub role_in_account: Option<String>,
    pub is_primary: Option<bool>,
    pub salesperson_id: Option<Uuid>,
    pub campaign_id: Option<Uuid>,
    pub tags: Option<Vec<String>>,
    pub lead_score: Option<i32>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateCrmContactRequest {
    pub full_name: Option<String>,
    pub company_name: Option<String>,
    pub job_title: Option<String>,
    pub nif: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub address: Option<String>,
    pub city: Option<String>,
    pub source: Option<String>,
    pub stage: Option<String>,
    pub relationship_type: Option<String>,
    pub external_entity_id: Option<Uuid>,
    pub account_id: Option<Uuid>,
    pub role_in_account: Option<String>,
    pub is_primary: Option<bool>,
    pub salesperson_id: Option<Uuid>,
    pub campaign_id: Option<Uuid>,
    pub tags: Option<Vec<String>>,
    pub lead_score: Option<i32>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InvoicingCustomerSummaryDto {
    pub customer_name: String,
    pub customer_nif: Option<String>,
    pub customer_address: Option<String>,
    pub customer_city: Option<String>,
    pub invoices_count: i64,
    pub total_billed: Decimal,
    pub last_invoice_at: Option<DateTime<Utc>>,
    pub crm_contact_id: Option<Uuid>,
    pub crm_stage: Option<String>,
    pub crm_relationship_type: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SyncCrmContactItem {
    pub full_name: String,
    pub company_name: Option<String>,
    pub nif: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub address: Option<String>,
    pub city: Option<String>,
    pub relationship_type: Option<String>,
    pub source: Option<String>,
    pub stage: Option<String>,
    pub external_entity_id: Option<Uuid>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SyncCrmContactsRequest {
    pub items: Vec<SyncCrmContactItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncCrmContactsResultDto {
    pub created_count: usize,
    pub updated_count: usize,
    pub skipped_count: usize,
    pub contacts: Vec<CrmContactDto>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ConvertContactToOpportunityRequest {
    pub title: Option<String>,
    pub expected_value: Option<Decimal>,
    pub expected_close_date: Option<NaiveDate>,
    pub salesperson_id: Option<Uuid>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrmOpportunityDto {
    pub id: Uuid,
    pub opportunity_code: String,
    pub title: String,
    pub account_id: Option<Uuid>,
    pub contact_id: Option<Uuid>,
    pub customer_name: String,
    pub customer_nif: Option<String>,
    pub customer_address: Option<String>,
    pub customer_city: Option<String>,
    pub salesperson_id: Option<Uuid>,
    pub salesperson_name: Option<String>,
    pub campaign_id: Option<Uuid>,
    pub stage: String,
    pub probability_pct: i32,
    pub expected_value: Decimal,
    pub weighted_value: Decimal,
    pub currency: String,
    pub expected_close_date: Option<NaiveDate>,
    pub commission_rate_pct: Decimal,
    pub commission_amount: Decimal,
    pub proforma_id: Option<Uuid>,
    pub proforma_number: Option<String>,
    pub invoice_id: Option<Uuid>,
    pub invoice_number: Option<String>,
    pub lost_reason_code: Option<String>,
    pub lost_reason: Option<String>,
    pub stage_changed_at: DateTime<Utc>,
    pub days_in_stage: i64,
    pub is_stalled: bool,
    pub tags: Vec<String>,
    pub items: Vec<InvoiceLineInput>,
    pub notes: Option<String>,
    pub created_by: Option<String>,
    pub closed_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateCrmOpportunityRequest {
    pub title: String,
    pub account_id: Option<Uuid>,
    pub contact_id: Option<Uuid>,
    pub customer_name: String,
    pub customer_nif: Option<String>,
    pub customer_address: Option<String>,
    pub customer_city: Option<String>,
    pub salesperson_id: Option<Uuid>,
    pub campaign_id: Option<Uuid>,
    pub stage: Option<String>,
    pub probability_pct: Option<i32>,
    pub expected_value: Option<Decimal>,
    pub currency: Option<String>,
    pub expected_close_date: Option<NaiveDate>,
    pub commission_rate_pct: Option<Decimal>,
    pub tags: Option<Vec<String>>,
    #[serde(default)]
    pub items: Vec<InvoiceLineInput>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateCrmOpportunityRequest {
    pub title: Option<String>,
    pub customer_name: Option<String>,
    pub customer_nif: Option<String>,
    pub customer_address: Option<String>,
    pub customer_city: Option<String>,
    pub salesperson_id: Option<Uuid>,
    pub campaign_id: Option<Uuid>,
    pub probability_pct: Option<i32>,
    pub expected_value: Option<Decimal>,
    pub expected_close_date: Option<NaiveDate>,
    pub commission_rate_pct: Option<Decimal>,
    pub tags: Option<Vec<String>>,
    pub items: Option<Vec<InvoiceLineInput>>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateOpportunityStageRequest {
    pub stage: String,
    pub probability_pct: Option<i32>,
    pub lost_reason_code: Option<String>,
    pub lost_reason: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Default)]
pub struct ConvertOpportunityToInvoiceRequest {
    pub series_code: Option<String>,
    pub document_type: Option<String>,
    #[serde(default)]
    pub apply_withholding: bool,
    pub withholding_rate: Option<Decimal>,
    #[serde(default)]
    pub payment_methods: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConvertToProformaResultDto {
    pub opportunity_id: Uuid,
    pub proforma_id: Uuid,
    pub proforma_number: String,
    pub gross_total: Decimal,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConvertToInvoiceResultDto {
    pub opportunity_id: Uuid,
    pub invoice_id: Uuid,
    pub invoice_number: String,
    pub gross_total: Decimal,
    pub commission_amount: Decimal,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrmActivityDto {
    pub id: Uuid,
    pub contact_id: Option<Uuid>,
    pub contact_name: Option<String>,
    pub opportunity_id: Option<Uuid>,
    pub opportunity_title: Option<String>,
    pub activity_type: String,
    pub subject: String,
    pub description: Option<String>,
    pub due_at: Option<DateTime<Utc>>,
    pub completed_at: Option<DateTime<Utc>>,
    pub status: String,
    pub assigned_to: Option<String>,
    pub created_by: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateCrmActivityRequest {
    pub contact_id: Option<Uuid>,
    pub opportunity_id: Option<Uuid>,
    pub activity_type: Option<String>,
    pub subject: String,
    pub description: Option<String>,
    pub due_at: Option<DateTime<Utc>>,
    pub assigned_to: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StageSummaryDto {
    pub stage: String,
    pub count: i64,
    pub total_value: Decimal,
    pub weighted_value: Decimal,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LossReasonSummaryDto {
    pub code: String,
    pub label: String,
    pub count: i64,
    pub total_value: Decimal,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrmStageHistoryDto {
    pub id: Uuid,
    pub opportunity_id: Uuid,
    pub from_stage: Option<String>,
    pub to_stage: String,
    pub changed_by: Option<String>,
    pub lost_reason_code: Option<String>,
    pub lost_reason: Option<String>,
    pub changed_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrmOpportunityTimelineDto {
    pub opportunity: CrmOpportunityDto,
    pub stage_history: Vec<CrmStageHistoryDto>,
    pub activities: Vec<CrmActivityDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrmContactInvoiceSummaryDto {
    pub id: Uuid,
    pub document_number: String,
    pub document_type: String,
    pub gross_total: Decimal,
    pub issued_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrmContactProformaSummaryDto {
    pub id: Uuid,
    pub document_number: String,
    pub status: String,
    pub gross_total: Decimal,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrmContactProfileDto {
    pub contact: CrmContactDto,
    pub computed_lead_score: i32,
    pub invoices_count: i64,
    pub total_billed: Decimal,
    pub last_invoice_at: Option<DateTime<Utc>>,
    pub invoices: Vec<CrmContactInvoiceSummaryDto>,
    pub proformas: Vec<CrmContactProformaSummaryDto>,
    pub opportunities: Vec<CrmOpportunityDto>,
    pub activities: Vec<CrmActivityDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrmDashboardDto {
    pub total_contacts: i64,
    pub qualified_leads: i64,
    pub open_opportunities_count: i64,
    pub open_pipeline_value: Decimal,
    pub weighted_pipeline_value: Decimal,
    pub won_opportunities_count: i64,
    pub won_value_total: Decimal,
    pub lost_opportunities_count: i64,
    pub conversion_rate_pct: Decimal,
    pub total_commissions_earned: Decimal,
    pub pending_followups_count: i64,
    pub overdue_followups_count: i64,
    pub stalled_opportunities_count: i64,
    pub avg_sales_cycle_days: Decimal,
    pub scope_mode: String,
    pub loss_reasons: Vec<LossReasonSummaryDto>,
    pub stages: Vec<StageSummaryDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrmAccountDto {
    pub id: Uuid,
    pub account_code: String,
    pub name: String,
    pub trade_name: Option<String>,
    pub nif: Option<String>,
    pub relationship_type: String,
    pub industry: Option<String>,
    pub company_size: Option<String>,
    pub credit_limit: Decimal,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub website: Option<String>,
    pub address: Option<String>,
    pub city: Option<String>,
    pub owner_salesperson_id: Option<Uuid>,
    pub owner_salesperson_name: Option<String>,
    pub external_entity_id: Option<Uuid>,
    pub tags: Vec<String>,
    pub notes: Option<String>,
    pub contacts_count: i64,
    pub open_opportunities_count: i64,
    pub open_pipeline_value: Decimal,
    pub created_by: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateCrmAccountRequest {
    pub name: String,
    pub trade_name: Option<String>,
    pub nif: Option<String>,
    pub relationship_type: Option<String>,
    pub industry: Option<String>,
    pub company_size: Option<String>,
    pub credit_limit: Option<Decimal>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub website: Option<String>,
    pub address: Option<String>,
    pub city: Option<String>,
    pub owner_salesperson_id: Option<Uuid>,
    pub external_entity_id: Option<Uuid>,
    pub tags: Option<Vec<String>>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateCrmAccountRequest {
    pub name: Option<String>,
    pub trade_name: Option<String>,
    pub nif: Option<String>,
    pub relationship_type: Option<String>,
    pub industry: Option<String>,
    pub company_size: Option<String>,
    pub credit_limit: Option<Decimal>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub website: Option<String>,
    pub address: Option<String>,
    pub city: Option<String>,
    pub owner_salesperson_id: Option<Uuid>,
    pub tags: Option<Vec<String>>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrmAccountProfile360Dto {
    pub account: CrmAccountDto,
    pub contacts: Vec<CrmContactDto>,
    pub opportunities: Vec<CrmOpportunityDto>,
    pub invoices_count: i64,
    pub total_billed: Decimal,
    pub invoices: Vec<CrmContactInvoiceSummaryDto>,
    pub proformas: Vec<CrmContactProformaSummaryDto>,
    pub activities: Vec<CrmActivityDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrmDuplicateGroupDto {
    pub match_key: String,
    pub reason: String,
    pub contacts: Vec<CrmContactDto>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct MergeCrmContactsRequest {
    pub primary_contact_id: Uuid,
    pub duplicate_contact_id: Uuid,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MergeCrmContactsResultDto {
    pub merged_contact: CrmContactDto,
    pub moved_opportunities: u64,
    pub moved_activities: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ForecastBucketDto {
    pub period: String,
    pub commit_value: Decimal,
    pub best_case_value: Decimal,
    pub pipeline_value: Decimal,
    pub weighted_value: Decimal,
    pub won_value: Decimal,
    pub deals_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrmForecastDto {
    pub scope_mode: String,
    pub total_commit: Decimal,
    pub total_best_case: Decimal,
    pub total_pipeline: Decimal,
    pub total_weighted: Decimal,
    pub total_won: Decimal,
    pub buckets: Vec<ForecastBucketDto>,
    pub loss_reasons: Vec<LossReasonSummaryDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrmAuditLogDto {
    pub id: Uuid,
    pub entity_type: String,
    pub entity_id: Uuid,
    pub action: String,
    pub actor: Option<String>,
    pub summary: Option<String>,
    pub metadata: serde_json::Value,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateContactConsentRequest {
    pub consent_email: bool,
    pub consent_whatsapp: bool,
    pub consent_phone: bool,
    pub consent_legal_basis: Option<String>,
    pub consent_source: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrmAlertItemDto {
    pub id: String,
    pub category: String,
    pub severity: String,
    pub title: String,
    pub subtitle: String,
    pub entity_id: Uuid,
    pub entity_type: String,
    pub due_at: Option<DateTime<Utc>>,
    pub amount: Option<Decimal>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrmAlertsSummaryDto {
    pub total_count: usize,
    pub contract_renewals_count: usize,
    pub lead_sla_breaches_count: usize,
    pub overdue_followups_count: usize,
    pub stalled_deals_count: usize,
    pub items: Vec<CrmAlertItemDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GenerateRenewalOpportunitiesResultDto {
    pub created_count: usize,
    pub skipped_count: usize,
    pub opportunities: Vec<CrmOpportunityDto>,
}

pub fn normalize_legal_basis(raw: Option<&str>) -> Result<Option<String>, DomainError> {
    let Some(val) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    let upper = val.to_uppercase();
    if !matches!(
        upper.as_str(),
        "CONSENT" | "CONTRACT" | "LEGAL_OBLIGATION" | "LEGITIMATE_INTEREST"
    ) {
        return Err(DomainError::invalid(
            "Base legal inválida (use CONSENT, CONTRACT, LEGAL_OBLIGATION ou LEGITIMATE_INTEREST).",
        ));
    }
    Ok(Some(upper))
}

pub fn is_crm_manager_role(roles_header: Option<&str>) -> bool {
    let Some(raw) = roles_header else {
        return true;
    };
    let manager_roles = [
        "SYSADMIN",
        "SUPER_ADMIN",
        "ADMIN",
        "ADMINISTRADOR",
        "GESTOR",
        "CONTABILISTA",
        "ACCOUNTANT",
        "AUDITOR",
    ];
    raw.split([',', ';', ' '])
        .map(|s| s.trim().to_uppercase())
        .any(|r| manager_roles.contains(&r.as_str()))
}

pub fn classify_forecast_category(stage: &str, probability_pct: i32) -> &'static str {
    match stage.trim().to_uppercase().as_str() {
        "WON" => "WON",
        "LOST" => "LOST",
        _ if probability_pct >= 75 => "COMMIT",
        _ if probability_pct >= 40 => "BEST_CASE",
        _ => "PIPELINE",
    }
}

pub fn normalize_role_in_account(raw: Option<&str>) -> Result<Option<String>, DomainError> {
    let Some(val) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    let upper = val.to_uppercase();
    if !matches!(
        upper.as_str(),
        "DECISION_MAKER" | "FINANCE" | "PROCUREMENT" | "TECHNICAL" | "OPERATIONS" | "OTHER"
    ) {
        return Err(DomainError::invalid(
            "Papel na conta inválido (use DECISION_MAKER, FINANCE, PROCUREMENT, TECHNICAL, OPERATIONS ou OTHER).",
        ));
    }
    Ok(Some(upper))
}

pub fn detect_duplicate_groups(contacts: &[CrmContactDto]) -> Vec<CrmDuplicateGroupDto> {
    let mut by_key: HashMap<String, (String, Vec<CrmContactDto>)> = HashMap::new();

    for c in contacts {
        if let Some(nif) = normalize_nif_key(c.nif.as_deref()) {
            let key = format!("nif:{nif}");
            by_key
                .entry(key)
                .or_insert_with(|| (format!("Mesmo NIF ({nif})"), Vec::new()))
                .1
                .push(c.clone());
        }
        if let Some(email) = non_empty_trimmed(c.email.as_deref()).map(|s| s.to_lowercase()) {
            let key = format!("email:{email}");
            by_key
                .entry(key)
                .or_insert_with(|| (format!("Mesmo Email ({email})"), Vec::new()))
                .1
                .push(c.clone());
        }
        if let Some(phone_raw) = non_empty_trimmed(c.phone.as_deref()) {
            let digits: String = phone_raw.chars().filter(|ch| ch.is_ascii_digit()).collect();
            if digits.len() >= 7 {
                let key = format!("phone:{digits}");
                by_key
                    .entry(key)
                    .or_insert_with(|| (format!("Mesmo Telefone ({phone_raw})"), Vec::new()))
                    .1
                    .push(c.clone());
            }
        }
    }

    let mut groups: Vec<CrmDuplicateGroupDto> = by_key
        .into_iter()
        .filter_map(|(match_key, (reason, mut list))| {
            list.sort_by_key(|c| c.created_at);
            list.dedup_by_key(|c| c.id);
            if list.len() > 1 {
                Some(CrmDuplicateGroupDto {
                    match_key,
                    reason,
                    contacts: list,
                })
            } else {
                None
            }
        })
        .collect();

    groups.sort_by(|a, b| {
        b.contacts
            .len()
            .cmp(&a.contacts.len())
            .then_with(|| a.match_key.cmp(&b.match_key))
    });
    groups
}

pub const STALLED_OPPORTUNITY_DAYS: i64 = 14;

pub fn normalize_lost_reason_code(raw: Option<&str>) -> Result<Option<String>, DomainError> {
    let Some(val) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    let upper = val.to_uppercase();
    if !matches!(
        upper.as_str(),
        "PRICE" | "COMPETITOR" | "NO_BUDGET" | "TIMING" | "SCOPE" | "NO_RESPONSE" | "OTHER"
    ) {
        return Err(DomainError::invalid(
            "Código de motivo de perda inválido (use PRICE, COMPETITOR, NO_BUDGET, TIMING, SCOPE, NO_RESPONSE ou OTHER).",
        ));
    }
    Ok(Some(upper))
}

pub fn lost_reason_label(code: &str) -> &'static str {
    match code {
        "PRICE" => "Preço / Condições Comerciais",
        "COMPETITOR" => "Escolheu Concorrente",
        "NO_BUDGET" => "Sem Orçamento Aprovado",
        "TIMING" => "Timing / Projeto Adiado",
        "SCOPE" => "Requisitos / Âmbito Técnico",
        "NO_RESPONSE" => "Sem Retorno do Cliente",
        _ => "Outro Motivo",
    }
}

pub fn compute_days_in_stage(
    stage: &str,
    stage_changed_at: DateTime<Utc>,
    now: DateTime<Utc>,
) -> (i64, bool) {
    let days = (now - stage_changed_at).num_days().max(0);
    let is_open = !matches!(stage, "WON" | "LOST");
    (days, is_open && days >= STALLED_OPPORTUNITY_DAYS)
}

pub fn normalize_tags(tags: Option<&[String]>) -> Vec<String> {
    let Some(list) = tags else {
        return Vec::new();
    };
    let mut out: Vec<String> = Vec::new();
    for raw in list {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        let cleaned = trimmed.chars().take(32).collect::<String>();
        if !out.iter().any(|t| t.eq_ignore_ascii_case(&cleaned)) {
            out.push(cleaned);
        }
        if out.len() >= 12 {
            break;
        }
    }
    out
}

pub fn compute_lead_score(
    stage: &str,
    has_nif: bool,
    has_email: bool,
    has_phone: bool,
    invoices_count: i64,
    total_billed: Decimal,
    activities_count: i64,
) -> i32 {
    let mut score = match stage.trim().to_uppercase().as_str() {
        "CONVERTED" => 35,
        "QUALIFIED" => 28,
        "CONTACTED" => 15,
        "NEW" => 8,
        "DISQUALIFIED" => 0,
        _ => 10,
    };
    if stage.eq_ignore_ascii_case("DISQUALIFIED") {
        return 0;
    }
    if has_nif {
        score += 12;
    }
    if has_email {
        score += 8;
    }
    if has_phone {
        score += 8;
    }
    if invoices_count > 0 {
        score += (invoices_count.min(5) as i32) * 4;
    }
    if total_billed >= Decimal::from(5_000_000) {
        score += 12;
    } else if total_billed >= Decimal::from(1_000_000) {
        score += 8;
    } else if total_billed > Decimal::ZERO {
        score += 4;
    }
    if activities_count > 0 {
        score += (activities_count.min(5) as i32) * 2;
    }
    score.clamp(0, 100)
}

pub fn default_probability_for_stage(stage: &str) -> i32 {
    match stage.trim().to_uppercase().as_str() {
        "LEAD" => 20,
        "QUALIFIED" => 40,
        "PROPOSAL" => 65,
        "NEGOTIATION" => 85,
        "WON" => 100,
        "LOST" => 0,
        _ => 20,
    }
}

pub fn compute_weighted_value(expected_value: Decimal, probability_pct: i32) -> Decimal {
    let clamped = probability_pct.clamp(0, 100);
    (expected_value * Decimal::from(clamped) / Decimal::from(100))
        .round_dp_with_strategy(2, RoundingStrategy::MidpointAwayFromZero)
}

pub fn compute_commission_amount(net_base: Decimal, commission_rate_pct: Decimal) -> Decimal {
    if net_base <= Decimal::ZERO || commission_rate_pct <= Decimal::ZERO {
        return Decimal::ZERO;
    }
    (net_base * commission_rate_pct / Decimal::from(100))
        .round_dp_with_strategy(2, RoundingStrategy::MidpointAwayFromZero)
}

pub fn normalize_relationship_type(
    raw: Option<&str>,
    default_value: &str,
) -> Result<String, DomainError> {
    let val = raw
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(default_value)
        .to_uppercase();
    if !matches!(val.as_str(), "CUSTOMER" | "SUPPLIER" | "BOTH" | "LEAD") {
        return Err(DomainError::invalid(
            "Tipo de relação comercial inválido (use CUSTOMER, SUPPLIER, BOTH ou LEAD).",
        ));
    }
    Ok(val)
}

pub fn merge_relationship_types(existing: &str, incoming: &str) -> String {
    let a = existing.trim().to_uppercase();
    let b = incoming.trim().to_uppercase();
    match (a.as_str(), b.as_str()) {
        ("BOTH", _) | (_, "BOTH") => "BOTH".to_string(),
        ("CUSTOMER", "SUPPLIER") | ("SUPPLIER", "CUSTOMER") => "BOTH".to_string(),
        ("LEAD", "CUSTOMER") | ("LEAD", "SUPPLIER") => b,
        (_, "LEAD") => a,
        _ => a,
    }
}

pub fn normalize_nif_key(raw: Option<&str>) -> Option<String> {
    let cleaned = raw?.trim().to_uppercase();
    if cleaned.is_empty() || cleaned == "CONSUMIDOR FINAL" || cleaned == "999999999" {
        return None;
    }
    Some(cleaned)
}

pub fn normalize_name_key(raw: &str) -> String {
    raw.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

fn non_empty_trimmed(raw: Option<&str>) -> Option<String> {
    raw.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
}

pub struct CrmService {
    pool: PgPool,
    issue_invoice: Arc<IssueInvoiceUseCase>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrmCampaignDto {
    pub id: Uuid,
    pub campaign_code: String,
    pub name: String,
    pub channel: Option<String>,
    pub status: String,
    pub start_date: Option<NaiveDate>,
    pub end_date: Option<NaiveDate>,
    pub budget: Decimal,
    pub leads_count: i64,
    pub opportunities_count: i64,
    pub won_count: i64,
    pub won_value: Decimal,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateCrmCampaignRequest {
    pub name: String,
    pub channel: Option<String>,
    pub status: Option<String>,
    pub start_date: Option<NaiveDate>,
    pub end_date: Option<NaiveDate>,
    pub budget: Option<Decimal>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateCrmCampaignRequest {
    pub name: Option<String>,
    pub channel: Option<String>,
    pub status: Option<String>,
    pub start_date: Option<NaiveDate>,
    pub end_date: Option<NaiveDate>,
    pub budget: Option<Decimal>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrmCommissionDto {
    pub opportunity_id: Uuid,
    pub opportunity_code: String,
    pub title: String,
    pub salesperson_id: Option<Uuid>,
    pub salesperson_name: Option<String>,
    pub invoice_id: Uuid,
    pub invoice_number: Option<String>,
    pub currency: String,
    pub commission_rate_pct: Decimal,
    pub collected_net: Decimal,
    pub commission_earned: Decimal,
    pub commission_paid: Decimal,
    pub commission_pending: Decimal,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrmReportSalespersonDto {
    pub salesperson_id: Uuid,
    pub salesperson_name: String,
    pub opportunities_count: i64,
    pub won_count: i64,
    pub won_value: Decimal,
    pub commission_earned: Decimal,
    pub commission_paid: Decimal,
    pub commission_pending: Decimal,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrmReportCampaignDto {
    pub campaign_id: Uuid,
    pub campaign_name: String,
    pub leads_count: i64,
    pub opportunities_count: i64,
    pub won_count: i64,
    pub won_value: Decimal,
    pub budget: Decimal,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrmReportSourceDto {
    pub source: String,
    pub leads_count: i64,
    pub opportunities_count: i64,
    pub won_count: i64,
    pub won_value: Decimal,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrmReportSummaryDto {
    pub leads_count: i64,
    pub opportunities_count: i64,
    pub won_count: i64,
    pub lost_count: i64,
    pub pipeline_value: Decimal,
    pub won_value: Decimal,
    pub conversion_rate_pct: Decimal,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrmReportDto {
    pub from: NaiveDate,
    pub to: NaiveDate,
    pub summary: CrmReportSummaryDto,
    pub by_salesperson: Vec<CrmReportSalespersonDto>,
    pub by_campaign: Vec<CrmReportCampaignDto>,
    pub by_source: Vec<CrmReportSourceDto>,
}

impl CrmService {
    pub fn new(pool: PgPool, issue_invoice: Arc<IssueInvoiceUseCase>) -> Self {
        Self {
            pool,
            issue_invoice,
        }
    }

    async fn validate_campaign(
        &self,
        tenant_id: Uuid,
        campaign_id: Option<Uuid>,
    ) -> Result<(), DomainError> {
        if let Some(id) = campaign_id {
            let exists: bool = sqlx::query_scalar(
                "SELECT EXISTS(SELECT 1 FROM kudiba_core.crm_campaigns WHERE tenant_id = $1 AND id = $2)",
            )
            .bind(tenant_id)
            .bind(id)
            .fetch_one(&self.pool)
            .await
            .map_err(|e| DomainError::Persistence(e.to_string()))?;
            if !exists {
                return Err(DomainError::invalid("Campanha não encontrada."));
            }
        }
        Ok(())
    }

    fn page_bounds(limit: Option<i64>, offset: Option<i64>, default_limit: i64) -> (i64, i64) {
        (
            limit.unwrap_or(default_limit).clamp(1, 200),
            offset.unwrap_or(0).max(0),
        )
    }

    async fn next_code(
        &self,
        tenant_id: Uuid,
        table: &str,
        prefix: &str,
    ) -> Result<String, DomainError> {
        let query: &'static str = match table {
            "crm_contacts" => "SELECT COUNT(*) FROM kudiba_core.crm_contacts WHERE tenant_id = $1",
            "crm_opportunities" => {
                "SELECT COUNT(*) FROM kudiba_core.crm_opportunities WHERE tenant_id = $1"
            }
            "crm_accounts" => "SELECT COUNT(*) FROM kudiba_core.crm_accounts WHERE tenant_id = $1",
            "crm_campaigns" => {
                "SELECT COUNT(*) FROM kudiba_core.crm_campaigns WHERE tenant_id = $1"
            }
            _ => return Err(DomainError::invalid("Tabela CRM inválida.")),
        };
        let count: i64 = sqlx::query_scalar(query)
            .bind(tenant_id)
            .fetch_one(&self.pool)
            .await
            .map_err(|e| DomainError::Persistence(e.to_string()))?;
        Ok(format!("{}-{}-{:04}", prefix, Utc::now().year(), count + 1))
    }

    async fn resolve_salesperson_commission(
        &self,
        tenant_id: Uuid,
        salesperson_id: Option<Uuid>,
        override_rate: Option<Decimal>,
    ) -> Result<Decimal, DomainError> {
        if let Some(rate) = override_rate {
            return Ok(rate.max(Decimal::ZERO));
        }
        let Some(sp_id) = salesperson_id else {
            return Ok(Decimal::ZERO);
        };
        let rate: Option<Decimal> = sqlx::query_scalar(
            "SELECT commission_rate_pct FROM kudiba_core.crm_salespeople WHERE tenant_id = $1 AND id = $2",
        )
        .bind(tenant_id)
        .bind(sp_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;
        Ok(rate.unwrap_or(Decimal::ZERO))
    }

    fn commission_from_collections(
        net_total: Decimal,
        gross_total: Decimal,
        collected: Decimal,
        rate: Decimal,
    ) -> Decimal {
        if gross_total <= Decimal::ZERO || net_total <= Decimal::ZERO {
            return Decimal::ZERO;
        }
        let net_collected = net_total * collected.min(gross_total).max(Decimal::ZERO) / gross_total;
        compute_commission_amount(net_collected, rate)
    }

    pub async fn list_campaigns(
        &self,
        tenant_id: Uuid,
    ) -> Result<Vec<CrmCampaignDto>, DomainError> {
        let rows = sqlx::query(
            r#"
            SELECT c.id, c.campaign_code, c.name, c.channel, c.status, c.start_date, c.end_date, c.budget,
                   c.created_at,
                   (SELECT COUNT(*) FROM kudiba_core.crm_contacts x
                    WHERE x.tenant_id = c.tenant_id AND x.campaign_id = c.id) AS leads_count,
                   (SELECT COUNT(*) FROM kudiba_core.crm_opportunities x
                    WHERE x.tenant_id = c.tenant_id AND x.campaign_id = c.id) AS opportunities_count,
                   (SELECT COUNT(*) FROM kudiba_core.crm_opportunities x
                    WHERE x.tenant_id = c.tenant_id AND x.campaign_id = c.id AND x.stage='WON') AS won_count,
                   COALESCE((SELECT SUM(o.expected_value) FROM kudiba_core.crm_opportunities o
                    WHERE o.tenant_id = c.tenant_id AND o.campaign_id = c.id AND o.stage = 'WON'), 0) AS won_value
            FROM kudiba_core.crm_campaigns c
            WHERE c.tenant_id = $1
            ORDER BY c.created_at DESC
            "#,
        )
        .bind(tenant_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;
        Ok(rows
            .into_iter()
            .map(|r| CrmCampaignDto {
                id: r.get("id"),
                campaign_code: r.get("campaign_code"),
                name: r.get("name"),
                channel: r.get("channel"),
                status: r.get("status"),
                start_date: r.get("start_date"),
                end_date: r.get("end_date"),
                budget: r.get("budget"),
                leads_count: r.get("leads_count"),
                opportunities_count: r.get("opportunities_count"),
                won_count: r.get("won_count"),
                won_value: r.get("won_value"),
                created_at: r.get("created_at"),
            })
            .collect())
    }

    pub async fn create_campaign(
        &self,
        tenant_id: Uuid,
        actor: &str,
        req: CreateCrmCampaignRequest,
    ) -> Result<CrmCampaignDto, DomainError> {
        let name = req.name.trim();
        if name.is_empty() || req.budget.unwrap_or(Decimal::ZERO) < Decimal::ZERO {
            return Err(DomainError::invalid(
                "Nome e orçamento válido são obrigatórios.",
            ));
        }
        if req
            .start_date
            .zip(req.end_date)
            .is_some_and(|(start, end)| start > end)
        {
            return Err(DomainError::invalid(
                "A data inicial da campanha não pode ser posterior à data final.",
            ));
        }
        let status = req
            .status
            .unwrap_or_else(|| "PLANNED".to_string())
            .trim()
            .to_uppercase();
        if !matches!(
            status.as_str(),
            "PLANNED" | "ACTIVE" | "PAUSED" | "COMPLETED" | "CANCELLED"
        ) {
            return Err(DomainError::invalid("Estado de campanha inválido."));
        }
        let code = self.next_code(tenant_id, "crm_campaigns", "CMP").await?;
        let id = Uuid::new_v4();
        sqlx::query(
            "INSERT INTO kudiba_core.crm_campaigns (id, tenant_id, campaign_code, name, channel, status, start_date, end_date, budget, notes, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
        )
        .bind(id).bind(tenant_id).bind(code).bind(name).bind(req.channel.as_deref())
        .bind(&status).bind(req.start_date).bind(req.end_date)
        .bind(req.budget.unwrap_or(Decimal::ZERO)).bind(req.notes.as_deref()).bind(actor)
        .execute(&self.pool).await.map_err(|e| DomainError::Persistence(e.to_string()))?;
        self.list_campaigns(tenant_id)
            .await?
            .into_iter()
            .find(|c| c.id == id)
            .ok_or_else(|| DomainError::invalid("Não foi possível carregar a campanha criada."))
    }

    pub async fn update_campaign(
        &self,
        tenant_id: Uuid,
        id: Uuid,
        req: UpdateCrmCampaignRequest,
    ) -> Result<CrmCampaignDto, DomainError> {
        if req.name.as_deref().is_some_and(|n| n.trim().is_empty())
            || req.budget.is_some_and(|b| b < Decimal::ZERO)
            || req
                .start_date
                .zip(req.end_date)
                .is_some_and(|(start, end)| start > end)
        {
            return Err(DomainError::invalid("Dados da campanha inválidos."));
        }
        let status = req.status.as_deref().map(|s| s.trim().to_uppercase());
        if status.as_deref().is_some_and(|s| {
            !matches!(
                s,
                "PLANNED" | "ACTIVE" | "PAUSED" | "COMPLETED" | "CANCELLED"
            )
        }) {
            return Err(DomainError::invalid("Estado de campanha inválido."));
        }
        let affected = sqlx::query(
            r#"UPDATE kudiba_core.crm_campaigns SET
               name = COALESCE($1,name), channel = COALESCE($2,channel),
               status = COALESCE($3,status), start_date = COALESCE($4,start_date),
               end_date = COALESCE($5,end_date), budget = COALESCE($6,budget),
               notes = COALESCE($7,notes), updated_at = NOW()
               WHERE tenant_id = $8 AND id = $9"#,
        )
        .bind(req.name.as_deref().map(str::trim))
        .bind(req.channel.as_deref())
        .bind(status.as_deref())
        .bind(req.start_date)
        .bind(req.end_date)
        .bind(req.budget)
        .bind(req.notes.as_deref())
        .bind(tenant_id)
        .bind(id)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?
        .rows_affected();
        if affected == 0 {
            return Err(DomainError::invalid("Campanha não encontrada."));
        }
        self.list_campaigns(tenant_id)
            .await?
            .into_iter()
            .find(|c| c.id == id)
            .ok_or_else(|| DomainError::invalid("Campanha não encontrada."))
    }

    pub async fn pay_commission(
        &self,
        tenant_id: Uuid,
        opportunity_id: Uuid,
        actor: &str,
    ) -> Result<CrmCommissionDto, DomainError> {
        let mut tx = self
            .pool
            .begin()
            .await
            .map_err(|e| DomainError::Persistence(e.to_string()))?;
        let opportunity = sqlx::query(
            "SELECT id, salesperson_id, stage, invoice_id FROM kudiba_core.crm_opportunities WHERE tenant_id=$1 AND id=$2 FOR UPDATE",
        )
        .bind(tenant_id).bind(opportunity_id).fetch_optional(&mut *tx).await
        .map_err(|e| DomainError::Persistence(e.to_string()))?
        .ok_or_else(|| DomainError::invalid("Oportunidade não encontrada."))?;
        let stage: String = opportunity.get("stage");
        let invoice_id: Option<Uuid> = opportunity.get("invoice_id");
        if stage != "WON" || invoice_id.is_none() {
            return Err(DomainError::invalid(
                "A comissão só pode ser paga após a emissão da fatura da oportunidade ganha.",
            ));
        }
        let invoice = sqlx::query(
            "SELECT net_total, gross_total FROM kudiba_core.invoices WHERE tenant_id=$1 AND id=$2 FOR SHARE",
        )
        .bind(tenant_id).bind(invoice_id).fetch_optional(&mut *tx).await
        .map_err(|e| DomainError::Persistence(e.to_string()))?
        .ok_or_else(|| DomainError::invalid("Fatura associada não encontrada."))?;
        let net: Decimal = invoice.get("net_total");
        let gross: Decimal = invoice.get("gross_total");
        let collected: Decimal = sqlx::query_scalar(
            "SELECT COALESCE(SUM(amount),0) FROM kudiba_core.invoice_payments WHERE tenant_id=$1 AND invoice_id=$2",
        )
        .bind(tenant_id).bind(invoice_id).fetch_one(&mut *tx).await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;
        let rate: Decimal = sqlx::query_scalar(
            "SELECT commission_rate_pct FROM kudiba_core.crm_opportunities WHERE tenant_id=$1 AND id=$2",
        )
        .bind(tenant_id).bind(opportunity_id).fetch_one(&mut *tx).await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;
        let earned = Self::commission_from_collections(net, gross, collected, rate);
        let paid: Decimal = sqlx::query_scalar(
            "SELECT COALESCE(SUM(amount),0) FROM kudiba_core.crm_commission_payouts WHERE tenant_id=$1 AND opportunity_id=$2",
        )
        .bind(tenant_id).bind(opportunity_id).fetch_one(&mut *tx).await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;
        let amount = (earned - paid).max(Decimal::ZERO).round_dp(2);
        if amount > Decimal::ZERO {
            sqlx::query(
                "INSERT INTO kudiba_core.crm_commission_payouts (tenant_id, opportunity_id, salesperson_id, amount, paid_by) VALUES ($1,$2,$3,$4,$5)",
            )
            .bind(tenant_id).bind(opportunity_id).bind(opportunity.get::<Option<Uuid>,_>("salesperson_id"))
            .bind(amount).bind(actor).execute(&mut *tx).await
            .map_err(|e| DomainError::Persistence(e.to_string()))?;
        }
        tx.commit()
            .await
            .map_err(|e| DomainError::Persistence(e.to_string()))?;
        self.commission_row(tenant_id, opportunity_id).await
    }

    async fn commission_row(
        &self,
        tenant_id: Uuid,
        opportunity_id: Uuid,
    ) -> Result<CrmCommissionDto, DomainError> {
        let row = sqlx::query(
            r#"SELECT o.id AS opportunity_id, o.opportunity_code, o.title, o.salesperson_id,
                s.name AS salesperson_name, i.id AS invoice_id, i.document_number AS invoice_number,
                o.currency, o.commission_rate_pct,
                CASE WHEN i.gross_total>0 THEN i.net_total*LEAST(COALESCE(p.collected,0),i.gross_total)/i.gross_total ELSE 0 END AS collected_net,
                CASE WHEN i.gross_total>0 THEN ROUND((i.net_total*LEAST(COALESCE(p.collected,0),i.gross_total)/i.gross_total)*o.commission_rate_pct/100,2) ELSE 0 END AS commission_earned,
                COALESCE(cp.paid,0) AS commission_paid,
                GREATEST(CASE WHEN i.gross_total>0 THEN ROUND((i.net_total*LEAST(COALESCE(p.collected,0),i.gross_total)/i.gross_total)*o.commission_rate_pct/100,2) ELSE 0 END-COALESCE(cp.paid,0),0) AS commission_pending
            FROM kudiba_core.crm_opportunities o
            JOIN kudiba_core.invoices i ON i.tenant_id=o.tenant_id AND i.id=o.invoice_id
            LEFT JOIN kudiba_core.crm_salespeople s ON s.tenant_id=o.tenant_id AND s.id=o.salesperson_id
            LEFT JOIN LATERAL (SELECT SUM(amount) AS collected FROM kudiba_core.invoice_payments
                WHERE tenant_id=i.tenant_id AND invoice_id=i.id) p ON TRUE
            LEFT JOIN LATERAL (SELECT SUM(amount) AS paid FROM kudiba_core.crm_commission_payouts
                WHERE tenant_id=o.tenant_id AND opportunity_id=o.id) cp ON TRUE
            WHERE o.tenant_id=$1 AND o.id=$2 AND o.stage='WON'"#,
        ).bind(tenant_id).bind(opportunity_id).fetch_optional(&self.pool).await
            .map_err(|e| DomainError::Persistence(e.to_string()))?
            .ok_or_else(|| DomainError::invalid("Comissão não encontrada."))?;
        Ok(CrmCommissionDto {
            opportunity_id: row.get("opportunity_id"),
            opportunity_code: row.get("opportunity_code"),
            title: row.get("title"),
            salesperson_id: row.get("salesperson_id"),
            salesperson_name: row.get("salesperson_name"),
            invoice_id: row.get("invoice_id"),
            invoice_number: row.get("invoice_number"),
            currency: row.get("currency"),
            commission_rate_pct: row.get("commission_rate_pct"),
            collected_net: row.get("collected_net"),
            commission_earned: row.get("commission_earned"),
            commission_paid: row.get("commission_paid"),
            commission_pending: row.get("commission_pending"),
        })
    }

    pub async fn list_commissions(
        &self,
        tenant_id: Uuid,
        from: NaiveDate,
        to: NaiveDate,
    ) -> Result<Vec<CrmCommissionDto>, DomainError> {
        if from > to {
            return Err(DomainError::invalid(
                "A data inicial deve ser anterior ou igual à data final.",
            ));
        }
        let rows = sqlx::query(
            r#"
            SELECT o.id AS opportunity_id, o.opportunity_code, o.title, o.salesperson_id,
                   s.name AS salesperson_name, i.id AS invoice_id, i.document_number AS invoice_number,
                   o.currency, o.commission_rate_pct,
                   CASE WHEN i.gross_total>0 THEN i.net_total*LEAST(COALESCE(pp.collected,0),GREATEST(i.gross_total-COALESCE(prior.collected,0),0))/i.gross_total ELSE 0 END AS collected_net,
                   CASE WHEN i.gross_total>0 THEN ROUND((i.net_total*LEAST(COALESCE(pp.collected,0),GREATEST(i.gross_total-COALESCE(prior.collected,0),0))/i.gross_total)*o.commission_rate_pct/100,2) ELSE 0 END AS commission_earned,
                   COALESCE(paid_period.paid,0) AS commission_paid,
                   GREATEST(CASE WHEN i.gross_total>0 THEN ROUND((i.net_total*LEAST(COALESCE(allp.collected,0),i.gross_total)/i.gross_total)*o.commission_rate_pct/100,2) ELSE 0 END-COALESCE(paid_all.paid,0),0) AS commission_pending
            FROM kudiba_core.crm_opportunities o
            JOIN kudiba_core.invoices i ON i.tenant_id=o.tenant_id AND i.id=o.invoice_id
            LEFT JOIN kudiba_core.crm_salespeople s ON s.tenant_id=o.tenant_id AND s.id=o.salesperson_id
            LEFT JOIN LATERAL (SELECT SUM(amount) AS collected FROM kudiba_core.invoice_payments p
              WHERE p.tenant_id=i.tenant_id AND p.invoice_id=i.id AND p.received_at >= $2::date AND p.received_at < ($3::date + INTERVAL '1 day')) pp ON TRUE
            LEFT JOIN LATERAL (SELECT SUM(amount) AS collected FROM kudiba_core.invoice_payments p
              WHERE p.tenant_id=i.tenant_id AND p.invoice_id=i.id AND p.received_at < $2::date) prior ON TRUE
            LEFT JOIN LATERAL (SELECT SUM(amount) AS collected FROM kudiba_core.invoice_payments p
              WHERE p.tenant_id=i.tenant_id AND p.invoice_id=i.id) allp ON TRUE
            LEFT JOIN LATERAL (SELECT SUM(amount) AS paid FROM kudiba_core.crm_commission_payouts cp
              WHERE cp.tenant_id=o.tenant_id AND cp.opportunity_id=o.id AND cp.paid_at >= $2::date AND cp.paid_at < ($3::date + INTERVAL '1 day')) paid_period ON TRUE
            LEFT JOIN LATERAL (SELECT SUM(amount) AS paid FROM kudiba_core.crm_commission_payouts cp
              WHERE cp.tenant_id=o.tenant_id AND cp.opportunity_id=o.id) paid_all ON TRUE
            WHERE o.tenant_id=$1 AND o.stage='WON' AND
              (COALESCE(pp.collected,0)>0 OR COALESCE(paid_period.paid,0)>0)
            ORDER BY o.title
            "#,
        )
        .bind(tenant_id).bind(from).bind(to).fetch_all(&self.pool).await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;
        Ok(rows
            .into_iter()
            .map(|r| CrmCommissionDto {
                opportunity_id: r.get("opportunity_id"),
                opportunity_code: r.get("opportunity_code"),
                title: r.get("title"),
                salesperson_id: r.get("salesperson_id"),
                salesperson_name: r.get("salesperson_name"),
                invoice_id: r.get("invoice_id"),
                invoice_number: r.get("invoice_number"),
                currency: r.get("currency"),
                commission_rate_pct: r.get("commission_rate_pct"),
                collected_net: r.get("collected_net"),
                commission_earned: r.get("commission_earned"),
                commission_paid: r.get("commission_paid"),
                commission_pending: r.get("commission_pending"),
            })
            .collect())
    }

    pub async fn get_report(
        &self,
        tenant_id: Uuid,
        from: NaiveDate,
        to: NaiveDate,
    ) -> Result<CrmReportDto, DomainError> {
        if from > to {
            return Err(DomainError::invalid(
                "A data inicial deve ser anterior ou igual à data final.",
            ));
        }
        let summary_row = sqlx::query(
            r#"SELECT
                (SELECT COUNT(*) FROM kudiba_core.crm_contacts c WHERE c.tenant_id=$1 AND c.created_at >= $2::date AND c.created_at < ($3::date + INTERVAL '1 day')) AS leads_count,
                COUNT(*) FILTER (WHERE o.created_at >= $2::date AND o.created_at < ($3::date + INTERVAL '1 day')) AS opportunities_count,
                COUNT(*) FILTER (WHERE o.stage='WON' AND o.closed_at >= $2::date AND o.closed_at < ($3::date + INTERVAL '1 day')) AS won_count,
                COUNT(*) FILTER (WHERE o.stage='LOST' AND o.closed_at >= $2::date AND o.closed_at < ($3::date + INTERVAL '1 day')) AS lost_count,
                COALESCE(SUM(o.expected_value) FILTER (WHERE o.stage NOT IN ('WON','LOST') AND o.created_at >= $2::date AND o.created_at < ($3::date + INTERVAL '1 day')),0) AS pipeline_value,
                COALESCE(SUM(o.expected_value) FILTER (WHERE o.stage='WON' AND o.closed_at >= $2::date AND o.closed_at < ($3::date + INTERVAL '1 day')),0) AS won_value
              FROM kudiba_core.crm_opportunities o WHERE o.tenant_id=$1"#,
        ).bind(tenant_id).bind(from).bind(to).fetch_one(&self.pool).await
            .map_err(|e| DomainError::Persistence(e.to_string()))?;
        let leads_count: i64 = summary_row.get("leads_count");
        let opportunities_count: i64 = summary_row.get("opportunities_count");
        let won_count: i64 = summary_row.get("won_count");
        let won_rate = if opportunities_count > 0 {
            Decimal::from(won_count) * Decimal::from(100) / Decimal::from(opportunities_count)
        } else {
            Decimal::ZERO
        };
        let summary = CrmReportSummaryDto {
            leads_count,
            opportunities_count,
            won_count,
            lost_count: summary_row.get("lost_count"),
            pipeline_value: summary_row.get("pipeline_value"),
            won_value: summary_row.get("won_value"),
            conversion_rate_pct: won_rate.round_dp(2),
        };
        let campaign_rows = sqlx::query(
            r#"SELECT c.id AS campaign_id, c.name AS campaign_name, c.budget,
                (SELECT COUNT(*) FROM kudiba_core.crm_contacts x WHERE x.tenant_id=c.tenant_id AND x.campaign_id=c.id AND x.created_at >= $2::date AND x.created_at < ($3::date + INTERVAL '1 day')) AS leads_count,
                (SELECT COUNT(*) FROM kudiba_core.crm_opportunities x WHERE x.tenant_id=c.tenant_id AND x.campaign_id=c.id AND x.created_at >= $2::date AND x.created_at < ($3::date + INTERVAL '1 day')) AS opportunities_count,
                (SELECT COUNT(*) FROM kudiba_core.crm_opportunities x WHERE x.tenant_id=c.tenant_id AND x.campaign_id=c.id AND x.stage='WON' AND x.closed_at >= $2::date AND x.closed_at < ($3::date + INTERVAL '1 day')) AS won_count,
                COALESCE((SELECT SUM(x.expected_value) FROM kudiba_core.crm_opportunities x WHERE x.tenant_id=c.tenant_id AND x.campaign_id=c.id AND x.stage='WON' AND x.closed_at >= $2::date AND x.closed_at < ($3::date + INTERVAL '1 day')),0) AS won_value
              FROM kudiba_core.crm_campaigns c WHERE c.tenant_id=$1 ORDER BY c.name"#,
        ).bind(tenant_id).bind(from).bind(to).fetch_all(&self.pool).await
            .map_err(|e| DomainError::Persistence(e.to_string()))?;
        let by_campaign = campaign_rows
            .into_iter()
            .map(|r| CrmReportCampaignDto {
                campaign_id: r.get("campaign_id"),
                campaign_name: r.get("campaign_name"),
                leads_count: r.get("leads_count"),
                opportunities_count: r.get("opportunities_count"),
                won_count: r.get("won_count"),
                won_value: r.get("won_value"),
                budget: r.get("budget"),
            })
            .collect();
        let source_rows = sqlx::query(
            r#"SELECT k.source,
                (SELECT COUNT(*) FROM kudiba_core.crm_contacts c WHERE c.tenant_id=$1 AND c.source=k.source
                    AND c.created_at >= $2::date AND c.created_at < ($3::date + INTERVAL '1 day')) AS leads_count,
                (SELECT COUNT(*) FROM kudiba_core.crm_opportunities o JOIN kudiba_core.crm_contacts c
                    ON c.tenant_id=o.tenant_id AND c.id=o.contact_id
                    WHERE o.tenant_id=$1 AND c.source=k.source AND o.created_at >= $2::date
                      AND o.created_at < ($3::date + INTERVAL '1 day')) AS opportunities_count,
                (SELECT COUNT(*) FROM kudiba_core.crm_opportunities o JOIN kudiba_core.crm_contacts c
                    ON c.tenant_id=o.tenant_id AND c.id=o.contact_id
                    WHERE o.tenant_id=$1 AND c.source=k.source AND o.stage='WON'
                      AND o.closed_at >= $2::date AND o.closed_at < ($3::date + INTERVAL '1 day')) AS won_count,
                COALESCE((SELECT SUM(o.expected_value) FROM kudiba_core.crm_opportunities o
                    JOIN kudiba_core.crm_contacts c ON c.tenant_id=o.tenant_id AND c.id=o.contact_id
                    WHERE o.tenant_id=$1 AND c.source=k.source AND o.stage='WON'
                      AND o.closed_at >= $2::date AND o.closed_at < ($3::date + INTERVAL '1 day')),0) AS won_value
              FROM (SELECT DISTINCT source FROM kudiba_core.crm_contacts
                    WHERE tenant_id=$1 AND created_at >= $2::date AND created_at < ($3::date + INTERVAL '1 day')) k
              ORDER BY k.source"#,
        ).bind(tenant_id).bind(from).bind(to).fetch_all(&self.pool).await
            .map_err(|e| DomainError::Persistence(e.to_string()))?;
        let by_source = source_rows
            .into_iter()
            .map(|r| CrmReportSourceDto {
                source: r.get("source"),
                leads_count: r.get("leads_count"),
                opportunities_count: r.get("opportunities_count"),
                won_count: r.get("won_count"),
                won_value: r.get("won_value"),
            })
            .collect();
        let salesperson_rows = sqlx::query(
            r#"SELECT s.id AS salesperson_id, s.name AS salesperson_name,
                COUNT(o.id) FILTER (WHERE o.created_at >= $2::date AND o.created_at < ($3::date + INTERVAL '1 day')) AS opportunities_count,
                COUNT(o.id) FILTER (WHERE o.stage='WON' AND o.closed_at >= $2::date AND o.closed_at < ($3::date + INTERVAL '1 day')) AS won_count,
                COALESCE(SUM(o.expected_value) FILTER (WHERE o.stage='WON' AND o.closed_at >= $2::date AND o.closed_at < ($3::date + INTERVAL '1 day')),0) AS won_value
              FROM kudiba_core.crm_salespeople s
              LEFT JOIN kudiba_core.crm_opportunities o ON o.tenant_id=s.tenant_id AND o.salesperson_id=s.id
              WHERE s.tenant_id=$1 GROUP BY s.id ORDER BY s.name"#,
        ).bind(tenant_id).bind(from).bind(to).fetch_all(&self.pool).await
            .map_err(|e| DomainError::Persistence(e.to_string()))?;
        let commission_rows = self.list_commissions(tenant_id, from, to).await?;
        let mut by_salesperson = Vec::new();
        for r in salesperson_rows {
            let id: Uuid = r.get("salesperson_id");
            let rows: Vec<_> = commission_rows
                .iter()
                .filter(|c| c.salesperson_id == Some(id))
                .collect();
            by_salesperson.push(CrmReportSalespersonDto {
                salesperson_id: id,
                salesperson_name: r.get("salesperson_name"),
                opportunities_count: r.get("opportunities_count"),
                won_count: r.get("won_count"),
                won_value: r.get("won_value"),
                commission_earned: rows.iter().map(|c| c.commission_earned).sum(),
                commission_paid: rows.iter().map(|c| c.commission_paid).sum(),
                commission_pending: rows.iter().map(|c| c.commission_pending).sum(),
            });
        }
        Ok(CrmReportDto {
            from,
            to,
            summary,
            by_salesperson,
            by_campaign,
            by_source,
        })
    }

    fn compute_items_totals(items: &[InvoiceLineInput]) -> (Decimal, Decimal, Decimal) {
        let mut net = Decimal::ZERO;
        let mut tax = Decimal::ZERO;
        for line in items {
            let gross_line = line.quantity * line.unit_price;
            let discount = line.discount_amount.unwrap_or(Decimal::ZERO);
            let base = (gross_line - discount).max(Decimal::ZERO).round_dp(2);
            let line_tax = (base * line.tax_rate / Decimal::from(100)).round_dp(2);
            net += base;
            tax += line_tax;
        }
        let net = net.round_dp(2);
        let tax = tax.round_dp(2);
        (net, tax, (net + tax).round_dp(2))
    }

    fn row_to_opportunity(r: &sqlx::postgres::PgRow) -> CrmOpportunityDto {
        let expected_value: Decimal = r.get("expected_value");
        let probability_pct: i32 = r.get("probability_pct");
        let items_json: serde_json::Value = r.get("items");
        let items: Vec<InvoiceLineInput> = serde_json::from_value(items_json).unwrap_or_default();
        let stage: String = r.get("stage");
        let created_at: DateTime<Utc> = r.get("created_at");
        let stage_changed_at: DateTime<Utc> = r
            .try_get::<Option<DateTime<Utc>>, _>("stage_changed_at")
            .ok()
            .flatten()
            .unwrap_or(created_at);
        let (days_in_stage, is_stalled) =
            compute_days_in_stage(&stage, stage_changed_at, Utc::now());
        let tags: Vec<String> = r.try_get("tags").unwrap_or_default();

        CrmOpportunityDto {
            id: r.get("id"),
            opportunity_code: r.get("opportunity_code"),
            title: r.get("title"),
            account_id: r.try_get("account_id").ok().flatten(),
            contact_id: r.get("contact_id"),
            customer_name: r.get("customer_name"),
            customer_nif: r.get("customer_nif"),
            customer_address: r.get("customer_address"),
            customer_city: r.get("customer_city"),
            salesperson_id: r.get("salesperson_id"),
            salesperson_name: r.get("salesperson_name"),
            campaign_id: r.try_get("campaign_id").ok().flatten(),
            stage,
            probability_pct,
            expected_value,
            weighted_value: compute_weighted_value(expected_value, probability_pct),
            currency: r.get("currency"),
            expected_close_date: r.get("expected_close_date"),
            commission_rate_pct: r.get("commission_rate_pct"),
            commission_amount: r.get("commission_amount"),
            proforma_id: r.get("proforma_id"),
            proforma_number: r.get("proforma_number"),
            invoice_id: r.get("invoice_id"),
            invoice_number: r.get("invoice_number"),
            lost_reason_code: r.try_get("lost_reason_code").ok().flatten(),
            lost_reason: r.get("lost_reason"),
            stage_changed_at,
            days_in_stage,
            is_stalled,
            tags,
            items,
            notes: r.get("notes"),
            created_by: r.get("created_by"),
            closed_at: r.get("closed_at"),
            created_at,
        }
    }

    #[allow(clippy::too_many_arguments)]
    async fn record_stage_history(
        &self,
        tenant_id: Uuid,
        opportunity_id: Uuid,
        from_stage: Option<&str>,
        to_stage: &str,
        changed_by: &str,
        lost_reason_code: Option<&str>,
        lost_reason: Option<&str>,
    ) {
        let _ = sqlx::query(
            r#"
            INSERT INTO kudiba_core.crm_opportunity_stage_history (
                id, tenant_id, opportunity_id, from_stage, to_stage,
                changed_by, lost_reason_code, lost_reason
            ) VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7)
            "#,
        )
        .bind(tenant_id)
        .bind(opportunity_id)
        .bind(from_stage)
        .bind(to_stage)
        .bind(changed_by)
        .bind(lost_reason_code)
        .bind(lost_reason)
        .execute(&self.pool)
        .await;
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn record_audit(
        &self,
        tenant_id: Uuid,
        entity_type: &str,
        entity_id: Uuid,
        action: &str,
        actor: &str,
        summary: &str,
        metadata: serde_json::Value,
    ) {
        let _ = sqlx::query(
            r#"
            INSERT INTO kudiba_core.crm_audit_logs (
                id, tenant_id, entity_type, entity_id, action, actor, summary, metadata
            ) VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7)
            "#,
        )
        .bind(tenant_id)
        .bind(entity_type)
        .bind(entity_id)
        .bind(action)
        .bind(actor)
        .bind(summary)
        .bind(metadata)
        .execute(&self.pool)
        .await;
    }

    pub async fn resolve_scoped_salesperson_id(
        &self,
        tenant_id: Uuid,
        scope: &CrmAccessScope,
    ) -> Result<Option<Uuid>, DomainError> {
        if scope.is_manager {
            return Ok(None);
        }
        let actor_clean = scope.actor.trim();
        if actor_clean.is_empty() || actor_clean.eq_ignore_ascii_case("system") {
            return Ok(None);
        }
        let sp_id: Option<Uuid> = sqlx::query_scalar(
            r#"
            SELECT id FROM kudiba_core.crm_salespeople
            WHERE tenant_id = $1
              AND is_active = TRUE
              AND (
                  LOWER(COALESCE(user_id, '')) = LOWER($2)
                  OR LOWER(COALESCE(email, '')) = LOWER($2)
                  OR LOWER(name) = LOWER($2)
              )
            LIMIT 1
            "#,
        )
        .bind(tenant_id)
        .bind(actor_clean)
        .fetch_optional(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        Ok(sp_id)
    }

    pub async fn get_dashboard_scoped(
        &self,
        tenant_id: Uuid,
        scope: Option<&CrmAccessScope>,
    ) -> Result<CrmDashboardDto, DomainError> {
        let scoped_sp = match scope {
            Some(sc) => self.resolve_scoped_salesperson_id(tenant_id, sc).await?,
            None => None,
        };
        let scope_mode = if scoped_sp.is_some() {
            "PORTFOLIO".to_string()
        } else {
            "GLOBAL".to_string()
        };

        let total_contacts: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM kudiba_core.crm_contacts WHERE tenant_id = $1 AND ($2::uuid IS NULL OR salesperson_id = $2 OR salesperson_id IS NULL)",
        )
        .bind(tenant_id)
        .bind(scoped_sp)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        let qualified_leads: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM kudiba_core.crm_contacts WHERE tenant_id = $1 AND stage IN ('QUALIFIED', 'CONVERTED') AND ($2::uuid IS NULL OR salesperson_id = $2 OR salesperson_id IS NULL)",
        )
        .bind(tenant_id)
        .bind(scoped_sp)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        let opportunities = self.list_opportunities(tenant_id, None, scoped_sp).await?;
        let mut open_count = 0_i64;
        let mut open_pipeline = Decimal::ZERO;
        let mut weighted_pipeline = Decimal::ZERO;
        let mut won_count = 0_i64;
        let mut won_total = Decimal::ZERO;
        let mut lost_count = 0_i64;
        let mut total_commissions = Decimal::ZERO;
        let mut stalled_count = 0_i64;
        let mut won_cycle_days_sum = 0_i64;
        let mut won_cycle_count = 0_i64;
        let mut loss_by_code: HashMap<String, (i64, Decimal)> = HashMap::new();

        let stage_order = [
            "LEAD",
            "QUALIFIED",
            "PROPOSAL",
            "NEGOTIATION",
            "WON",
            "LOST",
        ];
        let mut stages: Vec<StageSummaryDto> = stage_order
            .iter()
            .map(|s| StageSummaryDto {
                stage: (*s).to_string(),
                count: 0,
                total_value: Decimal::ZERO,
                weighted_value: Decimal::ZERO,
            })
            .collect();

        for opp in &opportunities {
            if let Some(st) = stages.iter_mut().find(|s| s.stage == opp.stage) {
                st.count += 1;
                st.total_value += opp.expected_value;
                st.weighted_value += opp.weighted_value;
            }
            match opp.stage.as_str() {
                "WON" => {
                    won_count += 1;
                    won_total += opp.expected_value;
                    total_commissions += opp.commission_amount;
                    if let Some(closed_at) = opp.closed_at {
                        won_cycle_days_sum += (closed_at - opp.created_at).num_days().max(0);
                        won_cycle_count += 1;
                    }
                }
                "LOST" => {
                    lost_count += 1;
                    let code = opp
                        .lost_reason_code
                        .clone()
                        .unwrap_or_else(|| "OTHER".to_string());
                    let entry = loss_by_code.entry(code).or_insert((0, Decimal::ZERO));
                    entry.0 += 1;
                    entry.1 += opp.expected_value;
                }
                _ => {
                    open_count += 1;
                    open_pipeline += opp.expected_value;
                    weighted_pipeline += opp.weighted_value;
                    if opp.is_stalled {
                        stalled_count += 1;
                    }
                }
            }
        }

        let avg_sales_cycle_days = if won_cycle_count > 0 {
            (Decimal::from(won_cycle_days_sum) / Decimal::from(won_cycle_count))
                .round_dp_with_strategy(1, RoundingStrategy::MidpointAwayFromZero)
        } else {
            Decimal::ZERO
        };

        let mut loss_reasons: Vec<LossReasonSummaryDto> = loss_by_code
            .into_iter()
            .map(|(code, (count, total_value))| LossReasonSummaryDto {
                label: lost_reason_label(&code).to_string(),
                code,
                count,
                total_value,
            })
            .collect();
        loss_reasons.sort_by(|a, b| {
            b.count
                .cmp(&a.count)
                .then_with(|| b.total_value.cmp(&a.total_value))
        });

        let closed = won_count + lost_count;
        let conversion_rate_pct = if closed > 0 {
            (Decimal::from(won_count) * Decimal::from(100) / Decimal::from(closed))
                .round_dp_with_strategy(1, RoundingStrategy::MidpointAwayFromZero)
        } else {
            Decimal::ZERO
        };

        let pending_followups_count: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM kudiba_core.crm_activities WHERE tenant_id = $1 AND status = 'OPEN'",
        )
        .bind(tenant_id)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        let overdue_followups_count: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM kudiba_core.crm_activities WHERE tenant_id = $1 AND status = 'OPEN' AND due_at IS NOT NULL AND due_at < NOW()",
        )
        .bind(tenant_id)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        Ok(CrmDashboardDto {
            total_contacts,
            qualified_leads,
            open_opportunities_count: open_count,
            open_pipeline_value: open_pipeline,
            weighted_pipeline_value: weighted_pipeline,
            won_opportunities_count: won_count,
            won_value_total: won_total,
            lost_opportunities_count: lost_count,
            conversion_rate_pct,
            total_commissions_earned: total_commissions,
            pending_followups_count,
            overdue_followups_count,
            stalled_opportunities_count: stalled_count,
            avg_sales_cycle_days,
            scope_mode,
            loss_reasons,
            stages,
        })
    }

    pub async fn list_salespeople(
        &self,
        tenant_id: Uuid,
    ) -> Result<Vec<CrmSalespersonDto>, DomainError> {
        let rows = sqlx::query(
            r#"
            SELECT s.id, s.name, s.user_id, s.email, s.phone, s.commission_rate_pct, s.monthly_target,
                   s.is_active, s.created_at,
                   COUNT(o.id) FILTER (WHERE o.stage = 'WON') AS won_deals_count,
                   COALESCE(SUM(o.expected_value) FILTER (WHERE o.stage = 'WON'), 0) AS won_value_total,
                   COALESCE(SUM(o.commission_amount) FILTER (WHERE o.stage = 'WON'), 0) AS commission_earned_total,
                   COALESCE(SUM(o.expected_value) FILTER (WHERE o.stage NOT IN ('WON', 'LOST')), 0) AS open_pipeline_value
            FROM kudiba_core.crm_salespeople s
            LEFT JOIN kudiba_core.crm_opportunities o
                ON o.salesperson_id = s.id AND o.tenant_id = s.tenant_id
            WHERE s.tenant_id = $1
            GROUP BY s.id
            ORDER BY won_value_total DESC, s.name ASC
            "#,
        )
        .bind(tenant_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        Ok(rows
            .into_iter()
            .map(|r| CrmSalespersonDto {
                id: r.get("id"),
                name: r.get("name"),
                user_id: r.try_get("user_id").ok().flatten(),
                email: r.get("email"),
                phone: r.get("phone"),
                commission_rate_pct: r.get("commission_rate_pct"),
                monthly_target: r.get("monthly_target"),
                is_active: r.get("is_active"),
                won_deals_count: r.get("won_deals_count"),
                won_value_total: r.get("won_value_total"),
                commission_earned_total: r.get("commission_earned_total"),
                open_pipeline_value: r.get("open_pipeline_value"),
                created_at: r.get("created_at"),
            })
            .collect())
    }

    pub async fn create_salesperson(
        &self,
        tenant_id: Uuid,
        req: CreateSalespersonRequest,
    ) -> Result<CrmSalespersonDto, DomainError> {
        if req.name.trim().is_empty() {
            return Err(DomainError::invalid("O nome do vendedor é obrigatório."));
        }
        let commission_rate = req.commission_rate_pct.unwrap_or_else(|| Decimal::from(5));
        if commission_rate < Decimal::ZERO || commission_rate > Decimal::from(100) {
            return Err(DomainError::invalid(
                "A taxa de comissão deve estar entre 0% e 100%.",
            ));
        }
        let target = req
            .monthly_target
            .unwrap_or(Decimal::ZERO)
            .max(Decimal::ZERO);
        let id = Uuid::new_v4();

        let created_at: DateTime<Utc> = sqlx::query_scalar(
            r#"
            INSERT INTO kudiba_core.crm_salespeople (
                id, tenant_id, name, user_id, email, phone, commission_rate_pct, monthly_target
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            RETURNING created_at
            "#,
        )
        .bind(id)
        .bind(tenant_id)
        .bind(req.name.trim())
        .bind(req.user_id.as_deref())
        .bind(req.email.as_deref())
        .bind(req.phone.as_deref())
        .bind(commission_rate)
        .bind(target)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        Ok(CrmSalespersonDto {
            id,
            name: req.name.trim().to_string(),
            user_id: req.user_id,
            email: req.email,
            phone: req.phone,
            commission_rate_pct: commission_rate,
            monthly_target: target,
            is_active: true,
            won_deals_count: 0,
            won_value_total: Decimal::ZERO,
            commission_earned_total: Decimal::ZERO,
            open_pipeline_value: Decimal::ZERO,
            created_at,
        })
    }

    pub async fn update_salesperson(
        &self,
        tenant_id: Uuid,
        salesperson_id: Uuid,
        req: UpdateSalespersonRequest,
    ) -> Result<(), DomainError> {
        let affected = sqlx::query(
            r#"
            UPDATE kudiba_core.crm_salespeople
            SET name = COALESCE($1, name),
                user_id = COALESCE($2, user_id),
                email = COALESCE($3, email),
                phone = COALESCE($4, phone),
                commission_rate_pct = COALESCE($5, commission_rate_pct),
                monthly_target = COALESCE($6, monthly_target),
                is_active = COALESCE($7, is_active),
                updated_at = NOW()
            WHERE tenant_id = $8 AND id = $9
            "#,
        )
        .bind(req.name.as_deref())
        .bind(req.user_id.as_deref())
        .bind(req.email.as_deref())
        .bind(req.phone.as_deref())
        .bind(req.commission_rate_pct)
        .bind(req.monthly_target)
        .bind(req.is_active)
        .bind(tenant_id)
        .bind(salesperson_id)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?
        .rows_affected();

        if affected == 0 {
            return Err(DomainError::invalid("Vendedor não encontrado."));
        }
        Ok(())
    }

    pub async fn list_contacts(
        &self,
        tenant_id: Uuid,
        stage: Option<&str>,
        relationship_type: Option<&str>,
    ) -> Result<Vec<CrmContactDto>, DomainError> {
        self.list_contacts_scoped(tenant_id, stage, relationship_type, None)
            .await
    }

    pub async fn list_contacts_scoped(
        &self,
        tenant_id: Uuid,
        stage: Option<&str>,
        relationship_type: Option<&str>,
        scope: Option<&CrmAccessScope>,
    ) -> Result<Vec<CrmContactDto>, DomainError> {
        self.list_contacts_scoped_page(
            tenant_id,
            stage,
            relationship_type,
            scope,
            Some(500),
            Some(0),
        )
        .await
    }

    pub async fn list_contacts_scoped_page(
        &self,
        tenant_id: Uuid,
        stage: Option<&str>,
        relationship_type: Option<&str>,
        scope: Option<&CrmAccessScope>,
        limit: Option<i64>,
        offset: Option<i64>,
    ) -> Result<Vec<CrmContactDto>, DomainError> {
        let (limit, offset) = Self::page_bounds(limit, offset, 100);
        let scoped_sp = match scope {
            Some(sc) => self.resolve_scoped_salesperson_id(tenant_id, sc).await?,
            None => None,
        };
        let rel_filter = relationship_type
            .map(str::trim)
            .filter(|v| !v.is_empty() && !v.eq_ignore_ascii_case("ALL"))
            .map(str::to_uppercase);

        let rows = sqlx::query(
            r#"
            SELECT c.id, c.contact_code, c.full_name, c.company_name, c.job_title, c.nif, c.email, c.phone,
                   c.address, c.city, c.source, c.stage,
                   COALESCE(c.relationship_type, 'CUSTOMER') AS relationship_type,
                   c.external_entity_id, c.account_id, a.name AS account_name,
                   c.role_in_account, COALESCE(c.is_primary, FALSE) AS is_primary,
                   c.salesperson_id, s.name AS salesperson_name, c.campaign_id,
                   COALESCE(c.tags, '{}') AS tags,
                   COALESCE(c.lead_score, 0) AS lead_score,
                   COALESCE(c.consent_email, FALSE) AS consent_email,
                   COALESCE(c.consent_whatsapp, FALSE) AS consent_whatsapp,
                   COALESCE(c.consent_phone, FALSE) AS consent_phone,
                   c.consent_legal_basis, c.consent_source, c.consent_updated_at, c.anonymized_at,
                   c.notes, c.created_by, c.created_at
            FROM kudiba_core.crm_contacts c
            LEFT JOIN kudiba_core.crm_salespeople s ON s.id = c.salesperson_id
            LEFT JOIN kudiba_core.crm_accounts a ON a.id = c.account_id
            WHERE c.tenant_id = $1
              AND ($2::text IS NULL OR c.stage = $2)
              AND (
                  $3::text IS NULL
                  OR ($3 = 'CUSTOMER' AND COALESCE(c.relationship_type, 'CUSTOMER') IN ('CUSTOMER', 'BOTH'))
                  OR ($3 = 'SUPPLIER' AND COALESCE(c.relationship_type, 'CUSTOMER') IN ('SUPPLIER', 'BOTH'))
                  OR ($3 NOT IN ('CUSTOMER', 'SUPPLIER') AND COALESCE(c.relationship_type, 'CUSTOMER') = $3)
              )
              AND ($4::uuid IS NULL OR c.salesperson_id = $4 OR c.salesperson_id IS NULL)
            ORDER BY c.created_at DESC
            LIMIT $5 OFFSET $6
            "#,
        )
        .bind(tenant_id)
        .bind(stage.filter(|v| !v.trim().is_empty() && *v != "ALL"))
        .bind(rel_filter.as_deref())
        .bind(scoped_sp)
        .bind(limit)
        .bind(offset)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        Ok(rows
            .into_iter()
            .map(|r| CrmContactDto {
                id: r.get("id"),
                contact_code: r.get("contact_code"),
                full_name: r.get("full_name"),
                company_name: r.get("company_name"),
                job_title: r.try_get("job_title").ok().flatten(),
                nif: r.get("nif"),
                email: r.get("email"),
                phone: r.get("phone"),
                address: r.get("address"),
                city: r.get("city"),
                source: r.get("source"),
                stage: r.get("stage"),
                relationship_type: r.get("relationship_type"),
                external_entity_id: r.get("external_entity_id"),
                account_id: r.try_get("account_id").ok().flatten(),
                account_name: r.try_get("account_name").ok().flatten(),
                role_in_account: r.try_get("role_in_account").ok().flatten(),
                is_primary: r.try_get("is_primary").unwrap_or(false),
                salesperson_id: r.get("salesperson_id"),
                salesperson_name: r.get("salesperson_name"),
                campaign_id: r.try_get("campaign_id").ok().flatten(),
                tags: r.try_get("tags").unwrap_or_default(),
                lead_score: r.try_get("lead_score").unwrap_or(0),
                consent_email: r.try_get("consent_email").unwrap_or(false),
                consent_whatsapp: r.try_get("consent_whatsapp").unwrap_or(false),
                consent_phone: r.try_get("consent_phone").unwrap_or(false),
                consent_legal_basis: r.try_get("consent_legal_basis").ok().flatten(),
                consent_source: r.try_get("consent_source").ok().flatten(),
                consent_updated_at: r.try_get("consent_updated_at").ok().flatten(),
                anonymized_at: r.try_get("anonymized_at").ok().flatten(),
                notes: r.get("notes"),
                created_by: r.get("created_by"),
                created_at: r.get("created_at"),
            })
            .collect())
    }

    pub async fn create_contact(
        &self,
        tenant_id: Uuid,
        actor: &str,
        req: CreateCrmContactRequest,
    ) -> Result<CrmContactDto, DomainError> {
        self.validate_campaign(tenant_id, req.campaign_id).await?;
        if req.full_name.trim().is_empty() {
            return Err(DomainError::invalid("O nome do contacto é obrigatório."));
        }
        let stage = req
            .stage
            .unwrap_or_else(|| "NEW".to_string())
            .trim()
            .to_uppercase();
        if !matches!(
            stage.as_str(),
            "NEW" | "CONTACTED" | "QUALIFIED" | "CONVERTED" | "DISQUALIFIED"
        ) {
            return Err(DomainError::invalid("Estado de lead/contacto inválido."));
        }
        let relationship_type =
            normalize_relationship_type(req.relationship_type.as_deref(), "CUSTOMER")?;
        let source = req
            .source
            .unwrap_or_else(|| "DIRECT".to_string())
            .trim()
            .to_uppercase();
        let role_in_account = normalize_role_in_account(req.role_in_account.as_deref())?;
        let is_primary = req.is_primary.unwrap_or(false);
        let tags = normalize_tags(req.tags.as_deref());
        let lead_score = req
            .lead_score
            .unwrap_or_else(|| {
                compute_lead_score(
                    &stage,
                    normalize_nif_key(req.nif.as_deref()).is_some(),
                    non_empty_trimmed(req.email.as_deref()).is_some(),
                    non_empty_trimmed(req.phone.as_deref()).is_some(),
                    0,
                    Decimal::ZERO,
                    0,
                )
            })
            .clamp(0, 100);
        let code = self.next_code(tenant_id, "crm_contacts", "LED").await?;
        let id = Uuid::new_v4();

        let created_at: DateTime<Utc> = sqlx::query_scalar(
            r#"
            INSERT INTO kudiba_core.crm_contacts (
                id, tenant_id, contact_code, full_name, company_name, job_title, nif, email, phone,
                address, city, source, stage, relationship_type, external_entity_id,
                account_id, role_in_account, is_primary,
                salesperson_id, tags, lead_score, notes, created_by, campaign_id
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24)
            RETURNING created_at
            "#,
        )
        .bind(id)
        .bind(tenant_id)
        .bind(&code)
        .bind(req.full_name.trim())
        .bind(req.company_name.as_deref())
        .bind(req.job_title.as_deref())
        .bind(req.nif.as_deref())
        .bind(req.email.as_deref())
        .bind(req.phone.as_deref())
        .bind(req.address.as_deref())
        .bind(req.city.as_deref())
        .bind(&source)
        .bind(&stage)
        .bind(&relationship_type)
        .bind(req.external_entity_id)
        .bind(req.account_id)
        .bind(role_in_account.as_deref())
        .bind(is_primary)
        .bind(req.salesperson_id)
        .bind(&tags)
        .bind(lead_score)
        .bind(req.notes.as_deref())
        .bind(actor)
        .bind(req.campaign_id)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        self.record_audit(
            tenant_id,
            "CONTACT",
            id,
            "CREATED",
            actor,
            &format!("Contacto {} criado ({})", code, req.full_name.trim()),
            serde_json::json!({ "stage": stage, "relationship_type": relationship_type }),
        )
        .await;

        let salesperson_name: Option<String> = if let Some(sp_id) = req.salesperson_id {
            sqlx::query_scalar(
                "SELECT name FROM kudiba_core.crm_salespeople WHERE tenant_id = $1 AND id = $2",
            )
            .bind(tenant_id)
            .bind(sp_id)
            .fetch_optional(&self.pool)
            .await
            .unwrap_or(None)
        } else {
            None
        };

        let account_name: Option<String> = if let Some(acc_id) = req.account_id {
            sqlx::query_scalar(
                "SELECT name FROM kudiba_core.crm_accounts WHERE tenant_id = $1 AND id = $2",
            )
            .bind(tenant_id)
            .bind(acc_id)
            .fetch_optional(&self.pool)
            .await
            .unwrap_or(None)
        } else {
            None
        };

        Ok(CrmContactDto {
            id,
            contact_code: code,
            full_name: req.full_name.trim().to_string(),
            company_name: req.company_name,
            job_title: req.job_title,
            nif: req.nif,
            email: req.email,
            phone: req.phone,
            address: req.address,
            city: req.city,
            source,
            stage,
            relationship_type,
            external_entity_id: req.external_entity_id,
            account_id: req.account_id,
            account_name,
            role_in_account,
            is_primary,
            salesperson_id: req.salesperson_id,
            salesperson_name,
            campaign_id: req.campaign_id,
            tags,
            lead_score,
            consent_email: false,
            consent_whatsapp: false,
            consent_phone: false,
            consent_legal_basis: None,
            consent_source: None,
            consent_updated_at: None,
            anonymized_at: None,
            notes: req.notes,
            created_by: Some(actor.to_string()),
            created_at,
        })
    }

    pub async fn update_contact(
        &self,
        tenant_id: Uuid,
        contact_id: Uuid,
        req: UpdateCrmContactRequest,
    ) -> Result<(), DomainError> {
        self.validate_campaign(tenant_id, req.campaign_id).await?;
        let stage = req.stage.as_deref().map(|s| s.trim().to_uppercase());
        if let Some(ref st) = stage {
            if !matches!(
                st.as_str(),
                "NEW" | "CONTACTED" | "QUALIFIED" | "CONVERTED" | "DISQUALIFIED"
            ) {
                return Err(DomainError::invalid("Estado de lead/contacto inválido."));
            }
        }
        let relationship_type = match req.relationship_type.as_deref() {
            Some(raw) => Some(normalize_relationship_type(Some(raw), "CUSTOMER")?),
            None => None,
        };
        let role_in_account = normalize_role_in_account(req.role_in_account.as_deref())?;
        let tags = req.tags.as_deref().map(|t| normalize_tags(Some(t)));
        let affected = sqlx::query(
            r#"
            UPDATE kudiba_core.crm_contacts
            SET full_name = COALESCE($1, full_name),
                company_name = COALESCE($2, company_name),
                job_title = COALESCE($3, job_title),
                nif = COALESCE($4, nif),
                email = COALESCE($5, email),
                phone = COALESCE($6, phone),
                address = COALESCE($7, address),
                city = COALESCE($8, city),
                source = COALESCE($9, source),
                stage = COALESCE($10, stage),
                relationship_type = COALESCE($11, relationship_type),
                external_entity_id = COALESCE($12, external_entity_id),
                account_id = COALESCE($13, account_id),
                role_in_account = COALESCE($14, role_in_account),
                is_primary = COALESCE($15, is_primary),
                salesperson_id = COALESCE($16, salesperson_id),
                tags = COALESCE($17, tags),
                lead_score = COALESCE($18, lead_score),
                notes = COALESCE($19, notes),
                campaign_id = COALESCE($20, campaign_id),
                updated_at = NOW()
            WHERE tenant_id = $21 AND id = $22
            "#,
        )
        .bind(req.full_name.as_deref())
        .bind(req.company_name.as_deref())
        .bind(req.job_title.as_deref())
        .bind(req.nif.as_deref())
        .bind(req.email.as_deref())
        .bind(req.phone.as_deref())
        .bind(req.address.as_deref())
        .bind(req.city.as_deref())
        .bind(req.source.as_deref().map(|s| s.to_uppercase()))
        .bind(stage.as_deref())
        .bind(relationship_type.as_deref())
        .bind(req.external_entity_id)
        .bind(req.account_id)
        .bind(role_in_account.as_deref())
        .bind(req.is_primary)
        .bind(req.salesperson_id)
        .bind(tags)
        .bind(req.lead_score.map(|s| s.clamp(0, 100)))
        .bind(req.notes.as_deref())
        .bind(req.campaign_id)
        .bind(tenant_id)
        .bind(contact_id)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?
        .rows_affected();

        if affected == 0 {
            return Err(DomainError::invalid("Contacto não encontrado."));
        }
        Ok(())
    }

    pub async fn list_invoicing_customers(
        &self,
        tenant_id: Uuid,
    ) -> Result<Vec<InvoicingCustomerSummaryDto>, DomainError> {
        let invoice_rows = sqlx::query(
            r#"
            SELECT customer_name, customer_nif, customer_address, customer_city,
                   document_type, gross_total, issued_at
            FROM kudiba_core.invoices
            WHERE tenant_id = $1
              AND document_type IN ('FT', 'FR', 'NC', 'ND')
            ORDER BY issued_at DESC
            "#,
        )
        .bind(tenant_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        let existing_contacts = self.list_contacts(tenant_id, None, None).await?;

        struct Acc {
            customer_name: String,
            customer_nif: Option<String>,
            customer_address: Option<String>,
            customer_city: Option<String>,
            invoices_count: i64,
            total_billed: Decimal,
            last_invoice_at: Option<DateTime<Utc>>,
        }

        let mut grouped: HashMap<String, Acc> = HashMap::new();

        for row in invoice_rows {
            let raw_name: String = row.get("customer_name");
            let trimmed_name = raw_name.trim().to_string();
            let raw_nif: String = row.get("customer_nif");
            let norm_nif = normalize_nif_key(Some(&raw_nif));
            let norm_name = normalize_name_key(&trimmed_name);

            if norm_nif.is_none() && (norm_name.is_empty() || norm_name == "consumidor final") {
                continue;
            }

            let key = match &norm_nif {
                Some(nif) => format!("nif:{nif}"),
                None => format!("name:{norm_name}"),
            };

            let doc_type: String = row.get("document_type");
            let gross_total: Decimal = row.get("gross_total");
            let signed_gross = if doc_type == "NC" {
                -gross_total
            } else {
                gross_total
            };
            let issued_at: DateTime<Utc> = row.get("issued_at");
            let addr: Option<String> = row.get("customer_address");
            let city: Option<String> = row.get("customer_city");

            let entry = grouped.entry(key).or_insert_with(|| Acc {
                customer_name: if trimmed_name.is_empty() {
                    norm_nif.clone().unwrap_or_else(|| "Cliente".to_string())
                } else {
                    trimmed_name.clone()
                },
                customer_nif: norm_nif.clone(),
                customer_address: non_empty_trimmed(addr.as_deref()),
                customer_city: non_empty_trimmed(city.as_deref()),
                invoices_count: 0,
                total_billed: Decimal::ZERO,
                last_invoice_at: None,
            });

            entry.invoices_count += 1;
            entry.total_billed += signed_gross;
            if entry
                .last_invoice_at
                .map(|prev| issued_at > prev)
                .unwrap_or(true)
            {
                entry.last_invoice_at = Some(issued_at);
            }
            if entry.customer_address.is_none() {
                entry.customer_address = non_empty_trimmed(addr.as_deref());
            }
            if entry.customer_city.is_none() {
                entry.customer_city = non_empty_trimmed(city.as_deref());
            }
        }

        let mut results: Vec<InvoicingCustomerSummaryDto> = grouped
            .into_values()
            .map(|acc| {
                let name_key = normalize_name_key(&acc.customer_name);
                let matched = existing_contacts.iter().find(|c| {
                    if let (Some(an), Some(cn)) = (
                        acc.customer_nif.as_deref(),
                        normalize_nif_key(c.nif.as_deref()).as_deref(),
                    ) {
                        if an == cn {
                            return true;
                        }
                    }
                    let c_full = normalize_name_key(&c.full_name);
                    let c_comp = c
                        .company_name
                        .as_deref()
                        .map(normalize_name_key)
                        .unwrap_or_default();
                    c_full == name_key || (!c_comp.is_empty() && c_comp == name_key)
                });

                InvoicingCustomerSummaryDto {
                    customer_name: acc.customer_name,
                    customer_nif: acc.customer_nif,
                    customer_address: acc.customer_address,
                    customer_city: acc.customer_city,
                    invoices_count: acc.invoices_count,
                    total_billed: acc.total_billed.round_dp(2),
                    last_invoice_at: acc.last_invoice_at,
                    crm_contact_id: matched.map(|c| c.id),
                    crm_stage: matched.map(|c| c.stage.clone()),
                    crm_relationship_type: matched.map(|c| c.relationship_type.clone()),
                }
            })
            .collect();

        results.sort_by(|a, b| {
            b.total_billed
                .cmp(&a.total_billed)
                .then_with(|| a.customer_name.cmp(&b.customer_name))
        });

        Ok(results)
    }

    pub async fn sync_contacts(
        &self,
        tenant_id: Uuid,
        actor: &str,
        req: SyncCrmContactsRequest,
    ) -> Result<SyncCrmContactsResultDto, DomainError> {
        let mut existing = self.list_contacts(tenant_id, None, None).await?;
        let mut created_count = 0_usize;
        let mut updated_count = 0_usize;
        let mut skipped_count = 0_usize;
        let mut touched: Vec<CrmContactDto> = Vec::new();

        let existing_total: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM kudiba_core.crm_contacts WHERE tenant_id = $1",
        )
        .bind(tenant_id)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;
        let mut seq = existing_total;
        let year = Utc::now().year();

        for item in req.items {
            let full_name = item.full_name.trim().to_string();
            if full_name.is_empty() {
                skipped_count += 1;
                continue;
            }

            let company_name = non_empty_trimmed(item.company_name.as_deref());
            let nif = normalize_nif_key(item.nif.as_deref());
            let email = non_empty_trimmed(item.email.as_deref());
            let phone = non_empty_trimmed(item.phone.as_deref());
            let address = non_empty_trimmed(item.address.as_deref());
            let city = non_empty_trimmed(item.city.as_deref());
            let notes = non_empty_trimmed(item.notes.as_deref());
            let incoming_rel =
                normalize_relationship_type(item.relationship_type.as_deref(), "CUSTOMER")?;
            let incoming_stage = match item
                .stage
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                Some(raw) => {
                    let st = raw.to_uppercase();
                    if !matches!(
                        st.as_str(),
                        "NEW" | "CONTACTED" | "QUALIFIED" | "CONVERTED" | "DISQUALIFIED"
                    ) {
                        return Err(DomainError::invalid("Estado de lead/contacto inválido."));
                    }
                    Some(st)
                }
                None => None,
            };
            let source = item
                .source
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("INVOICING")
                .to_uppercase();

            let key_name = normalize_name_key(company_name.as_deref().unwrap_or(&full_name));

            let matched_idx = existing.iter().position(|c| {
                if let (Some(a), Some(b)) = (item.external_entity_id, c.external_entity_id) {
                    if a == b {
                        return true;
                    }
                }
                if let (Some(a), Some(b)) = (
                    nif.as_deref(),
                    normalize_nif_key(c.nif.as_deref()).as_deref(),
                ) {
                    if a == b {
                        return true;
                    }
                }
                let c_full = normalize_name_key(&c.full_name);
                let c_comp = c
                    .company_name
                    .as_deref()
                    .map(normalize_name_key)
                    .unwrap_or_default();
                c_full == key_name || (!c_comp.is_empty() && c_comp == key_name)
            });

            if let Some(idx) = matched_idx {
                let current = existing[idx].clone();
                let merged_rel =
                    merge_relationship_types(&current.relationship_type, &incoming_rel);
                let next_stage = match incoming_stage {
                    Some(st) if current.stage != "CONVERTED" || st == "CONVERTED" => st,
                    _ => current.stage.clone(),
                };
                let next_company = current.company_name.clone().or(company_name);
                let next_nif = current.nif.clone().or(nif);
                let next_email = current.email.clone().or(email);
                let next_phone = current.phone.clone().or(phone);
                let next_address = current.address.clone().or(address);
                let next_city = current.city.clone().or(city);
                let next_ext = current.external_entity_id.or(item.external_entity_id);
                let next_notes = current.notes.clone().or(notes);

                let changed = merged_rel != current.relationship_type
                    || next_stage != current.stage
                    || next_company != current.company_name
                    || next_nif != current.nif
                    || next_email != current.email
                    || next_phone != current.phone
                    || next_address != current.address
                    || next_city != current.city
                    || next_ext != current.external_entity_id
                    || next_notes != current.notes;

                if changed {
                    sqlx::query(
                        r#"
                        UPDATE kudiba_core.crm_contacts
                        SET company_name = $1,
                            nif = $2,
                            email = $3,
                            phone = $4,
                            address = $5,
                            city = $6,
                            stage = $7,
                            relationship_type = $8,
                            external_entity_id = $9,
                            notes = $10,
                            updated_at = NOW()
                        WHERE tenant_id = $11 AND id = $12
                        "#,
                    )
                    .bind(next_company.as_deref())
                    .bind(next_nif.as_deref())
                    .bind(next_email.as_deref())
                    .bind(next_phone.as_deref())
                    .bind(next_address.as_deref())
                    .bind(next_city.as_deref())
                    .bind(&next_stage)
                    .bind(&merged_rel)
                    .bind(next_ext)
                    .bind(next_notes.as_deref())
                    .bind(tenant_id)
                    .bind(current.id)
                    .execute(&self.pool)
                    .await
                    .map_err(|e| DomainError::Persistence(e.to_string()))?;

                    let updated = CrmContactDto {
                        company_name: next_company,
                        nif: next_nif,
                        email: next_email,
                        phone: next_phone,
                        address: next_address,
                        city: next_city,
                        stage: next_stage,
                        relationship_type: merged_rel,
                        external_entity_id: next_ext,
                        notes: next_notes,
                        ..current
                    };
                    existing[idx] = updated.clone();
                    touched.push(updated);
                    updated_count += 1;
                } else {
                    skipped_count += 1;
                }
            } else {
                let stage = incoming_stage.unwrap_or_else(|| "NEW".to_string());
                let id = Uuid::new_v4();
                let mut code;
                loop {
                    seq += 1;
                    code = format!("LED-{}-{:04}", year, seq);
                    let exists: bool = sqlx::query_scalar(
                        "SELECT EXISTS(SELECT 1 FROM kudiba_core.crm_contacts WHERE tenant_id = $1 AND contact_code = $2)",
                    )
                    .bind(tenant_id)
                    .bind(&code)
                    .fetch_one(&self.pool)
                    .await
                    .map_err(|e| DomainError::Persistence(e.to_string()))?;
                    if !exists {
                        break;
                    }
                }

                let created_at: DateTime<Utc> = sqlx::query_scalar(
                    r#"
                    INSERT INTO kudiba_core.crm_contacts (
                        id, tenant_id, contact_code, full_name, company_name, nif, email, phone,
                        address, city, source, stage, relationship_type, external_entity_id,
                        notes, created_by
                    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
                    RETURNING created_at
                    "#,
                )
                .bind(id)
                .bind(tenant_id)
                .bind(&code)
                .bind(&full_name)
                .bind(company_name.as_deref())
                .bind(nif.as_deref())
                .bind(email.as_deref())
                .bind(phone.as_deref())
                .bind(address.as_deref())
                .bind(city.as_deref())
                .bind(&source)
                .bind(&stage)
                .bind(&incoming_rel)
                .bind(item.external_entity_id)
                .bind(notes.as_deref())
                .bind(actor)
                .fetch_one(&self.pool)
                .await
                .map_err(|e| DomainError::Persistence(e.to_string()))?;

                let created = CrmContactDto {
                    id,
                    contact_code: code,
                    full_name,
                    company_name,
                    job_title: None,
                    nif,
                    email,
                    phone,
                    address,
                    city,
                    source,
                    stage,
                    relationship_type: incoming_rel,
                    external_entity_id: item.external_entity_id,
                    account_id: None,
                    account_name: None,
                    role_in_account: None,
                    is_primary: false,
                    salesperson_id: None,
                    salesperson_name: None,
                    campaign_id: None,
                    tags: Vec::new(),
                    lead_score: 0,
                    consent_email: false,
                    consent_whatsapp: false,
                    consent_phone: false,
                    consent_legal_basis: None,
                    consent_source: None,
                    consent_updated_at: None,
                    anonymized_at: None,
                    notes,
                    created_by: Some(actor.to_string()),
                    created_at,
                };
                existing.push(created.clone());
                touched.push(created);
                created_count += 1;
            }
        }

        Ok(SyncCrmContactsResultDto {
            created_count,
            updated_count,
            skipped_count,
            contacts: touched,
        })
    }

    pub async fn convert_contact_to_opportunity(
        &self,
        tenant_id: Uuid,
        contact_id: Uuid,
        actor: &str,
        req: ConvertContactToOpportunityRequest,
    ) -> Result<CrmOpportunityDto, DomainError> {
        let row = sqlx::query(
            r#"
            SELECT full_name, company_name, nif, address, city, salesperson_id, account_id, campaign_id
            FROM kudiba_core.crm_contacts
            WHERE tenant_id = $1 AND id = $2
            "#,
        )
        .bind(tenant_id)
        .bind(contact_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        let Some(c) = row else {
            return Err(DomainError::invalid("Lead/Contacto não encontrado."));
        };

        let full_name: String = c.get("full_name");
        let company_name: Option<String> = c.get("company_name");
        let nif: Option<String> = c.get("nif");
        let address: Option<String> = c.get("address");
        let city: Option<String> = c.get("city");
        let sp_id: Option<Uuid> = req.salesperson_id.or_else(|| c.get("salesperson_id"));
        let account_id: Option<Uuid> = c.try_get("account_id").ok().flatten();
        let campaign_id: Option<Uuid> = c.try_get("campaign_id").ok().flatten();

        let customer_name = company_name
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(full_name);
        let title = req
            .title
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| format!("Proposta Comercial — {}", customer_name));

        let opp = self
            .create_opportunity(
                tenant_id,
                actor,
                CreateCrmOpportunityRequest {
                    title,
                    account_id,
                    contact_id: Some(contact_id),
                    customer_name,
                    customer_nif: nif,
                    customer_address: address,
                    customer_city: city,
                    salesperson_id: sp_id,
                    campaign_id,
                    stage: Some("QUALIFIED".to_string()),
                    probability_pct: Some(40),
                    expected_value: req.expected_value,
                    currency: Some("AOA".to_string()),
                    expected_close_date: req.expected_close_date,
                    commission_rate_pct: None,
                    tags: None,
                    items: Vec::new(),
                    notes: req.notes,
                },
            )
            .await?;

        let _ = sqlx::query(
            "UPDATE kudiba_core.crm_contacts SET stage = 'CONVERTED', updated_at = NOW() WHERE tenant_id = $1 AND id = $2",
        )
        .bind(tenant_id)
        .bind(contact_id)
        .execute(&self.pool)
        .await;

        Ok(opp)
    }

    pub async fn list_opportunities_scoped(
        &self,
        tenant_id: Uuid,
        stage: Option<&str>,
        salesperson_id: Option<Uuid>,
        scope: Option<&CrmAccessScope>,
    ) -> Result<Vec<CrmOpportunityDto>, DomainError> {
        self.list_opportunities_scoped_page(
            tenant_id,
            stage,
            salesperson_id,
            scope,
            Some(500),
            Some(0),
        )
        .await
    }

    pub async fn list_opportunities_scoped_page(
        &self,
        tenant_id: Uuid,
        stage: Option<&str>,
        salesperson_id: Option<Uuid>,
        scope: Option<&CrmAccessScope>,
        limit: Option<i64>,
        offset: Option<i64>,
    ) -> Result<Vec<CrmOpportunityDto>, DomainError> {
        let scoped_sp = match scope {
            Some(sc) => self.resolve_scoped_salesperson_id(tenant_id, sc).await?,
            None => None,
        };
        let effective_sp = scoped_sp.or(salesperson_id);
        self.list_opportunities_page(tenant_id, stage, effective_sp, limit, offset)
            .await
    }

    pub async fn list_opportunities(
        &self,
        tenant_id: Uuid,
        stage: Option<&str>,
        salesperson_id: Option<Uuid>,
    ) -> Result<Vec<CrmOpportunityDto>, DomainError> {
        self.list_opportunities_page(tenant_id, stage, salesperson_id, Some(300), Some(0))
            .await
    }

    pub async fn list_opportunities_page(
        &self,
        tenant_id: Uuid,
        stage: Option<&str>,
        salesperson_id: Option<Uuid>,
        limit: Option<i64>,
        offset: Option<i64>,
    ) -> Result<Vec<CrmOpportunityDto>, DomainError> {
        let (limit, offset) = Self::page_bounds(limit, offset, 100);
        let rows = sqlx::query(
            r#"
            SELECT o.id, o.opportunity_code, o.title, o.account_id, o.contact_id, o.customer_name,
                   o.customer_nif, o.customer_address, o.customer_city, o.salesperson_id,
                   s.name AS salesperson_name, o.campaign_id, o.stage, o.probability_pct, o.expected_value,
                   o.currency, o.expected_close_date, o.commission_rate_pct, o.commission_amount,
                   o.proforma_id, o.proforma_number, o.invoice_id, o.invoice_number,
                   o.lost_reason_code, o.lost_reason,
                   COALESCE(o.stage_changed_at, o.created_at) AS stage_changed_at,
                   COALESCE(o.tags, '{}') AS tags,
                   o.items, o.notes, o.created_by, o.closed_at, o.created_at
            FROM kudiba_core.crm_opportunities o
            LEFT JOIN kudiba_core.crm_salespeople s ON s.id = o.salesperson_id
            WHERE o.tenant_id = $1
              AND ($2::text IS NULL OR o.stage = $2)
              AND ($3::uuid IS NULL OR o.salesperson_id = $3)
            ORDER BY o.created_at DESC
            LIMIT $4 OFFSET $5
            "#,
        )
        .bind(tenant_id)
        .bind(stage.filter(|v| !v.trim().is_empty() && *v != "ALL"))
        .bind(salesperson_id)
        .bind(limit)
        .bind(offset)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        Ok(rows.iter().map(Self::row_to_opportunity).collect())
    }

    pub async fn create_opportunity(
        &self,
        tenant_id: Uuid,
        actor: &str,
        req: CreateCrmOpportunityRequest,
    ) -> Result<CrmOpportunityDto, DomainError> {
        self.validate_campaign(tenant_id, req.campaign_id).await?;
        if req.title.trim().is_empty() {
            return Err(DomainError::invalid(
                "O título da oportunidade é obrigatório.",
            ));
        }
        if req.customer_name.trim().is_empty() {
            return Err(DomainError::invalid("O nome do cliente é obrigatório."));
        }
        let stage = req
            .stage
            .unwrap_or_else(|| "LEAD".to_string())
            .trim()
            .to_uppercase();
        if !matches!(
            stage.as_str(),
            "LEAD" | "QUALIFIED" | "PROPOSAL" | "NEGOTIATION" | "WON" | "LOST"
        ) {
            return Err(DomainError::invalid("Etapa de oportunidade inválida."));
        }
        let probability = req
            .probability_pct
            .unwrap_or_else(|| default_probability_for_stage(&stage))
            .clamp(0, 100);

        let (_, _, items_gross) = Self::compute_items_totals(&req.items);
        let expected_value = if items_gross > Decimal::ZERO {
            items_gross
        } else {
            req.expected_value
                .unwrap_or(Decimal::ZERO)
                .max(Decimal::ZERO)
        };
        let commission_rate = self
            .resolve_salesperson_commission(tenant_id, req.salesperson_id, req.commission_rate_pct)
            .await?;
        let commission_amount = if stage == "WON" {
            compute_commission_amount(expected_value, commission_rate)
        } else {
            Decimal::ZERO
        };

        let items_json = serde_json::to_value(&req.items)
            .map_err(|e| DomainError::invalid(format!("Linhas inválidas: {e}")))?;
        let currency = req
            .currency
            .unwrap_or_else(|| "AOA".to_string())
            .trim()
            .to_uppercase();
        let code = self
            .next_code(tenant_id, "crm_opportunities", "OPP")
            .await?;
        let id = Uuid::new_v4();
        let closed_at = if matches!(stage.as_str(), "WON" | "LOST") {
            Some(Utc::now())
        } else {
            None
        };

        let tags = normalize_tags(req.tags.as_deref());
        sqlx::query(
            r#"
            INSERT INTO kudiba_core.crm_opportunities (
                id, tenant_id, opportunity_code, title, account_id, contact_id, customer_name, customer_nif,
                customer_address, customer_city, salesperson_id, stage, probability_pct,
                expected_value, currency, expected_close_date, commission_rate_pct,
                commission_amount, stage_changed_at, tags, items, notes, created_by, closed_at, campaign_id
            ) VALUES (
                $1, $2, $3, $4, $5, $6, $7, $8,
                $9, $10, $11, $12, $13,
                $14, $15, $16, $17,
                $18, NOW(), $19, $20, $21, $22, $23, $24
            )
            "#,
        )
        .bind(id)
        .bind(tenant_id)
        .bind(&code)
        .bind(req.title.trim())
        .bind(req.account_id)
        .bind(req.contact_id)
        .bind(req.customer_name.trim())
        .bind(req.customer_nif.as_deref())
        .bind(req.customer_address.as_deref())
        .bind(req.customer_city.as_deref())
        .bind(req.salesperson_id)
        .bind(&stage)
        .bind(probability)
        .bind(expected_value)
        .bind(&currency)
        .bind(req.expected_close_date)
        .bind(commission_rate)
        .bind(commission_amount)
        .bind(&tags)
        .bind(items_json)
        .bind(req.notes.as_deref())
        .bind(actor)
        .bind(closed_at)
        .bind(req.campaign_id)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        self.record_stage_history(tenant_id, id, None, &stage, actor, None, None)
            .await;
        self.record_audit(
            tenant_id,
            "OPPORTUNITY",
            id,
            "CREATED",
            actor,
            &format!("Oportunidade {} criada ({})", code, req.title.trim()),
            serde_json::json!({ "stage": stage, "expected_value": expected_value }),
        )
        .await;

        self.get_opportunity(tenant_id, id).await
    }

    pub async fn get_opportunity(
        &self,
        tenant_id: Uuid,
        opp_id: Uuid,
    ) -> Result<CrmOpportunityDto, DomainError> {
        let row = sqlx::query(
            r#"
            SELECT o.id, o.opportunity_code, o.title, o.account_id, o.contact_id, o.customer_name,
                   o.customer_nif, o.customer_address, o.customer_city, o.salesperson_id,
                   s.name AS salesperson_name, o.campaign_id, o.stage, o.probability_pct, o.expected_value,
                   o.currency, o.expected_close_date, o.commission_rate_pct, o.commission_amount,
                   o.proforma_id, o.proforma_number, o.invoice_id, o.invoice_number,
                   o.lost_reason_code, o.lost_reason,
                   COALESCE(o.stage_changed_at, o.created_at) AS stage_changed_at,
                   COALESCE(o.tags, '{}') AS tags,
                   o.items, o.notes, o.created_by, o.closed_at, o.created_at
            FROM kudiba_core.crm_opportunities o
            LEFT JOIN kudiba_core.crm_salespeople s ON s.id = o.salesperson_id
            WHERE o.tenant_id = $1 AND o.id = $2
            "#,
        )
        .bind(tenant_id)
        .bind(opp_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        match row {
            Some(r) => Ok(Self::row_to_opportunity(&r)),
            None => Err(DomainError::invalid("Oportunidade não encontrada.")),
        }
    }

    pub async fn update_opportunity(
        &self,
        tenant_id: Uuid,
        opp_id: Uuid,
        req: UpdateCrmOpportunityRequest,
    ) -> Result<CrmOpportunityDto, DomainError> {
        self.validate_campaign(tenant_id, req.campaign_id).await?;
        let items_json = match req.items {
            Some(ref lines) => Some(
                serde_json::to_value(lines)
                    .map_err(|e| DomainError::invalid(format!("Linhas inválidas: {e}")))?,
            ),
            None => None,
        };
        let computed_value = req.items.as_ref().and_then(|lines| {
            let (_, _, gross) = Self::compute_items_totals(lines);
            if gross > Decimal::ZERO {
                Some(gross)
            } else {
                None
            }
        });
        let expected_value = computed_value.or(req.expected_value);
        let tags = req.tags.as_deref().map(|t| normalize_tags(Some(t)));

        let affected = sqlx::query(
            r#"
            UPDATE kudiba_core.crm_opportunities
            SET title = COALESCE($1, title),
                customer_name = COALESCE($2, customer_name),
                customer_nif = COALESCE($3, customer_nif),
                customer_address = COALESCE($4, customer_address),
                customer_city = COALESCE($5, customer_city),
                salesperson_id = COALESCE($6, salesperson_id),
                probability_pct = COALESCE($7, probability_pct),
                expected_value = COALESCE($8, expected_value),
                expected_close_date = COALESCE($9, expected_close_date),
                commission_rate_pct = COALESCE($10, commission_rate_pct),
                tags = COALESCE($11, tags),
                items = COALESCE($12, items),
                notes = COALESCE($13, notes),
                campaign_id = COALESCE($14, campaign_id),
                updated_at = NOW()
            WHERE tenant_id = $15 AND id = $16
            "#,
        )
        .bind(req.title.as_deref())
        .bind(req.customer_name.as_deref())
        .bind(req.customer_nif.as_deref())
        .bind(req.customer_address.as_deref())
        .bind(req.customer_city.as_deref())
        .bind(req.salesperson_id)
        .bind(req.probability_pct.map(|p| p.clamp(0, 100)))
        .bind(expected_value)
        .bind(req.expected_close_date)
        .bind(req.commission_rate_pct)
        .bind(tags)
        .bind(items_json)
        .bind(req.notes.as_deref())
        .bind(req.campaign_id)
        .bind(tenant_id)
        .bind(opp_id)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?
        .rows_affected();

        if affected == 0 {
            return Err(DomainError::invalid("Oportunidade não encontrada."));
        }
        self.get_opportunity(tenant_id, opp_id).await
    }

    pub async fn update_opportunity_stage(
        &self,
        tenant_id: Uuid,
        opp_id: Uuid,
        actor: &str,
        req: UpdateOpportunityStageRequest,
    ) -> Result<CrmOpportunityDto, DomainError> {
        let stage = req.stage.trim().to_uppercase();
        if !matches!(
            stage.as_str(),
            "LEAD" | "QUALIFIED" | "PROPOSAL" | "NEGOTIATION" | "WON" | "LOST"
        ) {
            return Err(DomainError::invalid("Etapa do funil inválida."));
        }

        let parsed_reason_code = normalize_lost_reason_code(req.lost_reason_code.as_deref())?;
        let cleaned_reason = non_empty_trimmed(req.lost_reason.as_deref());
        let final_reason_code = if stage == "LOST" {
            match (parsed_reason_code, cleaned_reason.as_ref()) {
                (Some(code), _) => Some(code),
                (None, Some(_)) => Some("OTHER".to_string()),
                (None, None) => {
                    return Err(DomainError::invalid(
                        "Indique o motivo de perda ao marcar a oportunidade como Perdida.",
                    ));
                }
            }
        } else {
            parsed_reason_code
        };

        let current = self.get_opportunity(tenant_id, opp_id).await?;
        let prob = req
            .probability_pct
            .unwrap_or_else(|| default_probability_for_stage(&stage))
            .clamp(0, 100);
        let commission_amount = if stage == "WON" {
            compute_commission_amount(current.expected_value, current.commission_rate_pct)
        } else if stage == "LOST" {
            Decimal::ZERO
        } else {
            current.commission_amount
        };
        let closed_at = if matches!(stage.as_str(), "WON" | "LOST") {
            Some(Utc::now())
        } else {
            None
        };
        let stage_changed = current.stage != stage;

        sqlx::query(
            r#"
            UPDATE kudiba_core.crm_opportunities
            SET stage = $1,
                probability_pct = $2,
                commission_amount = $3,
                lost_reason_code = COALESCE($4, lost_reason_code),
                lost_reason = COALESCE($5, lost_reason),
                stage_changed_at = CASE WHEN $6 THEN NOW() ELSE stage_changed_at END,
                closed_at = $7,
                updated_at = NOW()
            WHERE tenant_id = $8 AND id = $9
            "#,
        )
        .bind(&stage)
        .bind(prob)
        .bind(commission_amount)
        .bind(final_reason_code.as_deref())
        .bind(cleaned_reason.as_deref())
        .bind(stage_changed)
        .bind(closed_at)
        .bind(tenant_id)
        .bind(opp_id)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        if stage_changed {
            self.record_stage_history(
                tenant_id,
                opp_id,
                Some(&current.stage),
                &stage,
                actor,
                final_reason_code.as_deref(),
                cleaned_reason.as_deref(),
            )
            .await;
            self.record_audit(
                tenant_id,
                "OPPORTUNITY",
                opp_id,
                "STAGE_CHANGED",
                actor,
                &format!(
                    "Oportunidade {} movida: {} → {}",
                    current.opportunity_code, current.stage, stage
                ),
                serde_json::json!({
                    "from": current.stage,
                    "to": stage,
                    "lost_reason_code": final_reason_code,
                    "lost_reason": cleaned_reason
                }),
            )
            .await;
        }

        self.get_opportunity(tenant_id, opp_id).await
    }

    pub async fn get_opportunity_timeline(
        &self,
        tenant_id: Uuid,
        opp_id: Uuid,
    ) -> Result<CrmOpportunityTimelineDto, DomainError> {
        let opportunity = self.get_opportunity(tenant_id, opp_id).await?;
        let history_rows = sqlx::query(
            r#"
            SELECT id, opportunity_id, from_stage, to_stage, changed_by,
                   lost_reason_code, lost_reason, changed_at
            FROM kudiba_core.crm_opportunity_stage_history
            WHERE tenant_id = $1 AND opportunity_id = $2
            ORDER BY changed_at DESC
            LIMIT 100
            "#,
        )
        .bind(tenant_id)
        .bind(opp_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        let stage_history = history_rows
            .into_iter()
            .map(|r| CrmStageHistoryDto {
                id: r.get("id"),
                opportunity_id: r.get("opportunity_id"),
                from_stage: r.get("from_stage"),
                to_stage: r.get("to_stage"),
                changed_by: r.get("changed_by"),
                lost_reason_code: r.get("lost_reason_code"),
                lost_reason: r.get("lost_reason"),
                changed_at: r.get("changed_at"),
            })
            .collect();

        let activities = self.list_activities(tenant_id, Some(opp_id), None).await?;

        Ok(CrmOpportunityTimelineDto {
            opportunity,
            stage_history,
            activities,
        })
    }

    pub async fn get_contact_profile(
        &self,
        tenant_id: Uuid,
        contact_id: Uuid,
    ) -> Result<CrmContactProfileDto, DomainError> {
        let contacts = self.list_contacts(tenant_id, None, None).await?;
        let Some(contact) = contacts.into_iter().find(|c| c.id == contact_id) else {
            return Err(DomainError::invalid("Contacto não encontrado."));
        };

        let contact_nif = normalize_nif_key(contact.nif.as_deref());
        let contact_full = normalize_name_key(&contact.full_name);
        let contact_comp = contact
            .company_name
            .as_deref()
            .map(normalize_name_key)
            .unwrap_or_default();

        let inv_rows = sqlx::query(
            r#"
            SELECT id, document_number, document_type, customer_name, customer_nif, gross_total, issued_at
            FROM kudiba_core.invoices
            WHERE tenant_id = $1
              AND document_type IN ('FT', 'FR', 'NC', 'ND')
            ORDER BY issued_at DESC
            LIMIT 500
            "#,
        )
        .bind(tenant_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        let mut invoices: Vec<CrmContactInvoiceSummaryDto> = Vec::new();
        let mut total_billed = Decimal::ZERO;
        let mut last_invoice_at: Option<DateTime<Utc>> = None;

        for r in inv_rows {
            let r_nif = normalize_nif_key(Some(r.get::<String, _>("customer_nif").as_str()));
            let r_name = normalize_name_key(&r.get::<String, _>("customer_name"));
            let matched = match (&contact_nif, &r_nif) {
                (Some(a), Some(b)) if a == b => true,
                _ => {
                    (!contact_full.is_empty() && r_name == contact_full)
                        || (!contact_comp.is_empty() && r_name == contact_comp)
                }
            };
            if !matched {
                continue;
            }
            let doc_type: String = r.get("document_type");
            let gross_total: Decimal = r.get("gross_total");
            let issued_at: DateTime<Utc> = r.get("issued_at");
            total_billed += if doc_type == "NC" {
                -gross_total
            } else {
                gross_total
            };
            if last_invoice_at.map(|prev| issued_at > prev).unwrap_or(true) {
                last_invoice_at = Some(issued_at);
            }
            invoices.push(CrmContactInvoiceSummaryDto {
                id: r.get("id"),
                document_number: r.get("document_number"),
                document_type: doc_type,
                gross_total: gross_total.round_dp(2),
                issued_at,
            });
        }

        let pf_rows = sqlx::query(
            r#"
            SELECT id, document_number, status, customer_name, customer_nif, gross_total, created_at
            FROM kudiba_core.proformas
            WHERE tenant_id = $1
            ORDER BY created_at DESC
            LIMIT 250
            "#,
        )
        .bind(tenant_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        let mut proformas: Vec<CrmContactProformaSummaryDto> = Vec::new();
        for r in pf_rows {
            let r_nif = normalize_nif_key(r.get::<Option<String>, _>("customer_nif").as_deref());
            let r_name = normalize_name_key(&r.get::<String, _>("customer_name"));
            let matched = match (&contact_nif, &r_nif) {
                (Some(a), Some(b)) if a == b => true,
                _ => {
                    (!contact_full.is_empty() && r_name == contact_full)
                        || (!contact_comp.is_empty() && r_name == contact_comp)
                }
            };
            if matched {
                proformas.push(CrmContactProformaSummaryDto {
                    id: r.get("id"),
                    document_number: r.get("document_number"),
                    status: r.get("status"),
                    gross_total: r.get::<Decimal, _>("gross_total").round_dp(2),
                    created_at: r.get("created_at"),
                });
            }
        }

        let all_opps = self.list_opportunities(tenant_id, None, None).await?;
        let opportunities: Vec<CrmOpportunityDto> = all_opps
            .into_iter()
            .filter(|o| {
                if o.contact_id == Some(contact_id) {
                    return true;
                }
                let o_nif = normalize_nif_key(o.customer_nif.as_deref());
                let o_name = normalize_name_key(&o.customer_name);
                match (&contact_nif, &o_nif) {
                    (Some(a), Some(b)) if a == b => true,
                    _ => {
                        (!contact_full.is_empty() && o_name == contact_full)
                            || (!contact_comp.is_empty() && o_name == contact_comp)
                    }
                }
            })
            .collect();

        let all_activities = self.list_activities(tenant_id, None, None).await?;
        let opp_ids: Vec<Uuid> = opportunities.iter().map(|o| o.id).collect();
        let activities: Vec<CrmActivityDto> = all_activities
            .into_iter()
            .filter(|a| {
                a.contact_id == Some(contact_id)
                    || a.opportunity_id
                        .map(|oid| opp_ids.contains(&oid))
                        .unwrap_or(false)
            })
            .collect();

        let invoices_count = invoices.len() as i64;
        let computed_lead_score = compute_lead_score(
            &contact.stage,
            contact_nif.is_some(),
            non_empty_trimmed(contact.email.as_deref()).is_some(),
            non_empty_trimmed(contact.phone.as_deref()).is_some(),
            invoices_count,
            total_billed,
            activities.len() as i64,
        );

        Ok(CrmContactProfileDto {
            contact,
            computed_lead_score,
            invoices_count,
            total_billed: total_billed.round_dp(2),
            last_invoice_at,
            invoices,
            proformas,
            opportunities,
            activities,
        })
    }

    fn build_effective_lines(
        opp: &CrmOpportunityDto,
    ) -> Result<Vec<InvoiceLineInput>, DomainError> {
        if !opp.items.is_empty() {
            return Ok(opp.items.clone());
        }
        if opp.expected_value <= Decimal::ZERO {
            return Err(DomainError::invalid(
                "Defina pelo menos uma linha comercial ou um valor estimado superior a zero antes de converter.",
            ));
        }
        Ok(vec![InvoiceLineInput {
            product_code: opp.opportunity_code.clone(),
            description: opp.title.clone(),
            quantity: Decimal::ONE,
            unit_price: opp.expected_value,
            discount_amount: None,
            tax_rate: Decimal::from(14),
            tax_exemption_code: None,
            is_service: Some(true),
            service_type: Some("SG".to_string()),
            subject_to_withholding: None,
            withholding_rate: None,
        }])
    }

    pub async fn convert_to_proforma(
        &self,
        tenant_id: Uuid,
        opp_id: Uuid,
        actor: &str,
    ) -> Result<ConvertToProformaResultDto, DomainError> {
        let opp = self.get_opportunity(tenant_id, opp_id).await?;
        if let (Some(pid), Some(pnum)) = (opp.proforma_id, opp.proforma_number.clone()) {
            return Ok(ConvertToProformaResultDto {
                opportunity_id: opp.id,
                proforma_id: pid,
                proforma_number: pnum,
                gross_total: opp.expected_value,
            });
        }

        let lines = Self::build_effective_lines(&opp)?;
        let (net_total, tax_total, gross_total) = Self::compute_items_totals(&lines);
        let proforma_id = Uuid::new_v4();
        let proforma_number = format!(
            "FP-{}-{}",
            Utc::now().year(),
            proforma_id.simple().to_string()[..8].to_ascii_uppercase()
        );
        let lines_json = serde_json::to_value(&lines)
            .map_err(|e| DomainError::invalid(format!("Falha ao serializar linhas: {e}")))?;

        sqlx::query(
            r#"
            INSERT INTO kudiba_core.proformas (
                id, tenant_id, document_number, customer_name, customer_nif,
                customer_address, customer_city, customer_country, currency,
                lines, net_total, tax_total, gross_total, created_by
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'AO', $8, $9, $10, $11, $12, $13)
            "#,
        )
        .bind(proforma_id)
        .bind(tenant_id)
        .bind(&proforma_number)
        .bind(&opp.customer_name)
        .bind(opp.customer_nif.as_deref())
        .bind(opp.customer_address.as_deref())
        .bind(opp.customer_city.as_deref().or(Some("Luanda")))
        .bind(&opp.currency)
        .bind(lines_json)
        .bind(net_total)
        .bind(tax_total)
        .bind(gross_total)
        .bind(actor)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        let next_stage = if matches!(opp.stage.as_str(), "LEAD" | "QUALIFIED") {
            "PROPOSAL"
        } else {
            opp.stage.as_str()
        };
        let next_prob = if matches!(opp.stage.as_str(), "LEAD" | "QUALIFIED") {
            default_probability_for_stage("PROPOSAL")
        } else {
            opp.probability_pct
        };

        let stage_changed = next_stage != opp.stage;
        sqlx::query(
            r#"
            UPDATE kudiba_core.crm_opportunities
            SET proforma_id = $1,
                proforma_number = $2,
                expected_value = $3,
                stage = $4,
                probability_pct = $5,
                stage_changed_at = CASE WHEN $6 THEN NOW() ELSE stage_changed_at END,
                updated_at = NOW()
            WHERE tenant_id = $7 AND id = $8
            "#,
        )
        .bind(proforma_id)
        .bind(&proforma_number)
        .bind(gross_total)
        .bind(next_stage)
        .bind(next_prob)
        .bind(stage_changed)
        .bind(tenant_id)
        .bind(opp_id)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        if stage_changed {
            self.record_stage_history(
                tenant_id,
                opp_id,
                Some(&opp.stage),
                next_stage,
                actor,
                None,
                None,
            )
            .await;
        }

        let _ = sqlx::query(
            r#"
            INSERT INTO kudiba_core.crm_activities (
                id, tenant_id, contact_id, opportunity_id, activity_type, subject,
                description, status, completed_at, assigned_to, created_by
            ) VALUES (
                gen_random_uuid(), $1, $2, $3, 'PROPOSAL', $4, $5, 'DONE', NOW(), $6, $6
            )
            "#,
        )
        .bind(tenant_id)
        .bind(opp.contact_id)
        .bind(opp_id)
        .bind(format!(
            "Proforma {} gerada a partir do CRM",
            proforma_number
        ))
        .bind(format!("Valor bruto: {} {}", gross_total, opp.currency))
        .bind(actor)
        .execute(&self.pool)
        .await;

        Ok(ConvertToProformaResultDto {
            opportunity_id: opp_id,
            proforma_id,
            proforma_number,
            gross_total,
        })
    }

    async fn resolve_series_code(
        &self,
        tenant_id: Uuid,
        doc_type: &str,
        preferred: &str,
        fiscal_year: i32,
    ) -> Result<String, DomainError> {
        let exact: Option<String> = sqlx::query_scalar(
            "SELECT series_code FROM kudiba_core.series_fiscais \
             WHERE tenant_id = $1 AND document_type = $2 AND series_code = $3 AND fiscal_year = $4 AND is_active = TRUE \
             LIMIT 1",
        )
        .bind(tenant_id)
        .bind(doc_type)
        .bind(preferred)
        .bind(fiscal_year)
        .fetch_optional(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;
        if let Some(c) = exact {
            return Ok(c);
        }
        let fallback: Option<String> = sqlx::query_scalar(
            "SELECT series_code FROM kudiba_core.series_fiscais \
             WHERE tenant_id = $1 AND document_type = $2 AND fiscal_year = $3 AND is_active = TRUE \
             ORDER BY created_at ASC LIMIT 1",
        )
        .bind(tenant_id)
        .bind(doc_type)
        .bind(fiscal_year)
        .fetch_optional(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;
        Ok(fallback.unwrap_or_else(|| preferred.to_string()))
    }

    pub async fn convert_to_invoice(
        &self,
        tenant_id: Uuid,
        opp_id: Uuid,
        actor: &str,
        req: ConvertOpportunityToInvoiceRequest,
    ) -> Result<ConvertToInvoiceResultDto, DomainError> {
        let opp = self.get_opportunity(tenant_id, opp_id).await?;
        if let (Some(iid), Some(inum)) = (opp.invoice_id, opp.invoice_number.clone()) {
            return Ok(ConvertToInvoiceResultDto {
                opportunity_id: opp.id,
                invoice_id: iid,
                invoice_number: inum,
                gross_total: opp.expected_value,
                commission_amount: opp.commission_amount,
            });
        }

        let lines = Self::build_effective_lines(&opp)?;
        let doc_type = req
            .document_type
            .unwrap_or_else(|| "FT".to_string())
            .trim()
            .to_uppercase();
        if !matches!(doc_type.as_str(), "FT" | "FR") {
            return Err(DomainError::invalid(
                "A oportunidade só pode ser convertida em FT ou FR.",
            ));
        }

        let fiscal_year = Utc::now().year();
        let preferred_series = req
            .series_code
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "A".to_string());
        let series_code = self
            .resolve_series_code(tenant_id, &doc_type, &preferred_series, fiscal_year)
            .await?;

        let payment_methods = if req.payment_methods.is_empty() {
            vec!["TRANSFERENCIA".to_string()]
        } else {
            req.payment_methods
        };

        let issue_cmd = IssueInvoiceCommand {
            actor_user_id: Some(actor.to_string()),
            tenant_id,
            document_type: doc_type,
            series_code,
            fiscal_year,
            customer_name: opp.customer_name.clone(),
            customer_address: opp.customer_address.clone(),
            customer_city: opp
                .customer_city
                .clone()
                .or_else(|| Some("Luanda".to_string())),
            customer_country: Some("AO".to_string()),
            customer_nif: opp.customer_nif.clone(),
            source_document_number: opp
                .proforma_number
                .clone()
                .or_else(|| Some(opp.opportunity_code.clone())),
            payment_methods,
            payment_amounts: Vec::new(),
            withholding_total: None,
            apply_withholding: Some(req.apply_withholding),
            withholding_rate: if req.apply_withholding {
                req.withholding_rate.or_else(|| Some(Decimal::new(650, 2)))
            } else {
                None
            },
            stamp_duty_total: None,
            apply_stamp_duty: Some(false),
            stamp_duty_rate: None,
            currency: opp.currency.clone(),
            lines,
            is_contingency: false,
            key_version: "1".to_string(),
            transport: None,
            cash_session_id: None,
        };

        let issued = self.issue_invoice.execute(issue_cmd).await?;

        if let Some(proforma_id) = opp.proforma_id {
            let _ = sqlx::query(
                "UPDATE kudiba_core.proformas \
                 SET status = 'CONVERTED', converted_invoice_id = $1, updated_at = NOW() \
                 WHERE tenant_id = $2 AND id = $3 AND status != 'CONVERTED'",
            )
            .bind(issued.invoice_id)
            .bind(tenant_id)
            .bind(proforma_id)
            .execute(&self.pool)
            .await;
        }

        let commission_amount =
            compute_commission_amount(issued.net_total, opp.commission_rate_pct);

        sqlx::query(
            r#"
            UPDATE kudiba_core.crm_opportunities
            SET invoice_id = $1,
                invoice_number = $2,
                expected_value = $3,
                stage = 'WON',
                probability_pct = 100,
                commission_amount = $4,
                stage_changed_at = NOW(),
                closed_at = NOW(),
                updated_at = NOW()
            WHERE tenant_id = $5 AND id = $6
            "#,
        )
        .bind(issued.invoice_id)
        .bind(&issued.document_number)
        .bind(issued.gross_total)
        .bind(commission_amount)
        .bind(tenant_id)
        .bind(opp_id)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        if opp.stage != "WON" {
            self.record_stage_history(
                tenant_id,
                opp_id,
                Some(&opp.stage),
                "WON",
                actor,
                None,
                None,
            )
            .await;
        }

        let _ = sqlx::query(
            r#"
            INSERT INTO kudiba_core.crm_activities (
                id, tenant_id, contact_id, opportunity_id, activity_type, subject,
                description, status, completed_at, assigned_to, created_by
            ) VALUES (
                gen_random_uuid(), $1, $2, $3, 'PROPOSAL', $4, $5, 'DONE', NOW(), $6, $6
            )
            "#,
        )
        .bind(tenant_id)
        .bind(opp.contact_id)
        .bind(opp_id)
        .bind(format!(
            "Fatura {} emitida — Negócio Ganho",
            issued.document_number
        ))
        .bind(format!(
            "Faturado: {} {} | Comissão: {} {}",
            issued.gross_total, opp.currency, commission_amount, opp.currency
        ))
        .bind(actor)
        .execute(&self.pool)
        .await;

        Ok(ConvertToInvoiceResultDto {
            opportunity_id: opp_id,
            invoice_id: issued.invoice_id,
            invoice_number: issued.document_number,
            gross_total: issued.gross_total,
            commission_amount,
        })
    }

    pub async fn list_activities(
        &self,
        tenant_id: Uuid,
        opportunity_id: Option<Uuid>,
        status: Option<&str>,
    ) -> Result<Vec<CrmActivityDto>, DomainError> {
        self.list_activities_page(tenant_id, opportunity_id, status, Some(250), Some(0))
            .await
    }

    pub async fn list_activities_page(
        &self,
        tenant_id: Uuid,
        opportunity_id: Option<Uuid>,
        status: Option<&str>,
        limit: Option<i64>,
        offset: Option<i64>,
    ) -> Result<Vec<CrmActivityDto>, DomainError> {
        let (limit, offset) = Self::page_bounds(limit, offset, 100);
        let rows = sqlx::query(
            r#"
            SELECT a.id, a.contact_id, c.full_name AS contact_name, a.opportunity_id,
                   o.title AS opportunity_title, a.activity_type, a.subject, a.description,
                   a.due_at, a.completed_at, a.status, a.assigned_to, a.created_by, a.created_at
            FROM kudiba_core.crm_activities a
            LEFT JOIN kudiba_core.crm_contacts c ON c.id = a.contact_id
            LEFT JOIN kudiba_core.crm_opportunities o ON o.id = a.opportunity_id
            WHERE a.tenant_id = $1
              AND ($2::uuid IS NULL OR a.opportunity_id = $2)
              AND ($3::text IS NULL OR a.status = $3)
            ORDER BY
                CASE a.status WHEN 'OPEN' THEN 0 ELSE 1 END,
                a.due_at ASC NULLS LAST,
                a.created_at DESC
            LIMIT $4 OFFSET $5
            "#,
        )
        .bind(tenant_id)
        .bind(opportunity_id)
        .bind(status.filter(|v| !v.trim().is_empty() && *v != "ALL"))
        .bind(limit)
        .bind(offset)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        Ok(rows
            .into_iter()
            .map(|r| CrmActivityDto {
                id: r.get("id"),
                contact_id: r.get("contact_id"),
                contact_name: r.get("contact_name"),
                opportunity_id: r.get("opportunity_id"),
                opportunity_title: r.get("opportunity_title"),
                activity_type: r.get("activity_type"),
                subject: r.get("subject"),
                description: r.get("description"),
                due_at: r.get("due_at"),
                completed_at: r.get("completed_at"),
                status: r.get("status"),
                assigned_to: r.get("assigned_to"),
                created_by: r.get("created_by"),
                created_at: r.get("created_at"),
            })
            .collect())
    }

    pub async fn create_activity(
        &self,
        tenant_id: Uuid,
        actor: &str,
        req: CreateCrmActivityRequest,
    ) -> Result<CrmActivityDto, DomainError> {
        if req.subject.trim().is_empty() {
            return Err(DomainError::invalid(
                "O assunto da interação é obrigatório.",
            ));
        }
        let activity_type = req
            .activity_type
            .unwrap_or_else(|| "CALL".to_string())
            .trim()
            .to_uppercase();
        let id = Uuid::new_v4();

        let created_at: DateTime<Utc> = sqlx::query_scalar(
            r#"
            INSERT INTO kudiba_core.crm_activities (
                id, tenant_id, contact_id, opportunity_id, activity_type, subject,
                description, due_at, status, assigned_to, created_by
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'OPEN', $9, $10)
            RETURNING created_at
            "#,
        )
        .bind(id)
        .bind(tenant_id)
        .bind(req.contact_id)
        .bind(req.opportunity_id)
        .bind(&activity_type)
        .bind(req.subject.trim())
        .bind(req.description.as_deref())
        .bind(req.due_at)
        .bind(req.assigned_to.as_deref().or(Some(actor)))
        .bind(actor)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        Ok(CrmActivityDto {
            id,
            contact_id: req.contact_id,
            contact_name: None,
            opportunity_id: req.opportunity_id,
            opportunity_title: None,
            activity_type,
            subject: req.subject.trim().to_string(),
            description: req.description,
            due_at: req.due_at,
            completed_at: None,
            status: "OPEN".to_string(),
            assigned_to: req.assigned_to.or_else(|| Some(actor.to_string())),
            created_by: Some(actor.to_string()),
            created_at,
        })
    }

    pub async fn complete_activity(
        &self,
        tenant_id: Uuid,
        activity_id: Uuid,
    ) -> Result<(), DomainError> {
        let affected = sqlx::query(
            "UPDATE kudiba_core.crm_activities SET status = 'DONE', completed_at = NOW() WHERE tenant_id = $1 AND id = $2",
        )
        .bind(tenant_id)
        .bind(activity_id)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?
        .rows_affected();
        if affected == 0 {
            return Err(DomainError::invalid("Atividade não encontrada."));
        }
        Ok(())
    }

    pub async fn cancel_activity(
        &self,
        tenant_id: Uuid,
        activity_id: Uuid,
    ) -> Result<(), DomainError> {
        let affected = sqlx::query(
            "UPDATE kudiba_core.crm_activities SET status='CANCELLED' WHERE tenant_id=$1 AND id=$2 AND status='OPEN'",
        )
        .bind(tenant_id)
        .bind(activity_id)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?
        .rows_affected();
        if affected > 0 {
            return Ok(());
        }
        let exists: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM kudiba_core.crm_activities WHERE tenant_id=$1 AND id=$2)",
        )
        .bind(tenant_id)
        .bind(activity_id)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;
        if exists {
            Err(DomainError::invalid(
                "A interação já está concluída ou cancelada.",
            ))
        } else {
            Err(DomainError::NotFound(
                "Interação não encontrada.".to_string(),
            ))
        }
    }

    pub async fn list_accounts(
        &self,
        tenant_id: Uuid,
        relationship_type: Option<&str>,
        scope: Option<&CrmAccessScope>,
    ) -> Result<Vec<CrmAccountDto>, DomainError> {
        self.list_accounts_page(tenant_id, relationship_type, scope, Some(500), Some(0))
            .await
    }

    pub async fn list_accounts_page(
        &self,
        tenant_id: Uuid,
        relationship_type: Option<&str>,
        scope: Option<&CrmAccessScope>,
        limit: Option<i64>,
        offset: Option<i64>,
    ) -> Result<Vec<CrmAccountDto>, DomainError> {
        let (limit, offset) = Self::page_bounds(limit, offset, 100);
        let scoped_sp = match scope {
            Some(sc) => self.resolve_scoped_salesperson_id(tenant_id, sc).await?,
            None => None,
        };
        let rel_filter = relationship_type
            .map(str::trim)
            .filter(|v| !v.is_empty() && !v.eq_ignore_ascii_case("ALL"))
            .map(str::to_uppercase);

        let rows = sqlx::query(
            r#"
            SELECT a.id, a.account_code, a.name, a.trade_name, a.nif, a.relationship_type,
                   a.industry, a.company_size, a.credit_limit, a.email, a.phone, a.website,
                   a.address, a.city, a.owner_salesperson_id, s.name AS owner_salesperson_name,
                   a.external_entity_id, COALESCE(a.tags, '{}') AS tags, a.notes,
                   a.created_by, a.created_at,
                   (SELECT COUNT(*) FROM kudiba_core.crm_contacts c
                    WHERE c.tenant_id = a.tenant_id AND c.account_id = a.id) AS contacts_count,
                   (SELECT COUNT(*) FROM kudiba_core.crm_opportunities o
                    WHERE o.tenant_id = a.tenant_id
                      AND (o.account_id = a.id OR (a.nif IS NOT NULL AND UPPER(TRIM(COALESCE(o.customer_nif, ''))) = UPPER(TRIM(a.nif))))
                      AND o.stage NOT IN ('WON', 'LOST')) AS open_opportunities_count,
                   (SELECT COALESCE(SUM(o.expected_value), 0) FROM kudiba_core.crm_opportunities o
                    WHERE o.tenant_id = a.tenant_id
                      AND (o.account_id = a.id OR (a.nif IS NOT NULL AND UPPER(TRIM(COALESCE(o.customer_nif, ''))) = UPPER(TRIM(a.nif))))
                      AND o.stage NOT IN ('WON', 'LOST')) AS open_pipeline_value
            FROM kudiba_core.crm_accounts a
            LEFT JOIN kudiba_core.crm_salespeople s ON s.id = a.owner_salesperson_id
            WHERE a.tenant_id = $1
              AND (
                  $2::text IS NULL
                  OR ($2 = 'CUSTOMER' AND a.relationship_type IN ('CUSTOMER', 'BOTH'))
                  OR ($2 = 'SUPPLIER' AND a.relationship_type IN ('SUPPLIER', 'BOTH'))
                  OR ($2 NOT IN ('CUSTOMER', 'SUPPLIER') AND a.relationship_type = $2)
              )
              AND ($3::uuid IS NULL OR a.owner_salesperson_id = $3 OR a.owner_salesperson_id IS NULL)
            ORDER BY open_pipeline_value DESC, a.created_at DESC
            LIMIT $4 OFFSET $5
            "#,
        )
        .bind(tenant_id)
        .bind(rel_filter.as_deref())
        .bind(scoped_sp)
        .bind(limit)
        .bind(offset)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        Ok(rows
            .into_iter()
            .map(|r| CrmAccountDto {
                id: r.get("id"),
                account_code: r.get("account_code"),
                name: r.get("name"),
                trade_name: r.get("trade_name"),
                nif: r.get("nif"),
                relationship_type: r.get("relationship_type"),
                industry: r.get("industry"),
                company_size: r.get("company_size"),
                credit_limit: r.get("credit_limit"),
                email: r.get("email"),
                phone: r.get("phone"),
                website: r.get("website"),
                address: r.get("address"),
                city: r.get("city"),
                owner_salesperson_id: r.get("owner_salesperson_id"),
                owner_salesperson_name: r.get("owner_salesperson_name"),
                external_entity_id: r.get("external_entity_id"),
                tags: r.try_get("tags").unwrap_or_default(),
                notes: r.get("notes"),
                contacts_count: r.get("contacts_count"),
                open_opportunities_count: r.get("open_opportunities_count"),
                open_pipeline_value: r.get("open_pipeline_value"),
                created_by: r.get("created_by"),
                created_at: r.get("created_at"),
            })
            .collect())
    }

    pub async fn create_account(
        &self,
        tenant_id: Uuid,
        actor: &str,
        req: CreateCrmAccountRequest,
    ) -> Result<CrmAccountDto, DomainError> {
        let name = req.name.trim().to_string();
        if name.is_empty() {
            return Err(DomainError::invalid(
                "O nome da conta/empresa é obrigatório.",
            ));
        }
        let relationship_type =
            normalize_relationship_type(req.relationship_type.as_deref(), "CUSTOMER")?;
        let nif = normalize_nif_key(req.nif.as_deref());
        let credit_limit = req.credit_limit.unwrap_or(Decimal::ZERO).max(Decimal::ZERO);
        let tags = normalize_tags(req.tags.as_deref());
        let code = self.next_code(tenant_id, "crm_accounts", "ACC").await?;
        let id = Uuid::new_v4();

        let created_at: DateTime<Utc> = sqlx::query_scalar(
            r#"
            INSERT INTO kudiba_core.crm_accounts (
                id, tenant_id, account_code, name, trade_name, nif, relationship_type,
                industry, company_size, credit_limit, email, phone, website, address, city,
                owner_salesperson_id, external_entity_id, tags, notes, created_by
            ) VALUES (
                $1, $2, $3, $4, $5, $6, $7,
                $8, $9, $10, $11, $12, $13, $14, $15,
                $16, $17, $18, $19, $20
            )
            RETURNING created_at
            "#,
        )
        .bind(id)
        .bind(tenant_id)
        .bind(&code)
        .bind(&name)
        .bind(non_empty_trimmed(req.trade_name.as_deref()))
        .bind(nif.as_deref())
        .bind(&relationship_type)
        .bind(non_empty_trimmed(req.industry.as_deref()))
        .bind(non_empty_trimmed(req.company_size.as_deref()).map(|s| s.to_uppercase()))
        .bind(credit_limit)
        .bind(non_empty_trimmed(req.email.as_deref()))
        .bind(non_empty_trimmed(req.phone.as_deref()))
        .bind(non_empty_trimmed(req.website.as_deref()))
        .bind(non_empty_trimmed(req.address.as_deref()))
        .bind(non_empty_trimmed(req.city.as_deref()))
        .bind(req.owner_salesperson_id)
        .bind(req.external_entity_id)
        .bind(&tags)
        .bind(non_empty_trimmed(req.notes.as_deref()))
        .bind(actor)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| {
            let msg = e.to_string();
            if msg.contains("uq_crm_accounts_tenant_nif") {
                DomainError::invalid("Já existe uma conta registada com este NIF.")
            } else {
                DomainError::Persistence(msg)
            }
        })?;

        self.record_audit(
            tenant_id,
            "ACCOUNT",
            id,
            "CREATED",
            actor,
            &format!("Conta B2B {} criada ({})", code, name),
            serde_json::json!({ "nif": nif, "relationship_type": relationship_type }),
        )
        .await;

        Ok(CrmAccountDto {
            id,
            account_code: code,
            name,
            trade_name: non_empty_trimmed(req.trade_name.as_deref()),
            nif,
            relationship_type,
            industry: non_empty_trimmed(req.industry.as_deref()),
            company_size: non_empty_trimmed(req.company_size.as_deref()).map(|s| s.to_uppercase()),
            credit_limit,
            email: non_empty_trimmed(req.email.as_deref()),
            phone: non_empty_trimmed(req.phone.as_deref()),
            website: non_empty_trimmed(req.website.as_deref()),
            address: non_empty_trimmed(req.address.as_deref()),
            city: non_empty_trimmed(req.city.as_deref()),
            owner_salesperson_id: req.owner_salesperson_id,
            owner_salesperson_name: None,
            external_entity_id: req.external_entity_id,
            tags,
            notes: non_empty_trimmed(req.notes.as_deref()),
            contacts_count: 0,
            open_opportunities_count: 0,
            open_pipeline_value: Decimal::ZERO,
            created_by: Some(actor.to_string()),
            created_at,
        })
    }

    pub async fn update_account(
        &self,
        tenant_id: Uuid,
        account_id: Uuid,
        actor: &str,
        req: UpdateCrmAccountRequest,
    ) -> Result<(), DomainError> {
        let relationship_type = match req.relationship_type.as_deref() {
            Some(raw) => Some(normalize_relationship_type(Some(raw), "CUSTOMER")?),
            None => None,
        };
        let nif = req.nif.as_deref().and_then(|n| normalize_nif_key(Some(n)));
        let tags = req.tags.as_deref().map(|t| normalize_tags(Some(t)));

        let affected = sqlx::query(
            r#"
            UPDATE kudiba_core.crm_accounts
            SET name = COALESCE($1, name),
                trade_name = COALESCE($2, trade_name),
                nif = COALESCE($3, nif),
                relationship_type = COALESCE($4, relationship_type),
                industry = COALESCE($5, industry),
                company_size = COALESCE($6, company_size),
                credit_limit = COALESCE($7, credit_limit),
                email = COALESCE($8, email),
                phone = COALESCE($9, phone),
                website = COALESCE($10, website),
                address = COALESCE($11, address),
                city = COALESCE($12, city),
                owner_salesperson_id = COALESCE($13, owner_salesperson_id),
                tags = COALESCE($14, tags),
                notes = COALESCE($15, notes),
                updated_at = NOW()
            WHERE tenant_id = $16 AND id = $17
            "#,
        )
        .bind(non_empty_trimmed(req.name.as_deref()))
        .bind(non_empty_trimmed(req.trade_name.as_deref()))
        .bind(nif.as_deref())
        .bind(relationship_type.as_deref())
        .bind(non_empty_trimmed(req.industry.as_deref()))
        .bind(non_empty_trimmed(req.company_size.as_deref()).map(|s| s.to_uppercase()))
        .bind(req.credit_limit.map(|v| v.max(Decimal::ZERO)))
        .bind(non_empty_trimmed(req.email.as_deref()))
        .bind(non_empty_trimmed(req.phone.as_deref()))
        .bind(non_empty_trimmed(req.website.as_deref()))
        .bind(non_empty_trimmed(req.address.as_deref()))
        .bind(non_empty_trimmed(req.city.as_deref()))
        .bind(req.owner_salesperson_id)
        .bind(tags)
        .bind(non_empty_trimmed(req.notes.as_deref()))
        .bind(tenant_id)
        .bind(account_id)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?
        .rows_affected();

        if affected == 0 {
            return Err(DomainError::invalid("Conta B2B não encontrada."));
        }
        self.record_audit(
            tenant_id,
            "ACCOUNT",
            account_id,
            "UPDATED",
            actor,
            "Dados da conta B2B atualizados",
            serde_json::json!({ "relationship_type": relationship_type }),
        )
        .await;
        Ok(())
    }

    pub async fn get_account_360(
        &self,
        tenant_id: Uuid,
        account_id: Uuid,
    ) -> Result<CrmAccountProfile360Dto, DomainError> {
        let accounts = self.list_accounts(tenant_id, None, None).await?;
        let Some(account) = accounts.into_iter().find(|a| a.id == account_id) else {
            return Err(DomainError::invalid("Conta B2B não encontrada."));
        };

        let acc_nif = normalize_nif_key(account.nif.as_deref());
        let acc_name = normalize_name_key(&account.name);
        let acc_trade = account
            .trade_name
            .as_deref()
            .map(normalize_name_key)
            .unwrap_or_default();

        let all_contacts = self.list_contacts(tenant_id, None, None).await?;
        let contacts: Vec<CrmContactDto> = all_contacts
            .into_iter()
            .filter(|c| {
                if c.account_id == Some(account_id) {
                    return true;
                }
                let c_nif = normalize_nif_key(c.nif.as_deref());
                match (&acc_nif, &c_nif) {
                    (Some(a), Some(b)) if a == b => true,
                    _ => {
                        let c_comp = c
                            .company_name
                            .as_deref()
                            .map(normalize_name_key)
                            .unwrap_or_default();
                        !c_comp.is_empty()
                            && (c_comp == acc_name
                                || (!acc_trade.is_empty() && c_comp == acc_trade))
                    }
                }
            })
            .collect();

        let contact_ids: Vec<Uuid> = contacts.iter().map(|c| c.id).collect();
        let all_opps = self.list_opportunities(tenant_id, None, None).await?;
        let opportunities: Vec<CrmOpportunityDto> = all_opps
            .into_iter()
            .filter(|o| {
                if o.account_id == Some(account_id) {
                    return true;
                }
                if o.contact_id
                    .map(|cid| contact_ids.contains(&cid))
                    .unwrap_or(false)
                {
                    return true;
                }
                let o_nif = normalize_nif_key(o.customer_nif.as_deref());
                let o_name = normalize_name_key(&o.customer_name);
                match (&acc_nif, &o_nif) {
                    (Some(a), Some(b)) if a == b => true,
                    _ => o_name == acc_name || (!acc_trade.is_empty() && o_name == acc_trade),
                }
            })
            .collect();

        let inv_rows = sqlx::query(
            r#"
            SELECT id, document_number, document_type, customer_name, customer_nif, gross_total, issued_at
            FROM kudiba_core.invoices
            WHERE tenant_id = $1 AND document_type IN ('FT', 'FR', 'NC', 'ND')
            ORDER BY issued_at DESC
            LIMIT 500
            "#,
        )
        .bind(tenant_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        let mut invoices = Vec::new();
        let mut total_billed = Decimal::ZERO;
        for r in inv_rows {
            let r_nif = normalize_nif_key(Some(r.get::<String, _>("customer_nif").as_str()));
            let r_name = normalize_name_key(&r.get::<String, _>("customer_name"));
            let matched = match (&acc_nif, &r_nif) {
                (Some(a), Some(b)) if a == b => true,
                _ => r_name == acc_name || (!acc_trade.is_empty() && r_name == acc_trade),
            };
            if !matched {
                continue;
            }
            let doc_type: String = r.get("document_type");
            let gross: Decimal = r.get("gross_total");
            total_billed += if doc_type == "NC" { -gross } else { gross };
            invoices.push(CrmContactInvoiceSummaryDto {
                id: r.get("id"),
                document_number: r.get("document_number"),
                document_type: doc_type,
                gross_total: gross.round_dp(2),
                issued_at: r.get("issued_at"),
            });
        }

        let pf_rows = sqlx::query(
            r#"
            SELECT id, document_number, status, customer_name, customer_nif, gross_total, created_at
            FROM kudiba_core.proformas
            WHERE tenant_id = $1
            ORDER BY created_at DESC
            LIMIT 250
            "#,
        )
        .bind(tenant_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        let mut proformas = Vec::new();
        for r in pf_rows {
            let r_nif = normalize_nif_key(r.get::<Option<String>, _>("customer_nif").as_deref());
            let r_name = normalize_name_key(&r.get::<String, _>("customer_name"));
            let matched = match (&acc_nif, &r_nif) {
                (Some(a), Some(b)) if a == b => true,
                _ => r_name == acc_name || (!acc_trade.is_empty() && r_name == acc_trade),
            };
            if matched {
                proformas.push(CrmContactProformaSummaryDto {
                    id: r.get("id"),
                    document_number: r.get("document_number"),
                    status: r.get("status"),
                    gross_total: r.get::<Decimal, _>("gross_total").round_dp(2),
                    created_at: r.get("created_at"),
                });
            }
        }

        let opp_ids: Vec<Uuid> = opportunities.iter().map(|o| o.id).collect();
        let all_activities = self.list_activities(tenant_id, None, None).await?;
        let activities = all_activities
            .into_iter()
            .filter(|a| {
                a.contact_id
                    .map(|cid| contact_ids.contains(&cid))
                    .unwrap_or(false)
                    || a.opportunity_id
                        .map(|oid| opp_ids.contains(&oid))
                        .unwrap_or(false)
            })
            .collect();

        Ok(CrmAccountProfile360Dto {
            account,
            contacts,
            opportunities,
            invoices_count: invoices.len() as i64,
            total_billed: total_billed.round_dp(2),
            invoices,
            proformas,
            activities,
        })
    }

    pub async fn find_duplicate_contacts(
        &self,
        tenant_id: Uuid,
    ) -> Result<Vec<CrmDuplicateGroupDto>, DomainError> {
        let contacts = self.list_contacts(tenant_id, None, None).await?;
        Ok(detect_duplicate_groups(&contacts))
    }

    pub async fn merge_contacts(
        &self,
        tenant_id: Uuid,
        actor: &str,
        req: MergeCrmContactsRequest,
    ) -> Result<MergeCrmContactsResultDto, DomainError> {
        if req.primary_contact_id == req.duplicate_contact_id {
            return Err(DomainError::invalid(
                "Selecione dois contactos distintos para fundir.",
            ));
        }

        let contacts = self.list_contacts(tenant_id, None, None).await?;
        let primary = contacts
            .iter()
            .find(|c| c.id == req.primary_contact_id)
            .cloned()
            .ok_or_else(|| DomainError::invalid("Contacto principal não encontrado."))?;
        let duplicate = contacts
            .iter()
            .find(|c| c.id == req.duplicate_contact_id)
            .cloned()
            .ok_or_else(|| DomainError::invalid("Contacto duplicado não encontrado."))?;

        let merged_rel =
            merge_relationship_types(&primary.relationship_type, &duplicate.relationship_type);
        let merged_company = primary
            .company_name
            .clone()
            .or(duplicate.company_name.clone());
        let merged_job = primary.job_title.clone().or(duplicate.job_title.clone());
        let merged_nif = primary.nif.clone().or(duplicate.nif.clone());
        let merged_email = primary.email.clone().or(duplicate.email.clone());
        let merged_phone = primary.phone.clone().or(duplicate.phone.clone());
        let merged_address = primary.address.clone().or(duplicate.address.clone());
        let merged_city = primary.city.clone().or(duplicate.city.clone());
        let merged_ext = primary.external_entity_id.or(duplicate.external_entity_id);
        let merged_account = primary.account_id.or(duplicate.account_id);
        let merged_sp = primary.salesperson_id.or(duplicate.salesperson_id);
        let mut combined_tags = primary.tags.clone();
        combined_tags.extend(duplicate.tags.clone());
        let merged_tags = normalize_tags(Some(&combined_tags));
        let merged_notes = match (&primary.notes, &duplicate.notes) {
            (Some(a), Some(b)) if a != b => {
                Some(format!("{a}\n[Fusão {}]: {b}", duplicate.contact_code))
            }
            (Some(a), _) => Some(a.clone()),
            (None, Some(b)) => Some(b.clone()),
            (None, None) => None,
        };

        let moved_opportunities = sqlx::query(
            "UPDATE kudiba_core.crm_opportunities SET contact_id = $1, updated_at = NOW() WHERE tenant_id = $2 AND contact_id = $3",
        )
        .bind(primary.id)
        .bind(tenant_id)
        .bind(duplicate.id)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?
        .rows_affected();

        let moved_activities = sqlx::query(
            "UPDATE kudiba_core.crm_activities SET contact_id = $1 WHERE tenant_id = $2 AND contact_id = $3",
        )
        .bind(primary.id)
        .bind(tenant_id)
        .bind(duplicate.id)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?
        .rows_affected();

        sqlx::query(
            r#"
            UPDATE kudiba_core.crm_contacts
            SET company_name = $1,
                job_title = $2,
                nif = $3,
                email = $4,
                phone = $5,
                address = $6,
                city = $7,
                relationship_type = $8,
                external_entity_id = $9,
                account_id = $10,
                salesperson_id = $11,
                tags = $12,
                notes = $13,
                updated_at = NOW()
            WHERE tenant_id = $14 AND id = $15
            "#,
        )
        .bind(merged_company.as_deref())
        .bind(merged_job.as_deref())
        .bind(merged_nif.as_deref())
        .bind(merged_email.as_deref())
        .bind(merged_phone.as_deref())
        .bind(merged_address.as_deref())
        .bind(merged_city.as_deref())
        .bind(&merged_rel)
        .bind(merged_ext)
        .bind(merged_account)
        .bind(merged_sp)
        .bind(&merged_tags)
        .bind(merged_notes.as_deref())
        .bind(tenant_id)
        .bind(primary.id)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        sqlx::query("DELETE FROM kudiba_core.crm_contacts WHERE tenant_id = $1 AND id = $2")
            .bind(tenant_id)
            .bind(duplicate.id)
            .execute(&self.pool)
            .await
            .map_err(|e| DomainError::Persistence(e.to_string()))?;

        self.record_audit(
            tenant_id,
            "CONTACT",
            primary.id,
            "MERGED",
            actor,
            &format!(
                "Contacto duplicado {} fundido em {}",
                duplicate.contact_code, primary.contact_code
            ),
            serde_json::json!({
                "duplicate_id": duplicate.id,
                "duplicate_code": duplicate.contact_code,
                "moved_opportunities": moved_opportunities,
                "moved_activities": moved_activities
            }),
        )
        .await;

        let merged_contact = self
            .list_contacts(tenant_id, None, None)
            .await?
            .into_iter()
            .find(|c| c.id == primary.id)
            .unwrap_or(primary);

        Ok(MergeCrmContactsResultDto {
            merged_contact,
            moved_opportunities,
            moved_activities,
        })
    }

    pub async fn get_forecast(
        &self,
        tenant_id: Uuid,
        scope: Option<&CrmAccessScope>,
    ) -> Result<CrmForecastDto, DomainError> {
        let scoped_sp = match scope {
            Some(sc) => self.resolve_scoped_salesperson_id(tenant_id, sc).await?,
            None => None,
        };
        let scope_mode = if scoped_sp.is_some() {
            "PORTFOLIO".to_string()
        } else {
            "GLOBAL".to_string()
        };
        let opps = self.list_opportunities(tenant_id, None, scoped_sp).await?;

        let mut total_commit = Decimal::ZERO;
        let mut total_best_case = Decimal::ZERO;
        let mut total_pipeline = Decimal::ZERO;
        let mut total_weighted = Decimal::ZERO;
        let mut total_won = Decimal::ZERO;
        let mut buckets_map: HashMap<String, ForecastBucketDto> = HashMap::new();
        let mut loss_by_code: HashMap<String, (i64, Decimal)> = HashMap::new();

        for opp in opps {
            let category = classify_forecast_category(&opp.stage, opp.probability_pct);
            if category == "LOST" {
                let code = opp
                    .lost_reason_code
                    .clone()
                    .unwrap_or_else(|| "OTHER".to_string());
                let entry = loss_by_code.entry(code).or_insert((0, Decimal::ZERO));
                entry.0 += 1;
                entry.1 += opp.expected_value;
                continue;
            }

            let period = opp
                .expected_close_date
                .map(|d| format!("{:04}-{:02}", d.year(), d.month()))
                .or_else(|| {
                    opp.closed_at
                        .map(|d| format!("{:04}-{:02}", d.year(), d.month()))
                })
                .unwrap_or_else(|| "Sem Data".to_string());

            let bucket = buckets_map
                .entry(period.clone())
                .or_insert_with(|| ForecastBucketDto {
                    period,
                    commit_value: Decimal::ZERO,
                    best_case_value: Decimal::ZERO,
                    pipeline_value: Decimal::ZERO,
                    weighted_value: Decimal::ZERO,
                    won_value: Decimal::ZERO,
                    deals_count: 0,
                });

            bucket.deals_count += 1;
            match category {
                "WON" => {
                    bucket.won_value += opp.expected_value;
                    total_won += opp.expected_value;
                }
                "COMMIT" => {
                    bucket.commit_value += opp.expected_value;
                    bucket.weighted_value += opp.weighted_value;
                    total_commit += opp.expected_value;
                    total_weighted += opp.weighted_value;
                }
                "BEST_CASE" => {
                    bucket.best_case_value += opp.expected_value;
                    bucket.weighted_value += opp.weighted_value;
                    total_best_case += opp.expected_value;
                    total_weighted += opp.weighted_value;
                }
                _ => {
                    bucket.pipeline_value += opp.expected_value;
                    bucket.weighted_value += opp.weighted_value;
                    total_pipeline += opp.expected_value;
                    total_weighted += opp.weighted_value;
                }
            }
        }

        let mut buckets: Vec<ForecastBucketDto> = buckets_map.into_values().collect();
        buckets.sort_by(|a, b| a.period.cmp(&b.period));

        let mut loss_reasons: Vec<LossReasonSummaryDto> = loss_by_code
            .into_iter()
            .map(|(code, (count, total_value))| LossReasonSummaryDto {
                label: lost_reason_label(&code).to_string(),
                code,
                count,
                total_value,
            })
            .collect();
        loss_reasons.sort_by_key(|a| std::cmp::Reverse(a.count));

        Ok(CrmForecastDto {
            scope_mode,
            total_commit,
            total_best_case,
            total_pipeline,
            total_weighted,
            total_won,
            buckets,
            loss_reasons,
        })
    }

    pub async fn list_audit_logs(
        &self,
        tenant_id: Uuid,
        entity_type: Option<&str>,
        limit: Option<i64>,
    ) -> Result<Vec<CrmAuditLogDto>, DomainError> {
        let cap = limit.unwrap_or(100).clamp(1, 500);
        let et = entity_type
            .map(str::trim)
            .filter(|v| !v.is_empty() && !v.eq_ignore_ascii_case("ALL"))
            .map(str::to_uppercase);

        let rows = sqlx::query(
            r#"
            SELECT id, entity_type, entity_id, action, actor, summary, metadata, created_at
            FROM kudiba_core.crm_audit_logs
            WHERE tenant_id = $1
              AND ($2::text IS NULL OR entity_type = $2)
            ORDER BY created_at DESC
            LIMIT $3
            "#,
        )
        .bind(tenant_id)
        .bind(et.as_deref())
        .bind(cap)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        Ok(rows
            .into_iter()
            .map(|r| CrmAuditLogDto {
                id: r.get("id"),
                entity_type: r.get("entity_type"),
                entity_id: r.get("entity_id"),
                action: r.get("action"),
                actor: r.get("actor"),
                summary: r.get("summary"),
                metadata: r.get("metadata"),
                created_at: r.get("created_at"),
            })
            .collect())
    }

    pub async fn update_contact_consent(
        &self,
        tenant_id: Uuid,
        contact_id: Uuid,
        actor: &str,
        req: UpdateContactConsentRequest,
    ) -> Result<(), DomainError> {
        let legal_basis = normalize_legal_basis(req.consent_legal_basis.as_deref())?;
        let source = non_empty_trimmed(req.consent_source.as_deref());

        let affected = sqlx::query(
            r#"
            UPDATE kudiba_core.crm_contacts
            SET consent_email = $1,
                consent_whatsapp = $2,
                consent_phone = $3,
                consent_legal_basis = COALESCE($4, consent_legal_basis),
                consent_source = COALESCE($5, consent_source),
                consent_updated_at = NOW(),
                updated_at = NOW()
            WHERE tenant_id = $6 AND id = $7
            "#,
        )
        .bind(req.consent_email)
        .bind(req.consent_whatsapp)
        .bind(req.consent_phone)
        .bind(legal_basis.as_deref())
        .bind(source.as_deref())
        .bind(tenant_id)
        .bind(contact_id)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?
        .rows_affected();

        if affected == 0 {
            return Err(DomainError::invalid("Contacto não encontrado."));
        }

        self.record_audit(
            tenant_id,
            "CONTACT",
            contact_id,
            "CONSENT_UPDATED",
            actor,
            "Consentimento de privacidade (RGPD / Lei 22/11) atualizado",
            serde_json::json!({
                "email": req.consent_email,
                "whatsapp": req.consent_whatsapp,
                "phone": req.consent_phone,
                "legal_basis": legal_basis
            }),
        )
        .await;
        Ok(())
    }

    pub async fn anonymize_contact(
        &self,
        tenant_id: Uuid,
        contact_id: Uuid,
        actor: &str,
    ) -> Result<(), DomainError> {
        let code: Option<String> = sqlx::query_scalar(
            "SELECT contact_code FROM kudiba_core.crm_contacts WHERE tenant_id = $1 AND id = $2",
        )
        .bind(tenant_id)
        .bind(contact_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        let Some(contact_code) = code else {
            return Err(DomainError::invalid("Contacto não encontrado."));
        };

        let anon_label = format!("Titular Anonimizado ({contact_code})");
        sqlx::query(
            r#"
            UPDATE kudiba_core.crm_contacts
            SET full_name = $1,
                job_title = NULL,
                email = NULL,
                phone = NULL,
                address = NULL,
                notes = NULL,
                consent_email = FALSE,
                consent_whatsapp = FALSE,
                consent_phone = FALSE,
                consent_updated_at = NOW(),
                anonymized_at = NOW(),
                anonymized_by = $2,
                stage = CASE WHEN stage = 'CONVERTED' THEN stage ELSE 'DISQUALIFIED' END,
                updated_at = NOW()
            WHERE tenant_id = $3 AND id = $4
            "#,
        )
        .bind(&anon_label)
        .bind(actor)
        .bind(tenant_id)
        .bind(contact_id)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        self.record_audit(
            tenant_id,
            "CONTACT",
            contact_id,
            "ANONYMIZED",
            actor,
            &format!(
                "Dados pessoais anonimizados para {contact_code} (retenção fiscal preservada)"
            ),
            serde_json::json!({ "contact_code": contact_code }),
        )
        .await;
        Ok(())
    }

    pub async fn auto_sync_invoiced_customer(
        &self,
        tenant_id: Uuid,
        actor: &str,
        customer_name: &str,
        customer_nif: Option<&str>,
        customer_address: Option<&str>,
        customer_city: Option<&str>,
    ) {
        let trimmed = customer_name.trim();
        let norm_nif = normalize_nif_key(customer_nif);
        let norm_name = normalize_name_key(trimmed);
        if norm_nif.is_none() && (norm_name.is_empty() || norm_name == "consumidor final") {
            return;
        }
        let item = SyncCrmContactItem {
            full_name: if trimmed.is_empty() {
                norm_nif.clone().unwrap_or_else(|| "Cliente".to_string())
            } else {
                trimmed.to_string()
            },
            company_name: if trimmed.is_empty() {
                None
            } else {
                Some(trimmed.to_string())
            },
            nif: norm_nif,
            email: None,
            phone: None,
            address: non_empty_trimmed(customer_address),
            city: non_empty_trimmed(customer_city),
            relationship_type: Some("CUSTOMER".to_string()),
            source: Some("INVOICING".to_string()),
            stage: Some("QUALIFIED".to_string()),
            external_entity_id: None,
            notes: None,
        };
        let _ = self
            .sync_contacts(
                tenant_id,
                actor,
                SyncCrmContactsRequest { items: vec![item] },
            )
            .await;
    }

    pub async fn list_alerts(
        &self,
        tenant_id: Uuid,
        scope: Option<&CrmAccessScope>,
    ) -> Result<CrmAlertsSummaryDto, DomainError> {
        let mut items: Vec<CrmAlertItemDto> = Vec::new();

        let contract_rows = sqlx::query(
            r#"
            SELECT id, contract_number, title, counterparty_name, amount_net, end_date
            FROM kudiba_core.commercial_contracts
            WHERE tenant_id = $1
              AND status = 'ACTIVE'
              AND contract_type = 'CUSTOMER'
              AND end_date IS NOT NULL
              AND end_date <= CURRENT_DATE + INTERVAL '60 days'
            ORDER BY end_date ASC
            LIMIT 50
            "#,
        )
        .bind(tenant_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        let mut contract_renewals_count = 0;
        for r in contract_rows {
            let id: Uuid = r.get("id");
            let num: String = r.get("contract_number");
            let title: String = r.get("title");
            let counterparty: String = r.get("counterparty_name");
            let amount: Decimal = r.get("amount_net");
            let end_date: NaiveDate = r.get("end_date");
            let days_left = (end_date - Utc::now().date_naive()).num_days();
            let severity = if days_left <= 15 { "HIGH" } else { "MEDIUM" };
            contract_renewals_count += 1;
            items.push(CrmAlertItemDto {
                id: format!("ren-{id}"),
                category: "CONTRACT_RENEWAL".to_string(),
                severity: severity.to_string(),
                title: format!("Renovação de contrato {num} — {counterparty}"),
                subtitle: format!("{title} · Vence em {days_left} dia(s) ({end_date})"),
                entity_id: id,
                entity_type: "CONTRACT".to_string(),
                due_at: end_date
                    .and_hms_opt(18, 0, 0)
                    .map(|dt| DateTime::from_naive_utc_and_offset(dt, Utc)),
                amount: Some(amount),
            });
        }

        let contacts = self
            .list_contacts_scoped(tenant_id, Some("NEW"), None, scope)
            .await?;
        let sla_cutoff = Utc::now() - chrono::Duration::hours(24);
        let mut lead_sla_breaches_count = 0;
        for c in contacts {
            if c.created_at < sla_cutoff && c.anonymized_at.is_none() {
                lead_sla_breaches_count += 1;
                let hours = (Utc::now() - c.created_at).num_hours();
                items.push(CrmAlertItemDto {
                    id: format!("sla-{}", c.id),
                    category: "LEAD_SLA".to_string(),
                    severity: if hours >= 72 { "HIGH" } else { "MEDIUM" }.to_string(),
                    title: format!("SLA 24h excedido — {} ({})", c.full_name, c.contact_code),
                    subtitle: format!("Lead em estado Novo há {hours}h sem contacto registado"),
                    entity_id: c.id,
                    entity_type: "CONTACT".to_string(),
                    due_at: Some(c.created_at + chrono::Duration::hours(24)),
                    amount: None,
                });
            }
        }

        let activities = self.list_activities(tenant_id, None, Some("OPEN")).await?;
        let now = Utc::now();
        let mut overdue_followups_count = 0;
        for a in activities {
            if let Some(due) = a.due_at {
                if due < now {
                    overdue_followups_count += 1;
                    items.push(CrmAlertItemDto {
                        id: format!("act-{}", a.id),
                        category: "OVERDUE_FOLLOWUP".to_string(),
                        severity: "HIGH".to_string(),
                        title: format!("Follow-up em atraso: {}", a.subject),
                        subtitle: a
                            .opportunity_title
                            .or(a.contact_name)
                            .unwrap_or_else(|| "Interação comercial".to_string()),
                        entity_id: a.opportunity_id.or(a.contact_id).unwrap_or(a.id),
                        entity_type: if a.opportunity_id.is_some() {
                            "OPPORTUNITY"
                        } else {
                            "CONTACT"
                        }
                        .to_string(),
                        due_at: Some(due),
                        amount: None,
                    });
                }
            }
        }

        let opps = self
            .list_opportunities_scoped(tenant_id, None, None, scope)
            .await?;
        let mut stalled_deals_count = 0;
        for o in opps {
            if o.is_stalled {
                stalled_deals_count += 1;
                items.push(CrmAlertItemDto {
                    id: format!("stl-{}", o.id),
                    category: "STALLED_DEAL".to_string(),
                    severity: if o.days_in_stage >= 30 {
                        "HIGH"
                    } else {
                        "MEDIUM"
                    }
                    .to_string(),
                    title: format!("Negócio parado há {}d: {}", o.days_in_stage, o.title),
                    subtitle: format!("{} · Etapa {}", o.customer_name, o.stage),
                    entity_id: o.id,
                    entity_type: "OPPORTUNITY".to_string(),
                    due_at: o.expected_close_date.and_then(|d| {
                        d.and_hms_opt(18, 0, 0)
                            .map(|dt| DateTime::from_naive_utc_and_offset(dt, Utc))
                    }),
                    amount: Some(o.expected_value),
                });
            }
        }

        items.sort_by(|a, b| {
            b.severity
                .cmp(&a.severity)
                .then_with(|| a.due_at.cmp(&b.due_at))
        });

        Ok(CrmAlertsSummaryDto {
            total_count: items.len(),
            contract_renewals_count,
            lead_sla_breaches_count,
            overdue_followups_count,
            stalled_deals_count,
            items,
        })
    }

    pub async fn generate_contract_renewal_opportunities(
        &self,
        tenant_id: Uuid,
        actor: &str,
    ) -> Result<GenerateRenewalOpportunitiesResultDto, DomainError> {
        let rows = sqlx::query(
            r#"
            SELECT id, contract_number, title, counterparty_name, counterparty_nif,
                   counterparty_address, amount_net, tax_rate, currency, end_date
            FROM kudiba_core.commercial_contracts
            WHERE tenant_id = $1
              AND status = 'ACTIVE'
              AND contract_type = 'CUSTOMER'
              AND end_date IS NOT NULL
              AND end_date <= CURRENT_DATE + INTERVAL '60 days'
            ORDER BY end_date ASC
            LIMIT 50
            "#,
        )
        .bind(tenant_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        let existing_opps = self.list_opportunities(tenant_id, None, None).await?;
        let mut created = Vec::new();
        let mut skipped_count = 0;

        for r in rows {
            let num: String = r.get("contract_number");
            let title: String = r.get("title");
            let counterparty: String = r.get("counterparty_name");
            let nif: Option<String> = r.get("counterparty_nif");
            let address: Option<String> = r.get("counterparty_address");
            let amount_net: Decimal = r.get("amount_net");
            let tax_rate: Decimal = r.get("tax_rate");
            let currency: String = r.get("currency");
            let end_date: NaiveDate = r.get("end_date");

            let already_exists = existing_opps
                .iter()
                .any(|o| !matches!(o.stage.as_str(), "LOST") && o.title.contains(&num));
            if already_exists {
                skipped_count += 1;
                continue;
            }

            let opp = self
                .create_opportunity(
                    tenant_id,
                    actor,
                    CreateCrmOpportunityRequest {
                        title: format!("Renovação Contrato {} — {}", num, title),
                        account_id: None,
                        contact_id: None,
                        customer_name: counterparty,
                        customer_nif: nif,
                        customer_address: address,
                        customer_city: Some("Luanda".to_string()),
                        salesperson_id: None,
                        campaign_id: None,
                        stage: Some("QUALIFIED".to_string()),
                        probability_pct: Some(75),
                        expected_value: Some(amount_net),
                        currency: Some(currency),
                        expected_close_date: Some(end_date),
                        commission_rate_pct: None,
                        tags: Some(vec!["Renovação".to_string(), num.clone()]),
                        items: vec![InvoiceLineInput {
                            product_code: num,
                            description: format!("Renovação: {title}"),
                            quantity: Decimal::ONE,
                            unit_price: amount_net,
                            discount_amount: None,
                            tax_rate,
                            tax_exemption_code: None,
                            is_service: Some(true),
                            service_type: Some("SG".to_string()),
                            subject_to_withholding: None,
                            withholding_rate: None,
                        }],
                        notes: Some(format!(
                            "Gerado automaticamente a partir do contrato a vencer em {end_date}."
                        )),
                    },
                )
                .await?;
            created.push(opp);
        }

        Ok(GenerateRenewalOpportunitiesResultDto {
            created_count: created.len(),
            skipped_count,
            opportunities: created,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn computes_crm_probabilities_weighted_pipeline_and_commissions() {
        assert_eq!(default_probability_for_stage("LEAD"), 20);
        assert_eq!(default_probability_for_stage("QUALIFIED"), 40);
        assert_eq!(default_probability_for_stage("PROPOSAL"), 65);
        assert_eq!(default_probability_for_stage("NEGOTIATION"), 85);
        assert_eq!(default_probability_for_stage("WON"), 100);
        assert_eq!(default_probability_for_stage("LOST"), 0);

        assert_eq!(
            compute_weighted_value(Decimal::from(500000), 65),
            Decimal::new(32500000, 2)
        );
        assert_eq!(
            compute_weighted_value(Decimal::from(500000), 120),
            Decimal::new(50000000, 2)
        );

        assert_eq!(
            compute_commission_amount(Decimal::from(1000000), Decimal::new(55, 1)),
            Decimal::new(5500000, 2)
        );
        assert_eq!(
            compute_commission_amount(Decimal::ZERO, Decimal::new(55, 1)),
            Decimal::ZERO
        );
    }

    #[test]
    fn computes_collected_commissions_pro_rata_and_caps_overpayment() {
        assert_eq!(
            CrmService::commission_from_collections(
                Decimal::from(1000),
                Decimal::from(1100),
                Decimal::from(550),
                Decimal::from(10),
            ),
            Decimal::from(50)
        );
        assert_eq!(
            CrmService::commission_from_collections(
                Decimal::from(1000),
                Decimal::from(1100),
                Decimal::from(2200),
                Decimal::from(10),
            ),
            Decimal::from(100)
        );
        assert_eq!(
            CrmService::commission_from_collections(
                Decimal::from(1000),
                Decimal::ZERO,
                Decimal::from(1000),
                Decimal::from(10),
            ),
            Decimal::ZERO
        );
    }

    #[test]
    fn clamps_crm_page_size_and_negative_offset() {
        assert_eq!(CrmService::page_bounds(None, None, 100), (100, 0));
        assert_eq!(
            CrmService::page_bounds(Some(1000), Some(-10), 100),
            (200, 0)
        );
        assert_eq!(CrmService::page_bounds(Some(0), Some(25), 100), (1, 25));
    }

    #[test]
    fn normalizes_and_merges_relationship_types_and_nifs() {
        assert_eq!(
            normalize_relationship_type(Some("customer"), "LEAD").unwrap(),
            "CUSTOMER"
        );
        assert_eq!(
            normalize_relationship_type(Some("supplier"), "LEAD").unwrap(),
            "SUPPLIER"
        );
        assert_eq!(
            normalize_relationship_type(None, "CUSTOMER").unwrap(),
            "CUSTOMER"
        );
        assert!(normalize_relationship_type(Some("INVALID"), "CUSTOMER").is_err());

        assert_eq!(merge_relationship_types("CUSTOMER", "SUPPLIER"), "BOTH");
        assert_eq!(merge_relationship_types("SUPPLIER", "CUSTOMER"), "BOTH");
        assert_eq!(merge_relationship_types("LEAD", "CUSTOMER"), "CUSTOMER");
        assert_eq!(merge_relationship_types("CUSTOMER", "LEAD"), "CUSTOMER");
        assert_eq!(merge_relationship_types("BOTH", "CUSTOMER"), "BOTH");

        assert_eq!(
            normalize_nif_key(Some(" 5401122334 ")),
            Some("5401122334".to_string())
        );
        assert_eq!(normalize_nif_key(Some("Consumidor Final")), None);
        assert_eq!(normalize_nif_key(Some("999999999")), None);
        assert_eq!(normalize_nif_key(Some("   ")), None);
        assert_eq!(normalize_name_key("  MONAIT   Lda. "), "monait lda.");
    }

    #[test]
    fn validates_lost_reasons_stalled_deals_tags_and_lead_score() {
        assert_eq!(
            normalize_lost_reason_code(Some("price")).unwrap(),
            Some("PRICE".to_string())
        );
        assert_eq!(normalize_lost_reason_code(None).unwrap(), None);
        assert!(normalize_lost_reason_code(Some("UNKNOWN")).is_err());
        assert_eq!(lost_reason_label("COMPETITOR"), "Escolheu Concorrente");

        let now = Utc::now();
        let (days_old, stalled_open) =
            compute_days_in_stage("PROPOSAL", now - chrono::Duration::days(16), now);
        assert_eq!(days_old, 16);
        assert!(stalled_open);

        let (_, stalled_won) = compute_days_in_stage("WON", now - chrono::Duration::days(30), now);
        assert!(!stalled_won);

        let tags = normalize_tags(Some(&[
            " VIP ".to_string(),
            "vip".to_string(),
            "Luanda".to_string(),
            "".to_string(),
        ]));
        assert_eq!(tags, vec!["VIP".to_string(), "Luanda".to_string()]);

        assert_eq!(
            compute_lead_score(
                "DISQUALIFIED",
                true,
                true,
                true,
                5,
                Decimal::from(9_000_000),
                5
            ),
            0
        );
        let high = compute_lead_score(
            "CONVERTED",
            true,
            true,
            true,
            5,
            Decimal::from(6_000_000),
            5,
        );
        assert!((90..=100).contains(&high));
    }

    #[test]
    fn validates_forecast_rbac_roles_and_duplicate_detection() {
        assert_eq!(classify_forecast_category("WON", 100), "WON");
        assert_eq!(classify_forecast_category("LOST", 0), "LOST");
        assert_eq!(classify_forecast_category("NEGOTIATION", 85), "COMMIT");
        assert_eq!(classify_forecast_category("PROPOSAL", 60), "BEST_CASE");
        assert_eq!(classify_forecast_category("LEAD", 20), "PIPELINE");

        assert!(is_crm_manager_role(Some("ADMIN,VENDEDOR")));
        assert!(is_crm_manager_role(Some("GESTOR")));
        assert!(!is_crm_manager_role(Some("VENDEDOR")));
        assert!(!is_crm_manager_role(Some("SALES")));

        assert_eq!(
            normalize_role_in_account(Some("finance")).unwrap(),
            Some("FINANCE".to_string())
        );
        assert!(normalize_role_in_account(Some("INVALID")).is_err());

        let now = Utc::now();
        let make = |id: Uuid, code: &str, nif: Option<&str>, email: Option<&str>| CrmContactDto {
            id,
            contact_code: code.to_string(),
            full_name: format!("Contacto {code}"),
            company_name: Some("Monait".to_string()),
            job_title: None,
            nif: nif.map(ToString::to_string),
            email: email.map(ToString::to_string),
            phone: None,
            address: None,
            city: None,
            source: "DIRECT".to_string(),
            stage: "NEW".to_string(),
            relationship_type: "CUSTOMER".to_string(),
            external_entity_id: None,
            account_id: None,
            account_name: None,
            role_in_account: None,
            is_primary: false,
            salesperson_id: None,
            salesperson_name: None,
            campaign_id: None,
            tags: Vec::new(),
            lead_score: 0,
            consent_email: false,
            consent_whatsapp: false,
            consent_phone: false,
            consent_legal_basis: None,
            consent_source: None,
            consent_updated_at: None,
            anonymized_at: None,
            notes: None,
            created_by: None,
            created_at: now,
        };
        let contacts = vec![
            make(
                Uuid::new_v4(),
                "LED-1",
                Some("5401000001"),
                Some("a@monait.ao"),
            ),
            make(
                Uuid::new_v4(),
                "LED-2",
                Some("5401000001"),
                Some("b@monait.ao"),
            ),
            make(
                Uuid::new_v4(),
                "LED-3",
                Some("5409999999"),
                Some("b@monait.ao"),
            ),
        ];
        let groups = detect_duplicate_groups(&contacts);
        assert_eq!(groups.len(), 2);

        assert_eq!(
            normalize_legal_basis(Some("consent")).unwrap(),
            Some("CONSENT".to_string())
        );
        assert_eq!(
            normalize_legal_basis(Some("legal_obligation")).unwrap(),
            Some("LEGAL_OBLIGATION".to_string())
        );
        assert!(normalize_legal_basis(Some("INVALID")).is_err());
    }
}
