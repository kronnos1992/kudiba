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
pub struct CrmSalespersonDto {
    pub id: Uuid,
    pub name: String,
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
    pub email: Option<String>,
    pub phone: Option<String>,
    pub commission_rate_pct: Option<Decimal>,
    pub monthly_target: Option<Decimal>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateSalespersonRequest {
    pub name: Option<String>,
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
    pub nif: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub address: Option<String>,
    pub city: Option<String>,
    pub source: String,
    pub stage: String,
    pub salesperson_id: Option<Uuid>,
    pub salesperson_name: Option<String>,
    pub notes: Option<String>,
    pub created_by: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateCrmContactRequest {
    pub full_name: String,
    pub company_name: Option<String>,
    pub nif: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub address: Option<String>,
    pub city: Option<String>,
    pub source: Option<String>,
    pub stage: Option<String>,
    pub salesperson_id: Option<Uuid>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateCrmContactRequest {
    pub full_name: Option<String>,
    pub company_name: Option<String>,
    pub nif: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub address: Option<String>,
    pub city: Option<String>,
    pub source: Option<String>,
    pub stage: Option<String>,
    pub salesperson_id: Option<Uuid>,
    pub notes: Option<String>,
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
    pub contact_id: Option<Uuid>,
    pub customer_name: String,
    pub customer_nif: Option<String>,
    pub customer_address: Option<String>,
    pub customer_city: Option<String>,
    pub salesperson_id: Option<Uuid>,
    pub salesperson_name: Option<String>,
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
    pub lost_reason: Option<String>,
    pub items: Vec<InvoiceLineInput>,
    pub notes: Option<String>,
    pub created_by: Option<String>,
    pub closed_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateCrmOpportunityRequest {
    pub title: String,
    pub contact_id: Option<Uuid>,
    pub customer_name: String,
    pub customer_nif: Option<String>,
    pub customer_address: Option<String>,
    pub customer_city: Option<String>,
    pub salesperson_id: Option<Uuid>,
    pub stage: Option<String>,
    pub probability_pct: Option<i32>,
    pub expected_value: Option<Decimal>,
    pub currency: Option<String>,
    pub expected_close_date: Option<NaiveDate>,
    pub commission_rate_pct: Option<Decimal>,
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
    pub probability_pct: Option<i32>,
    pub expected_value: Option<Decimal>,
    pub expected_close_date: Option<NaiveDate>,
    pub commission_rate_pct: Option<Decimal>,
    pub items: Option<Vec<InvoiceLineInput>>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateOpportunityStageRequest {
    pub stage: String,
    pub probability_pct: Option<i32>,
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
    pub stages: Vec<StageSummaryDto>,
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

pub struct CrmService {
    pool: PgPool,
    issue_invoice: Arc<IssueInvoiceUseCase>,
}

impl CrmService {
    pub fn new(pool: PgPool, issue_invoice: Arc<IssueInvoiceUseCase>) -> Self {
        Self {
            pool,
            issue_invoice,
        }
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

        CrmOpportunityDto {
            id: r.get("id"),
            opportunity_code: r.get("opportunity_code"),
            title: r.get("title"),
            contact_id: r.get("contact_id"),
            customer_name: r.get("customer_name"),
            customer_nif: r.get("customer_nif"),
            customer_address: r.get("customer_address"),
            customer_city: r.get("customer_city"),
            salesperson_id: r.get("salesperson_id"),
            salesperson_name: r.get("salesperson_name"),
            stage: r.get("stage"),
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
            lost_reason: r.get("lost_reason"),
            items,
            notes: r.get("notes"),
            created_by: r.get("created_by"),
            closed_at: r.get("closed_at"),
            created_at: r.get("created_at"),
        }
    }

    pub async fn get_dashboard(&self, tenant_id: Uuid) -> Result<CrmDashboardDto, DomainError> {
        let total_contacts: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM kudiba_core.crm_contacts WHERE tenant_id = $1",
        )
        .bind(tenant_id)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        let qualified_leads: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM kudiba_core.crm_contacts WHERE tenant_id = $1 AND stage IN ('QUALIFIED', 'CONVERTED')",
        )
        .bind(tenant_id)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        let opportunities = self.list_opportunities(tenant_id, None, None).await?;
        let mut open_count = 0_i64;
        let mut open_pipeline = Decimal::ZERO;
        let mut weighted_pipeline = Decimal::ZERO;
        let mut won_count = 0_i64;
        let mut won_total = Decimal::ZERO;
        let mut lost_count = 0_i64;
        let mut total_commissions = Decimal::ZERO;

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
                }
                "LOST" => {
                    lost_count += 1;
                }
                _ => {
                    open_count += 1;
                    open_pipeline += opp.expected_value;
                    weighted_pipeline += opp.weighted_value;
                }
            }
        }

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
            stages,
        })
    }

    pub async fn list_salespeople(
        &self,
        tenant_id: Uuid,
    ) -> Result<Vec<CrmSalespersonDto>, DomainError> {
        let rows = sqlx::query(
            r#"
            SELECT s.id, s.name, s.email, s.phone, s.commission_rate_pct, s.monthly_target,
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
                id, tenant_id, name, email, phone, commission_rate_pct, monthly_target
            ) VALUES ($1, $2, $3, $4, $5, $6, $7)
            RETURNING created_at
            "#,
        )
        .bind(id)
        .bind(tenant_id)
        .bind(req.name.trim())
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
                email = COALESCE($2, email),
                phone = COALESCE($3, phone),
                commission_rate_pct = COALESCE($4, commission_rate_pct),
                monthly_target = COALESCE($5, monthly_target),
                is_active = COALESCE($6, is_active),
                updated_at = NOW()
            WHERE tenant_id = $7 AND id = $8
            "#,
        )
        .bind(req.name.as_deref())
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
    ) -> Result<Vec<CrmContactDto>, DomainError> {
        let rows = sqlx::query(
            r#"
            SELECT c.id, c.contact_code, c.full_name, c.company_name, c.nif, c.email, c.phone,
                   c.address, c.city, c.source, c.stage, c.salesperson_id,
                   s.name AS salesperson_name, c.notes, c.created_by, c.created_at
            FROM kudiba_core.crm_contacts c
            LEFT JOIN kudiba_core.crm_salespeople s ON s.id = c.salesperson_id
            WHERE c.tenant_id = $1
              AND ($2::text IS NULL OR c.stage = $2)
            ORDER BY c.created_at DESC
            LIMIT 300
            "#,
        )
        .bind(tenant_id)
        .bind(stage.filter(|v| !v.trim().is_empty() && *v != "ALL"))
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
                nif: r.get("nif"),
                email: r.get("email"),
                phone: r.get("phone"),
                address: r.get("address"),
                city: r.get("city"),
                source: r.get("source"),
                stage: r.get("stage"),
                salesperson_id: r.get("salesperson_id"),
                salesperson_name: r.get("salesperson_name"),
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
        let source = req
            .source
            .unwrap_or_else(|| "DIRECT".to_string())
            .trim()
            .to_uppercase();
        let code = self.next_code(tenant_id, "crm_contacts", "LED").await?;
        let id = Uuid::new_v4();

        let created_at: DateTime<Utc> = sqlx::query_scalar(
            r#"
            INSERT INTO kudiba_core.crm_contacts (
                id, tenant_id, contact_code, full_name, company_name, nif, email, phone,
                address, city, source, stage, salesperson_id, notes, created_by
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
            RETURNING created_at
            "#,
        )
        .bind(id)
        .bind(tenant_id)
        .bind(&code)
        .bind(req.full_name.trim())
        .bind(req.company_name.as_deref())
        .bind(req.nif.as_deref())
        .bind(req.email.as_deref())
        .bind(req.phone.as_deref())
        .bind(req.address.as_deref())
        .bind(req.city.as_deref())
        .bind(&source)
        .bind(&stage)
        .bind(req.salesperson_id)
        .bind(req.notes.as_deref())
        .bind(actor)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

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

        Ok(CrmContactDto {
            id,
            contact_code: code,
            full_name: req.full_name.trim().to_string(),
            company_name: req.company_name,
            nif: req.nif,
            email: req.email,
            phone: req.phone,
            address: req.address,
            city: req.city,
            source,
            stage,
            salesperson_id: req.salesperson_id,
            salesperson_name,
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
        let stage = req.stage.as_deref().map(|s| s.trim().to_uppercase());
        if let Some(ref st) = stage {
            if !matches!(
                st.as_str(),
                "NEW" | "CONTACTED" | "QUALIFIED" | "CONVERTED" | "DISQUALIFIED"
            ) {
                return Err(DomainError::invalid("Estado de lead/contacto inválido."));
            }
        }
        let affected = sqlx::query(
            r#"
            UPDATE kudiba_core.crm_contacts
            SET full_name = COALESCE($1, full_name),
                company_name = COALESCE($2, company_name),
                nif = COALESCE($3, nif),
                email = COALESCE($4, email),
                phone = COALESCE($5, phone),
                address = COALESCE($6, address),
                city = COALESCE($7, city),
                source = COALESCE($8, source),
                stage = COALESCE($9, stage),
                salesperson_id = COALESCE($10, salesperson_id),
                notes = COALESCE($11, notes),
                updated_at = NOW()
            WHERE tenant_id = $12 AND id = $13
            "#,
        )
        .bind(req.full_name.as_deref())
        .bind(req.company_name.as_deref())
        .bind(req.nif.as_deref())
        .bind(req.email.as_deref())
        .bind(req.phone.as_deref())
        .bind(req.address.as_deref())
        .bind(req.city.as_deref())
        .bind(req.source.as_deref().map(|s| s.to_uppercase()))
        .bind(stage.as_deref())
        .bind(req.salesperson_id)
        .bind(req.notes.as_deref())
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

    pub async fn convert_contact_to_opportunity(
        &self,
        tenant_id: Uuid,
        contact_id: Uuid,
        actor: &str,
        req: ConvertContactToOpportunityRequest,
    ) -> Result<CrmOpportunityDto, DomainError> {
        let row = sqlx::query(
            r#"
            SELECT full_name, company_name, nif, address, city, salesperson_id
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
                    contact_id: Some(contact_id),
                    customer_name,
                    customer_nif: nif,
                    customer_address: address,
                    customer_city: city,
                    salesperson_id: sp_id,
                    stage: Some("QUALIFIED".to_string()),
                    probability_pct: Some(40),
                    expected_value: req.expected_value,
                    currency: Some("AOA".to_string()),
                    expected_close_date: req.expected_close_date,
                    commission_rate_pct: None,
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

    pub async fn list_opportunities(
        &self,
        tenant_id: Uuid,
        stage: Option<&str>,
        salesperson_id: Option<Uuid>,
    ) -> Result<Vec<CrmOpportunityDto>, DomainError> {
        let rows = sqlx::query(
            r#"
            SELECT o.id, o.opportunity_code, o.title, o.contact_id, o.customer_name,
                   o.customer_nif, o.customer_address, o.customer_city, o.salesperson_id,
                   s.name AS salesperson_name, o.stage, o.probability_pct, o.expected_value,
                   o.currency, o.expected_close_date, o.commission_rate_pct, o.commission_amount,
                   o.proforma_id, o.proforma_number, o.invoice_id, o.invoice_number,
                   o.lost_reason, o.items, o.notes, o.created_by, o.closed_at, o.created_at
            FROM kudiba_core.crm_opportunities o
            LEFT JOIN kudiba_core.crm_salespeople s ON s.id = o.salesperson_id
            WHERE o.tenant_id = $1
              AND ($2::text IS NULL OR o.stage = $2)
              AND ($3::uuid IS NULL OR o.salesperson_id = $3)
            ORDER BY o.created_at DESC
            LIMIT 300
            "#,
        )
        .bind(tenant_id)
        .bind(stage.filter(|v| !v.trim().is_empty() && *v != "ALL"))
        .bind(salesperson_id)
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

        sqlx::query(
            r#"
            INSERT INTO kudiba_core.crm_opportunities (
                id, tenant_id, opportunity_code, title, contact_id, customer_name, customer_nif,
                customer_address, customer_city, salesperson_id, stage, probability_pct,
                expected_value, currency, expected_close_date, commission_rate_pct,
                commission_amount, items, notes, created_by, closed_at
            ) VALUES (
                $1, $2, $3, $4, $5, $6, $7,
                $8, $9, $10, $11, $12,
                $13, $14, $15, $16,
                $17, $18, $19, $20, $21
            )
            "#,
        )
        .bind(id)
        .bind(tenant_id)
        .bind(&code)
        .bind(req.title.trim())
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
        .bind(items_json)
        .bind(req.notes.as_deref())
        .bind(actor)
        .bind(closed_at)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        self.get_opportunity(tenant_id, id).await
    }

    pub async fn get_opportunity(
        &self,
        tenant_id: Uuid,
        opp_id: Uuid,
    ) -> Result<CrmOpportunityDto, DomainError> {
        let row = sqlx::query(
            r#"
            SELECT o.id, o.opportunity_code, o.title, o.contact_id, o.customer_name,
                   o.customer_nif, o.customer_address, o.customer_city, o.salesperson_id,
                   s.name AS salesperson_name, o.stage, o.probability_pct, o.expected_value,
                   o.currency, o.expected_close_date, o.commission_rate_pct, o.commission_amount,
                   o.proforma_id, o.proforma_number, o.invoice_id, o.invoice_number,
                   o.lost_reason, o.items, o.notes, o.created_by, o.closed_at, o.created_at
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
                items = COALESCE($11, items),
                notes = COALESCE($12, notes),
                updated_at = NOW()
            WHERE tenant_id = $13 AND id = $14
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
        .bind(items_json)
        .bind(req.notes.as_deref())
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
        req: UpdateOpportunityStageRequest,
    ) -> Result<CrmOpportunityDto, DomainError> {
        let stage = req.stage.trim().to_uppercase();
        if !matches!(
            stage.as_str(),
            "LEAD" | "QUALIFIED" | "PROPOSAL" | "NEGOTIATION" | "WON" | "LOST"
        ) {
            return Err(DomainError::invalid("Etapa do funil inválida."));
        }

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

        sqlx::query(
            r#"
            UPDATE kudiba_core.crm_opportunities
            SET stage = $1,
                probability_pct = $2,
                commission_amount = $3,
                lost_reason = COALESCE($4, lost_reason),
                closed_at = $5,
                updated_at = NOW()
            WHERE tenant_id = $6 AND id = $7
            "#,
        )
        .bind(&stage)
        .bind(prob)
        .bind(commission_amount)
        .bind(req.lost_reason.as_deref())
        .bind(closed_at)
        .bind(tenant_id)
        .bind(opp_id)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        self.get_opportunity(tenant_id, opp_id).await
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

        sqlx::query(
            r#"
            UPDATE kudiba_core.crm_opportunities
            SET proforma_id = $1,
                proforma_number = $2,
                expected_value = $3,
                stage = $4,
                probability_pct = $5,
                updated_at = NOW()
            WHERE tenant_id = $6 AND id = $7
            "#,
        )
        .bind(proforma_id)
        .bind(&proforma_number)
        .bind(gross_total)
        .bind(next_stage)
        .bind(next_prob)
        .bind(tenant_id)
        .bind(opp_id)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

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
            LIMIT 250
            "#,
        )
        .bind(tenant_id)
        .bind(opportunity_id)
        .bind(status.filter(|v| !v.trim().is_empty() && *v != "ALL"))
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
}
