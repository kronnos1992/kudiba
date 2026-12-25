use std::sync::Arc;

use chrono::{DateTime, Datelike, NaiveDate, Utc};
use rust_decimal::{Decimal, RoundingStrategy};
use serde::{Deserialize, Serialize};
use sqlx::{PgPool, Row};
use uuid::Uuid;

use crate::application::commands::issue_invoice::IssueInvoiceUseCase;
use crate::application::dto::{InvoiceLineInput, IssueInvoiceCommand};
use crate::domain::error::DomainError;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommercialContractDto {
    pub id: Uuid,
    pub contract_number: String,
    pub title: String,
    pub contract_type: String,
    pub category: String,
    pub counterparty_name: String,
    pub counterparty_nif: Option<String>,
    pub counterparty_email: Option<String>,
    pub counterparty_phone: Option<String>,
    pub counterparty_address: Option<String>,
    pub billing_cycle: String,
    pub currency: String,
    pub amount_net: Decimal,
    pub tax_rate: Decimal,
    pub tax_exemption_code: Option<String>,
    pub is_service: bool,
    pub apply_withholding: bool,
    pub withholding_rate: Decimal,
    pub apply_stamp_duty: bool,
    pub stamp_duty_rate: Option<Decimal>,
    pub series_code: String,
    pub document_type: String,
    pub auto_bill: bool,
    pub auto_renew: bool,
    pub renewal_notice_days: i32,
    pub start_date: NaiveDate,
    pub end_date: Option<NaiveDate>,
    pub next_billing_date: NaiveDate,
    pub last_billed_at: Option<DateTime<Utc>>,
    pub status: String,
    pub description: Option<String>,
    pub notes: Option<String>,
    pub created_by: Option<String>,
    pub created_at: DateTime<Utc>,
    pub days_until_expiry: Option<i64>,
    pub is_due_for_billing: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateCommercialContractRequest {
    pub title: String,
    pub contract_type: Option<String>,
    pub category: Option<String>,
    pub counterparty_name: String,
    pub counterparty_nif: Option<String>,
    pub counterparty_email: Option<String>,
    pub counterparty_phone: Option<String>,
    pub counterparty_address: Option<String>,
    pub billing_cycle: Option<String>,
    pub currency: Option<String>,
    pub amount_net: Decimal,
    pub tax_rate: Option<Decimal>,
    pub tax_exemption_code: Option<String>,
    pub is_service: Option<bool>,
    pub apply_withholding: Option<bool>,
    pub withholding_rate: Option<Decimal>,
    pub apply_stamp_duty: Option<bool>,
    pub stamp_duty_rate: Option<Decimal>,
    pub series_code: Option<String>,
    pub document_type: Option<String>,
    pub auto_bill: Option<bool>,
    pub auto_renew: Option<bool>,
    pub renewal_notice_days: Option<i32>,
    pub start_date: Option<NaiveDate>,
    pub end_date: Option<NaiveDate>,
    pub next_billing_date: Option<NaiveDate>,
    pub status: Option<String>,
    pub description: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateCommercialContractRequest {
    pub title: Option<String>,
    pub category: Option<String>,
    pub counterparty_name: Option<String>,
    pub counterparty_nif: Option<String>,
    pub counterparty_email: Option<String>,
    pub counterparty_phone: Option<String>,
    pub counterparty_address: Option<String>,
    pub billing_cycle: Option<String>,
    pub amount_net: Option<Decimal>,
    pub tax_rate: Option<Decimal>,
    pub tax_exemption_code: Option<String>,
    pub apply_withholding: Option<bool>,
    pub withholding_rate: Option<Decimal>,
    pub series_code: Option<String>,
    pub auto_bill: Option<bool>,
    pub auto_renew: Option<bool>,
    pub renewal_notice_days: Option<i32>,
    pub end_date: Option<NaiveDate>,
    pub next_billing_date: Option<NaiveDate>,
    pub description: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateContractStatusRequest {
    pub status: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct RenewContractRequest {
    pub extend_months: Option<u32>,
    pub new_end_date: Option<NaiveDate>,
    pub new_amount_net: Option<Decimal>,
}

#[derive(Debug, Clone, Deserialize, Default)]
pub struct BillContractRequest {
    pub billing_date: Option<NaiveDate>,
    pub series_code: Option<String>,
    pub document_type: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Default)]
pub struct RunDueBillingsRequest {
    pub reference_date: Option<NaiveDate>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommercialContractBillingDto {
    pub id: Uuid,
    pub contract_id: Uuid,
    pub contract_number: String,
    pub contract_title: String,
    pub counterparty_name: String,
    pub period_key: String,
    pub billing_date: NaiveDate,
    pub invoice_id: Option<Uuid>,
    pub invoice_number: Option<String>,
    pub gross_total: Decimal,
    pub status: String,
    pub error_message: Option<String>,
    pub billed_by: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ContractAlertDto {
    pub contract_id: Uuid,
    pub contract_number: String,
    pub title: String,
    pub counterparty_name: String,
    pub contract_type: String,
    pub alert_type: String,
    pub end_date: Option<NaiveDate>,
    pub next_billing_date: NaiveDate,
    pub days_remaining: i64,
    pub auto_renew: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ContractsDashboardDto {
    pub total_contracts: i64,
    pub active_customer_contracts: i64,
    pub active_supplier_contracts: i64,
    pub monthly_recurring_revenue: Decimal,
    pub monthly_supplier_commitment: Decimal,
    pub expiring_soon_count: i64,
    pub due_for_billing_count: i64,
    pub billed_this_month_total: Decimal,
    pub alerts: Vec<ContractAlertDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RunDueBillingsResultDto {
    pub reference_date: NaiveDate,
    pub contracts_checked: usize,
    pub invoices_issued: usize,
    pub failed_count: usize,
    pub auto_renewed_count: usize,
    pub expired_count: usize,
    pub total_billed_amount: Decimal,
    pub items: Vec<CommercialContractBillingDto>,
}

pub fn add_months_clamped(date: NaiveDate, months: u32) -> NaiveDate {
    let total_months = (date.year() as i64) * 12 + (date.month0() as i64) + (months as i64);
    let target_year = (total_months.div_euclid(12)) as i32;
    let target_month = (total_months.rem_euclid(12) + 1) as u32;
    let last_day = last_day_of_month(target_year, target_month);
    let target_day = date.day().min(last_day);
    NaiveDate::from_ymd_opt(target_year, target_month, target_day).unwrap_or(date)
}

fn last_day_of_month(year: i32, month: u32) -> u32 {
    let next = if month == 12 {
        NaiveDate::from_ymd_opt(year + 1, 1, 1)
    } else {
        NaiveDate::from_ymd_opt(year, month + 1, 1)
    };
    next.and_then(|d| d.pred_opt())
        .map(|d| d.day())
        .unwrap_or(28)
}

pub fn advance_billing_date(date: NaiveDate, cycle: &str) -> NaiveDate {
    match cycle.trim().to_uppercase().as_str() {
        "MONTHLY" => add_months_clamped(date, 1),
        "QUARTERLY" => add_months_clamped(date, 3),
        "SEMIANNUAL" => add_months_clamped(date, 6),
        "ANNUAL" => add_months_clamped(date, 12),
        _ => date,
    }
}

pub fn cycle_months(cycle: &str) -> u32 {
    match cycle.trim().to_uppercase().as_str() {
        "MONTHLY" => 1,
        "QUARTERLY" => 3,
        "SEMIANNUAL" => 6,
        "ANNUAL" => 12,
        _ => 12,
    }
}

pub fn compute_period_key(date: NaiveDate, cycle: &str) -> String {
    match cycle.trim().to_uppercase().as_str() {
        "MONTHLY" => format!("{:04}-{:02}", date.year(), date.month()),
        "QUARTERLY" => format!("{:04}-Q{}", date.year(), (date.month() - 1) / 3 + 1),
        "SEMIANNUAL" => format!(
            "{:04}-H{}",
            date.year(),
            if date.month() <= 6 { 1 } else { 2 }
        ),
        "ANNUAL" => format!("{:04}", date.year()),
        _ => date.format("%Y-%m-%d").to_string(),
    }
}

pub fn compute_monthly_equivalent(amount_net: Decimal, cycle: &str) -> Decimal {
    let divisor = match cycle.trim().to_uppercase().as_str() {
        "MONTHLY" => Decimal::from(1),
        "QUARTERLY" => Decimal::from(3),
        "SEMIANNUAL" => Decimal::from(6),
        "ANNUAL" => Decimal::from(12),
        _ => return Decimal::ZERO,
    };
    (amount_net / divisor).round_dp_with_strategy(2, RoundingStrategy::MidpointAwayFromZero)
}

pub struct CommercialContractService {
    pool: PgPool,
    issue_invoice: Arc<IssueInvoiceUseCase>,
}

impl CommercialContractService {
    pub fn new(pool: PgPool, issue_invoice: Arc<IssueInvoiceUseCase>) -> Self {
        Self {
            pool,
            issue_invoice,
        }
    }

    async fn next_contract_number(&self, tenant_id: Uuid) -> Result<String, DomainError> {
        let count: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM kudiba_core.commercial_contracts WHERE tenant_id = $1",
        )
        .bind(tenant_id)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;
        let year = Utc::now().year();
        Ok(format!("CTR-{}-{:04}", year, count + 1))
    }

    fn row_to_contract(row: &sqlx::postgres::PgRow, today: NaiveDate) -> CommercialContractDto {
        let end_date: Option<NaiveDate> = row.get("end_date");
        let next_billing_date: NaiveDate = row.get("next_billing_date");
        let status: String = row.get("status");
        let contract_type: String = row.get("contract_type");
        let days_until_expiry = end_date.map(|d| (d - today).num_days());
        let is_due_for_billing =
            status == "ACTIVE" && contract_type == "CUSTOMER" && next_billing_date <= today;

        CommercialContractDto {
            id: row.get("id"),
            contract_number: row.get("contract_number"),
            title: row.get("title"),
            contract_type,
            category: row.get("category"),
            counterparty_name: row.get("counterparty_name"),
            counterparty_nif: row.get("counterparty_nif"),
            counterparty_email: row.get("counterparty_email"),
            counterparty_phone: row.get("counterparty_phone"),
            counterparty_address: row.get("counterparty_address"),
            billing_cycle: row.get("billing_cycle"),
            currency: row.get("currency"),
            amount_net: row.get("amount_net"),
            tax_rate: row.get("tax_rate"),
            tax_exemption_code: row.get("tax_exemption_code"),
            is_service: row.get("is_service"),
            apply_withholding: row.get("apply_withholding"),
            withholding_rate: row.get("withholding_rate"),
            apply_stamp_duty: row.get("apply_stamp_duty"),
            stamp_duty_rate: row.get("stamp_duty_rate"),
            series_code: row.get("series_code"),
            document_type: row.get("document_type"),
            auto_bill: row.get("auto_bill"),
            auto_renew: row.get("auto_renew"),
            renewal_notice_days: row.get("renewal_notice_days"),
            start_date: row.get("start_date"),
            end_date,
            next_billing_date,
            last_billed_at: row.get("last_billed_at"),
            status,
            description: row.get("description"),
            notes: row.get("notes"),
            created_by: row.get("created_by"),
            created_at: row.get("created_at"),
            days_until_expiry,
            is_due_for_billing,
        }
    }

    pub async fn get_dashboard(
        &self,
        tenant_id: Uuid,
    ) -> Result<ContractsDashboardDto, DomainError> {
        let today = Utc::now().date_naive();
        let contracts = self.list_contracts(tenant_id, None, None).await?;

        let mut active_customer = 0_i64;
        let mut active_supplier = 0_i64;
        let mut mrr = Decimal::ZERO;
        let mut supplier_mrr = Decimal::ZERO;
        let mut expiring_soon = 0_i64;
        let mut due_for_billing = 0_i64;
        let mut alerts = Vec::new();

        for c in &contracts {
            if c.status == "ACTIVE" {
                let monthly = compute_monthly_equivalent(c.amount_net, &c.billing_cycle);
                if c.contract_type == "CUSTOMER" {
                    active_customer += 1;
                    mrr += monthly;
                    if c.next_billing_date <= today {
                        due_for_billing += 1;
                        alerts.push(ContractAlertDto {
                            contract_id: c.id,
                            contract_number: c.contract_number.clone(),
                            title: c.title.clone(),
                            counterparty_name: c.counterparty_name.clone(),
                            contract_type: c.contract_type.clone(),
                            alert_type: "BILLING_DUE".to_string(),
                            end_date: c.end_date,
                            next_billing_date: c.next_billing_date,
                            days_remaining: (c.next_billing_date - today).num_days(),
                            auto_renew: c.auto_renew,
                        });
                    }
                } else {
                    active_supplier += 1;
                    supplier_mrr += monthly;
                }

                if let Some(days) = c.days_until_expiry {
                    let threshold = i64::from(c.renewal_notice_days.max(30));
                    if days <= threshold {
                        expiring_soon += 1;
                        alerts.push(ContractAlertDto {
                            contract_id: c.id,
                            contract_number: c.contract_number.clone(),
                            title: c.title.clone(),
                            counterparty_name: c.counterparty_name.clone(),
                            contract_type: c.contract_type.clone(),
                            alert_type: if days < 0 {
                                "EXPIRED".to_string()
                            } else {
                                "RENEWAL_DUE".to_string()
                            },
                            end_date: c.end_date,
                            next_billing_date: c.next_billing_date,
                            days_remaining: days,
                            auto_renew: c.auto_renew,
                        });
                    }
                }
            }
        }

        alerts.sort_by_key(|a| a.days_remaining);

        let month_prefix = format!("{:04}-{:02}", today.year(), today.month());
        let billed_this_month_total: Decimal = sqlx::query_scalar(
            r#"
            SELECT COALESCE(SUM(gross_total), 0)
            FROM kudiba_core.commercial_contract_billings
            WHERE tenant_id = $1
              AND status = 'ISSUED'
              AND TO_CHAR(billing_date, 'YYYY-MM') = $2
            "#,
        )
        .bind(tenant_id)
        .bind(&month_prefix)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        Ok(ContractsDashboardDto {
            total_contracts: contracts.len() as i64,
            active_customer_contracts: active_customer,
            active_supplier_contracts: active_supplier,
            monthly_recurring_revenue: mrr,
            monthly_supplier_commitment: supplier_mrr,
            expiring_soon_count: expiring_soon,
            due_for_billing_count: due_for_billing,
            billed_this_month_total,
            alerts,
        })
    }

    pub async fn list_contracts(
        &self,
        tenant_id: Uuid,
        contract_type: Option<&str>,
        status: Option<&str>,
    ) -> Result<Vec<CommercialContractDto>, DomainError> {
        let today = Utc::now().date_naive();
        let rows = sqlx::query(
            r#"
            SELECT id, contract_number, title, contract_type, category,
                   counterparty_name, counterparty_nif, counterparty_email, counterparty_phone,
                   counterparty_address, billing_cycle, currency, amount_net, tax_rate,
                   tax_exemption_code, is_service, apply_withholding, withholding_rate,
                   apply_stamp_duty, stamp_duty_rate, series_code, document_type,
                   auto_bill, auto_renew, renewal_notice_days, start_date, end_date,
                   next_billing_date, last_billed_at, status, description, notes,
                   created_by, created_at
            FROM kudiba_core.commercial_contracts
            WHERE tenant_id = $1
              AND ($2::text IS NULL OR contract_type = $2)
              AND ($3::text IS NULL OR status = $3)
            ORDER BY
                CASE status WHEN 'ACTIVE' THEN 0 WHEN 'DRAFT' THEN 1 WHEN 'SUSPENDED' THEN 2 ELSE 3 END,
                next_billing_date ASC,
                created_at DESC
            LIMIT 300
            "#,
        )
        .bind(tenant_id)
        .bind(contract_type.filter(|v| !v.trim().is_empty() && *v != "ALL"))
        .bind(status.filter(|v| !v.trim().is_empty() && *v != "ALL"))
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        Ok(rows
            .iter()
            .map(|r| Self::row_to_contract(r, today))
            .collect())
    }

    pub async fn create_contract(
        &self,
        tenant_id: Uuid,
        actor: &str,
        req: CreateCommercialContractRequest,
    ) -> Result<CommercialContractDto, DomainError> {
        if req.title.trim().is_empty() {
            return Err(DomainError::invalid("O título do contrato é obrigatório."));
        }
        if req.counterparty_name.trim().is_empty() {
            return Err(DomainError::invalid(
                "O nome do cliente ou fornecedor é obrigatório.",
            ));
        }
        if req.amount_net <= Decimal::ZERO {
            return Err(DomainError::invalid(
                "O valor base do contrato deve ser superior a zero.",
            ));
        }

        let contract_type = req
            .contract_type
            .unwrap_or_else(|| "CUSTOMER".to_string())
            .trim()
            .to_uppercase();
        if !matches!(contract_type.as_str(), "CUSTOMER" | "SUPPLIER") {
            return Err(DomainError::invalid(
                "Tipo de contrato deve ser CUSTOMER ou SUPPLIER.",
            ));
        }

        let billing_cycle = req
            .billing_cycle
            .unwrap_or_else(|| "MONTHLY".to_string())
            .trim()
            .to_uppercase();
        if !matches!(
            billing_cycle.as_str(),
            "MONTHLY" | "QUARTERLY" | "SEMIANNUAL" | "ANNUAL" | "ONE_TIME"
        ) {
            return Err(DomainError::invalid("Periodicidade de faturação inválida."));
        }

        let status = req
            .status
            .unwrap_or_else(|| "ACTIVE".to_string())
            .trim()
            .to_uppercase();
        if !matches!(status.as_str(), "DRAFT" | "ACTIVE" | "SUSPENDED") {
            return Err(DomainError::invalid("Estado inicial de contrato inválido."));
        }

        let start_date = req.start_date.unwrap_or_else(|| Utc::now().date_naive());
        if let Some(end_date) = req.end_date {
            if end_date < start_date {
                return Err(DomainError::invalid(
                    "A data de término não pode ser anterior à data de início.",
                ));
            }
        }
        let next_billing_date = req.next_billing_date.unwrap_or(start_date);
        let category = req
            .category
            .unwrap_or_else(|| "RETAINER".to_string())
            .trim()
            .to_uppercase();
        let currency = req
            .currency
            .unwrap_or_else(|| "AOA".to_string())
            .trim()
            .to_uppercase();
        let tax_rate = req.tax_rate.unwrap_or_else(|| Decimal::from(14));
        let withholding_rate = req.withholding_rate.unwrap_or_else(|| Decimal::new(650, 2));
        let series_code = req
            .series_code
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "A".to_string());
        let document_type = req
            .document_type
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "FT".to_string())
            .to_uppercase();
        let renewal_notice_days = req.renewal_notice_days.unwrap_or(30).max(0);

        let id = Uuid::new_v4();
        let number = self.next_contract_number(tenant_id).await?;
        let today = Utc::now().date_naive();

        let row = sqlx::query(
            r#"
            INSERT INTO kudiba_core.commercial_contracts (
                id, tenant_id, contract_number, title, contract_type, category,
                counterparty_name, counterparty_nif, counterparty_email, counterparty_phone,
                counterparty_address, billing_cycle, currency, amount_net, tax_rate,
                tax_exemption_code, is_service, apply_withholding, withholding_rate,
                apply_stamp_duty, stamp_duty_rate, series_code, document_type,
                auto_bill, auto_renew, renewal_notice_days, start_date, end_date,
                next_billing_date, status, description, notes, created_by
            ) VALUES (
                $1, $2, $3, $4, $5, $6,
                $7, $8, $9, $10,
                $11, $12, $13, $14, $15,
                $16, $17, $18, $19,
                $20, $21, $22, $23,
                $24, $25, $26, $27, $28,
                $29, $30, $31, $32, $33
            )
            RETURNING id, contract_number, title, contract_type, category,
                      counterparty_name, counterparty_nif, counterparty_email, counterparty_phone,
                      counterparty_address, billing_cycle, currency, amount_net, tax_rate,
                      tax_exemption_code, is_service, apply_withholding, withholding_rate,
                      apply_stamp_duty, stamp_duty_rate, series_code, document_type,
                      auto_bill, auto_renew, renewal_notice_days, start_date, end_date,
                      next_billing_date, last_billed_at, status, description, notes,
                      created_by, created_at
            "#,
        )
        .bind(id)
        .bind(tenant_id)
        .bind(&number)
        .bind(req.title.trim())
        .bind(&contract_type)
        .bind(&category)
        .bind(req.counterparty_name.trim())
        .bind(req.counterparty_nif.as_deref())
        .bind(req.counterparty_email.as_deref())
        .bind(req.counterparty_phone.as_deref())
        .bind(req.counterparty_address.as_deref())
        .bind(&billing_cycle)
        .bind(&currency)
        .bind(req.amount_net)
        .bind(tax_rate)
        .bind(req.tax_exemption_code.as_deref())
        .bind(req.is_service.unwrap_or(true))
        .bind(req.apply_withholding.unwrap_or(false))
        .bind(withholding_rate)
        .bind(req.apply_stamp_duty.unwrap_or(false))
        .bind(req.stamp_duty_rate)
        .bind(&series_code)
        .bind(&document_type)
        .bind(req.auto_bill.unwrap_or(contract_type == "CUSTOMER"))
        .bind(req.auto_renew.unwrap_or(false))
        .bind(renewal_notice_days)
        .bind(start_date)
        .bind(req.end_date)
        .bind(next_billing_date)
        .bind(&status)
        .bind(req.description.as_deref())
        .bind(req.notes.as_deref())
        .bind(actor)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        Ok(Self::row_to_contract(&row, today))
    }

    pub async fn update_contract(
        &self,
        tenant_id: Uuid,
        contract_id: Uuid,
        req: UpdateCommercialContractRequest,
    ) -> Result<CommercialContractDto, DomainError> {
        let today = Utc::now().date_naive();
        if let Some(amount) = req.amount_net {
            if amount <= Decimal::ZERO {
                return Err(DomainError::invalid(
                    "O valor base do contrato deve ser superior a zero.",
                ));
            }
        }

        let row = sqlx::query(
            r#"
            UPDATE kudiba_core.commercial_contracts
            SET title = COALESCE($1, title),
                category = COALESCE($2, category),
                counterparty_name = COALESCE($3, counterparty_name),
                counterparty_nif = COALESCE($4, counterparty_nif),
                counterparty_email = COALESCE($5, counterparty_email),
                counterparty_phone = COALESCE($6, counterparty_phone),
                counterparty_address = COALESCE($7, counterparty_address),
                billing_cycle = COALESCE($8, billing_cycle),
                amount_net = COALESCE($9, amount_net),
                tax_rate = COALESCE($10, tax_rate),
                tax_exemption_code = COALESCE($11, tax_exemption_code),
                apply_withholding = COALESCE($12, apply_withholding),
                withholding_rate = COALESCE($13, withholding_rate),
                series_code = COALESCE($14, series_code),
                auto_bill = COALESCE($15, auto_bill),
                auto_renew = COALESCE($16, auto_renew),
                renewal_notice_days = COALESCE($17, renewal_notice_days),
                end_date = COALESCE($18, end_date),
                next_billing_date = COALESCE($19, next_billing_date),
                description = COALESCE($20, description),
                notes = COALESCE($21, notes),
                updated_at = NOW()
            WHERE tenant_id = $22 AND id = $23
            RETURNING id, contract_number, title, contract_type, category,
                      counterparty_name, counterparty_nif, counterparty_email, counterparty_phone,
                      counterparty_address, billing_cycle, currency, amount_net, tax_rate,
                      tax_exemption_code, is_service, apply_withholding, withholding_rate,
                      apply_stamp_duty, stamp_duty_rate, series_code, document_type,
                      auto_bill, auto_renew, renewal_notice_days, start_date, end_date,
                      next_billing_date, last_billed_at, status, description, notes,
                      created_by, created_at
            "#,
        )
        .bind(req.title.as_deref())
        .bind(req.category.as_deref().map(|s| s.to_uppercase()))
        .bind(req.counterparty_name.as_deref())
        .bind(req.counterparty_nif.as_deref())
        .bind(req.counterparty_email.as_deref())
        .bind(req.counterparty_phone.as_deref())
        .bind(req.counterparty_address.as_deref())
        .bind(req.billing_cycle.as_deref().map(|s| s.to_uppercase()))
        .bind(req.amount_net)
        .bind(req.tax_rate)
        .bind(req.tax_exemption_code.as_deref())
        .bind(req.apply_withholding)
        .bind(req.withholding_rate)
        .bind(req.series_code.as_deref())
        .bind(req.auto_bill)
        .bind(req.auto_renew)
        .bind(req.renewal_notice_days)
        .bind(req.end_date)
        .bind(req.next_billing_date)
        .bind(req.description.as_deref())
        .bind(req.notes.as_deref())
        .bind(tenant_id)
        .bind(contract_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        match row {
            Some(r) => Ok(Self::row_to_contract(&r, today)),
            None => Err(DomainError::invalid("Contrato não encontrado.")),
        }
    }

    pub async fn update_status(
        &self,
        tenant_id: Uuid,
        contract_id: Uuid,
        status: &str,
    ) -> Result<(), DomainError> {
        let normalized = status.trim().to_uppercase();
        if !matches!(
            normalized.as_str(),
            "DRAFT" | "ACTIVE" | "SUSPENDED" | "EXPIRED" | "CANCELLED"
        ) {
            return Err(DomainError::invalid("Estado de contrato inválido."));
        }

        let affected = sqlx::query(
            "UPDATE kudiba_core.commercial_contracts SET status = $1, updated_at = NOW() WHERE tenant_id = $2 AND id = $3",
        )
        .bind(&normalized)
        .bind(tenant_id)
        .bind(contract_id)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?
        .rows_affected();

        if affected == 0 {
            return Err(DomainError::invalid("Contrato não encontrado."));
        }
        Ok(())
    }

    pub async fn renew_contract(
        &self,
        tenant_id: Uuid,
        contract_id: Uuid,
        req: RenewContractRequest,
    ) -> Result<CommercialContractDto, DomainError> {
        let today = Utc::now().date_naive();
        let existing = sqlx::query(
            "SELECT billing_cycle, end_date, amount_net FROM kudiba_core.commercial_contracts WHERE tenant_id = $1 AND id = $2",
        )
        .bind(tenant_id)
        .bind(contract_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        let Some(ex) = existing else {
            return Err(DomainError::invalid("Contrato não encontrado."));
        };

        let billing_cycle: String = ex.get("billing_cycle");
        let current_end: Option<NaiveDate> = ex.get("end_date");
        let current_amount: Decimal = ex.get("amount_net");
        let base_date = current_end.unwrap_or(today).max(today);
        let months = req
            .extend_months
            .unwrap_or_else(|| cycle_months(&billing_cycle).max(12));
        let target_end = req
            .new_end_date
            .unwrap_or_else(|| add_months_clamped(base_date, months));
        let new_amount = req.new_amount_net.unwrap_or(current_amount);

        let row = sqlx::query(
            r#"
            UPDATE kudiba_core.commercial_contracts
            SET end_date = $1,
                amount_net = $2,
                status = 'ACTIVE',
                updated_at = NOW()
            WHERE tenant_id = $3 AND id = $4
            RETURNING id, contract_number, title, contract_type, category,
                      counterparty_name, counterparty_nif, counterparty_email, counterparty_phone,
                      counterparty_address, billing_cycle, currency, amount_net, tax_rate,
                      tax_exemption_code, is_service, apply_withholding, withholding_rate,
                      apply_stamp_duty, stamp_duty_rate, series_code, document_type,
                      auto_bill, auto_renew, renewal_notice_days, start_date, end_date,
                      next_billing_date, last_billed_at, status, description, notes,
                      created_by, created_at
            "#,
        )
        .bind(target_end)
        .bind(new_amount)
        .bind(tenant_id)
        .bind(contract_id)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        Ok(Self::row_to_contract(&row, today))
    }

    async fn resolve_series_code(
        &self,
        tenant_id: Uuid,
        doc_type: &str,
        preferred_series: &str,
        fiscal_year: i32,
    ) -> Result<String, DomainError> {
        let exact: Option<String> = sqlx::query_scalar(
            "SELECT series_code FROM kudiba_core.series_fiscais \
             WHERE tenant_id = $1 AND document_type = $2 AND series_code = $3 AND fiscal_year = $4 AND is_active = TRUE \
             LIMIT 1",
        )
        .bind(tenant_id)
        .bind(doc_type)
        .bind(preferred_series)
        .bind(fiscal_year)
        .fetch_optional(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        if let Some(code) = exact {
            return Ok(code);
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

        Ok(fallback.unwrap_or_else(|| preferred_series.to_string()))
    }

    pub async fn bill_contract(
        &self,
        tenant_id: Uuid,
        contract_id: Uuid,
        actor: &str,
        req: BillContractRequest,
    ) -> Result<CommercialContractBillingDto, DomainError> {
        let today = Utc::now().date_naive();
        let row = sqlx::query(
            r#"
            SELECT id, contract_number, title, contract_type, category,
                   counterparty_name, counterparty_nif, counterparty_email, counterparty_phone,
                   counterparty_address, billing_cycle, currency, amount_net, tax_rate,
                   tax_exemption_code, is_service, apply_withholding, withholding_rate,
                   apply_stamp_duty, stamp_duty_rate, series_code, document_type,
                   auto_bill, auto_renew, renewal_notice_days, start_date, end_date,
                   next_billing_date, last_billed_at, status, description, notes,
                   created_by, created_at
            FROM kudiba_core.commercial_contracts
            WHERE tenant_id = $1 AND id = $2
            "#,
        )
        .bind(tenant_id)
        .bind(contract_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        let Some(r) = row else {
            return Err(DomainError::invalid("Contrato não encontrado."));
        };

        let contract = Self::row_to_contract(&r, today);
        if contract.status != "ACTIVE" {
            return Err(DomainError::invalid(
                "Apenas contratos no estado ACTIVE podem ser faturados.",
            ));
        }
        if contract.contract_type != "CUSTOMER" {
            return Err(DomainError::invalid(
                "A emissão de fatura recorrente aplica-se a contratos de Clientes (CUSTOMER).",
            ));
        }

        let billing_date = req.billing_date.unwrap_or(contract.next_billing_date);
        let period_key = compute_period_key(billing_date, &contract.billing_cycle);

        let already_billed: Option<Uuid> = sqlx::query_scalar(
            "SELECT id FROM kudiba_core.commercial_contract_billings \
             WHERE tenant_id = $1 AND contract_id = $2 AND period_key = $3 AND status = 'ISSUED'",
        )
        .bind(tenant_id)
        .bind(contract_id)
        .bind(&period_key)
        .fetch_optional(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        if already_billed.is_some() {
            return Err(DomainError::invalid(format!(
                "O contrato {} já foi faturado para o período {}.",
                contract.contract_number, period_key
            )));
        }

        let doc_type = req
            .document_type
            .unwrap_or_else(|| contract.document_type.clone())
            .trim()
            .to_uppercase();
        let fiscal_year = Utc::now().year();
        let preferred_series = req
            .series_code
            .unwrap_or_else(|| contract.series_code.clone());
        let series_code = self
            .resolve_series_code(tenant_id, &doc_type, &preferred_series, fiscal_year)
            .await?;

        let line_description = format!(
            "{} — Contrato {} ({})",
            contract.title, contract.contract_number, period_key
        );

        let issue_cmd = IssueInvoiceCommand {
            actor_user_id: Some(actor.to_string()),
            tenant_id,
            document_type: doc_type,
            series_code,
            fiscal_year,
            customer_name: contract.counterparty_name.clone(),
            customer_address: contract.counterparty_address.clone(),
            customer_city: Some("Luanda".to_string()),
            customer_country: Some("AO".to_string()),
            customer_nif: contract.counterparty_nif.clone(),
            source_document_number: Some(contract.contract_number.clone()),
            payment_methods: vec!["TRANSFERENCIA".to_string()],
            payment_amounts: Vec::new(),
            withholding_total: None,
            apply_withholding: Some(contract.apply_withholding),
            withholding_rate: if contract.apply_withholding {
                Some(contract.withholding_rate)
            } else {
                None
            },
            stamp_duty_total: None,
            apply_stamp_duty: Some(contract.apply_stamp_duty),
            stamp_duty_rate: contract.stamp_duty_rate,
            currency: contract.currency.clone(),
            lines: vec![InvoiceLineInput {
                product_code: contract.contract_number.clone(),
                description: line_description,
                quantity: Decimal::ONE,
                unit_price: contract.amount_net,
                discount_amount: None,
                tax_rate: contract.tax_rate,
                tax_exemption_code: contract.tax_exemption_code.clone(),
                is_service: Some(contract.is_service),
                service_type: if contract.is_service {
                    Some("SG".to_string())
                } else {
                    None
                },
                subject_to_withholding: None,
                withholding_rate: None,
            }],
            is_contingency: false,
            key_version: "1".to_string(),
            transport: None,
            cash_session_id: None,
        };

        let issued = self.issue_invoice.execute(issue_cmd).await?;

        let billing_id = Uuid::new_v4();
        let created_at: DateTime<Utc> = sqlx::query_scalar(
            r#"
            INSERT INTO kudiba_core.commercial_contract_billings (
                id, tenant_id, contract_id, period_key, billing_date,
                invoice_id, invoice_number, gross_total, status, billed_by
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ISSUED', $9)
            ON CONFLICT (tenant_id, contract_id, period_key)
            DO UPDATE SET
                invoice_id = EXCLUDED.invoice_id,
                invoice_number = EXCLUDED.invoice_number,
                gross_total = EXCLUDED.gross_total,
                status = 'ISSUED',
                error_message = NULL,
                billed_by = EXCLUDED.billed_by
            RETURNING created_at
            "#,
        )
        .bind(billing_id)
        .bind(tenant_id)
        .bind(contract_id)
        .bind(&period_key)
        .bind(billing_date)
        .bind(issued.invoice_id)
        .bind(&issued.document_number)
        .bind(issued.gross_total)
        .bind(actor)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        let next_date = advance_billing_date(billing_date, &contract.billing_cycle);
        let new_status = if contract.billing_cycle == "ONE_TIME" {
            "EXPIRED"
        } else {
            "ACTIVE"
        };
        sqlx::query(
            r#"
            UPDATE kudiba_core.commercial_contracts
            SET next_billing_date = $1,
                last_billed_at = NOW(),
                status = $2,
                updated_at = NOW()
            WHERE tenant_id = $3 AND id = $4
            "#,
        )
        .bind(next_date)
        .bind(new_status)
        .bind(tenant_id)
        .bind(contract_id)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        Ok(CommercialContractBillingDto {
            id: billing_id,
            contract_id,
            contract_number: contract.contract_number,
            contract_title: contract.title,
            counterparty_name: contract.counterparty_name,
            period_key,
            billing_date,
            invoice_id: Some(issued.invoice_id),
            invoice_number: Some(issued.document_number),
            gross_total: issued.gross_total,
            status: "ISSUED".to_string(),
            error_message: None,
            billed_by: Some(actor.to_string()),
            created_at,
        })
    }

    pub async fn run_due_billings(
        &self,
        tenant_id: Uuid,
        actor: &str,
        req: RunDueBillingsRequest,
    ) -> Result<RunDueBillingsResultDto, DomainError> {
        let ref_date = req
            .reference_date
            .unwrap_or_else(|| Utc::now().date_naive());

        let mut auto_renewed_count = 0_usize;
        let mut expired_count = 0_usize;

        let expired_rows = sqlx::query(
            r#"
            SELECT id, billing_cycle, end_date, auto_renew
            FROM kudiba_core.commercial_contracts
            WHERE tenant_id = $1
              AND status = 'ACTIVE'
              AND end_date IS NOT NULL
              AND end_date < $2
            "#,
        )
        .bind(tenant_id)
        .bind(ref_date)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        for row in expired_rows {
            let cid: Uuid = row.get("id");
            let auto_renew: bool = row.get("auto_renew");
            if auto_renew {
                let cycle: String = row.get("billing_cycle");
                let old_end: NaiveDate = row.get("end_date");
                let new_end = add_months_clamped(old_end, cycle_months(&cycle).max(12));
                let _ = sqlx::query(
                    "UPDATE kudiba_core.commercial_contracts SET end_date = $1, updated_at = NOW() WHERE tenant_id = $2 AND id = $3",
                )
                .bind(new_end)
                .bind(tenant_id)
                .bind(cid)
                .execute(&self.pool)
                .await;
                auto_renewed_count += 1;
            } else {
                let _ = sqlx::query(
                    "UPDATE kudiba_core.commercial_contracts SET status = 'EXPIRED', updated_at = NOW() WHERE tenant_id = $1 AND id = $2",
                )
                .bind(tenant_id)
                .bind(cid)
                .execute(&self.pool)
                .await;
                expired_count += 1;
            }
        }

        let due_ids: Vec<Uuid> = sqlx::query_scalar(
            r#"
            SELECT id
            FROM kudiba_core.commercial_contracts
            WHERE tenant_id = $1
              AND status = 'ACTIVE'
              AND contract_type = 'CUSTOMER'
              AND auto_bill = TRUE
              AND next_billing_date <= $2
            ORDER BY next_billing_date ASC
            "#,
        )
        .bind(tenant_id)
        .bind(ref_date)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        let contracts_checked = due_ids.len();
        let mut invoices_issued = 0_usize;
        let mut failed_count = 0_usize;
        let mut total_billed_amount = Decimal::ZERO;
        let mut items = Vec::new();

        for cid in due_ids {
            match self
                .bill_contract(
                    tenant_id,
                    cid,
                    actor,
                    BillContractRequest {
                        billing_date: None,
                        series_code: None,
                        document_type: None,
                    },
                )
                .await
            {
                Ok(billing) => {
                    invoices_issued += 1;
                    total_billed_amount += billing.gross_total;
                    items.push(billing);
                }
                Err(err) => {
                    failed_count += 1;
                    tracing::warn!(contract_id = %cid, error = %err, "Falha na faturação recorrente de contrato");
                }
            }
        }

        Ok(RunDueBillingsResultDto {
            reference_date: ref_date,
            contracts_checked,
            invoices_issued,
            failed_count,
            auto_renewed_count,
            expired_count,
            total_billed_amount,
            items,
        })
    }

    pub async fn list_billings(
        &self,
        tenant_id: Uuid,
        contract_id: Option<Uuid>,
    ) -> Result<Vec<CommercialContractBillingDto>, DomainError> {
        let rows = sqlx::query(
            r#"
            SELECT b.id, b.contract_id, c.contract_number, c.title AS contract_title,
                   c.counterparty_name, b.period_key, b.billing_date, b.invoice_id,
                   b.invoice_number, b.gross_total, b.status, b.error_message,
                   b.billed_by, b.created_at
            FROM kudiba_core.commercial_contract_billings b
            JOIN kudiba_core.commercial_contracts c ON c.id = b.contract_id
            WHERE b.tenant_id = $1
              AND ($2::uuid IS NULL OR b.contract_id = $2)
            ORDER BY b.created_at DESC
            LIMIT 200
            "#,
        )
        .bind(tenant_id)
        .bind(contract_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        Ok(rows
            .into_iter()
            .map(|r| CommercialContractBillingDto {
                id: r.get("id"),
                contract_id: r.get("contract_id"),
                contract_number: r.get("contract_number"),
                contract_title: r.get("contract_title"),
                counterparty_name: r.get("counterparty_name"),
                period_key: r.get("period_key"),
                billing_date: r.get("billing_date"),
                invoice_id: r.get("invoice_id"),
                invoice_number: r.get("invoice_number"),
                gross_total: r.get("gross_total"),
                status: r.get("status"),
                error_message: r.get("error_message"),
                billed_by: r.get("billed_by"),
                created_at: r.get("created_at"),
            })
            .collect())
    }

    pub async fn run_background_cycle(&self) {
        let tenant_ids: Vec<Uuid> = match sqlx::query_scalar("SELECT id FROM kudiba_core.tenants")
            .fetch_all(&self.pool)
            .await
        {
            Ok(ids) => ids,
            Err(err) => {
                tracing::debug!(error = %err, "Worker de contratos recorrentes aguardando base de dados");
                return;
            }
        };

        for tenant_id in tenant_ids {
            let res = crate::config::with_tenant_context(
                Some(tenant_id),
                self.run_due_billings(
                    tenant_id,
                    "recurring-billing-worker",
                    RunDueBillingsRequest::default(),
                ),
            )
            .await;
            if let Ok(summary) = res {
                if summary.invoices_issued > 0
                    || summary.auto_renewed_count > 0
                    || summary.expired_count > 0
                {
                    tracing::info!(
                        tenant_id = %tenant_id,
                        invoices_issued = summary.invoices_issued,
                        auto_renewed = summary.auto_renewed_count,
                        expired = summary.expired_count,
                        "Ciclo automático de contratos recorrentes executado"
                    );
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn advances_billing_dates_with_month_end_clamping() {
        let jan31 = NaiveDate::from_ymd_opt(2026, 1, 31).unwrap();
        assert_eq!(
            advance_billing_date(jan31, "MONTHLY"),
            NaiveDate::from_ymd_opt(2026, 2, 28).unwrap()
        );
        assert_eq!(
            advance_billing_date(jan31, "QUARTERLY"),
            NaiveDate::from_ymd_opt(2026, 4, 30).unwrap()
        );
        assert_eq!(
            advance_billing_date(jan31, "ANNUAL"),
            NaiveDate::from_ymd_opt(2027, 1, 31).unwrap()
        );
    }

    #[test]
    fn computes_period_keys_and_mrr_equivalents() {
        let apr15 = NaiveDate::from_ymd_opt(2026, 4, 15).unwrap();
        assert_eq!(compute_period_key(apr15, "MONTHLY"), "2026-04");
        assert_eq!(compute_period_key(apr15, "QUARTERLY"), "2026-Q2");
        assert_eq!(compute_period_key(apr15, "SEMIANNUAL"), "2026-H1");
        assert_eq!(compute_period_key(apr15, "ANNUAL"), "2026");

        assert_eq!(
            compute_monthly_equivalent(Decimal::from(120000), "MONTHLY"),
            Decimal::from(120000)
        );
        assert_eq!(
            compute_monthly_equivalent(Decimal::from(300000), "QUARTERLY"),
            Decimal::from(100000)
        );
        assert_eq!(
            compute_monthly_equivalent(Decimal::from(1200000), "ANNUAL"),
            Decimal::from(100000)
        );
        assert_eq!(
            compute_monthly_equivalent(Decimal::from(500000), "ONE_TIME"),
            Decimal::ZERO
        );
    }
}
