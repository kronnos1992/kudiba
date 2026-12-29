use std::sync::Arc;
use std::time::Instant;

use chrono::{DateTime, Datelike, Duration, Utc};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::{PgPool, Row};
use uuid::Uuid;

use crate::application::commands::commercial_contracts::{
    CommercialContractService, RunDueBillingsRequest,
};
use crate::domain::error::DomainError;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScheduledJobDto {
    pub id: Uuid,
    pub job_code: String,
    pub name: String,
    pub job_type: String,
    pub schedule_preset: String,
    pub channel: String,
    pub recipients: Option<String>,
    pub config: serde_json::Value,
    pub is_enabled: bool,
    pub last_run_at: Option<DateTime<Utc>>,
    pub last_status: Option<String>,
    pub last_summary: Option<String>,
    pub next_run_at: DateTime<Utc>,
    pub created_by: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScheduledJobRunDto {
    pub id: Uuid,
    pub job_id: Uuid,
    pub job_code: String,
    pub job_name: String,
    pub job_type: String,
    pub trigger_source: String,
    pub status: String,
    pub duration_ms: i32,
    pub items_processed: i32,
    pub summary: String,
    pub details: serde_json::Value,
    pub executed_by: Option<String>,
    pub started_at: DateTime<Utc>,
    pub finished_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateScheduledJobRequest {
    pub name: String,
    pub job_type: String,
    pub schedule_preset: Option<String>,
    pub channel: Option<String>,
    pub recipients: Option<String>,
    pub config: Option<serde_json::Value>,
    pub is_enabled: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateScheduledJobRequest {
    pub name: Option<String>,
    pub schedule_preset: Option<String>,
    pub channel: Option<String>,
    pub recipients: Option<String>,
    pub config: Option<serde_json::Value>,
    pub is_enabled: Option<bool>,
}

pub fn compute_next_run_at(from: DateTime<Utc>, preset: &str) -> DateTime<Utc> {
    match preset.trim().to_uppercase().as_str() {
        "HOURLY" => from + Duration::hours(1),
        "DAILY_08:00" | "DAILY" => from + Duration::days(1),
        "WEEKLY_MON_08:00" | "WEEKLY" => from + Duration::days(7),
        "MONTHLY_DAY_01" | "MONTHLY_DAY_10" | "MONTHLY" => from + Duration::days(30),
        _ => from + Duration::days(1),
    }
}

pub struct SchedulerService {
    pool: PgPool,
    contracts: Arc<CommercialContractService>,
}

impl SchedulerService {
    pub fn new(pool: PgPool, contracts: Arc<CommercialContractService>) -> Self {
        Self { pool, contracts }
    }

    pub async fn seed_default_jobs(&self, tenant_id: Uuid) -> Result<(), DomainError> {
        let defaults = [
            (
                "AUTO-CONTRACTS",
                "Faturação Automática de Contratos Recorrentes",
                "CONTRACT_BILLING",
                "DAILY_08:00",
                "INTERNAL",
                json!({ "auto_renew": true }),
            ),
            (
                "AUTO-OVERDUE",
                "Alertas de Cobrança de Faturas Vencidas",
                "OVERDUE_INVOICE_ALERTS",
                "DAILY_08:00",
                "BOTH",
                json!({ "grace_days": 30 }),
            ),
            (
                "AUTO-AMORT",
                "Processamento Mensal de Amortizações (Imobilizado)",
                "ASSET_DEPRECIATION_REMINDER",
                "MONTHLY_DAY_01",
                "EMAIL",
                json!({ "legal_ref": "Decreto Presidencial n.º 207/15" }),
            ),
            (
                "AUTO-SAFT-IVA",
                "Lembrete Fiscal SAF-T (AO) & Declaração de IVA",
                "SAFT_IVA_REMINDER",
                "MONTHLY_DAY_10",
                "BOTH",
                json!({ "deadline_day": 15 }),
            ),
            (
                "AUTO-DIGEST",
                "Relatório Executivo Periódico (Vendas, MRR & CRM)",
                "EXECUTIVE_DIGEST",
                "WEEKLY_MON_08:00",
                "EMAIL",
                json!({ "include_crm": true, "include_contracts": true }),
            ),
        ];

        for (code, name, job_type, preset, channel, cfg) in defaults {
            let next_run = compute_next_run_at(Utc::now(), preset);
            sqlx::query(
                r#"
                INSERT INTO kudiba_core.scheduled_jobs (
                    id, tenant_id, job_code, name, job_type, schedule_preset,
                    channel, config, is_enabled, next_run_at, created_by
                ) VALUES (
                    gen_random_uuid(), $1, $2, $3, $4, $5,
                    $6, $7, TRUE, $8, 'system'
                )
                ON CONFLICT (tenant_id, job_code) DO NOTHING
                "#,
            )
            .bind(tenant_id)
            .bind(code)
            .bind(name)
            .bind(job_type)
            .bind(preset)
            .bind(channel)
            .bind(cfg)
            .bind(next_run)
            .execute(&self.pool)
            .await
            .map_err(|e| DomainError::Persistence(e.to_string()))?;
        }
        Ok(())
    }

    pub async fn list_jobs(&self, tenant_id: Uuid) -> Result<Vec<ScheduledJobDto>, DomainError> {
        let count: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM kudiba_core.scheduled_jobs WHERE tenant_id = $1",
        )
        .bind(tenant_id)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        if count == 0 {
            self.seed_default_jobs(tenant_id).await?;
        }

        let rows = sqlx::query(
            r#"
            SELECT id, job_code, name, job_type, schedule_preset, channel, recipients,
                   config, is_enabled, last_run_at, last_status, last_summary,
                   next_run_at, created_by, created_at
            FROM kudiba_core.scheduled_jobs
            WHERE tenant_id = $1
            ORDER BY created_at ASC
            "#,
        )
        .bind(tenant_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        Ok(rows
            .into_iter()
            .map(|r| ScheduledJobDto {
                id: r.get("id"),
                job_code: r.get("job_code"),
                name: r.get("name"),
                job_type: r.get("job_type"),
                schedule_preset: r.get("schedule_preset"),
                channel: r.get("channel"),
                recipients: r.get("recipients"),
                config: r.get("config"),
                is_enabled: r.get("is_enabled"),
                last_run_at: r.get("last_run_at"),
                last_status: r.get("last_status"),
                last_summary: r.get("last_summary"),
                next_run_at: r.get("next_run_at"),
                created_by: r.get("created_by"),
                created_at: r.get("created_at"),
            })
            .collect())
    }

    pub async fn create_job(
        &self,
        tenant_id: Uuid,
        actor: &str,
        req: CreateScheduledJobRequest,
    ) -> Result<ScheduledJobDto, DomainError> {
        if req.name.trim().is_empty() {
            return Err(DomainError::invalid(
                "O nome da tarefa agendada é obrigatório.",
            ));
        }
        let job_type = req.job_type.trim().to_uppercase();
        if !matches!(
            job_type.as_str(),
            "CONTRACT_BILLING"
                | "OVERDUE_INVOICE_ALERTS"
                | "ASSET_DEPRECIATION_REMINDER"
                | "SAFT_IVA_REMINDER"
                | "EXECUTIVE_DIGEST"
        ) {
            return Err(DomainError::invalid("Tipo de automação inválido."));
        }
        let preset = req
            .schedule_preset
            .unwrap_or_else(|| "DAILY_08:00".to_string())
            .trim()
            .to_uppercase();
        let channel = req
            .channel
            .unwrap_or_else(|| "EMAIL".to_string())
            .trim()
            .to_uppercase();
        let config = req.config.unwrap_or_else(|| json!({}));
        let is_enabled = req.is_enabled.unwrap_or(true);
        let id = Uuid::new_v4();
        let code = format!("JOB-{}", id.simple().to_string()[..6].to_ascii_uppercase());
        let next_run = compute_next_run_at(Utc::now(), &preset);

        let created_at: DateTime<Utc> = sqlx::query_scalar(
            r#"
            INSERT INTO kudiba_core.scheduled_jobs (
                id, tenant_id, job_code, name, job_type, schedule_preset,
                channel, recipients, config, is_enabled, next_run_at, created_by
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
            RETURNING created_at
            "#,
        )
        .bind(id)
        .bind(tenant_id)
        .bind(&code)
        .bind(req.name.trim())
        .bind(&job_type)
        .bind(&preset)
        .bind(&channel)
        .bind(req.recipients.as_deref())
        .bind(&config)
        .bind(is_enabled)
        .bind(next_run)
        .bind(actor)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        Ok(ScheduledJobDto {
            id,
            job_code: code,
            name: req.name.trim().to_string(),
            job_type,
            schedule_preset: preset,
            channel,
            recipients: req.recipients,
            config,
            is_enabled,
            last_run_at: None,
            last_status: None,
            last_summary: None,
            next_run_at: next_run,
            created_by: Some(actor.to_string()),
            created_at,
        })
    }

    pub async fn update_job(
        &self,
        tenant_id: Uuid,
        job_id: Uuid,
        req: UpdateScheduledJobRequest,
    ) -> Result<(), DomainError> {
        let next_run = req
            .schedule_preset
            .as_deref()
            .map(|p| compute_next_run_at(Utc::now(), p));

        let affected = sqlx::query(
            r#"
            UPDATE kudiba_core.scheduled_jobs
            SET name = COALESCE($1, name),
                schedule_preset = COALESCE($2, schedule_preset),
                channel = COALESCE($3, channel),
                recipients = COALESCE($4, recipients),
                config = COALESCE($5, config),
                is_enabled = COALESCE($6, is_enabled),
                next_run_at = COALESCE($7, next_run_at),
                updated_at = NOW()
            WHERE tenant_id = $8 AND id = $9
            "#,
        )
        .bind(req.name.as_deref())
        .bind(req.schedule_preset.as_deref().map(|s| s.to_uppercase()))
        .bind(req.channel.as_deref().map(|s| s.to_uppercase()))
        .bind(req.recipients.as_deref())
        .bind(req.config)
        .bind(req.is_enabled)
        .bind(next_run)
        .bind(tenant_id)
        .bind(job_id)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?
        .rows_affected();

        if affected == 0 {
            return Err(DomainError::invalid("Tarefa agendada não encontrada."));
        }
        Ok(())
    }

    pub async fn run_job(
        &self,
        tenant_id: Uuid,
        job_id: Uuid,
        trigger_source: &str,
        actor: &str,
    ) -> Result<ScheduledJobRunDto, DomainError> {
        let row = sqlx::query(
            r#"
            SELECT id, job_code, name, job_type, schedule_preset, channel, recipients, config
            FROM kudiba_core.scheduled_jobs
            WHERE tenant_id = $1 AND id = $2
            "#,
        )
        .bind(tenant_id)
        .bind(job_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        let Some(job) = row else {
            return Err(DomainError::invalid("Tarefa agendada não encontrada."));
        };

        let job_code: String = job.get("job_code");
        let job_name: String = job.get("name");
        let job_type: String = job.get("job_type");
        let preset: String = job.get("schedule_preset");
        let channel: String = job.get("channel");
        let recipients: Option<String> = job.get("recipients");
        let config: serde_json::Value = job.get("config");

        let started_at = Utc::now();
        let timer = Instant::now();

        let exec_result = self
            .execute_job_logic(
                tenant_id,
                &job_type,
                &channel,
                recipients.as_deref(),
                &config,
                actor,
            )
            .await;

        let finished_at = Utc::now();
        let duration_ms = timer.elapsed().as_millis().min(i32::MAX as u128) as i32;

        let (status, items_processed, summary, details) = match exec_result {
            Ok((count, summary, details)) => ("SUCCESS".to_string(), count, summary, details),
            Err(err) => (
                "FAILED".to_string(),
                0,
                format!("Falha na execução: {err}"),
                json!({ "error": err.to_string() }),
            ),
        };

        let run_id = Uuid::new_v4();
        sqlx::query(
            r#"
            INSERT INTO kudiba_core.scheduled_job_runs (
                id, tenant_id, job_id, job_code, job_name, job_type,
                trigger_source, status, duration_ms, items_processed,
                summary, details, executed_by, started_at, finished_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
            "#,
        )
        .bind(run_id)
        .bind(tenant_id)
        .bind(job_id)
        .bind(&job_code)
        .bind(&job_name)
        .bind(&job_type)
        .bind(trigger_source)
        .bind(&status)
        .bind(duration_ms)
        .bind(items_processed)
        .bind(&summary)
        .bind(&details)
        .bind(actor)
        .bind(started_at)
        .bind(finished_at)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        let next_run = compute_next_run_at(finished_at, &preset);
        sqlx::query(
            r#"
            UPDATE kudiba_core.scheduled_jobs
            SET last_run_at = $1,
                last_status = $2,
                last_summary = $3,
                next_run_at = $4,
                updated_at = NOW()
            WHERE tenant_id = $5 AND id = $6
            "#,
        )
        .bind(finished_at)
        .bind(&status)
        .bind(&summary)
        .bind(next_run)
        .bind(tenant_id)
        .bind(job_id)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        Ok(ScheduledJobRunDto {
            id: run_id,
            job_id,
            job_code,
            job_name,
            job_type,
            trigger_source: trigger_source.to_string(),
            status,
            duration_ms,
            items_processed,
            summary,
            details,
            executed_by: Some(actor.to_string()),
            started_at,
            finished_at,
        })
    }

    async fn execute_job_logic(
        &self,
        tenant_id: Uuid,
        job_type: &str,
        channel: &str,
        recipients: Option<&str>,
        config: &serde_json::Value,
        actor: &str,
    ) -> Result<(i32, String, serde_json::Value), DomainError> {
        match job_type {
            "CONTRACT_BILLING" => {
                let res = self
                    .contracts
                    .run_due_billings(tenant_id, actor, RunDueBillingsRequest::default())
                    .await?;
                let summary = format!(
                    "{} contrato(s) verificado(s): {} fatura(s) emitida(s) ({} Kz), {} renovado(s), {} caducado(s).",
                    res.contracts_checked,
                    res.invoices_issued,
                    res.total_billed_amount,
                    res.auto_renewed_count,
                    res.expired_count
                );
                Ok((
                    res.invoices_issued as i32,
                    summary,
                    json!({
                        "contracts_checked": res.contracts_checked,
                        "invoices_issued": res.invoices_issued,
                        "failed_count": res.failed_count,
                        "auto_renewed_count": res.auto_renewed_count,
                        "expired_count": res.expired_count,
                        "total_billed_amount": res.total_billed_amount,
                    }),
                ))
            }
            "OVERDUE_INVOICE_ALERTS" => {
                let grace_days = config
                    .get("grace_days")
                    .and_then(|v| v.as_i64())
                    .unwrap_or(30)
                    .max(1);
                let rows = sqlx::query(
                    r#"
                    SELECT i.document_number, i.customer_name, i.gross_total, i.issued_at,
                           COALESCE(SUM(p.amount), 0) AS paid_amount
                    FROM kudiba_core.invoices i
                    LEFT JOIN kudiba_core.invoice_payments p
                        ON p.invoice_id = i.id AND p.tenant_id = i.tenant_id
                    WHERE i.tenant_id = $1
                      AND i.document_type = 'FT'
                      AND i.issued_at <= NOW() - ($2 || ' days')::interval
                    GROUP BY i.id
                    HAVING i.gross_total > COALESCE(SUM(p.amount), 0)
                    ORDER BY i.issued_at ASC
                    LIMIT 50
                    "#,
                )
                .bind(tenant_id)
                .bind(grace_days)
                .fetch_all(&self.pool)
                .await
                .map_err(|e| DomainError::Persistence(e.to_string()))?;

                let mut total_overdue = Decimal::ZERO;
                let mut sample = Vec::new();
                for r in &rows {
                    let gross: Decimal = r.get("gross_total");
                    let paid: Decimal = r.get("paid_amount");
                    let balance = (gross - paid).max(Decimal::ZERO);
                    total_overdue += balance;
                    if sample.len() < 10 {
                        sample.push(json!({
                            "document_number": r.get::<String, _>("document_number"),
                            "customer_name": r.get::<String, _>("customer_name"),
                            "balance_due": balance,
                        }));
                    }
                }
                let summary = format!(
                    "{} fatura(s) vencida(s) (> {} dias) totalizando {} Kz em aberto — canal {}.",
                    rows.len(),
                    grace_days,
                    total_overdue,
                    channel
                );
                Ok((
                    rows.len() as i32,
                    summary,
                    json!({
                        "overdue_count": rows.len(),
                        "total_overdue_amount": total_overdue,
                        "grace_days": grace_days,
                        "channel": channel,
                        "recipients": recipients,
                        "sample": sample,
                    }),
                ))
            }
            "ASSET_DEPRECIATION_REMINDER" => {
                let now = Utc::now();
                let period_key = format!("{:04}-{:02}", now.year(), now.month());
                let summary = format!(
                    "Lembrete mensal de amortizações (DP 207/15) disparado para o período {} via {}.",
                    period_key, channel
                );
                Ok((
                    1,
                    summary,
                    json!({
                        "period_key": period_key,
                        "channel": channel,
                        "recipients": recipients,
                        "action_hint": "Aceda a Imobilizado -> Processar Amortizações do Período"
                    }),
                ))
            }
            "SAFT_IVA_REMINDER" => {
                let now = Utc::now();
                let (prev_year, prev_month) = if now.month() == 1 {
                    (now.year() - 1, 12)
                } else {
                    (now.year(), now.month() - 1)
                };
                let doc_count: i64 = sqlx::query_scalar(
                    r#"
                    SELECT COUNT(*) FROM kudiba_core.invoices
                    WHERE tenant_id = $1
                      AND EXTRACT(YEAR FROM issued_at) = $2
                      AND EXTRACT(MONTH FROM issued_at) = $3
                    "#,
                )
                .bind(tenant_id)
                .bind(prev_year)
                .bind(prev_month as i32)
                .fetch_one(&self.pool)
                .await
                .map_err(|e| DomainError::Persistence(e.to_string()))?;

                let period_label = format!("{:04}-{:02}", prev_year, prev_month);
                let summary = format!(
                    "Lembrete SAF-T (AO) & IVA de {}: {} documento(s) pronto(s) para submissão à AGT até dia 15 ({}).",
                    period_label, doc_count, channel
                );
                Ok((
                    doc_count as i32,
                    summary,
                    json!({
                        "period": period_label,
                        "documents_count": doc_count,
                        "channel": channel,
                        "recipients": recipients,
                    }),
                ))
            }
            "EXECUTIVE_DIGEST" => {
                let month_sales: Decimal = sqlx::query_scalar(
                    r#"
                    SELECT COALESCE(SUM(CASE WHEN document_type = 'NC' THEN -gross_total ELSE gross_total END), 0)
                    FROM kudiba_core.invoices
                    WHERE tenant_id = $1
                      AND issued_at >= date_trunc('month', NOW())
                    "#,
                )
                .bind(tenant_id)
                .fetch_one(&self.pool)
                .await
                .map_err(|e| DomainError::Persistence(e.to_string()))?;

                let active_contracts: i64 = sqlx::query_scalar(
                    "SELECT COUNT(*) FROM kudiba_core.commercial_contracts WHERE tenant_id = $1 AND status = 'ACTIVE'",
                )
                .bind(tenant_id)
                .fetch_one(&self.pool)
                .await
                .map_err(|e| DomainError::Persistence(e.to_string()))?;

                let won_deals: i64 = sqlx::query_scalar(
                    "SELECT COUNT(*) FROM kudiba_core.crm_opportunities WHERE tenant_id = $1 AND stage = 'WON'",
                )
                .bind(tenant_id)
                .fetch_one(&self.pool)
                .await
                .map_err(|e| DomainError::Persistence(e.to_string()))?;

                let summary = format!(
                    "Resumo Executivo ({}): Faturação mês {} Kz | {} contrato(s) ativo(s) | {} negócio(s) CRM ganho(s).",
                    channel, month_sales, active_contracts, won_deals
                );
                Ok((
                    1,
                    summary,
                    json!({
                        "month_sales": month_sales,
                        "active_contracts": active_contracts,
                        "won_crm_deals": won_deals,
                        "channel": channel,
                        "recipients": recipients,
                    }),
                ))
            }
            other => Err(DomainError::invalid(format!(
                "Tipo de tarefa não suportado: {other}"
            ))),
        }
    }

    pub async fn list_runs(
        &self,
        tenant_id: Uuid,
        job_id: Option<Uuid>,
    ) -> Result<Vec<ScheduledJobRunDto>, DomainError> {
        let rows = sqlx::query(
            r#"
            SELECT id, job_id, job_code, job_name, job_type, trigger_source, status,
                   duration_ms, items_processed, summary, details, executed_by,
                   started_at, finished_at
            FROM kudiba_core.scheduled_job_runs
            WHERE tenant_id = $1
              AND ($2::uuid IS NULL OR job_id = $2)
            ORDER BY started_at DESC
            LIMIT 100
            "#,
        )
        .bind(tenant_id)
        .bind(job_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        Ok(rows
            .into_iter()
            .map(|r| ScheduledJobRunDto {
                id: r.get("id"),
                job_id: r.get("job_id"),
                job_code: r.get("job_code"),
                job_name: r.get("job_name"),
                job_type: r.get("job_type"),
                trigger_source: r.get("trigger_source"),
                status: r.get("status"),
                duration_ms: r.get("duration_ms"),
                items_processed: r.get("items_processed"),
                summary: r.get("summary"),
                details: r.get("details"),
                executed_by: r.get("executed_by"),
                started_at: r.get("started_at"),
                finished_at: r.get("finished_at"),
            })
            .collect())
    }

    pub async fn run_due_jobs_all_tenants(&self) {
        let tenant_ids: Vec<Uuid> = match sqlx::query_scalar("SELECT id FROM kudiba_core.tenants")
            .fetch_all(&self.pool)
            .await
        {
            Ok(ids) => ids,
            Err(_) => return,
        };

        for tenant_id in tenant_ids {
            let _ = crate::config::with_tenant_context(Some(tenant_id), async {
                let due_jobs: Vec<Uuid> = sqlx::query_scalar(
                    "SELECT id FROM kudiba_core.scheduled_jobs \
                     WHERE tenant_id = $1 AND is_enabled = TRUE AND next_run_at <= NOW()",
                )
                .bind(tenant_id)
                .fetch_all(&self.pool)
                .await
                .unwrap_or_default();

                for job_id in due_jobs {
                    let _ = self
                        .run_job(tenant_id, job_id, "SCHEDULER", "kudiba-scheduler")
                        .await;
                }
            })
            .await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn computes_next_run_for_schedule_presets() {
        let base = DateTime::parse_from_rfc3339("2026-04-01T08:00:00Z")
            .unwrap()
            .with_timezone(&Utc);
        assert_eq!(
            compute_next_run_at(base, "HOURLY"),
            base + Duration::hours(1)
        );
        assert_eq!(
            compute_next_run_at(base, "DAILY_08:00"),
            base + Duration::days(1)
        );
        assert_eq!(
            compute_next_run_at(base, "WEEKLY_MON_08:00"),
            base + Duration::days(7)
        );
        assert_eq!(
            compute_next_run_at(base, "MONTHLY_DAY_01"),
            base + Duration::days(30)
        );
    }
}
