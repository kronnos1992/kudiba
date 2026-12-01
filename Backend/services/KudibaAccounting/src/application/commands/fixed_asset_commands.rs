use chrono::{DateTime, Datelike, NaiveDate, Utc};
use rust_decimal::{Decimal, RoundingStrategy};
use serde::{Deserialize, Serialize};
use sqlx::{PgPool, Row};
use std::sync::Arc;
use uuid::Uuid;

use crate::domain::entities::{FiscalYear, Journal, JournalEntry, JournalLine};
use crate::domain::error::DomainError;
use crate::domain::ports::{FiscalYearRepository, JournalEntryRepository, JournalRepository};
use crate::domain::value_objects::JournalType;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FixedAssetDashboardDto {
    pub total_assets: i64,
    pub active_assets: i64,
    pub fully_depreciated_assets: i64,
    pub disposed_assets: i64,
    pub total_acquisition_value: Decimal,
    pub total_accumulated_depreciation: Decimal,
    pub total_net_book_value: Decimal,
    pub estimated_monthly_depreciation: Decimal,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FixedAssetCategoryDto {
    pub id: Uuid,
    pub code: String,
    pub name: String,
    pub pgc_asset_account: String,
    pub pgc_accum_dep_account: String,
    pub pgc_expense_account: String,
    pub annual_rate_pct: Decimal,
    pub useful_life_months: i32,
    pub legal_ref: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateFixedAssetCategoryRequest {
    pub code: String,
    pub name: String,
    pub pgc_asset_account: Option<String>,
    pub pgc_accum_dep_account: Option<String>,
    pub pgc_expense_account: Option<String>,
    pub annual_rate_pct: Decimal,
    pub useful_life_months: i32,
    pub legal_ref: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FixedAssetDto {
    pub id: Uuid,
    pub asset_code: String,
    pub name: String,
    pub description: Option<String>,
    pub category_id: Option<Uuid>,
    pub category_name: Option<String>,
    pub serial_number: Option<String>,
    pub location: Option<String>,
    pub responsible_name: Option<String>,
    pub cost_center_id: Option<Uuid>,
    pub supplier_name: Option<String>,
    pub purchase_invoice_ref: Option<String>,
    pub acquisition_date: NaiveDate,
    pub depreciation_start_date: NaiveDate,
    pub acquisition_value: Decimal,
    pub residual_value: Decimal,
    pub useful_life_months: i32,
    pub annual_rate_pct: Decimal,
    pub accumulated_depreciation: Decimal,
    pub net_book_value: Decimal,
    pub monthly_quota: Decimal,
    pub pgc_asset_account: String,
    pub pgc_accum_dep_account: String,
    pub pgc_expense_account: String,
    pub status: String,
    pub disposal_date: Option<NaiveDate>,
    pub disposal_value: Option<Decimal>,
    pub disposal_reason: Option<String>,
    pub notes: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateFixedAssetRequest {
    pub asset_code: Option<String>,
    pub name: String,
    pub description: Option<String>,
    pub category_id: Option<Uuid>,
    pub serial_number: Option<String>,
    pub location: Option<String>,
    pub responsible_name: Option<String>,
    pub cost_center_id: Option<Uuid>,
    pub supplier_name: Option<String>,
    pub purchase_invoice_ref: Option<String>,
    pub acquisition_date: Option<NaiveDate>,
    pub depreciation_start_date: Option<NaiveDate>,
    pub acquisition_value: Decimal,
    #[serde(default)]
    pub residual_value: Decimal,
    pub useful_life_months: Option<i32>,
    pub annual_rate_pct: Option<Decimal>,
    pub pgc_asset_account: Option<String>,
    pub pgc_accum_dep_account: Option<String>,
    pub pgc_expense_account: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateFixedAssetRequest {
    pub name: Option<String>,
    pub description: Option<String>,
    pub serial_number: Option<String>,
    pub location: Option<String>,
    pub responsible_name: Option<String>,
    pub cost_center_id: Option<Uuid>,
    pub status: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct DepreciatePeriodRequest {
    pub fiscal_year: i32,
    pub fiscal_month: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FixedAssetDepreciationDto {
    pub id: Uuid,
    pub asset_id: Uuid,
    pub asset_code: String,
    pub asset_name: String,
    pub fiscal_year: i32,
    pub fiscal_month: i32,
    pub period_key: String,
    pub depreciation_amount: Decimal,
    pub accumulated_after: Decimal,
    pub net_book_value_after: Decimal,
    pub journal_entry_id: Option<Uuid>,
    pub journal_entry_number: Option<String>,
    pub posted_by: Option<String>,
    pub posted_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DepreciatePeriodResultDto {
    pub period_key: String,
    pub assets_processed: usize,
    pub total_depreciation: Decimal,
    pub journal_entry_id: Option<Uuid>,
    pub journal_entry_number: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct DisposeFixedAssetRequest {
    pub disposal_date: Option<NaiveDate>,
    pub disposal_type: String,
    #[serde(default)]
    pub disposal_value: Decimal,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FixedAssetMaintenanceDto {
    pub id: Uuid,
    pub asset_id: Uuid,
    pub maintenance_date: NaiveDate,
    pub maintenance_type: String,
    pub supplier_name: Option<String>,
    pub cost: Decimal,
    pub description: String,
    pub next_maintenance_date: Option<NaiveDate>,
    pub invoice_ref: Option<String>,
    pub created_by: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateFixedAssetMaintenanceRequest {
    pub maintenance_date: Option<NaiveDate>,
    pub maintenance_type: Option<String>,
    pub supplier_name: Option<String>,
    #[serde(default)]
    pub cost: Decimal,
    pub description: String,
    pub next_maintenance_date: Option<NaiveDate>,
    pub invoice_ref: Option<String>,
}

pub struct FixedAssetService {
    pool: PgPool,
    year_repo: Arc<dyn FiscalYearRepository>,
    journal_repo: Arc<dyn JournalRepository>,
    entry_repo: Arc<dyn JournalEntryRepository>,
}

impl FixedAssetService {
    pub fn new(
        pool: PgPool,
        year_repo: Arc<dyn FiscalYearRepository>,
        journal_repo: Arc<dyn JournalRepository>,
        entry_repo: Arc<dyn JournalEntryRepository>,
    ) -> Self {
        Self {
            pool,
            year_repo,
            journal_repo,
            entry_repo,
        }
    }

    fn compute_monthly_quota(
        acquisition_value: Decimal,
        residual_value: Decimal,
        useful_life_months: i32,
    ) -> Decimal {
        let depreciable = (acquisition_value - residual_value).max(Decimal::ZERO);
        if useful_life_months <= 0 || depreciable <= Decimal::ZERO {
            return Decimal::ZERO;
        }
        (depreciable / Decimal::from(useful_life_months))
            .round_dp_with_strategy(2, RoundingStrategy::MidpointAwayFromZero)
    }

    async fn ensure_year_and_od_journal(
        &self,
        tenant_id: Uuid,
        year_code: i32,
    ) -> Result<(FiscalYear, Journal), DomainError> {
        let fiscal_year = match self.year_repo.find_by_year(tenant_id, year_code).await? {
            Some(y) => y,
            None => {
                let new_y = FiscalYear::new(tenant_id, year_code)?;
                self.year_repo.save(&new_y).await?;
                new_y
            }
        };

        let journal = match self.journal_repo.find_by_code(tenant_id, "OD").await? {
            Some(j) => j,
            None => {
                let new_j = Journal::new(
                    tenant_id,
                    "OD".to_string(),
                    "Operações Diversas".to_string(),
                    JournalType::Operations,
                )?;
                self.journal_repo.save(&new_j).await?;
                new_j
            }
        };

        Ok((fiscal_year, journal))
    }

    pub async fn get_dashboard(
        &self,
        tenant_id: Uuid,
    ) -> Result<FixedAssetDashboardDto, DomainError> {
        let row = sqlx::query(
            r#"
            SELECT
                COUNT(*) AS total_assets,
                COUNT(*) FILTER (WHERE status IN ('ACTIVE', 'UNDER_MAINTENANCE')) AS active_assets,
                COUNT(*) FILTER (WHERE status = 'FULLY_DEPRECIATED') AS fully_depreciated_assets,
                COUNT(*) FILTER (WHERE status IN ('DISPOSED', 'WRITTEN_OFF')) AS disposed_assets,
                COALESCE(SUM(acquisition_value) FILTER (WHERE status NOT IN ('DISPOSED', 'WRITTEN_OFF')), 0) AS total_acq,
                COALESCE(SUM(accumulated_depreciation) FILTER (WHERE status NOT IN ('DISPOSED', 'WRITTEN_OFF')), 0) AS total_accum,
                COALESCE(SUM(net_book_value) FILTER (WHERE status NOT IN ('DISPOSED', 'WRITTEN_OFF')), 0) AS total_nbv,
                COALESCE(SUM(
                    CASE
                        WHEN status IN ('ACTIVE', 'UNDER_MAINTENANCE') AND net_book_value > residual_value AND useful_life_months > 0
                        THEN LEAST(ROUND((acquisition_value - residual_value) / useful_life_months, 2), net_book_value - residual_value)
                        ELSE 0
                    END
                ), 0) AS est_monthly
            FROM kudiba_accounting.fixed_assets
            WHERE tenant_id = $1
            "#,
        )
        .bind(tenant_id)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::DatabaseError(e.to_string()))?;

        Ok(FixedAssetDashboardDto {
            total_assets: row.get("total_assets"),
            active_assets: row.get("active_assets"),
            fully_depreciated_assets: row.get("fully_depreciated_assets"),
            disposed_assets: row.get("disposed_assets"),
            total_acquisition_value: row.get("total_acq"),
            total_accumulated_depreciation: row.get("total_accum"),
            total_net_book_value: row.get("total_nbv"),
            estimated_monthly_depreciation: row.get("est_monthly"),
        })
    }

    pub async fn list_categories(
        &self,
        tenant_id: Uuid,
    ) -> Result<Vec<FixedAssetCategoryDto>, DomainError> {
        let rows = sqlx::query(
            r#"
            SELECT id, code, name, pgc_asset_account, pgc_accum_dep_account,
                   pgc_expense_account, annual_rate_pct, useful_life_months, legal_ref
            FROM kudiba_accounting.fixed_asset_categories
            WHERE tenant_id = $1
            ORDER BY code ASC
            "#,
        )
        .bind(tenant_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::DatabaseError(e.to_string()))?;

        Ok(rows
            .into_iter()
            .map(|r| FixedAssetCategoryDto {
                id: r.get("id"),
                code: r.get("code"),
                name: r.get("name"),
                pgc_asset_account: r.get("pgc_asset_account"),
                pgc_accum_dep_account: r.get("pgc_accum_dep_account"),
                pgc_expense_account: r.get("pgc_expense_account"),
                annual_rate_pct: r.get("annual_rate_pct"),
                useful_life_months: r.get("useful_life_months"),
                legal_ref: r.get("legal_ref"),
            })
            .collect())
    }

    pub async fn seed_angola_categories(
        &self,
        tenant_id: Uuid,
    ) -> Result<Vec<FixedAssetCategoryDto>, DomainError> {
        let defaults: &[(&str, &str, &str, &str, &str, &str, i32)] = &[
            (
                "EDIF-COM",
                "Edifícios Comerciais e Administrativos",
                "11.2",
                "18.1",
                "73.1",
                "2.00",
                600,
            ),
            (
                "EDIF-IND",
                "Edifícios Industriais e Armazéns",
                "11.2",
                "18.1",
                "73.1",
                "4.00",
                300,
            ),
            (
                "EQ-BASICO",
                "Equipamento Básico e Maquinaria",
                "11.3",
                "18.1",
                "73.1",
                "12.50",
                96,
            ),
            (
                "VIAT-LIG",
                "Viaturas Ligeiras e Mistas",
                "11.4",
                "18.1",
                "73.1",
                "25.00",
                48,
            ),
            (
                "VIAT-PES",
                "Viaturas Pesadas de Carga e Transporte",
                "11.4",
                "18.1",
                "73.1",
                "20.00",
                60,
            ),
            (
                "EQ-ADMIN",
                "Mobiliário e Equipamento Administrativo",
                "11.5",
                "18.1",
                "73.1",
                "12.50",
                96,
            ),
            (
                "EQ-INFO",
                "Equipamento Informático, POS e Servidores",
                "11.5",
                "18.1",
                "73.1",
                "33.33",
                36,
            ),
            (
                "SOFT-INT",
                "Software e Imobilizações Incorpóreas",
                "12.2",
                "18.2",
                "73.2",
                "33.33",
                36,
            ),
        ];

        for (code, name, asset_acc, accum_acc, exp_acc, rate, months) in defaults {
            let rate_dec = Decimal::from_str_exact(rate).unwrap_or(Decimal::from(10));
            sqlx::query(
                r#"
                INSERT INTO kudiba_accounting.fixed_asset_categories (
                    id, tenant_id, code, name, pgc_asset_account, pgc_accum_dep_account,
                    pgc_expense_account, annual_rate_pct, useful_life_months, legal_ref
                ) VALUES (
                    gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, 'Decreto Presidencial n.º 207/15'
                )
                ON CONFLICT (tenant_id, code) DO NOTHING
                "#,
            )
            .bind(tenant_id)
            .bind(*code)
            .bind(*name)
            .bind(*asset_acc)
            .bind(*accum_acc)
            .bind(*exp_acc)
            .bind(rate_dec)
            .bind(*months)
            .execute(&self.pool)
            .await
            .map_err(|e| DomainError::DatabaseError(e.to_string()))?;
        }

        self.list_categories(tenant_id).await
    }

    pub async fn create_category(
        &self,
        tenant_id: Uuid,
        req: CreateFixedAssetCategoryRequest,
    ) -> Result<FixedAssetCategoryDto, DomainError> {
        if req.code.trim().is_empty() || req.name.trim().is_empty() {
            return Err(DomainError::ValidationError(
                "Código e nome da categoria são obrigatórios.".to_string(),
            ));
        }
        if req.annual_rate_pct <= Decimal::ZERO || req.useful_life_months <= 0 {
            return Err(DomainError::ValidationError(
                "Taxa anual e vida útil devem ser superiores a zero.".to_string(),
            ));
        }

        let id = Uuid::new_v4();
        let code = req.code.trim().to_uppercase();
        let asset_acc = req.pgc_asset_account.unwrap_or_else(|| "11.5".to_string());
        let accum_acc = req
            .pgc_accum_dep_account
            .unwrap_or_else(|| "18.1".to_string());
        let exp_acc = req
            .pgc_expense_account
            .unwrap_or_else(|| "73.1".to_string());
        let legal_ref = req
            .legal_ref
            .unwrap_or_else(|| "Decreto Presidencial n.º 207/15".to_string());

        sqlx::query(
            r#"
            INSERT INTO kudiba_accounting.fixed_asset_categories (
                id, tenant_id, code, name, pgc_asset_account, pgc_accum_dep_account,
                pgc_expense_account, annual_rate_pct, useful_life_months, legal_ref
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
            "#,
        )
        .bind(id)
        .bind(tenant_id)
        .bind(&code)
        .bind(req.name.trim())
        .bind(&asset_acc)
        .bind(&accum_acc)
        .bind(&exp_acc)
        .bind(req.annual_rate_pct)
        .bind(req.useful_life_months)
        .bind(&legal_ref)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::DatabaseError(e.to_string()))?;

        Ok(FixedAssetCategoryDto {
            id,
            code,
            name: req.name.trim().to_string(),
            pgc_asset_account: asset_acc,
            pgc_accum_dep_account: accum_acc,
            pgc_expense_account: exp_acc,
            annual_rate_pct: req.annual_rate_pct,
            useful_life_months: req.useful_life_months,
            legal_ref,
        })
    }

    pub async fn list_assets(
        &self,
        tenant_id: Uuid,
        status: Option<&str>,
    ) -> Result<Vec<FixedAssetDto>, DomainError> {
        let rows = if let Some(st) = status.filter(|s| !s.trim().is_empty() && *s != "ALL") {
            sqlx::query(
                r#"
                SELECT a.id, a.asset_code, a.name, a.description, a.category_id, c.name AS category_name,
                       a.serial_number, a.location, a.responsible_name, a.cost_center_id,
                       a.supplier_name, a.purchase_invoice_ref, a.acquisition_date,
                       a.depreciation_start_date, a.acquisition_value, a.residual_value,
                       a.useful_life_months, a.annual_rate_pct, a.accumulated_depreciation,
                       a.net_book_value, a.pgc_asset_account, a.pgc_accum_dep_account,
                       a.pgc_expense_account, a.status, a.disposal_date, a.disposal_value,
                       a.disposal_reason, a.notes, a.created_at
                FROM kudiba_accounting.fixed_assets a
                LEFT JOIN kudiba_accounting.fixed_asset_categories c ON c.id = a.category_id
                WHERE a.tenant_id = $1 AND a.status = $2
                ORDER BY a.created_at DESC
                "#,
            )
            .bind(tenant_id)
            .bind(st.trim().to_uppercase())
            .fetch_all(&self.pool)
            .await
        } else {
            sqlx::query(
                r#"
                SELECT a.id, a.asset_code, a.name, a.description, a.category_id, c.name AS category_name,
                       a.serial_number, a.location, a.responsible_name, a.cost_center_id,
                       a.supplier_name, a.purchase_invoice_ref, a.acquisition_date,
                       a.depreciation_start_date, a.acquisition_value, a.residual_value,
                       a.useful_life_months, a.annual_rate_pct, a.accumulated_depreciation,
                       a.net_book_value, a.pgc_asset_account, a.pgc_accum_dep_account,
                       a.pgc_expense_account, a.status, a.disposal_date, a.disposal_value,
                       a.disposal_reason, a.notes, a.created_at
                FROM kudiba_accounting.fixed_assets a
                LEFT JOIN kudiba_accounting.fixed_asset_categories c ON c.id = a.category_id
                WHERE a.tenant_id = $1
                ORDER BY a.created_at DESC
                "#,
            )
            .bind(tenant_id)
            .fetch_all(&self.pool)
            .await
        }
        .map_err(|e| DomainError::DatabaseError(e.to_string()))?;

        Ok(rows
            .into_iter()
            .map(|r| {
                let acq: Decimal = r.get("acquisition_value");
                let res: Decimal = r.get("residual_value");
                let life: i32 = r.get("useful_life_months");
                FixedAssetDto {
                    id: r.get("id"),
                    asset_code: r.get("asset_code"),
                    name: r.get("name"),
                    description: r.get("description"),
                    category_id: r.get("category_id"),
                    category_name: r.get("category_name"),
                    serial_number: r.get("serial_number"),
                    location: r.get("location"),
                    responsible_name: r.get("responsible_name"),
                    cost_center_id: r.get("cost_center_id"),
                    supplier_name: r.get("supplier_name"),
                    purchase_invoice_ref: r.get("purchase_invoice_ref"),
                    acquisition_date: r.get("acquisition_date"),
                    depreciation_start_date: r.get("depreciation_start_date"),
                    acquisition_value: acq,
                    residual_value: res,
                    useful_life_months: life,
                    annual_rate_pct: r.get("annual_rate_pct"),
                    accumulated_depreciation: r.get("accumulated_depreciation"),
                    net_book_value: r.get("net_book_value"),
                    monthly_quota: Self::compute_monthly_quota(acq, res, life),
                    pgc_asset_account: r.get("pgc_asset_account"),
                    pgc_accum_dep_account: r.get("pgc_accum_dep_account"),
                    pgc_expense_account: r.get("pgc_expense_account"),
                    status: r.get("status"),
                    disposal_date: r.get("disposal_date"),
                    disposal_value: r.get("disposal_value"),
                    disposal_reason: r.get("disposal_reason"),
                    notes: r.get("notes"),
                    created_at: r.get("created_at"),
                }
            })
            .collect())
    }

    pub async fn create_asset(
        &self,
        tenant_id: Uuid,
        actor: &str,
        req: CreateFixedAssetRequest,
    ) -> Result<FixedAssetDto, DomainError> {
        if req.name.trim().is_empty() {
            return Err(DomainError::ValidationError(
                "A designação do ativo é obrigatória.".to_string(),
            ));
        }
        if req.acquisition_value <= Decimal::ZERO {
            return Err(DomainError::ValidationError(
                "O valor de aquisição deve ser maior que zero.".to_string(),
            ));
        }
        if req.residual_value < Decimal::ZERO || req.residual_value >= req.acquisition_value {
            return Err(DomainError::ValidationError(
                "O valor residual deve ser menor que o valor de aquisição.".to_string(),
            ));
        }

        let mut pgc_asset_account = req.pgc_asset_account.unwrap_or_else(|| "11.5".to_string());
        let mut pgc_accum_dep_account = req
            .pgc_accum_dep_account
            .unwrap_or_else(|| "18.1".to_string());
        let mut pgc_expense_account = req
            .pgc_expense_account
            .unwrap_or_else(|| "73.1".to_string());
        let mut useful_life_months = req.useful_life_months.unwrap_or(48);
        let mut annual_rate_pct = req.annual_rate_pct.unwrap_or(Decimal::from(25));
        let mut category_name: Option<String> = None;

        if let Some(cat_id) = req.category_id {
            if let Some(cat) = sqlx::query(
                r#"
                SELECT name, pgc_asset_account, pgc_accum_dep_account, pgc_expense_account,
                       annual_rate_pct, useful_life_months
                FROM kudiba_accounting.fixed_asset_categories
                WHERE tenant_id = $1 AND id = $2
                "#,
            )
            .bind(tenant_id)
            .bind(cat_id)
            .fetch_optional(&self.pool)
            .await
            .map_err(|e| DomainError::DatabaseError(e.to_string()))?
            {
                category_name = Some(cat.get("name"));
                pgc_asset_account = cat.get("pgc_asset_account");
                pgc_accum_dep_account = cat.get("pgc_accum_dep_account");
                pgc_expense_account = cat.get("pgc_expense_account");
                if req.useful_life_months.is_none() {
                    useful_life_months = cat.get("useful_life_months");
                }
                if req.annual_rate_pct.is_none() {
                    annual_rate_pct = cat.get("annual_rate_pct");
                }
            }
        }

        let count: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM kudiba_accounting.fixed_assets WHERE tenant_id = $1",
        )
        .bind(tenant_id)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::DatabaseError(e.to_string()))?;

        let asset_code = req
            .asset_code
            .filter(|s| !s.trim().is_empty())
            .map(|s| s.trim().to_uppercase())
            .unwrap_or_else(|| format!("IMOB-{}-{:04}", Utc::now().year(), count + 1));

        let acquisition_date = req
            .acquisition_date
            .unwrap_or_else(|| Utc::now().date_naive());
        let depreciation_start_date = req.depreciation_start_date.unwrap_or(acquisition_date);
        let id = Uuid::new_v4();

        let created_at: DateTime<Utc> = sqlx::query_scalar(
            r#"
            INSERT INTO kudiba_accounting.fixed_assets (
                id, tenant_id, asset_code, name, description, category_id, serial_number,
                location, responsible_name, cost_center_id, supplier_name, purchase_invoice_ref,
                acquisition_date, depreciation_start_date, acquisition_value, residual_value,
                useful_life_months, annual_rate_pct, accumulated_depreciation, net_book_value,
                pgc_asset_account, pgc_accum_dep_account, pgc_expense_account, status, notes, created_by
            ) VALUES (
                $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16,
                $17, $18, 0, $15, $19, $20, $21, 'ACTIVE', $22, $23
            )
            RETURNING created_at
            "#,
        )
        .bind(id)
        .bind(tenant_id)
        .bind(&asset_code)
        .bind(req.name.trim())
        .bind(req.description.as_deref())
        .bind(req.category_id)
        .bind(req.serial_number.as_deref())
        .bind(req.location.as_deref())
        .bind(req.responsible_name.as_deref())
        .bind(req.cost_center_id)
        .bind(req.supplier_name.as_deref())
        .bind(req.purchase_invoice_ref.as_deref())
        .bind(acquisition_date)
        .bind(depreciation_start_date)
        .bind(req.acquisition_value)
        .bind(req.residual_value)
        .bind(useful_life_months)
        .bind(annual_rate_pct)
        .bind(&pgc_asset_account)
        .bind(&pgc_accum_dep_account)
        .bind(&pgc_expense_account)
        .bind(req.notes.as_deref())
        .bind(actor)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::DatabaseError(e.to_string()))?;

        Ok(FixedAssetDto {
            id,
            asset_code,
            name: req.name.trim().to_string(),
            description: req.description,
            category_id: req.category_id,
            category_name,
            serial_number: req.serial_number,
            location: req.location,
            responsible_name: req.responsible_name,
            cost_center_id: req.cost_center_id,
            supplier_name: req.supplier_name,
            purchase_invoice_ref: req.purchase_invoice_ref,
            acquisition_date,
            depreciation_start_date,
            acquisition_value: req.acquisition_value,
            residual_value: req.residual_value,
            useful_life_months,
            annual_rate_pct,
            accumulated_depreciation: Decimal::ZERO,
            net_book_value: req.acquisition_value,
            monthly_quota: Self::compute_monthly_quota(
                req.acquisition_value,
                req.residual_value,
                useful_life_months,
            ),
            pgc_asset_account,
            pgc_accum_dep_account,
            pgc_expense_account,
            status: "ACTIVE".to_string(),
            disposal_date: None,
            disposal_value: None,
            disposal_reason: None,
            notes: req.notes,
            created_at,
        })
    }

    pub async fn update_asset(
        &self,
        tenant_id: Uuid,
        asset_id: Uuid,
        req: UpdateFixedAssetRequest,
    ) -> Result<(), DomainError> {
        let affected = sqlx::query(
            r#"
            UPDATE kudiba_accounting.fixed_assets
            SET name = COALESCE($1, name),
                description = COALESCE($2, description),
                serial_number = COALESCE($3, serial_number),
                location = COALESCE($4, location),
                responsible_name = COALESCE($5, responsible_name),
                cost_center_id = COALESCE($6, cost_center_id),
                status = COALESCE($7, status),
                notes = COALESCE($8, notes),
                updated_at = NOW()
            WHERE tenant_id = $9 AND id = $10
            "#,
        )
        .bind(req.name.as_deref())
        .bind(req.description.as_deref())
        .bind(req.serial_number.as_deref())
        .bind(req.location.as_deref())
        .bind(req.responsible_name.as_deref())
        .bind(req.cost_center_id)
        .bind(req.status.as_deref())
        .bind(req.notes.as_deref())
        .bind(tenant_id)
        .bind(asset_id)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::DatabaseError(e.to_string()))?
        .rows_affected();

        if affected == 0 {
            return Err(DomainError::NotFound(
                "Ativo fixo não encontrado.".to_string(),
            ));
        }
        Ok(())
    }

    pub async fn depreciate_period(
        &self,
        tenant_id: Uuid,
        actor: &str,
        req: DepreciatePeriodRequest,
    ) -> Result<DepreciatePeriodResultDto, DomainError> {
        if !(1..=12).contains(&req.fiscal_month) {
            return Err(DomainError::ValidationError(
                "Mês fiscal deve estar entre 1 e 12.".to_string(),
            ));
        }

        let period_key = format!("{:04}-{:02}", req.fiscal_year, req.fiscal_month);
        let period_end = if req.fiscal_month == 12 {
            NaiveDate::from_ymd_opt(req.fiscal_year, 12, 31)
        } else {
            NaiveDate::from_ymd_opt(req.fiscal_year, req.fiscal_month + 1, 1)
                .and_then(|d| d.pred_opt())
        }
        .ok_or_else(|| DomainError::ValidationError("Período fiscal inválido.".to_string()))?;

        let candidates = sqlx::query(
            r#"
            SELECT a.id, a.asset_code, a.name, a.acquisition_value, a.residual_value,
                   a.useful_life_months, a.accumulated_depreciation, a.net_book_value,
                   a.pgc_accum_dep_account, a.pgc_expense_account, a.cost_center_id
            FROM kudiba_accounting.fixed_assets a
            WHERE a.tenant_id = $1
              AND a.status IN ('ACTIVE', 'UNDER_MAINTENANCE')
              AND a.depreciation_start_date <= $2
              AND a.net_book_value > a.residual_value
              AND NOT EXISTS (
                  SELECT 1 FROM kudiba_accounting.fixed_asset_depreciations d
                  WHERE d.tenant_id = a.tenant_id
                    AND d.asset_id = a.id
                    AND d.period_key = $3
              )
            ORDER BY a.asset_code ASC
            "#,
        )
        .bind(tenant_id)
        .bind(period_end)
        .bind(&period_key)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::DatabaseError(e.to_string()))?;

        if candidates.is_empty() {
            return Ok(DepreciatePeriodResultDto {
                period_key,
                assets_processed: 0,
                total_depreciation: Decimal::ZERO,
                journal_entry_id: None,
                journal_entry_number: None,
            });
        }

        let (fiscal_year, journal) = self
            .ensure_year_and_od_journal(tenant_id, req.fiscal_year)
            .await?;
        let next_num = self
            .journal_repo
            .next_entry_number(tenant_id, &journal.code, req.fiscal_year)
            .await?;

        let entry_id = Uuid::new_v4();
        let mut lines = Vec::new();
        let mut line_seq = 1;
        let mut total_depreciation = Decimal::ZERO;
        let mut updates = Vec::new();

        for row in candidates {
            let asset_id: Uuid = row.get("id");
            let asset_code: String = row.get("asset_code");
            let asset_name: String = row.get("name");
            let acq: Decimal = row.get("acquisition_value");
            let res: Decimal = row.get("residual_value");
            let life: i32 = row.get("useful_life_months");
            let accum: Decimal = row.get("accumulated_depreciation");
            let nbv: Decimal = row.get("net_book_value");
            let accum_acc: String = row.get("pgc_accum_dep_account");
            let exp_acc: String = row.get("pgc_expense_account");
            let cost_center_id: Option<Uuid> = row.get("cost_center_id");

            let remaining = (nbv - res).max(Decimal::ZERO);
            let quota = Self::compute_monthly_quota(acq, res, life).min(remaining);
            if quota <= Decimal::ZERO {
                continue;
            }

            let new_accum = accum + quota;
            let new_nbv = (acq - new_accum).max(res);
            let new_status = if new_nbv <= res {
                "FULLY_DEPRECIATED"
            } else {
                "ACTIVE"
            };

            lines.push(JournalLine::new_debit(
                tenant_id,
                entry_id,
                line_seq,
                exp_acc,
                quota,
                Some(format!(
                    "Amortização {} — {} ({})",
                    period_key, asset_code, asset_name
                )),
                None,
                cost_center_id,
            )?);
            line_seq += 1;

            lines.push(JournalLine::new_credit(
                tenant_id,
                entry_id,
                line_seq,
                accum_acc,
                quota,
                Some(format!(
                    "Amortização acumulada {} — {}",
                    period_key, asset_code
                )),
                None,
                cost_center_id,
            )?);
            line_seq += 1;

            total_depreciation += quota;
            updates.push((asset_id, quota, new_accum, new_nbv, new_status));
        }

        if updates.is_empty() {
            return Ok(DepreciatePeriodResultDto {
                period_key,
                assets_processed: 0,
                total_depreciation: Decimal::ZERO,
                journal_entry_id: None,
                journal_entry_number: None,
            });
        }

        let entry_ref = format!("AMORT-{}", period_key);
        let entry = JournalEntry::new(
            tenant_id,
            fiscal_year.id,
            journal.id,
            next_num,
            period_end,
            req.fiscal_month as i32,
            format!(
                "Processamento Mensal de Amortizações do Imobilizado — {}",
                period_key
            ),
            Some("kudiba-fixed-assets".to_string()),
            Some("DEPRECIATION".to_string()),
            None,
            Some(entry_ref.clone()),
            lines,
            None,
        )?;

        self.entry_repo.save(&entry).await?;
        let journal_num_label = format!("OD-{:06}", entry.entry_number);

        let mut tx = self
            .pool
            .begin()
            .await
            .map_err(|e| DomainError::DatabaseError(e.to_string()))?;

        for (asset_id, quota, new_accum, new_nbv, new_status) in &updates {
            sqlx::query(
                r#"
                UPDATE kudiba_accounting.fixed_assets
                SET accumulated_depreciation = $1,
                    net_book_value = $2,
                    status = CASE WHEN status = 'UNDER_MAINTENANCE' AND $3 = 'ACTIVE' THEN 'UNDER_MAINTENANCE' ELSE $3 END,
                    updated_at = NOW()
                WHERE tenant_id = $4 AND id = $5
                "#,
            )
            .bind(*new_accum)
            .bind(*new_nbv)
            .bind(*new_status)
            .bind(tenant_id)
            .bind(*asset_id)
            .execute(&mut *tx)
            .await
            .map_err(|e| DomainError::DatabaseError(e.to_string()))?;

            sqlx::query(
                r#"
                INSERT INTO kudiba_accounting.fixed_asset_depreciations (
                    id, tenant_id, asset_id, fiscal_year, fiscal_month, period_key,
                    depreciation_amount, accumulated_after, net_book_value_after,
                    journal_entry_id, journal_entry_number, posted_by
                ) VALUES (
                    gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11
                )
                "#,
            )
            .bind(tenant_id)
            .bind(*asset_id)
            .bind(req.fiscal_year)
            .bind(req.fiscal_month as i32)
            .bind(&period_key)
            .bind(*quota)
            .bind(*new_accum)
            .bind(*new_nbv)
            .bind(entry.id)
            .bind(&journal_num_label)
            .bind(actor)
            .execute(&mut *tx)
            .await
            .map_err(|e| DomainError::DatabaseError(e.to_string()))?;
        }

        tx.commit()
            .await
            .map_err(|e| DomainError::DatabaseError(e.to_string()))?;

        Ok(DepreciatePeriodResultDto {
            period_key,
            assets_processed: updates.len(),
            total_depreciation,
            journal_entry_id: Some(entry.id),
            journal_entry_number: Some(journal_num_label),
        })
    }

    pub async fn list_depreciations(
        &self,
        tenant_id: Uuid,
        period_key: Option<&str>,
    ) -> Result<Vec<FixedAssetDepreciationDto>, DomainError> {
        let rows = if let Some(pk) = period_key.filter(|s| !s.trim().is_empty()) {
            sqlx::query(
                r#"
                SELECT d.id, d.asset_id, a.asset_code, a.name AS asset_name, d.fiscal_year,
                       d.fiscal_month, d.period_key, d.depreciation_amount, d.accumulated_after,
                       d.net_book_value_after, d.journal_entry_id, d.journal_entry_number,
                       d.posted_by, d.posted_at
                FROM kudiba_accounting.fixed_asset_depreciations d
                JOIN kudiba_accounting.fixed_assets a ON a.id = d.asset_id
                WHERE d.tenant_id = $1 AND d.period_key = $2
                ORDER BY d.posted_at DESC, a.asset_code ASC
                LIMIT 200
                "#,
            )
            .bind(tenant_id)
            .bind(pk.trim())
            .fetch_all(&self.pool)
            .await
        } else {
            sqlx::query(
                r#"
                SELECT d.id, d.asset_id, a.asset_code, a.name AS asset_name, d.fiscal_year,
                       d.fiscal_month, d.period_key, d.depreciation_amount, d.accumulated_after,
                       d.net_book_value_after, d.journal_entry_id, d.journal_entry_number,
                       d.posted_by, d.posted_at
                FROM kudiba_accounting.fixed_asset_depreciations d
                JOIN kudiba_accounting.fixed_assets a ON a.id = d.asset_id
                WHERE d.tenant_id = $1
                ORDER BY d.period_key DESC, d.posted_at DESC
                LIMIT 200
                "#,
            )
            .bind(tenant_id)
            .fetch_all(&self.pool)
            .await
        }
        .map_err(|e| DomainError::DatabaseError(e.to_string()))?;

        Ok(rows
            .into_iter()
            .map(|r| FixedAssetDepreciationDto {
                id: r.get("id"),
                asset_id: r.get("asset_id"),
                asset_code: r.get("asset_code"),
                asset_name: r.get("asset_name"),
                fiscal_year: r.get("fiscal_year"),
                fiscal_month: r.get("fiscal_month"),
                period_key: r.get("period_key"),
                depreciation_amount: r.get("depreciation_amount"),
                accumulated_after: r.get("accumulated_after"),
                net_book_value_after: r.get("net_book_value_after"),
                journal_entry_id: r.get("journal_entry_id"),
                journal_entry_number: r.get("journal_entry_number"),
                posted_by: r.get("posted_by"),
                posted_at: r.get("posted_at"),
            })
            .collect())
    }

    pub async fn dispose_asset(
        &self,
        tenant_id: Uuid,
        asset_id: Uuid,
        req: DisposeFixedAssetRequest,
    ) -> Result<Uuid, DomainError> {
        let disposal_type = req.disposal_type.trim().to_uppercase();
        if !matches!(disposal_type.as_str(), "DISPOSED" | "WRITTEN_OFF") {
            return Err(DomainError::ValidationError(
                "Tipo de baixa deve ser DISPOSED (Alienação) ou WRITTEN_OFF (Abate).".to_string(),
            ));
        }
        if req.disposal_value < Decimal::ZERO {
            return Err(DomainError::ValidationError(
                "Valor de alienação não pode ser negativo.".to_string(),
            ));
        }

        let row = sqlx::query(
            r#"
            SELECT asset_code, name, acquisition_value, accumulated_depreciation, net_book_value,
                   pgc_asset_account, pgc_accum_dep_account, cost_center_id, status
            FROM kudiba_accounting.fixed_assets
            WHERE tenant_id = $1 AND id = $2
            "#,
        )
        .bind(tenant_id)
        .bind(asset_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(|e| DomainError::DatabaseError(e.to_string()))?;

        let Some(asset) = row else {
            return Err(DomainError::NotFound(
                "Ativo fixo não encontrado.".to_string(),
            ));
        };

        let status: String = asset.get("status");
        if matches!(status.as_str(), "DISPOSED" | "WRITTEN_OFF") {
            return Err(DomainError::ValidationError(
                "Este ativo já foi abatido ou alienado.".to_string(),
            ));
        }

        let asset_code: String = asset.get("asset_code");
        let asset_name: String = asset.get("name");
        let acq: Decimal = asset.get("acquisition_value");
        let accum: Decimal = asset.get("accumulated_depreciation");
        let nbv: Decimal = asset.get("net_book_value");
        let asset_acc: String = asset.get("pgc_asset_account");
        let accum_acc: String = asset.get("pgc_accum_dep_account");
        let cost_center_id: Option<Uuid> = asset.get("cost_center_id");

        let disposal_date = req.disposal_date.unwrap_or_else(|| Utc::now().date_naive());
        let (fiscal_year, journal) = self
            .ensure_year_and_od_journal(tenant_id, disposal_date.year())
            .await?;
        let next_num = self
            .journal_repo
            .next_entry_number(tenant_id, &journal.code, disposal_date.year())
            .await?;

        let entry_id = Uuid::new_v4();
        let mut lines = Vec::new();
        let mut seq = 1;

        if accum > Decimal::ZERO {
            lines.push(JournalLine::new_debit(
                tenant_id,
                entry_id,
                seq,
                accum_acc,
                accum,
                Some(format!("Anulação amortizações acumuladas {}", asset_code)),
                None,
                cost_center_id,
            )?);
            seq += 1;
        }

        if req.disposal_value > Decimal::ZERO {
            lines.push(JournalLine::new_debit(
                tenant_id,
                entry_id,
                seq,
                "37.9".to_string(),
                req.disposal_value,
                Some(format!("Valor de alienação do ativo {}", asset_code)),
                None,
                cost_center_id,
            )?);
            seq += 1;
        }

        let diff = req.disposal_value - nbv;
        if diff < Decimal::ZERO {
            lines.push(JournalLine::new_debit(
                tenant_id,
                entry_id,
                seq,
                "78.1".to_string(),
                diff.abs(),
                Some(format!("Menos-valia / Abate de imobilizado {}", asset_code)),
                None,
                cost_center_id,
            )?);
            seq += 1;
        }

        lines.push(JournalLine::new_credit(
            tenant_id,
            entry_id,
            seq,
            asset_acc,
            acq,
            Some(format!(
                "Baixa de imobilizado {} ({})",
                asset_code, asset_name
            )),
            None,
            cost_center_id,
        )?);
        seq += 1;

        if diff > Decimal::ZERO {
            lines.push(JournalLine::new_credit(
                tenant_id,
                entry_id,
                seq,
                "68.1".to_string(),
                diff,
                Some(format!("Mais-valia na alienação de {}", asset_code)),
                None,
                cost_center_id,
            )?);
        }

        let entry = JournalEntry::new(
            tenant_id,
            fiscal_year.id,
            journal.id,
            next_num,
            disposal_date,
            disposal_date.month() as i32,
            format!(
                "{} de Imobilizado {} — {}",
                if disposal_type == "DISPOSED" {
                    "Alienação"
                } else {
                    "Abate"
                },
                asset_code,
                asset_name
            ),
            Some("kudiba-fixed-assets".to_string()),
            Some(disposal_type.clone()),
            Some(asset_id),
            Some(format!("BAIXA-{}", asset_code)),
            lines,
            None,
        )?;

        self.entry_repo.save(&entry).await?;

        sqlx::query(
            r#"
            UPDATE kudiba_accounting.fixed_assets
            SET status = $1,
                disposal_date = $2,
                disposal_value = $3,
                disposal_reason = $4,
                disposal_journal_entry_id = $5,
                net_book_value = 0,
                updated_at = NOW()
            WHERE tenant_id = $6 AND id = $7
            "#,
        )
        .bind(&disposal_type)
        .bind(disposal_date)
        .bind(req.disposal_value)
        .bind(req.reason.trim())
        .bind(entry.id)
        .bind(tenant_id)
        .bind(asset_id)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::DatabaseError(e.to_string()))?;

        Ok(entry.id)
    }

    pub async fn list_maintenances(
        &self,
        tenant_id: Uuid,
        asset_id: Uuid,
    ) -> Result<Vec<FixedAssetMaintenanceDto>, DomainError> {
        let rows = sqlx::query(
            r#"
            SELECT id, asset_id, maintenance_date, maintenance_type, supplier_name,
                   cost, description, next_maintenance_date, invoice_ref, created_by, created_at
            FROM kudiba_accounting.fixed_asset_maintenances
            WHERE tenant_id = $1 AND asset_id = $2
            ORDER BY maintenance_date DESC, created_at DESC
            "#,
        )
        .bind(tenant_id)
        .bind(asset_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::DatabaseError(e.to_string()))?;

        Ok(rows
            .into_iter()
            .map(|r| FixedAssetMaintenanceDto {
                id: r.get("id"),
                asset_id: r.get("asset_id"),
                maintenance_date: r.get("maintenance_date"),
                maintenance_type: r.get("maintenance_type"),
                supplier_name: r.get("supplier_name"),
                cost: r.get("cost"),
                description: r.get("description"),
                next_maintenance_date: r.get("next_maintenance_date"),
                invoice_ref: r.get("invoice_ref"),
                created_by: r.get("created_by"),
                created_at: r.get("created_at"),
            })
            .collect())
    }

    pub async fn create_maintenance(
        &self,
        tenant_id: Uuid,
        asset_id: Uuid,
        actor: &str,
        req: CreateFixedAssetMaintenanceRequest,
    ) -> Result<FixedAssetMaintenanceDto, DomainError> {
        if req.description.trim().is_empty() {
            return Err(DomainError::ValidationError(
                "A descrição da manutenção é obrigatória.".to_string(),
            ));
        }

        let id = Uuid::new_v4();
        let maintenance_date = req
            .maintenance_date
            .unwrap_or_else(|| Utc::now().date_naive());
        let maintenance_type = req
            .maintenance_type
            .unwrap_or_else(|| "PREVENTIVE".to_string())
            .trim()
            .to_uppercase();

        let created_at: DateTime<Utc> = sqlx::query_scalar(
            r#"
            INSERT INTO kudiba_accounting.fixed_asset_maintenances (
                id, tenant_id, asset_id, maintenance_date, maintenance_type, supplier_name,
                cost, description, next_maintenance_date, invoice_ref, created_by
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
            RETURNING created_at
            "#,
        )
        .bind(id)
        .bind(tenant_id)
        .bind(asset_id)
        .bind(maintenance_date)
        .bind(&maintenance_type)
        .bind(req.supplier_name.as_deref())
        .bind(req.cost)
        .bind(req.description.trim())
        .bind(req.next_maintenance_date)
        .bind(req.invoice_ref.as_deref())
        .bind(actor)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::DatabaseError(e.to_string()))?;

        Ok(FixedAssetMaintenanceDto {
            id,
            asset_id,
            maintenance_date,
            maintenance_type,
            supplier_name: req.supplier_name,
            cost: req.cost,
            description: req.description.trim().to_string(),
            next_maintenance_date: req.next_maintenance_date,
            invoice_ref: req.invoice_ref,
            created_by: Some(actor.to_string()),
            created_at,
        })
    }

    pub async fn get_depreciation_map(
        &self,
        tenant_id: Uuid,
        fiscal_year: i32,
    ) -> Result<DepreciationMapDto, DomainError> {
        if !(2000..=9999).contains(&fiscal_year) {
            return Err(DomainError::ValidationError(
                "Ano fiscal inválido.".to_string(),
            ));
        }

        let rows = sqlx::query(
            r#"
            SELECT a.id, a.asset_code, a.name, COALESCE(c.name, 'Geral') AS category_name,
                   a.acquisition_date, a.acquisition_value, a.residual_value,
                   a.annual_rate_pct, a.useful_life_months, a.status,
                   COALESCE((
                       SELECT SUM(d.depreciation_amount)
                       FROM kudiba_accounting.fixed_asset_depreciations d
                       WHERE d.tenant_id = a.tenant_id AND d.asset_id = a.id AND d.fiscal_year < $2
                   ), 0) AS prior_accumulated,
                   COALESCE((
                       SELECT SUM(d.depreciation_amount)
                       FROM kudiba_accounting.fixed_asset_depreciations d
                       WHERE d.tenant_id = a.tenant_id AND d.asset_id = a.id AND d.fiscal_year = $2
                   ), 0) AS year_depreciation,
                   a.accumulated_depreciation,
                   a.net_book_value
            FROM kudiba_accounting.fixed_assets a
            LEFT JOIN kudiba_accounting.fixed_asset_categories c ON c.id = a.category_id
            WHERE a.tenant_id = $1
              AND EXTRACT(YEAR FROM a.acquisition_date) <= $2
            ORDER BY a.asset_code ASC
            "#,
        )
        .bind(tenant_id)
        .bind(fiscal_year)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::DatabaseError(e.to_string()))?;

        let mut total_acquisition = Decimal::ZERO;
        let mut total_prior_accum = Decimal::ZERO;
        let mut total_year_dep = Decimal::ZERO;
        let mut total_accum_end = Decimal::ZERO;
        let mut total_nbv = Decimal::ZERO;
        let mut lines = Vec::with_capacity(rows.len());

        for r in rows {
            let acq: Decimal = r.get("acquisition_value");
            let prior: Decimal = r.get("prior_accumulated");
            let year_dep: Decimal = r.get("year_depreciation");
            let accum: Decimal = r.get("accumulated_depreciation");
            let nbv: Decimal = r.get("net_book_value");

            total_acquisition += acq;
            total_prior_accum += prior;
            total_year_dep += year_dep;
            total_accum_end += accum;
            total_nbv += nbv;

            lines.push(DepreciationMapLineDto {
                asset_id: r.get("id"),
                asset_code: r.get("asset_code"),
                name: r.get("name"),
                category_name: r.get("category_name"),
                acquisition_date: r.get("acquisition_date"),
                acquisition_value: acq,
                residual_value: r.get("residual_value"),
                annual_rate_pct: r.get("annual_rate_pct"),
                useful_life_months: r.get("useful_life_months"),
                prior_accumulated: prior,
                year_depreciation: year_dep,
                accumulated_end: accum,
                net_book_value: nbv,
                status: r.get("status"),
            });
        }

        Ok(DepreciationMapDto {
            fiscal_year,
            legal_ref: "Decreto Presidencial n.º 207/15 — Mapa de Reintegrações e Amortizações"
                .to_string(),
            assets_count: lines.len(),
            total_acquisition_value: total_acquisition,
            total_prior_accumulated: total_prior_accum,
            total_year_depreciation: total_year_dep,
            total_accumulated_end: total_accum_end,
            total_net_book_value: total_nbv,
            lines,
        })
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct DepreciationMapLineDto {
    pub asset_id: Uuid,
    pub asset_code: String,
    pub name: String,
    pub category_name: String,
    pub acquisition_date: NaiveDate,
    pub acquisition_value: Decimal,
    pub residual_value: Decimal,
    pub annual_rate_pct: Decimal,
    pub useful_life_months: i32,
    pub prior_accumulated: Decimal,
    pub year_depreciation: Decimal,
    pub accumulated_end: Decimal,
    pub net_book_value: Decimal,
    pub status: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct DepreciationMapDto {
    pub fiscal_year: i32,
    pub legal_ref: String,
    pub assets_count: usize,
    pub total_acquisition_value: Decimal,
    pub total_prior_accumulated: Decimal,
    pub total_year_depreciation: Decimal,
    pub total_accumulated_end: Decimal,
    pub total_net_book_value: Decimal,
    pub lines: Vec<DepreciationMapLineDto>,
}

#[cfg(test)]
mod tests {
    use super::FixedAssetService;
    use rust_decimal_macros::dec;

    #[test]
    fn computes_monthly_depreciation_quota_dp_207_15() {
        let quota = FixedAssetService::compute_monthly_quota(dec!(1200000), dec!(0), 48);
        assert_eq!(quota, dec!(25000.00));

        let quota_with_residual =
            FixedAssetService::compute_monthly_quota(dec!(1000000), dec!(100000), 36);
        assert_eq!(quota_with_residual, dec!(25000.00));

        assert_eq!(
            FixedAssetService::compute_monthly_quota(dec!(100000), dec!(100000), 36),
            dec!(0)
        );
        assert_eq!(
            FixedAssetService::compute_monthly_quota(dec!(100000), dec!(0), 0),
            dec!(0)
        );
    }
}
