use chrono::{DateTime, NaiveDate, Utc};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use sqlx::{PgPool, Row};
use uuid::Uuid;

use crate::domain::error::DomainError;

#[derive(Debug, Clone, Deserialize)]
pub struct FiscalMapFilter {
    pub fiscal_year: i32,
    pub fiscal_month: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
pub struct WithholdingMapLineDto {
    pub invoice_id: Uuid,
    pub document_number: String,
    pub document_type: String,
    pub issued_at: DateTime<Utc>,
    pub customer_name: String,
    pub customer_nif: String,
    pub net_total: Decimal,
    pub withholding_total: Decimal,
    pub gross_total: Decimal,
}

#[derive(Debug, Clone, Serialize)]
pub struct WithholdingMapDto {
    pub fiscal_year: i32,
    pub fiscal_month: Option<u32>,
    pub period_start: NaiveDate,
    pub period_end: NaiveDate,
    pub documents_count: usize,
    pub total_taxable_base: Decimal,
    pub total_withholding: Decimal,
    pub lines: Vec<WithholdingMapLineDto>,
}

#[derive(Debug, Clone, Serialize)]
pub struct StampDutyMapLineDto {
    pub invoice_id: Uuid,
    pub document_number: String,
    pub document_type: String,
    pub issued_at: DateTime<Utc>,
    pub customer_name: String,
    pub customer_nif: String,
    pub gross_total: Decimal,
    pub stamp_duty_total: Decimal,
}

#[derive(Debug, Clone, Serialize)]
pub struct StampDutyMapDto {
    pub fiscal_year: i32,
    pub fiscal_month: Option<u32>,
    pub period_start: NaiveDate,
    pub period_end: NaiveDate,
    pub documents_count: usize,
    pub total_base_amount: Decimal,
    pub total_stamp_duty: Decimal,
    pub lines: Vec<StampDutyMapLineDto>,
}

#[derive(Debug, Clone, Serialize)]
pub struct VatCustomerAnnexLineDto {
    pub customer_nif: String,
    pub customer_name: String,
    pub documents_count: i64,
    pub taxable_base: Decimal,
    pub vat_liquidated: Decimal,
    pub withholding_total: Decimal,
    pub gross_total: Decimal,
}

#[derive(Debug, Clone, Serialize)]
pub struct VatCustomersAnnexDto {
    pub fiscal_year: i32,
    pub fiscal_month: Option<u32>,
    pub period_start: NaiveDate,
    pub period_end: NaiveDate,
    pub customers_count: usize,
    pub total_taxable_base: Decimal,
    pub total_vat_liquidated: Decimal,
    pub total_gross: Decimal,
    pub lines: Vec<VatCustomerAnnexLineDto>,
}

pub fn resolve_fiscal_period_bounds(
    fiscal_year: i32,
    fiscal_month: Option<u32>,
) -> Result<(NaiveDate, NaiveDate), DomainError> {
    if !(2000..=9999).contains(&fiscal_year) {
        return Err(DomainError::invalid("Ano fiscal inválido."));
    }
    if let Some(month) = fiscal_month {
        if !(1..=12).contains(&month) {
            return Err(DomainError::invalid("Mês fiscal deve estar entre 1 e 12."));
        }
        let start = NaiveDate::from_ymd_opt(fiscal_year, month, 1)
            .ok_or_else(|| DomainError::invalid("Período fiscal inválido."))?;
        let next = if month == 12 {
            NaiveDate::from_ymd_opt(fiscal_year + 1, 1, 1)
        } else {
            NaiveDate::from_ymd_opt(fiscal_year, month + 1, 1)
        }
        .ok_or_else(|| DomainError::invalid("Período fiscal inválido."))?;
        Ok((start, next.pred_opt().unwrap_or(start)))
    } else {
        let start = NaiveDate::from_ymd_opt(fiscal_year, 1, 1)
            .ok_or_else(|| DomainError::invalid("Ano fiscal inválido."))?;
        let end = NaiveDate::from_ymd_opt(fiscal_year, 12, 31)
            .ok_or_else(|| DomainError::invalid("Ano fiscal inválido."))?;
        Ok((start, end))
    }
}

pub struct FiscalMapsService {
    pool: PgPool,
}

impl FiscalMapsService {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    pub async fn get_withholding_map(
        &self,
        tenant_id: Uuid,
        filter: FiscalMapFilter,
    ) -> Result<WithholdingMapDto, DomainError> {
        let (period_start, period_end) =
            resolve_fiscal_period_bounds(filter.fiscal_year, filter.fiscal_month)?;

        let rows = sqlx::query(
            r#"
            SELECT id, document_number, document_type, issued_at, customer_name, customer_nif,
                   CASE WHEN document_type = 'NC' THEN -net_total ELSE net_total END AS net_total,
                   CASE WHEN document_type = 'NC' THEN -withholding_total ELSE withholding_total END AS withholding_total,
                   CASE WHEN document_type = 'NC' THEN -gross_total ELSE gross_total END AS gross_total
            FROM kudiba_core.invoices
            WHERE tenant_id = $1
              AND issued_at >= $2::date
              AND issued_at < ($3::date + INTERVAL '1 day')
              AND withholding_total > 0
            ORDER BY issued_at ASC, document_number ASC
            "#,
        )
        .bind(tenant_id)
        .bind(period_start)
        .bind(period_end)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        let mut total_taxable_base = Decimal::ZERO;
        let mut total_withholding = Decimal::ZERO;
        let mut lines = Vec::with_capacity(rows.len());

        for r in rows {
            let net_total: Decimal = r.get("net_total");
            let withholding_total: Decimal = r.get("withholding_total");
            total_taxable_base += net_total;
            total_withholding += withholding_total;
            lines.push(WithholdingMapLineDto {
                invoice_id: r.get("id"),
                document_number: r.get("document_number"),
                document_type: r.get("document_type"),
                issued_at: r.get("issued_at"),
                customer_name: r.get("customer_name"),
                customer_nif: r.get("customer_nif"),
                net_total,
                withholding_total,
                gross_total: r.get("gross_total"),
            });
        }

        Ok(WithholdingMapDto {
            fiscal_year: filter.fiscal_year,
            fiscal_month: filter.fiscal_month,
            period_start,
            period_end,
            documents_count: lines.len(),
            total_taxable_base,
            total_withholding,
            lines,
        })
    }

    pub async fn get_stamp_duty_map(
        &self,
        tenant_id: Uuid,
        filter: FiscalMapFilter,
    ) -> Result<StampDutyMapDto, DomainError> {
        let (period_start, period_end) =
            resolve_fiscal_period_bounds(filter.fiscal_year, filter.fiscal_month)?;

        let rows = sqlx::query(
            r#"
            SELECT id, document_number, document_type, issued_at, customer_name, customer_nif,
                   CASE WHEN document_type = 'NC' THEN -gross_total ELSE gross_total END AS gross_total,
                   CASE WHEN document_type = 'NC' THEN -stamp_duty_total ELSE stamp_duty_total END AS stamp_duty_total
            FROM kudiba_core.invoices
            WHERE tenant_id = $1
              AND issued_at >= $2::date
              AND issued_at < ($3::date + INTERVAL '1 day')
              AND stamp_duty_total > 0
            ORDER BY issued_at ASC, document_number ASC
            "#,
        )
        .bind(tenant_id)
        .bind(period_start)
        .bind(period_end)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        let mut total_base_amount = Decimal::ZERO;
        let mut total_stamp_duty = Decimal::ZERO;
        let mut lines = Vec::with_capacity(rows.len());

        for r in rows {
            let gross_total: Decimal = r.get("gross_total");
            let stamp_duty_total: Decimal = r.get("stamp_duty_total");
            total_base_amount += gross_total;
            total_stamp_duty += stamp_duty_total;
            lines.push(StampDutyMapLineDto {
                invoice_id: r.get("id"),
                document_number: r.get("document_number"),
                document_type: r.get("document_type"),
                issued_at: r.get("issued_at"),
                customer_name: r.get("customer_name"),
                customer_nif: r.get("customer_nif"),
                gross_total,
                stamp_duty_total,
            });
        }

        Ok(StampDutyMapDto {
            fiscal_year: filter.fiscal_year,
            fiscal_month: filter.fiscal_month,
            period_start,
            period_end,
            documents_count: lines.len(),
            total_base_amount,
            total_stamp_duty,
            lines,
        })
    }

    pub async fn get_vat_customers_annex(
        &self,
        tenant_id: Uuid,
        filter: FiscalMapFilter,
    ) -> Result<VatCustomersAnnexDto, DomainError> {
        let (period_start, period_end) =
            resolve_fiscal_period_bounds(filter.fiscal_year, filter.fiscal_month)?;

        let rows = sqlx::query(
            r#"
            SELECT customer_nif,
                   MAX(customer_name) AS customer_name,
                   COUNT(*) AS documents_count,
                   COALESCE(SUM(CASE WHEN document_type = 'NC' THEN -net_total ELSE net_total END), 0) AS taxable_base,
                   COALESCE(SUM(CASE WHEN document_type = 'NC' THEN -tax_total ELSE tax_total END), 0) AS vat_liquidated,
                   COALESCE(SUM(CASE WHEN document_type = 'NC' THEN -withholding_total ELSE withholding_total END), 0) AS withholding_total,
                   COALESCE(SUM(CASE WHEN document_type = 'NC' THEN -gross_total ELSE gross_total END), 0) AS gross_total
            FROM kudiba_core.invoices
            WHERE tenant_id = $1
              AND issued_at >= $2::date
              AND issued_at < ($3::date + INTERVAL '1 day')
              AND document_type IN ('FT', 'FR', 'NC', 'ND')
            GROUP BY customer_nif
            ORDER BY gross_total DESC
            "#,
        )
        .bind(tenant_id)
        .bind(period_start)
        .bind(period_end)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;

        let mut total_taxable_base = Decimal::ZERO;
        let mut total_vat_liquidated = Decimal::ZERO;
        let mut total_gross = Decimal::ZERO;
        let mut lines = Vec::with_capacity(rows.len());

        for r in rows {
            let taxable_base: Decimal = r.get("taxable_base");
            let vat_liquidated: Decimal = r.get("vat_liquidated");
            let gross_total: Decimal = r.get("gross_total");
            total_taxable_base += taxable_base;
            total_vat_liquidated += vat_liquidated;
            total_gross += gross_total;
            lines.push(VatCustomerAnnexLineDto {
                customer_nif: r.get("customer_nif"),
                customer_name: r.get("customer_name"),
                documents_count: r.get("documents_count"),
                taxable_base,
                vat_liquidated,
                withholding_total: r.get("withholding_total"),
                gross_total,
            });
        }

        Ok(VatCustomersAnnexDto {
            fiscal_year: filter.fiscal_year,
            fiscal_month: filter.fiscal_month,
            period_start,
            period_end,
            customers_count: lines.len(),
            total_taxable_base,
            total_vat_liquidated,
            total_gross,
            lines,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_monthly_and_annual_fiscal_bounds() {
        let (s, e) = resolve_fiscal_period_bounds(2026, Some(2)).unwrap();
        assert_eq!(s, NaiveDate::from_ymd_opt(2026, 2, 1).unwrap());
        assert_eq!(e, NaiveDate::from_ymd_opt(2026, 2, 28).unwrap());

        let (sy, ey) = resolve_fiscal_period_bounds(2026, None).unwrap();
        assert_eq!(sy, NaiveDate::from_ymd_opt(2026, 1, 1).unwrap());
        assert_eq!(ey, NaiveDate::from_ymd_opt(2026, 12, 31).unwrap());

        assert!(resolve_fiscal_period_bounds(2026, Some(13)).is_err());
    }
}
